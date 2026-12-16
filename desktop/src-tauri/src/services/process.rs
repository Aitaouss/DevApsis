use crate::models::process::{ProcessInfo, ProcessSnapshot, ProcessStatus};
use crate::state::process::ProcessState;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sysinfo::MINIMUM_CPU_UPDATE_INTERVAL;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
pub(super) mod macos;

#[derive(Default)]
pub struct ProcessSampler {
    last: Option<(Instant, ProcessSnapshot)>,
    #[cfg(target_os = "macos")]
    platform: macos::Sampler,
    #[cfg(target_os = "linux")]
    platform: linux::Sampler,
}

pub fn get_process_info(state: &ProcessState) -> Result<ProcessSnapshot, String> {
    state
        .sampler
        .lock()
        .map_err(|_| "Failed to lock process sampler".to_string())?
        .refresh()
}

fn should_refresh(elapsed: Option<Duration>) -> bool {
    elapsed.is_none_or(|interval| interval >= MINIMUM_CPU_UPDATE_INTERVAL)
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn cpu_interval_is_ready(elapsed: Option<Duration>) -> bool {
    elapsed.is_some_and(|interval| {
        interval >= MINIMUM_CPU_UPDATE_INTERVAL && interval <= Duration::from_secs(12)
    })
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn valid_cpu(value: f32) -> Option<f32> {
    (value.is_finite() && value >= 0.0).then_some(value)
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn process_identity(pid: u32, start_time: Option<u64>) -> Option<(u32, u64)> {
    start_time.map(|start| (pid, start))
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn display_name(name: &[u8]) -> Option<String> {
    (!name.is_empty()).then(|| String::from_utf8_lossy(name).into_owned())
}

fn snapshot(processes: Vec<ProcessInfo>, sampled_at: Option<u64>) -> ProcessSnapshot {
    let total_count = processes.len();
    let running_count = processes
        .iter()
        .any(|process| process.status.is_some())
        .then(|| {
            processes
                .iter()
                .filter(|process| process.status == Some(ProcessStatus::Running))
                .count()
        });

    ProcessSnapshot {
        processes,
        total_count,
        running_count,
        sampled_at,
        #[cfg(target_os = "macos")]
        omitted_processes: 0,
    }
}

impl ProcessSampler {
    fn refresh(&mut self) -> Result<ProcessSnapshot, String> {
        let now = Instant::now();
        let elapsed = self
            .last
            .as_ref()
            .map(|(last, _)| now.duration_since(*last));
        if let Some((_, last)) = &self.last
            && !should_refresh(elapsed)
        {
            return Ok(last.clone());
        }

        let processes = self.discover(now, elapsed)?;
        let sampled_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .ok()
            .and_then(|time| time.as_millis().try_into().ok());
        let snapshot = snapshot(processes, sampled_at);
        #[cfg(target_os = "macos")]
        let snapshot = ProcessSnapshot {
            omitted_processes: self.platform.omitted_processes,
            ..snapshot
        };
        self.last = Some((now, snapshot.clone()));
        Ok(snapshot)
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    fn discover(
        &mut self,
        now: Instant,
        elapsed: Option<Duration>,
    ) -> Result<Vec<ProcessInfo>, String> {
        self.platform.refresh(now, elapsed)
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    fn discover(&mut self, _: Instant, _: Option<Duration>) -> Result<Vec<ProcessInfo>, String> {
        Err("Process discovery is unavailable on this platform".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};

    #[test]
    fn empty_snapshot_has_no_running_count() {
        let result = snapshot(Vec::new(), None);
        assert_eq!(result.total_count, 0);
        assert_eq!(result.running_count, None);
        assert!(result.processes.is_empty());
    }

    #[test]
    fn serializes_only_the_documented_process_fields() {
        let row = ProcessInfo {
            pid: 42,
            parent_pid: None,
            name: Some("worker".to_string()),
            cpu_usage: Some(175.0),
            memory_bytes: Some(123_456),
            status: Some(ProcessStatus::Running),
            start_time: Some(99),
            runtime_seconds: None,
            executable_basename: None,
        };
        assert_eq!(
            to_value(snapshot(vec![row], Some(101))).unwrap(),
            json!({
                "processes": [{ "pid": 42, "parentPid": null, "name": "worker", "cpuUsage": 175.0,
                    "memoryBytes": 123456, "status": "running", "startTime": 99,
                    "runtimeSeconds": null, "executableBasename": null }],
                "totalCount": 1, "runningCount": 1, "sampledAt": 101
            })
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn new_process_cannot_inherit_a_reused_pid_baseline() {
        assert_ne!(process_identity(42, Some(1)), process_identity(42, Some(2)));
        assert!(process_identity(42, None).is_none());
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn cpu_validation_keeps_zero_and_multicore_values() {
        assert_eq!(valid_cpu(0.0), Some(0.0));
        assert_eq!(valid_cpu(250.0), Some(250.0));
        for invalid in [-1.0, f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
            assert_eq!(valid_cpu(invalid), None);
        }
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn cpu_readiness_requires_two_samples_and_respects_the_minimum_interval() {
        assert!(should_refresh(None));
        assert!(!cpu_interval_is_ready(None));
        assert!(!should_refresh(Some(Duration::ZERO)));
        assert!(!cpu_interval_is_ready(Some(Duration::ZERO)));
        assert!(should_refresh(Some(MINIMUM_CPU_UPDATE_INTERVAL)));
        assert!(cpu_interval_is_ready(Some(MINIMUM_CPU_UPDATE_INTERVAL)));
        assert!(!cpu_interval_is_ready(Some(Duration::from_secs(13))));
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn process_names_are_lossy_and_empty_names_are_unavailable() {
        assert_eq!(
            display_name(b"worker-\xff").as_deref(),
            Some("worker-\u{fffd}")
        );
        assert_eq!(display_name(b""), None);
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn collects_native_processes_and_measures_payload() {
        let state = ProcessState::default();
        let started = Instant::now();
        let first = get_process_info(&state).expect("initial native process collection");
        let initial_elapsed = started.elapsed();
        assert_eq!(first.total_count, first.processes.len());
        assert!(
            first
                .processes
                .iter()
                .any(|process| process.pid == std::process::id())
        );
        assert!(
            first
                .processes
                .iter()
                .all(|process| process.cpu_usage.is_none())
        );

        std::thread::sleep(MINIMUM_CPU_UPDATE_INTERVAL);
        let started = Instant::now();
        let second = get_process_info(&state).expect("second native process collection");
        let collection_elapsed = started.elapsed();
        let bytes = serde_json::to_vec(&second).unwrap().len();
        assert!(second.processes.iter().any(|row| {
            row.pid == std::process::id() && row.cpu_usage.is_some() && row.memory_bytes.is_some()
        }));
        assert!(
            second
                .processes
                .iter()
                .filter_map(|row| row.cpu_usage)
                .all(|cpu| valid_cpu(cpu).is_some())
        );
        eprintln!(
            "Process snapshot: {} rows, {} JSON bytes, initial {:?}, refresh {:?}",
            second.total_count, bytes, initial_elapsed, collection_elapsed
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn sampler_can_serve_concurrent_callers() {
        let state = ProcessState::default();
        std::thread::scope(|scope| {
            let calls: Vec<_> = (0..4)
                .map(|_| scope.spawn(|| get_process_info(&state)))
                .collect();
            for call in calls {
                let snapshot = call.join().unwrap().unwrap();
                assert_eq!(snapshot.total_count, snapshot.processes.len());
            }
        });
    }
}
