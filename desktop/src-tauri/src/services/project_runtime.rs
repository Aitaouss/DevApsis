use crate::models::port::PortEndpoint;
use crate::state::process::ProcessState;
use serde::Serialize;
use std::path::Path;

use super::{port::PortDiscovery, project};

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeSnapshot {
    processes_available: bool,
    endpoints_available: bool,
    processes: Vec<RuntimeProcess>,
    endpoints: Vec<PortEndpoint>,
    coverage: Coverage,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Coverage {
    unreadable_processes: usize,
    changed_processes: usize,
    process_limit_reached: bool,
    endpoint_limit_reached: bool,
    socket_coverage_partial: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeProcess {
    pid: u32,
    start_time: u64,
    name: Option<String>,
    cpu_usage: Option<f32>,
    memory_bytes: Option<u64>,
}

pub fn inspect(
    registry: &Path,
    id: &str,
    process_state: &ProcessState,
    ports: &PortDiscovery,
) -> Result<RuntimeSnapshot, String> {
    #[cfg(target_os = "macos")]
    {
        let (root, roots) = project::registered_roots(registry, id)?;
        Ok(macos::inspect(&root, &roots, process_state, ports))
    }
    #[cfg(not(target_os = "macos"))]
    {
        project::registered_path(registry, id)?;
        let _ = (process_state, ports);
        Ok(RuntimeSnapshot::default())
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use super::*;
    use crate::{
        models::process::ProcessInfo,
        services::{
            discovery::native::open_absolute,
            process::{
                get_process_info,
                macos::{
                    read_cpu_sample, read_process_identity, read_timebase, read_working_directory,
                },
            },
        },
    };
    use std::{
        collections::HashSet,
        fs::File,
        os::unix::fs::MetadataExt,
        path::{Component, PathBuf},
    };

    const MAX_PROCESSES: usize = 4096;
    const MAX_MATCHES: usize = 256;
    const MAX_ENDPOINTS: usize = 512;

    fn owning_root<'a>(cwd: &'a Path, roots: &HashSet<PathBuf>) -> Option<&'a Path> {
        if !cwd.is_absolute()
            || cwd
                .components()
                .any(|component| component == Component::ParentDir)
        {
            return None;
        }
        cwd.ancestors().find(|ancestor| roots.contains(*ancestor))
    }

    enum Association {
        Match,
        Other,
        Unreadable,
        Changed,
    }

    fn associate(pid: i32, start: u64, root: &Path, roots: &HashSet<PathBuf>) -> Association {
        let is_same_process =
            || read_process_identity(pid).is_some_and(|(current, _)| current == start);
        if !is_same_process() {
            return Association::Changed;
        }
        let directory = read_working_directory(pid);
        if !is_same_process() {
            return Association::Changed;
        }
        let Some(cwd) = directory else {
            return Association::Unreadable;
        };
        if !cwd.path.is_absolute()
            || cwd
                .path
                .components()
                .any(|part| part == Component::ParentDir)
        {
            return Association::Unreadable;
        }
        if owning_root(&cwd.path, roots) != Some(root) {
            return Association::Other;
        }

        // A renamed or replaced directory must not be attributed by its old pathname.
        let Ok(actual) = open_absolute(&cwd.path).and_then(|fd| File::from(fd).metadata()) else {
            return Association::Unreadable;
        };
        if actual.ino() != cwd.inode || actual.dev() != u64::from(cwd.device) {
            return Association::Changed;
        }
        Association::Match
    }

    fn endpoint_belongs_to(endpoint: &PortEndpoint, owners: &HashSet<(u32, u64)>) -> bool {
        endpoint
            .owner_pid
            .zip(endpoint.owner_start_time)
            .is_some_and(|identity| owners.contains(&identity))
    }

    fn identity(process: &ProcessInfo) -> Option<(i32, u64)> {
        Some((i32::try_from(process.pid).ok()?, process.start_time?))
    }

    pub(super) fn inspect(
        root: &Path,
        roots: &HashSet<PathBuf>,
        process_state: &ProcessState,
        ports: &PortDiscovery,
    ) -> RuntimeSnapshot {
        let mut result = RuntimeSnapshot::default();
        if open_absolute(root).is_err() {
            return result;
        }
        let Ok(processes) = get_process_info(process_state) else {
            return result;
        };

        result.coverage.unreadable_processes = processes.omitted_processes;
        let mut matches = Vec::new();
        let mut observed = 0;
        for (index, process) in processes.processes.into_iter().enumerate() {
            if index == MAX_PROCESSES || matches.len() == MAX_MATCHES {
                result.coverage.process_limit_reached = true;
                break;
            }
            let Some((pid, start)) = identity(&process) else {
                result.coverage.unreadable_processes += 1;
                continue;
            };
            match associate(pid, start, root, roots) {
                Association::Match => {
                    observed += 1;
                    matches.push(((pid, start), process));
                }
                Association::Other => observed += 1,
                Association::Unreadable => result.coverage.unreadable_processes += 1,
                Association::Changed => result.coverage.changed_processes += 1,
            }
        }
        if observed == 0 {
            return result;
        }
        result.processes_available = true;

        let owners: Vec<_> = matches.iter().map(|(identity, _)| *identity).collect();
        let (endpoints, inspected) = if owners.is_empty() {
            (Vec::new(), false)
        } else {
            match ports.discover_for(&owners) {
                Ok((endpoints, coverage)) => {
                    result.coverage.socket_coverage_partial = coverage.partial;
                    (endpoints, coverage.inspected_processes > 0)
                }
                Err(_) => {
                    result.coverage.socket_coverage_partial = true;
                    (Vec::new(), false)
                }
            }
        };

        // Runtime refreshes are user-driven, so the global sampler may contain
        // a cold or expired CPU baseline. Pair task reads only for verified matches.
        let tick_ns = if matches.is_empty() {
            None
        } else {
            read_timebase()
        };
        let baselines: Vec<_> = matches
            .iter()
            .map(|&((pid, start), _)| tick_ns.and_then(|_| read_cpu_sample(pid, start)))
            .collect();
        if baselines.iter().any(Option::is_some) {
            // The command is already on the blocking pool, with both collector locks released.
            std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
        }

        let mut owners = HashSet::new();
        for (((pid, start), process), baseline) in matches.into_iter().zip(baselines) {
            match associate(pid, start, root, roots) {
                Association::Match => {
                    owners.insert((process.pid, start));
                    result.processes.push(RuntimeProcess {
                        pid: process.pid,
                        start_time: start,
                        name: process.name,
                        cpu_usage: baseline.and_then(|baseline| {
                            read_cpu_sample(pid, start)?.usage_since(&baseline, tick_ns?)
                        }),
                        memory_bytes: process.memory_bytes,
                    });
                }
                Association::Unreadable => result.coverage.unreadable_processes += 1,
                Association::Other | Association::Changed => result.coverage.changed_processes += 1,
            }
        }
        result.processes.sort_unstable_by_key(|process| process.pid);
        result.endpoints_available = owners.is_empty() || inspected;
        result.endpoints = endpoints
            .into_iter()
            .filter(|endpoint| endpoint_belongs_to(endpoint, &owners))
            .collect();
        result
            .endpoints
            .sort_unstable_by_key(|endpoint| (endpoint.local_port, endpoint.owner_pid));
        result.coverage.endpoint_limit_reached = result.endpoints.len() > MAX_ENDPOINTS;
        result.endpoints.truncate(MAX_ENDPOINTS);
        result
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use crate::models::port::{AddressFamily, BindingScope, Transport};

        #[test]
        fn ownership_uses_path_components_and_the_deepest_registered_project() {
            let roots = HashSet::from([
                PathBuf::from("/work/app"),
                PathBuf::from("/work/app/packages/child"),
            ]);
            assert_eq!(
                owning_root(Path::new("/work/app/src"), &roots),
                Some(Path::new("/work/app"))
            );
            assert_eq!(
                owning_root(Path::new("/work/app"), &roots),
                Some(Path::new("/work/app"))
            );
            assert_eq!(
                owning_root(Path::new("/work/app/packages/child/src"), &roots),
                Some(Path::new("/work/app/packages/child"))
            );
            for unrelated in [
                "/work/application",
                "/work/app/../outside",
                "work/app",
                "/work/other",
            ] {
                assert_eq!(owning_root(Path::new(unrelated), &roots), None);
            }
        }

        #[test]
        fn endpoints_require_the_same_pid_and_start_time() {
            let owners = HashSet::from([(17, 123)]);
            let mut endpoint = PortEndpoint {
                id: "fixture".into(),
                protocol: Transport::Tcp,
                address_family: AddressFamily::Ipv4,
                local_address: Some("127.0.0.1".into()),
                local_port: 3000,
                socket_state: "listening",
                owner_pid: Some(17),
                owner_name: None,
                owner_start_time: Some(123),
                binding_scope: BindingScope::Loopback,
            };
            assert!(endpoint_belongs_to(&endpoint, &owners));
            endpoint.owner_start_time = Some(124);
            assert!(!endpoint_belongs_to(&endpoint, &owners));
            endpoint.owner_start_time = None;
            assert!(!endpoint_belongs_to(&endpoint, &owners));
            endpoint.owner_start_time = Some(123);
            endpoint.owner_pid = None;
            assert!(!endpoint_belongs_to(&endpoint, &owners));
        }

        #[test]
        fn a_reused_or_unavailable_pid_is_never_attributed() {
            let pid = i32::try_from(std::process::id()).unwrap();
            let (start, _) = read_process_identity(pid).unwrap();
            let cwd = std::env::current_dir().unwrap().canonicalize().unwrap();
            let roots = HashSet::from([cwd.clone()]);
            assert!(matches!(
                associate(pid, start, &cwd, &roots),
                Association::Match
            ));
            assert!(matches!(
                associate(pid, start + 1, &cwd, &roots),
                Association::Changed
            ));
            assert!(matches!(
                associate(i32::MAX, start, &cwd, &roots),
                Association::Changed
            ));
        }

        #[test]
        fn existing_collectors_attribute_a_real_local_listener() {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            let root = std::env::current_dir().unwrap().canonicalize().unwrap();
            let result = inspect(
                &root,
                &HashSet::from([root.clone()]),
                &ProcessState::default(),
                &PortDiscovery::default(),
            );
            let pid = std::process::id();
            let matched = result
                .processes
                .iter()
                .find(|process| process.pid == pid)
                .unwrap();
            assert!(result.endpoints_available);
            assert!(
                result
                    .endpoints
                    .iter()
                    .any(|endpoint| endpoint.local_port == port
                        && endpoint.owner_pid == Some(pid)
                        && endpoint.owner_start_time == Some(matched.start_time))
            );
        }

        #[test]
        fn runtime_cpu_is_available_on_first_and_repeated_refreshes() {
            let root = std::env::current_dir().unwrap().canonicalize().unwrap();
            let roots = HashSet::from([root.clone()]);
            let sampler = ProcessState::default();
            let ports = PortDiscovery::default();
            for state in [&sampler, &sampler, &ProcessState::default()] {
                let result = inspect(&root, &roots, state, &ports);
                let process = result
                    .processes
                    .iter()
                    .find(|process| process.pid == std::process::id())
                    .unwrap();
                assert!(
                    process.cpu_usage.is_some(),
                    "Runtime must sample without a global CPU baseline"
                );
            }
        }

        #[test]
        fn permission_gaps_and_unavailable_roots_have_distinct_coverage() {
            let mut missing = std::env::temp_dir();
            missing.push(format!("devapsis-runtime-missing-{}", std::process::id()));
            let result = inspect(
                &missing,
                &HashSet::new(),
                &ProcessState::default(),
                &PortDiscovery::default(),
            );
            assert!(!result.processes_available && !result.endpoints_available);
            assert!(result.processes.is_empty() && result.endpoints.is_empty());
            let sample = ProcessInfo {
                pid: 17,
                parent_pid: None,
                name: None,
                cpu_usage: None,
                memory_bytes: None,
                status: None,
                start_time: None,
                runtime_seconds: None,
                executable_basename: None,
            };
            assert_eq!(identity(&sample), None);
        }
    }
}
