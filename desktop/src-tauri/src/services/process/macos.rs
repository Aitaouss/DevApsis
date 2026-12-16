//! Only the fixed-size records from <libproc.h> and <sys/proc_info.h> are requested.
use super::{cpu_interval_is_ready, display_name, process_identity, valid_cpu};
use crate::models::process::{ProcessInfo, ProcessStatus};
use std::collections::HashMap;
use std::ffi::c_void;
use std::mem::size_of;
use std::ptr;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const PROC_PIDTASKALLINFO: i32 = 2;
const PROC_PIDTBSDINFO: i32 = 3;
const MAX_PID_SLOTS: usize = 1_048_576;

// Darwin SDK ABI. Unused fields are included to preserve the layout.
#[repr(C)]
#[derive(Default)]
struct BsdInfo {
    flags: u32,
    status: u32,
    exit_status: u32,
    pid: u32,
    parent_pid: u32,
    user_group_ids_and_reserved: [u32; 7],
    command_name: [u8; 16],
    name: [u8; 32],
    descriptors_and_scheduling: [u32; 6],
    start_seconds: u64,
    start_microseconds: u64,
}

#[repr(C)]
#[derive(Default)]
struct TaskInfo {
    virtual_size: u64,
    resident_size: u64,
    total_user: u64,
    total_system: u64,
    thread_times: [u64; 2],
    counters: [i32; 10],
    running_threads: i32,
    priority: i32,
}

#[repr(C)]
#[derive(Default)]
struct TaskAllInfo {
    bsd: BsdInfo,
    task: TaskInfo,
}

#[repr(C)]
struct MachTimebase {
    numerator: u32,
    denominator: u32,
}

const _: () = assert!(size_of::<BsdInfo>() == 136 && size_of::<TaskAllInfo>() == 232);

unsafe extern "C" {
    fn proc_listallpids(buffer: *mut c_void, size: i32) -> i32;
    fn proc_pidinfo(pid: i32, flavor: i32, arg: u64, buffer: *mut c_void, size: i32) -> i32;
    fn mach_timebase_info(info: *mut MachTimebase) -> i32;
    fn __error() -> *mut i32;
}

#[derive(Default)]
pub(super) struct Sampler {
    previous_ticks: HashMap<(u32, u64), u64>,
    tick_ns: Option<f64>,
    pub(super) omitted_processes: usize,
}

impl Sampler {
    pub(super) fn refresh(
        &mut self,
        _: Instant,
        elapsed: Option<Duration>,
    ) -> Result<Vec<ProcessInfo>, String> {
        let pids = list_pids()?;
        let total = pids.len();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .ok()
            .and_then(|time| u64::try_from(time.as_micros()).ok());
        let mut new_ticks = HashMap::with_capacity(pids.len());
        let mut rows = Vec::with_capacity(pids.len());
        let interval_ns = elapsed
            .filter(|_| cpu_interval_is_ready(elapsed))
            .map(|interval| interval.as_secs_f64() * 1e9);
        let tick_ns = self.tick_ns.or_else(read_timebase);
        self.tick_ns = tick_ns;

        for pid in pids {
            let (bsd, task) = if let Some(record) = read_task_all(pid) {
                (record.bsd, Some(record.task))
            } else {
                // SAFETY: PROC_PIDTBSDINFO returns a fixed-size BsdInfo record.
                let Some(record) = (unsafe { read_info::<BsdInfo>(pid, PROC_PIDTBSDINFO) }) else {
                    continue;
                };
                (record, None)
            };
            if u32::try_from(pid).ok() != Some(bsd.pid) {
                continue;
            }

            let start_time = start_time(&bsd);
            let mut cpu_usage = None;
            if let Some(identity) = process_identity(bsd.pid, start_time)
                && let Some(ticks) = task.as_ref().and_then(task_ticks)
            {
                new_ticks.insert(identity, ticks);
                if let (Some(&previous), Some(interval), Some(scale)) =
                    (self.previous_ticks.get(&identity), interval_ns, tick_ns)
                {
                    cpu_usage = cpu_percentage(previous, ticks, interval, scale);
                }
            }

            rows.push(ProcessInfo {
                pid: bsd.pid,
                parent_pid: (bsd.parent_pid != 0).then_some(bsd.parent_pid),
                name: read_name(&bsd.name).or_else(|| read_name(&bsd.command_name)),
                cpu_usage,
                memory_bytes: task.as_ref().map(|task| task.resident_size),
                status: process_status(bsd.status, task.as_ref().map(|task| task.running_threads)),
                start_time,
                runtime_seconds: start_time
                    .and_then(|start| now?.checked_sub(start))
                    .map(|us| us / 1_000_000),
                executable_basename: None,
            });
        }

        self.previous_ticks = new_ticks;
        self.omitted_processes = total.saturating_sub(rows.len());
        Ok(rows)
    }
}

