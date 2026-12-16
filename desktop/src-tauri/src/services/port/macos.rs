//! The fixed-width fields below match macOS SDK <sys/proc_info.h>. Use a byte
//! buffer for socket_fdinfo so neither C unions nor unrelated metadata are read.
use super::binding_scope;
use crate::models::port::{AddressFamily, PortCoverage, PortEndpoint, Transport};
use crate::services::process::macos::{list_pids, read_process_identity};
use std::collections::{HashMap, HashSet};
use std::ffi::c_void;
use std::hash::{BuildHasher, RandomState};
use std::mem::{size_of, size_of_val};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::ptr;

const PROC_PIDLISTFDS: i32 = 1;
const PROC_PIDFDSOCKETINFO: i32 = 3;
const PROX_FDTYPE_SOCKET: u32 = 2;
const AF_INET: i32 = 2;
const AF_INET6: i32 = 30;
const SOCK_STREAM: i32 = 1;
const SOCK_DGRAM: i32 = 2;
const IPPROTO_TCP: i32 = 6;
const IPPROTO_UDP: i32 = 17;
const SOCKINFO_IN: i32 = 1;
const SOCKINFO_TCP: i32 = 2;
const TSI_S_LISTEN: i32 = 1;
const INI_IPV4: u8 = 1;
const INI_IPV6: u8 = 2;
const EPERM: i32 = 1;
const EACCES: i32 = 13;
#[cfg(test)]
const ESRCH: i32 = 3;
const MAX_FDS: usize = 131_072;

// sizeof, alignment and offsetof cross-checked against the local Darwin SDK.
const SOCKET_SIZE: usize = 792;
const SOCKET_HANDLE: usize = 160;
const SOCKET_TYPE: usize = 176;
const SOCKET_PROTOCOL: usize = 180;
const SOCKET_FAMILY: usize = 184;
const SOCKET_KIND: usize = 256;
const LOCAL_PORT: usize = 268;
const PCB_GENERATION: usize = 272;
const IP_FLAGS: usize = 288;
const LOCAL_ADDRESS: usize = 312;
const TCP_STATE: usize = 344;

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct FdInfo {
    fd: i32,
    kind: u32,
}

#[repr(C, align(8))]
struct SocketBuffer([u8; SOCKET_SIZE]);

const _: () = assert!(size_of::<FdInfo>() == 8 && size_of::<SocketBuffer>() == SOCKET_SIZE);

unsafe extern "C" {
    fn proc_pidinfo(pid: i32, flavor: i32, arg: u64, buffer: *mut c_void, size: i32) -> i32;
    fn proc_pidfdinfo(pid: i32, fd: i32, flavor: i32, buffer: *mut c_void, size: i32) -> i32;
    fn __error() -> *mut i32;
}

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
struct Binding {
    transport: Transport,
    family: AddressFamily,
    address: Option<IpAddr>,
    port: u16,
}

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
enum SocketIdentity {
    Kernel { handle: u64, generation: u64 },
    Descriptor(i32),
}

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
struct EndpointKey {
    pid: i32,
    start: Option<u64>,
    socket: SocketIdentity,
    binding: Binding,
}

#[derive(Default)]
struct EndpointIds {
    seen: HashSet<EndpointKey>,
    collisions: HashMap<u64, usize>,
}

impl EndpointIds {
    fn insert(&mut self, hasher: &RandomState, key: EndpointKey) -> Option<String> {
        if !self.seen.insert(key) {
            return None;
        }
        // Keep kernel handles in native memory and use an opaque, per-run identifier.
        let hash = hasher.hash_one(key);
        let count = self.collisions.entry(hash).or_default();
        let id = if *count == 0 {
            format!("{hash:016x}")
        } else {
            format!("{hash:016x}-{count}")
        };
        *count += 1;
        Some(id)
    }
}

#[derive(Debug, PartialEq, Eq)]
enum ReadError {
    Denied,
    Other,
}

fn fd_result(returned: i32, errno: i32) -> Result<usize, ReadError> {
    if returned > 0 || (returned == 0 && errno == 0) {
        Ok(returned as usize)
    } else if matches!(errno, EPERM | EACCES) {
        Err(ReadError::Denied)
    } else {
        Err(ReadError::Other)
    }
}

