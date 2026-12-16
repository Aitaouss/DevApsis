use crate::models::port::{BindingScope, PortCoverage, PortEndpoint, PortSnapshot, Transport};
use std::hash::RandomState;
use std::net::IpAddr;
use std::sync::Mutex;

#[cfg(target_os = "macos")]
mod macos;

#[derive(Default)]
pub struct PortDiscovery {
    ids: RandomState,
    collection: Mutex<()>,
}

impl PortDiscovery {
    pub fn discover(&self) -> Result<PortSnapshot, String> {
        let _collection = self
            .collection
            .lock()
            .map_err(|_| "Failed to lock port discovery".to_string())?;
        discover_platform(&self.ids)
    }

    #[cfg(target_os = "macos")]
    pub(super) fn discover_for(
        &self,
        owners: &[(i32, u64)],
    ) -> Result<(Vec<PortEndpoint>, PortCoverage), String> {
        let _collection = self
            .collection
            .lock()
            .map_err(|_| "Failed to lock port discovery".to_string())?;
        Ok(macos::discover_for(&self.ids, owners))
    }
}

#[cfg(target_os = "macos")]
fn discover_platform(ids: &RandomState) -> Result<PortSnapshot, String> {
    let (endpoints, coverage) = macos::discover(ids)?;
    let sampled_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .and_then(|time| time.as_millis().try_into().ok());
    Ok(snapshot("available", endpoints, sampled_at, Some(coverage)))
}

#[cfg(not(target_os = "macos"))]
fn discover_platform(_: &RandomState) -> Result<PortSnapshot, String> {
    Ok(snapshot("unsupported", Vec::new(), None, None))
}

#[cfg(any(target_os = "macos", test))]
fn binding_scope(address: Option<IpAddr>) -> BindingScope {
    let Some(address) = address else {
        return BindingScope::Unknown;
    };
    let address = match address {
        IpAddr::V6(address) => address
            .to_ipv4_mapped()
            .map_or(IpAddr::V6(address), IpAddr::V4),
        address => address,
    };
    if address.is_loopback() {
        BindingScope::Loopback
    } else if address.is_unspecified() {
        BindingScope::Wildcard
    } else {
        BindingScope::Specific
    }
}

fn snapshot(
    availability: &'static str,
    endpoints: Vec<PortEndpoint>,
    sampled_at: Option<u64>,
    coverage: Option<PortCoverage>,
) -> PortSnapshot {
    let tcp_listener_count = endpoints
        .iter()
        .filter(|row| row.protocol == Transport::Tcp)
        .count();
    let non_loopback_count = endpoints
        .iter()
        .filter(|row| {
            matches!(
                row.binding_scope,
                BindingScope::Wildcard | BindingScope::Specific
            )
        })
        .count();
    PortSnapshot {
        availability,
        total_count: endpoints.len(),
        tcp_listener_count,
        udp_bound_count: endpoints.len() - tcp_listener_count,
        non_loopback_count,
        endpoints,
        sampled_at,
        coverage,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::port::AddressFamily;

    #[test]
    fn classifies_loopback_wildcard_specific_and_mapped_addresses() {
        for (address, scope) in [
            ("127.42.0.9", BindingScope::Loopback),
            ("::1", BindingScope::Loopback),
            ("0.0.0.0", BindingScope::Wildcard),
            ("::", BindingScope::Wildcard),
            ("192.0.2.1", BindingScope::Specific),
            ("2001:db8::1", BindingScope::Specific),
            ("::ffff:127.1.2.3", BindingScope::Loopback),
            ("::ffff:0.0.0.0", BindingScope::Wildcard),
            ("::ffff:192.0.2.1", BindingScope::Specific),
        ] {
            assert_eq!(binding_scope(Some(address.parse().unwrap())), scope);
        }
        assert_eq!(binding_scope(None), BindingScope::Unknown);
    }

    #[test]
    fn empty_and_unsupported_snapshots_have_distinct_availability() {
        let empty = snapshot("available", vec![], Some(1), Some(PortCoverage::default()));
        let unsupported = snapshot("unsupported", vec![], None, None);
        assert_eq!(empty.total_count, 0);
        assert_eq!(unsupported.total_count, 0);
        assert_ne!(empty.availability, unsupported.availability);
        assert!(unsupported.coverage.is_none());
    }

    #[test]
    fn serialization_keeps_partial_coverage_and_unknown_owners() {
        let result = snapshot(
            "available",
            vec![PortEndpoint {
                id: "test".into(),
                protocol: Transport::Udp,
                address_family: AddressFamily::Ipv6,
                local_address: None,
                local_port: 123,
                socket_state: "bound",
                owner_pid: None,
                owner_name: None,
                owner_start_time: None,
                binding_scope: BindingScope::Unknown,
            }],
            Some(20),
            Some(PortCoverage {
                partial: true,
                inaccessible_processes: 1,
                ..Default::default()
            }),
        );
        let json = serde_json::to_value(result).unwrap();
        assert_eq!(json["coverage"]["partial"], true);
        assert_eq!(json["totalCount"], 1);
        assert_eq!(json["udpBoundCount"], 1);
        assert_eq!(json["nonLoopbackCount"], 0);
        assert_eq!(
            json["endpoints"][0],
            serde_json::json!({"id":"test", "protocol":"udp", "addressFamily":"ipv6",
            "localAddress":null,"localPort":123,"socketState":"bound","ownerPid":null,"ownerName":null,
            "ownerStartTime":null,"bindingScope":"unknown"})
        );
    }
}