pub(in crate::services) fn list_pids() -> Result<Vec<i32>, String> {
    // SAFETY: errno is thread-local. A null buffer and zero length request
    // the expected PID count without writing into an application buffer.
    let (count, errno) = unsafe {
        *__error() = 0;
        let count = proc_listallpids(ptr::null_mut(), 0);
        (count, *__error())
    };
    let count = pid_count(count, errno, MAX_PID_SLOTS)?;
    if count == 0 {
        return Ok(Vec::new());
    }

    let mut capacity = (count + 128).min(MAX_PID_SLOTS);
    for _ in 0..3 {
        let size = i32::try_from(capacity * size_of::<i32>())
            .map_err(|_| "Process list is too large".to_string())?;
        let mut pids = vec![0_i32; capacity];
        // SAFETY: errno is thread-local, and the initialized PID buffer is
        // aligned for pid_t and writable for size bytes.
        let (count, errno) = unsafe {
            *__error() = 0;
            let count = proc_listallpids(pids.as_mut_ptr().cast(), size);
            (count, *__error())
        };
        let count = pid_count(count, errno, capacity)?;
        if count < capacity {
            pids.truncate(count);
            pids.retain(|pid| *pid > 0);
            return Ok(pids);
        }
        if capacity == MAX_PID_SLOTS {
            break;
        }
        capacity = (capacity * 2).min(MAX_PID_SLOTS);
    }
    Err("Process list changed too quickly to collect".to_string())
}

fn pid_count(returned: i32, errno: i32, capacity: usize) -> Result<usize, String> {
    let count =
        usize::try_from(returned).map_err(|_| "Could not list local processes".to_string())?;
    if count == 0 && errno != 0 {
        return Err("Could not list local processes".to_string());
    }
    if count > capacity {
        return Err("Invalid local process list size".to_string());
    }
    Ok(count)
}

pub(in crate::services) fn read_process_identity(pid: i32) -> Option<(u64, Option<String>)> {
    // SAFETY: PROC_PIDTBSDINFO returns a fixed-size BsdInfo record.
    let record = unsafe { read_info::<BsdInfo>(pid, PROC_PIDTBSDINFO) }?;
    if u32::try_from(pid).ok() != Some(record.pid) {
        return None;
    }
    Some((
        start_time(&record)?,
        read_name(&record.name).or_else(|| read_name(&record.command_name)),
    ))
}

pub(in crate::services) struct WorkingDirectory {
    pub path: std::path::PathBuf,
    pub device: u32,
    pub inode: u64,
}

pub(in crate::services) fn read_working_directory(pid: i32) -> Option<WorkingDirectory> {
    use std::os::unix::ffi::OsStrExt;

    let mut record = std::mem::MaybeUninit::<libc::proc_vnodepathinfo>::zeroed();
    let size = i32::try_from(size_of::<libc::proc_vnodepathinfo>()).ok()?;
    // SAFETY: this flavor accepts the fixed-size SDK record. Only an exact response
    // is used, and the struct contains integer fields and C character arrays.
    let count = unsafe {
        proc_pidinfo(
            pid,
            libc::PROC_PIDVNODEPATHINFO,
            0,
            record.as_mut_ptr().cast(),
            size,
        )
    };
    if count != size {
        return None;
    }
    // SAFETY: all storage was zeroed before the validated kernel write.
    let cwd = unsafe { record.assume_init() }.pvi_cdir;
    let mut bytes = Vec::new();
    for byte in cwd.vip_path.into_iter().flatten() {
        if byte == 0 {
            if bytes.is_empty() {
                return None;
            }
            return Some(WorkingDirectory {
                path: std::ffi::OsStr::from_bytes(&bytes).into(),
                device: cwd.vip_vi.vi_stat.vst_dev,
                inode: cwd.vip_vi.vi_stat.vst_ino,
            });
        }
        bytes.push(byte as u8);
    }
    None
}

fn read_task_all(pid: i32) -> Option<TaskAllInfo> {
    // SAFETY: PROC_PIDTASKALLINFO returns a fixed-size TaskAllInfo record.
    unsafe { read_info::<TaskAllInfo>(pid, PROC_PIDTASKALLINFO) }
}

fn task_ticks(task: &TaskInfo) -> Option<u64> {
    task.total_user.checked_add(task.total_system)
}

pub(in crate::services) struct CpuSample {
    identity: (u32, u64),
    ticks: u64,
    time: Instant,
}

pub(in crate::services) fn read_cpu_sample(pid: i32, expected_start: u64) -> Option<CpuSample> {
    let record = read_task_all(pid)?;
    let identity = process_identity(record.bsd.pid, start_time(&record.bsd))?;
    if identity != (u32::try_from(pid).ok()?, expected_start) {
        return None;
    }
    Some(CpuSample {
        identity,
        ticks: task_ticks(&record.task)?,
        time: Instant::now(),
    })
}

impl CpuSample {
    pub(in crate::services) fn usage_since(&self, baseline: &Self, tick_ns: f64) -> Option<f32> {
        let elapsed = self.time.checked_duration_since(baseline.time)?;
        if self.identity != baseline.identity || !cpu_interval_is_ready(Some(elapsed)) {
            return None;
        }
        cpu_percentage(
            baseline.ticks,
            self.ticks,
            elapsed.as_secs_f64() * 1e9,
            tick_ns,
        )
    }
}