fn read_fds(pid: i32, limit: usize) -> Result<(Vec<FdInfo>, bool), ReadError> {
    // SAFETY: reset the thread-local errno and pass a null sizing buffer.
    let needed = unsafe {
        *__error() = 0;
        let returned = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, ptr::null_mut(), 0);
        fd_result(returned, *__error())?
    };
    if needed == 0 {
        return Ok((Vec::new(), false));
    }

    let record_size = size_of::<FdInfo>();
    let mut capacity = (needed.div_ceil(record_size) + 32).min(limit);
    for attempt in 0..3 {
        let mut fds = vec![FdInfo::default(); capacity];
        let size = size_of_val(fds.as_slice());
        // SAFETY: the buffer is aligned for proc_fdinfo and writable for size bytes.
        let bytes = unsafe {
            *__error() = 0;
            let returned = proc_pidinfo(
                pid,
                PROC_PIDLISTFDS,
                0,
                fds.as_mut_ptr().cast(),
                size as i32,
            );
            fd_result(returned, *__error())?
        };
        if bytes > size || bytes % record_size != 0 {
            return Err(ReadError::Other);
        }
        let possibly_truncated = bytes == size;
        if !possibly_truncated || capacity == limit || attempt == 2 {
            fds.truncate(bytes / record_size);
            return Ok((fds, possibly_truncated));
        }
        capacity = (capacity * 2).min(limit);
    }
    Err(ReadError::Other)
}

fn read_socket(pid: i32, fd: i32) -> Result<SocketBuffer, ReadError> {
    let mut record = SocketBuffer([0; SOCKET_SIZE]);
    // SAFETY: record matches the size and alignment of socket_fdinfo.
    let count = unsafe {
        *__error() = 0;
        let returned = proc_pidfdinfo(
            pid,
            fd,
            PROC_PIDFDSOCKETINFO,
            record.0.as_mut_ptr().cast(),
            SOCKET_SIZE as i32,
        );
        fd_result(returned, *__error())?
    };
    if count == SOCKET_SIZE {
        Ok(record)
    } else {
        Err(ReadError::Other)
    }
}

fn read_int(bytes: &[u8], offset: usize) -> i32 {
    i32::from_ne_bytes(
        bytes[offset..offset + 4]
            .try_into()
            .expect("fixed SDK offset"),
    )
}

fn read_u64(bytes: &[u8], offset: usize) -> u64 {
    u64::from_ne_bytes(
        bytes[offset..offset + 8]
            .try_into()
            .expect("fixed SDK offset"),
    )
}

fn decode_socket(bytes: &[u8], fd: i32) -> Result<Option<(Binding, SocketIdentity)>, ReadError> {
    if bytes.len() != SOCKET_SIZE {
        return Err(ReadError::Other);
    }

    let transport = match (
        read_int(bytes, SOCKET_TYPE),
        read_int(bytes, SOCKET_PROTOCOL),
        read_int(bytes, SOCKET_KIND),
    ) {
        (SOCK_STREAM, IPPROTO_TCP, SOCKINFO_TCP) if read_int(bytes, TCP_STATE) == TSI_S_LISTEN => {
            Transport::Tcp
        }
        (SOCK_DGRAM, IPPROTO_UDP, SOCKINFO_IN) => Transport::Udp,
        _ => return Ok(None),
    };
    let family = match read_int(bytes, SOCKET_FAMILY) {
        AF_INET => AddressFamily::Ipv4,
        AF_INET6 => AddressFamily::Ipv6,
        _ => return Ok(None),
    };
    let network_port = u16::try_from(read_int(bytes, LOCAL_PORT)).map_err(|_| ReadError::Other)?;
    let port = u16::from_be(network_port);
    if port == 0 {
        return Ok(None);
    }

    let flags = bytes[IP_FLAGS];
    let ip_bytes: [u8; 16] = bytes[LOCAL_ADDRESS..LOCAL_ADDRESS + 16]
        .try_into()
        .expect("fixed SDK offset");
    let ipv4 = Ipv4Addr::new(ip_bytes[12], ip_bytes[13], ip_bytes[14], ip_bytes[15]);
    let address = match family {
        AddressFamily::Ipv4 if flags & INI_IPV4 != 0 => Some(IpAddr::V4(ipv4)),
        AddressFamily::Ipv6 if flags & INI_IPV6 != 0 => Some(IpAddr::V6(Ipv6Addr::from(ip_bytes))),
        AddressFamily::Ipv6 if flags & INI_IPV4 != 0 => Some(IpAddr::V6(ipv4.to_ipv6_mapped())),
        _ => None,
    };

    let handle = read_u64(bytes, SOCKET_HANDLE);
    let generation = read_u64(bytes, PCB_GENERATION);
    let socket = if handle != 0 || generation != 0 {
        SocketIdentity::Kernel { handle, generation }
    } else {
        SocketIdentity::Descriptor(fd)
    };
    Ok(Some((
        Binding {
            transport,
            family,
            address,
            port,
        },
        socket,
    )))
}

