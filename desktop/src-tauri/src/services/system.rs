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
    state.with_sampler(|sampler| {
        if sampler.last_cpu_refresh.elapsed() >= MINIMUM_CPU_UPDATE_INTERVAL {
            sampler.system.refresh_cpu_usage();
            sampler.last_cpu_refresh = Instant::now();
            let usage = sampler.system.global_cpu_usage();
            sampler.cpu_usage = (0.0..=100.0).contains(&usage).then_some(usage);
            sampler.cpu_sampled_at = super::sampled_at_ms();
        }

        let cpus = sampler.system.cpus();
        CpuInfo {
            sampled_at: sampler.cpu_sampled_at,
            usage: sampler.cpu_usage,
            logical_cores: cpus.len(),
            brand: cpus
                .first()
                .map(|cpu| cpu.brand().to_string())
                .filter(|brand| !brand.is_empty()),
        }
    })
}

pub fn get_memory_info(state: &SystemState) -> Result<MemoryInfo, String> {
    state.with_sampler(|sampler| {
        sampler.system.refresh_memory();
        let sampled_at = super::sampled_at_ms();
        let total = sampler.system.total_memory();
        let used = sampler.system.used_memory();
        MemoryInfo {
            sampled_at,
            total,
            used,
            available: sampler.system.available_memory(),
            free: sampler.system.free_memory(),
            usage: (total > 0 && used <= total).then(|| used as f64 / total as f64 * 100.0),
            swap_total: sampler.system.total_swap(),
            swap_used: sampler.system.used_swap(),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    fn create_test_state() -> SystemState {
        let state = SystemState::default();
        state
            .with_sampler(|_| ())
            .expect("initialize test system monitor");
        state
    }

    #[test]
    fn initialization_failure_reaches_cpu_and_memory_commands() {
        let state = SystemState::failing_for_test();
        let expected = "test system initialization failed";
        assert_eq!(get_cpu_info(&state).unwrap_err(), expected);
        assert_eq!(get_memory_info(&state).unwrap_err(), expected);
        assert!(!get_system_info().os.is_empty());
    }

    #[test]
    fn cpu_warmup_and_cached_sample_timestamp() {
        let state = SystemState::default();
        let first = get_cpu_info(&state).unwrap();
        assert_eq!(first.usage, None);
        assert_eq!(first.sampled_at, None);

        // Move only the monotonic readiness boundary for the service. The existing
        // CPU range test still waits for the underlying sysinfo interval.
        state
            .with_sampler(|sampler| {
                sampler.last_cpu_refresh = Instant::now() - MINIMUM_CPU_UPDATE_INTERVAL;
            })
            .unwrap();
        let sampled = get_cpu_info(&state).unwrap();
        assert!(sampled.sampled_at.is_some());

        // Seed a distinct timestamp so this catches a fresh wall-clock stamp even
        // when both calls would otherwise happen in the same millisecond.
        state
            .with_sampler(|sampler| {
                sampler.last_cpu_refresh = Instant::now();
                sampler.cpu_sampled_at = Some(42);
            })
            .unwrap();
        let cached = get_cpu_info(&state).unwrap();
        assert_eq!(cached.sampled_at, Some(42));
        assert_eq!(cached.usage, sampled.usage);
    }

    #[test]
    fn memory_snapshot_has_a_native_timestamp() {
        let state = create_test_state();
        let sample = get_memory_info(&state).unwrap();
        let json = serde_json::to_value(&sample).unwrap();
        assert!(sample.sampled_at.is_some());
        assert_eq!(
            json["sampledAt"],
            serde_json::to_value(sample.sampled_at).unwrap()
        );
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
        assert!(json.get("sampledAt").is_some());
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
