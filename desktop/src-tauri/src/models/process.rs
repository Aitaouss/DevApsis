use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ProcessStatus {
    Running,
    Sleeping,
    Idle,
    Stopped,
    Zombie,
    Waiting,
    #[cfg(target_os = "linux")]
    Other,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessInfo {
    pub pid: u32,
    pub parent_pid: Option<u32>,
    pub name: Option<String>,
    pub cpu_usage: Option<f32>,
    pub memory_bytes: Option<u64>,
    pub status: Option<ProcessStatus>,
    /// UNIX epoch microseconds, used with the PID to distinguish process lifetimes.
    pub start_time: Option<u64>,
    pub runtime_seconds: Option<u64>,
    pub executable_basename: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessSnapshot {
    pub processes: Vec<ProcessInfo>,
    pub total_count: usize,
    pub running_count: Option<usize>,
    pub sampled_at: Option<u64>,
    #[cfg(target_os = "macos")]
    #[serde(skip)]
    pub(crate) omitted_processes: usize,
}
