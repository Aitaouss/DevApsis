use crate::models::system::SystemInfo;
use std::env::consts;
use sysinfo::System;

use crate::models::system::CpuInfo;
use crate::models::system::MemoryInfo;
use crate::state::system::SystemState;
use std::time::Instant;
use sysinfo::MINIMUM_CPU_UPDATE_INTERVAL;

pub fn get_system_info() -> SystemInfo {
    SystemInfo {
        os: consts::OS.to_string(),
        architecture: consts::ARCH.to_string(),
        family: consts::FAMILY.to_string(),
        os_version: System::os_version().ok(),
        kernel_version: System::kernel_version().ok(),
        hostname: System::host_name().ok(),
        physical_cores: System::physical_core_count().ok(),
    }
}

pub fn get_cpu_info(state: &SystemState) -> Result<CpuInfo, String> {
    let mut sampler = state
        .sampler
        .lock()
        .map_err(|_| "Failed to lock system sampler".to_string())?;

    if sampler.last_refresh.elapsed() >= MINIMUM_CPU_UPDATE_INTERVAL {
        sampler.system.refresh_cpu_usage();
        sampler.last_refresh = Instant::now();
        sampler.cpu_ready = true;
    }

    let usage = if sampler.cpu_ready {
        Some(sampler.system.global_cpu_usage())
    } else {
        None
    };

    let cpus = sampler.system.cpus();

    let brand = cpus
        .first()
        .map(|cpu| cpu.brand().to_string())
        .filter(|brand| !brand.is_empty());

    Ok(CpuInfo {
        usage,
        logical_cores: cpus.len(),
        brand,
    })
}

pub fn get_memory_info(state: &SystemState) -> Result<MemoryInfo, String> {
    let mut sampler = state
        .sampler
        .lock()
        .map_err(|_| "Failed to lock system sampler".to_string())?;

    sampler.system.refresh_memory();

    let total = sampler.system.total_memory();
    let used = sampler.system.used_memory();

    let usage = if total > 0 {
        Some((used as f64 / total as f64) * 100.0)
    } else {
        None
    };

    Ok(MemoryInfo {
        total,
        used,
        available: sampler.system.available_memory(),
        free: sampler.system.free_memory(),
        usage,
        swap_total: sampler.system.total_swap(),
        swap_used: sampler.system.used_swap(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::system::SystemSampler;
    use std::sync::Mutex;
    use std::thread;

    fn create_test_state() -> SystemState {
        let mut system = System::new().expect("Failed to initialize test system");

        system.refresh_cpu_all();

        SystemState {
            sampler: Mutex::new(SystemSampler {
                system,
                last_refresh: Instant::now(),
                cpu_ready: false,
            }),
        }
    }

    #[test]
    fn test_memory_total_is_positive() {
        let state = create_test_state();
        let info = get_memory_info(&state).unwrap();

        assert!(info.total > 0);
    }

    #[test]
    fn test_memory_bounds() {
        let state = create_test_state();
        let info = get_memory_info(&state).unwrap();

        assert!(info.used <= info.total);
        assert!(info.available <= info.total);
        assert!(info.free <= info.total);
    }

    #[test]
    fn test_memory_usage_percentage() {
        let state = create_test_state();
        let info = get_memory_info(&state).unwrap();

        let usage = info.usage.unwrap();

        assert!(usage.is_finite());
        assert!((0.0..=100.0).contains(&usage));

        let expected = (info.used as f64 / info.total as f64) * 100.0;

        assert!((usage - expected).abs() < 0.001);
    }

    #[test]
    fn test_swap_memory_bounds() {
        let state = create_test_state();
        let info = get_memory_info(&state).unwrap();

        assert!(info.swap_used <= info.swap_total);
    }
    #[test]
    fn test_memory_info_serialization() {
        let state = create_test_state();
        let info = get_memory_info(&state).unwrap();

        let json = serde_json::to_value(info).unwrap();

        for field in [
            "total",
            "used",
            "available",
            "free",
            "usage",
            "swapTotal",
            "swapUsed",
        ] {
            assert!(json.get(field).is_some());
        }
    }

    #[test]
    fn test_cpu_logical_cores() {
        let state = create_test_state();
        let info = get_cpu_info(&state).unwrap();

        assert!(info.logical_cores > 0);
    }

    #[test]
    fn test_cpu_usage_range() {
        let state = create_test_state();

        thread::sleep(MINIMUM_CPU_UPDATE_INTERVAL);

        let info = get_cpu_info(&state).unwrap();

        let usage = info.usage.expect("CPU measurement should be available");

        assert!(usage.is_finite());
        assert!((0.0..=100.0).contains(&usage));
    }

    #[test]
    fn test_cpu_info_serialization() {
        let state = create_test_state();
        let info = get_cpu_info(&state).unwrap();

        let json = serde_json::to_value(info).unwrap();

        assert!(json.get("usage").is_some());
        assert!(json.get("logicalCores").is_some());
        assert!(json.get("brand").is_some());
    }

    #[test]
    fn test_concurrent_cpu_requests() {
        let state = create_test_state();

        thread::scope(|scope| {
            let handles: Vec<_> = (0..4)
                .map(|_| {
                    scope.spawn(|| {
                        let info = get_cpu_info(&state).unwrap();
                        assert!(info.logical_cores > 0);
                    })
                })
                .collect();

            for handle in handles {
                handle.join().unwrap();
            }
        });
    }

    #[test]
    fn test_system_info_matches_platform() {
        let info = get_system_info();

        assert_eq!(info.os, std::env::consts::OS);
        assert_eq!(info.architecture, std::env::consts::ARCH);
        assert_eq!(info.family, std::env::consts::FAMILY);
    }

    #[test]
    fn test_system_info_fields_are_not_empty() {
        let info = get_system_info();

        assert!(!info.os.is_empty());
        assert!(!info.architecture.is_empty());
        assert!(!info.family.is_empty());
    }

    #[test]
    fn test_system_info_serialization() {
        let info = get_system_info();
        let json = serde_json::to_value(info).unwrap();

        assert_eq!(json["os"], std::env::consts::OS);
        assert_eq!(json["architecture"], std::env::consts::ARCH);
        assert_eq!(json["family"], std::env::consts::FAMILY);
    }
}
