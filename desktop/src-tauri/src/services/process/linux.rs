use super::{cpu_interval_is_ready, display_name, process_identity, valid_cpu};
use crate::models::process::{ProcessInfo, ProcessStatus};
use std::collections::HashSet;
use std::os::unix::ffi::OsStrExt;
use std::time::{Duration, Instant};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};

#[derive(Default)]
pub(super) struct Sampler {
    system: Option<System>,
    previous: HashSet<(u32, u64)>,
}

impl Sampler {
    pub(super) fn refresh(
        &mut self,
        _: Instant,
        elapsed: Option<Duration>,
    ) -> Result<Vec<ProcessInfo>, String> {
        let system = match self.system {
            Some(ref mut system) => system,
            None => self.system.insert(
                System::new().map_err(|_| "Could not initialize process discovery".to_string())?,
            ),
        };
        let kind = ProcessRefreshKind::nothing()
            .without_tasks()
            .with_cpu()
            .with_memory();
        system.refresh_processes_specifics(ProcessesToUpdate::All, true, kind);

        let mut identities = HashSet::with_capacity(system.processes().len());
        let mut rows = Vec::with_capacity(system.processes().len());
        for (&pid, process) in system.processes() {
            let start_time = (process.start_time() > 0)
                .then_some(process.start_time())
                .and_then(|seconds| seconds.checked_mul(1_000_000));
            let identity = process_identity(pid.as_u32(), start_time);
            let ready = cpu_interval_is_ready(elapsed)
                && identity.is_some_and(|key| self.previous.contains(&key));
            identities.extend(identity);
            rows.push(ProcessInfo {
                pid: pid.as_u32(),
                parent_pid: process.parent().map(|pid| pid.as_u32()),
                name: display_name(process.name().as_bytes()),
                cpu_usage: ready.then(|| valid_cpu(process.cpu_usage())).flatten(),
                memory_bytes: (process.memory() > 0).then_some(process.memory()),
                status: match process.status() {
                    sysinfo::ProcessStatus::Run => Some(ProcessStatus::Running),
                    sysinfo::ProcessStatus::Sleep => Some(ProcessStatus::Sleeping),
                    sysinfo::ProcessStatus::Idle => Some(ProcessStatus::Idle),
                    sysinfo::ProcessStatus::Stop | sysinfo::ProcessStatus::Tracing => {
                        Some(ProcessStatus::Stopped)
                    }
                    sysinfo::ProcessStatus::Zombie => Some(ProcessStatus::Zombie),
                    sysinfo::ProcessStatus::LockBlocked
                    | sysinfo::ProcessStatus::UninterruptibleDiskSleep => {
                        Some(ProcessStatus::Waiting)
                    }
                    sysinfo::ProcessStatus::Unknown(_) => None,
                    _ => Some(ProcessStatus::Other),
                },
                start_time,
                runtime_seconds: start_time.map(|_| process.run_time()),
                executable_basename: None,
            });
        }
        self.previous = identities;
        Ok(rows)
    }
}