/// Safety: T must be the integer-only Darwin ABI record for the requested flavor.
unsafe fn read_info<T: Default>(pid: i32, flavor: i32) -> Option<T> {
    let mut record = T::default();
    let size = i32::try_from(size_of::<T>()).ok()?;
    // SAFETY: the caller pairs flavor with its ABI record. The pointer is
    // aligned for that record and writable for size bytes.
    let count = unsafe { proc_pidinfo(pid, flavor, 0, ptr::from_mut(&mut record).cast(), size) };
    (count == size).then_some(record)
}

pub(in crate::services) fn read_timebase() -> Option<f64> {
    let mut info = MachTimebase {
        numerator: 0,
        denominator: 0,
    };
    // SAFETY: the pointer is valid for a writable Darwin timebase record.
    let status = unsafe { mach_timebase_info(&mut info) };
    (status == 0 && info.numerator > 0 && info.denominator > 0)
        .then(|| f64::from(info.numerator) / f64::from(info.denominator))
}

fn start_time(info: &BsdInfo) -> Option<u64> {
    if info.start_seconds == 0 || info.start_microseconds >= 1_000_000 {
        return None;
    }
    info.start_seconds
        .checked_mul(1_000_000)?
        .checked_add(info.start_microseconds)
}

fn read_name(bytes: &[u8]) -> Option<String> {
    let end = bytes
        .iter()
        .position(|&byte| byte == 0)
        .unwrap_or(bytes.len());
    display_name(&bytes[..end])
}

fn cpu_percentage(previous: u64, current: u64, interval_ns: f64, tick_ns: f64) -> Option<f32> {
    let ticks = current.checked_sub(previous)?;
    valid_cpu((ticks as f64 * tick_ns / interval_ns * 100.0) as f32)
}

fn process_status(status: u32, running_threads: Option<i32>) -> Option<ProcessStatus> {
    match status {
        1 => Some(ProcessStatus::Idle),
        // Darwin's BSD state can remain SRUN even when all task threads are waiting.
        2 => match running_threads {
            Some(count) if count > 0 => Some(ProcessStatus::Running),
            Some(0) => Some(ProcessStatus::Waiting),
            _ => None,
        },
        3 => Some(ProcessStatus::Sleeping),
        4 => Some(ProcessStatus::Stopped),
        5 => Some(ProcessStatus::Zombie),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paired_cpu_samples_keep_zero_and_reject_invalid_intervals_and_lifetimes() {
        let now = Instant::now();
        let interval = sysinfo::MINIMUM_CPU_UPDATE_INTERVAL;
        let sample = |identity, ticks, elapsed| CpuSample {
            identity,
            ticks,
            time: now + elapsed,
        };
        let baseline = sample((42, 1), 100, Duration::ZERO);
        assert_eq!(
            sample((42, 1), 100, interval).usage_since(&baseline, 1.0),
            Some(0.0)
        );
        assert!(
            sample((42, 1), 110, interval)
                .usage_since(&baseline, 1.0)
                .unwrap()
                > 0.0
        );
        assert_eq!(
            sample((42, 2), 110, interval).usage_since(&baseline, 1.0),
            None
        );
        assert_eq!(
            sample((42, 1), 99, interval).usage_since(&baseline, 1.0),
            None
        );
        assert_eq!(
            sample((42, 1), 110, Duration::ZERO).usage_since(&baseline, 1.0),
            None
        );
        assert_eq!(
            sample((42, 1), 110, Duration::from_secs(13)).usage_since(&baseline, 1.0),
            None
        );
    }

    #[test]
    fn distinguishes_empty_pid_lists_from_failed_or_oversized_responses() {
        assert_eq!(pid_count(0, 0, 4), Ok(0));
        assert_eq!(pid_count(4, 0, 4), Ok(4));
        assert!(pid_count(0, 1, 4).is_err());
        assert!(pid_count(-1, 0, 4).is_err());
        assert!(pid_count(5, 0, 4).is_err());
    }

    #[test]
    fn computes_a_multicore_percentage_and_rejects_regressing_counters() {
        assert_eq!(cpu_percentage(10, 410, 200.0, 1.0), Some(200.0));
        assert_eq!(cpu_percentage(10, 10, 200.0, 1.0), Some(0.0));
        assert_eq!(cpu_percentage(10, 9, 200.0, 1.0), None);
    }

    #[test]
    fn run_status_uses_running_threads_and_unknown_status_is_unavailable() {
        assert_eq!(process_status(2, Some(1)), Some(ProcessStatus::Running));
        assert_eq!(process_status(2, Some(0)), Some(ProcessStatus::Waiting));
        assert_eq!(process_status(2, None), None);
        assert_eq!(process_status(5, None), Some(ProcessStatus::Zombie));
        assert_eq!(process_status(0, None), None);
        assert_eq!(process_status(u32::MAX, None), None);
    }
}