fn verified_owner(
    before: Option<(u64, Option<String>)>,
    after: Option<(u64, Option<String>)>,
) -> Option<(u64, Option<String>)> {
    let (start, _) = before?;
    after.filter(|(current, _)| *current == start)
}

pub(super) fn discover(hasher: &RandomState) -> Result<(Vec<PortEndpoint>, PortCoverage), String> {
    let pids = list_pids()?;
    if pids.is_empty() {
        // A failed system PID query can also return zero on Darwin.
        return Err("Could not enumerate local process IDs for port discovery".into());
    }
    Ok(collect(
        hasher,
        pids.into_iter().map(|pid| (pid, None)),
        None,
    ))
}

pub(super) fn discover_for(
    hasher: &RandomState,
    owners: &[(i32, u64)],
) -> (Vec<PortEndpoint>, PortCoverage) {
    collect(
        hasher,
        owners.iter().map(|&(pid, start)| (pid, Some(start))),
        Some(16_384),
    )
}

fn collect(
    hasher: &RandomState,
    owners: impl Iterator<Item = (i32, Option<u64>)>,
    mut budget: Option<usize>,
) -> (Vec<PortEndpoint>, PortCoverage) {
    let mut coverage = PortCoverage::default();
    let mut endpoints = Vec::new();
    let mut ids = EndpointIds::default();

    for (pid, expected_start) in owners {
        let limit = match budget {
            Some(0) => {
                coverage.skipped_processes += 1;
                break;
            }
            Some(remaining) => remaining.min(4096),
            None => MAX_FDS,
        };
        let before = read_process_identity(pid);
        if expected_start.is_some() && before.as_ref().map(|(start, _)| *start) != expected_start {
            coverage.unverified_owner_processes += 1;
            continue;
        }
        let (fds, truncated) = match read_fds(pid, limit) {
            Ok(result) => result,
            Err(ReadError::Denied) => {
                coverage.inaccessible_processes += 1;
                continue;
            }
            Err(ReadError::Other) => {
                coverage.skipped_processes += 1;
                continue;
            }
        };
        coverage.inspected_processes += 1;
        if truncated {
            coverage.skipped_processes += 1;
        }

        if let Some(remaining) = &mut budget {
            *remaining -= fds.len();
        }
        let mut bindings = Vec::new();
        for fd in fds.into_iter().filter(|fd| fd.kind == PROX_FDTYPE_SOCKET) {
            match read_socket(pid, fd.fd).and_then(|record| decode_socket(&record.0, fd.fd)) {
                Ok(Some(binding)) => bindings.push(binding),
                Ok(None) => {}
                Err(_) => coverage.skipped_socket_records += 1,
            }
        }
        if bindings.is_empty() {
            continue;
        }
        let owner = verified_owner(before, read_process_identity(pid));
        if owner.is_none() {
            coverage.unverified_owner_processes += 1;
            if expected_start.is_some() {
                continue;
            }
        }
        let start = owner.as_ref().map(|(start, _)| *start);
        for (binding, socket) in bindings {
            let key = EndpointKey {
                pid,
                start,
                socket,
                binding,
            };
            let Some(id) = ids.insert(hasher, key) else {
                continue;
            };
            endpoints.push(PortEndpoint {
                id,
                protocol: binding.transport,
                address_family: binding.family,
                local_address: binding.address.map(|address| address.to_string()),
                local_port: binding.port,
                socket_state: match binding.transport {
                    Transport::Tcp => "listening",
                    Transport::Udp => "bound",
                },
                owner_pid: start.map(|_| pid as u32),
                owner_name: owner.as_ref().and_then(|(_, name)| name.clone()),
                owner_start_time: start,
                binding_scope: binding_scope(binding.address),
            });
        }
    }
    coverage.partial = coverage.inaccessible_processes > 0
        || coverage.skipped_processes > 0
        || coverage.skipped_socket_records > 0
        || coverage.unverified_owner_processes > 0;
    (endpoints, coverage)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::port::BindingScope;
    use std::net::{TcpListener, UdpSocket};

    fn field(bytes: &mut [u8], offset: usize, value: i32) {
        bytes[offset..offset + 4].copy_from_slice(&value.to_ne_bytes());
    }

    fn fixture(transport: Transport, family: i32) -> [u8; SOCKET_SIZE] {
        let mut bytes = [0; SOCKET_SIZE];
        let (kind, protocol, socket_type) = match transport {
            Transport::Tcp => (SOCKINFO_TCP, IPPROTO_TCP, SOCK_STREAM),
            Transport::Udp => (SOCKINFO_IN, IPPROTO_UDP, SOCK_DGRAM),
        };
        field(&mut bytes, SOCKET_KIND, kind);
        field(&mut bytes, SOCKET_PROTOCOL, protocol);
        field(&mut bytes, SOCKET_TYPE, socket_type);
        field(&mut bytes, SOCKET_FAMILY, family);
        field(&mut bytes, TCP_STATE, TSI_S_LISTEN);
        field(&mut bytes, LOCAL_PORT, i32::from(0x1234u16.to_be()));
        bytes[IP_FLAGS] = if family == AF_INET {
            INI_IPV4
        } else {
            INI_IPV6
        };
        bytes
    }

    #[test]
    fn tcp_listening_state_ipv4_and_port_byte_order() {
        let mut bytes = fixture(Transport::Tcp, AF_INET);
        bytes[LOCAL_ADDRESS + 12..LOCAL_ADDRESS + 16].copy_from_slice(&[127, 8, 9, 10]);
        let (binding, _) = decode_socket(&bytes, 1).unwrap().unwrap();
        assert_eq!(binding.address, Some("127.8.9.10".parse().unwrap()));
        assert_eq!(binding.port, 0x1234);
        field(&mut bytes, TCP_STATE, 4);
        assert!(decode_socket(&bytes, 1).unwrap().is_none());
    }

    #[test]
    fn udp_ipv6_and_unbound_sockets() {
        let mut bytes = fixture(Transport::Udp, AF_INET6);
        bytes[LOCAL_ADDRESS + 15] = 1;
        let (binding, _) = decode_socket(&bytes, 2).unwrap().unwrap();
        assert_eq!(binding.transport, Transport::Udp);
        assert_eq!(binding.address, Some(IpAddr::V6(Ipv6Addr::LOCALHOST)));
        field(&mut bytes, LOCAL_PORT, 0);
        assert!(decode_socket(&bytes, 2).unwrap().is_none());
    }

    #[test]
    fn preserves_ipv6_mapped_addresses_and_unknown_flags() {
        let mut bytes = fixture(Transport::Tcp, AF_INET6);
        bytes[IP_FLAGS] = INI_IPV4;
        bytes[LOCAL_ADDRESS + 12..LOCAL_ADDRESS + 16].copy_from_slice(&[127, 3, 2, 1]);
        let (binding, _) = decode_socket(&bytes, 1).unwrap().unwrap();
        assert_eq!(binding.address, Some("::ffff:127.3.2.1".parse().unwrap()));
        assert_eq!(binding.family, AddressFamily::Ipv6);
        bytes[IP_FLAGS] = 0;
        assert!(
            decode_socket(&bytes, 1)
                .unwrap()
                .unwrap()
                .0
                .address
                .is_none()
        );
    }

    #[test]
    fn invalid_records_and_native_failures_are_handled() {
        let mut bytes = fixture(Transport::Udp, AF_INET);
        assert_eq!(decode_socket(&bytes[..791], 1), Err(ReadError::Other));
        field(&mut bytes, LOCAL_PORT, -1);
        assert_eq!(decode_socket(&bytes, 1), Err(ReadError::Other));
        assert_eq!(fd_result(0, EPERM), Err(ReadError::Denied));
        assert_eq!(fd_result(0, EACCES), Err(ReadError::Denied));
        assert_eq!(fd_result(0, ESRCH), Err(ReadError::Other));
        assert_eq!(fd_result(0, 0), Ok(0));
    }

    #[test]
    fn pid_reuse_and_inaccessible_owners_are_never_attributed() {
        assert!(verified_owner(Some((10, None)), Some((11, Some("wrong".into())))).is_none());
        assert!(verified_owner(Some((10, None)), None).is_none());
        assert!(verified_owner(None, Some((10, None))).is_none());
        assert_eq!(
            verified_owner(Some((10, None)), Some((10, None))),
            Some((10, None))
        );
    }

    #[test]
    fn deduplicates_one_socket_per_owner_without_merging_shared_bindings() {
        let hasher = RandomState::new();
        let mut ids = EndpointIds::default();
        let mut key = EndpointKey {
            pid: 7,
            start: Some(10),
            socket: SocketIdentity::Kernel {
                handle: 5,
                generation: 10,
            },
            binding: decode_socket(&fixture(Transport::Tcp, AF_INET), 1)
                .unwrap()
                .unwrap()
                .0,
        };
        let first = ids.insert(&hasher, key).unwrap();
        assert!(ids.insert(&hasher, key).is_none());
        key.pid = 8;
        assert_ne!(ids.insert(&hasher, key).unwrap(), first);
        key.binding.family = AddressFamily::Ipv6;
        assert!(ids.insert(&hasher, key).is_some());
        key.socket = SocketIdentity::Descriptor(4);
        assert!(ids.insert(&hasher, key).is_some());
    }

    #[test]
    fn discovers_local_tcp_and_udp_and_reports_payload_and_repeat_cost() {
        let tcp = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let udp = UdpSocket::bind((Ipv6Addr::LOCALHOST, 0)).unwrap();
        let discovery = super::super::PortDiscovery::default();

        for pass in 1..=3 {
            let started = std::time::Instant::now();
            let snapshot = discovery.discover().unwrap();
            let elapsed = started.elapsed();
            let own = |transport, port| {
                snapshot.endpoints.iter().find(|row| {
                    row.protocol == transport
                        && row.local_port == port
                        && row.owner_pid == Some(std::process::id())
                })
            };
            let tcp_row = own(Transport::Tcp, tcp.local_addr().unwrap().port())
                .expect("loopback TCP listener");
            let udp_row = own(Transport::Udp, udp.local_addr().unwrap().port())
                .expect("loopback UDP endpoint");
            assert_eq!(tcp_row.address_family, AddressFamily::Ipv4);
            assert_eq!(udp_row.address_family, AddressFamily::Ipv6);
            assert_eq!(tcp_row.socket_state, "listening");
            assert_eq!(udp_row.socket_state, "bound");
            assert_eq!(udp_row.binding_scope, BindingScope::Loopback);
            assert!(tcp_row.owner_start_time.is_some());
            let coverage = snapshot.coverage.as_ref().unwrap();
            eprintln!(
                "Port snapshot {pass}: {} inspected, {} inaccessible, {} skipped process scans, {} skipped socket records, {} endpoints, {} JSON bytes, {:?}",
                coverage.inspected_processes,
                coverage.inaccessible_processes,
                coverage.skipped_processes,
                coverage.skipped_socket_records,
                snapshot.total_count,
                serde_json::to_vec(&snapshot).unwrap().len(),
                elapsed
            );
        }
    }
}
