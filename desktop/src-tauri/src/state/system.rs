use std::sync::Mutex;
use std::time::Instant;
use sysinfo::System;

pub struct SystemSampler {
    pub system: System,
    pub last_refresh: Instant,
    pub cpu_ready: bool,
}

pub struct SystemState {
    pub sampler: Mutex<SystemSampler>,
}
