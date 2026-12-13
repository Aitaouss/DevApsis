use std::sync::Mutex;
use std::time::{Duration, Instant};
use sysinfo::System;

const INITIALIZATION_RETRY_INTERVAL: Duration = Duration::from_secs(5);

pub(crate) struct SystemSampler {
    pub system: System,
    pub last_cpu_refresh: Instant,
    pub cpu_usage: Option<f32>,
    pub cpu_sampled_at: Option<u64>,
}

impl SystemSampler {
    fn initialize() -> Result<Self, String> {
        let mut system = System::new()
            .map_err(|error| format!("Failed to initialize system monitoring: {error}"))?;
        system.refresh_cpu_all();

        Ok(Self {
            system,
            last_cpu_refresh: Instant::now(),
            cpu_usage: None,
            cpu_sampled_at: None,
        })
    }
}

#[derive(Default)]
enum Initialization<T> {
    #[default]
    Pending,
    Ready(T),
    Failed {
        retry_at: Instant,
        error: String,
    },
}

impl<T> Initialization<T> {
    fn get_or_init(
        &mut self,
        clock: impl Fn() -> Instant,
        initialize: impl FnOnce() -> Result<T, String>,
    ) -> Result<&mut T, String> {
        match self {
            Self::Ready(_) => {}
            Self::Failed { retry_at, error } if clock() < *retry_at => return Err(error.clone()),
            _ => {
                *self = match initialize() {
                    Ok(value) => Self::Ready(value),
                    Err(error) => Self::Failed {
                        retry_at: clock() + INITIALIZATION_RETRY_INTERVAL,
                        error,
                    },
                };
            }
        }

        match self {
            Self::Ready(value) => Ok(value),
            Self::Failed { error, .. } => Err(error.clone()),
            Self::Pending => unreachable!("initialization completed"),
        }
    }
}

pub struct SystemState {
    sampler: Mutex<Initialization<SystemSampler>>,
    initialize: fn() -> Result<SystemSampler, String>,
}

impl Default for SystemState {
    fn default() -> Self {
        Self {
            sampler: Mutex::default(),
            initialize: SystemSampler::initialize,
        }
    }
}

impl SystemState {
    pub(crate) fn with_sampler<T>(
        &self,
        collect: impl FnOnce(&mut SystemSampler) -> T,
    ) -> Result<T, String> {
        let mut sampler = self
            .sampler
            .lock()
            .map_err(|_| "Failed to lock system sampler".to_string())?;
        sampler
            .get_or_init(Instant::now, self.initialize)
            .map(collect)
    }

    #[cfg(test)]
    pub(crate) fn failing_for_test() -> Self {
        Self {
            initialize: || Err("test system initialization failed".to_string()),
            ..Self::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initialization_exposes_errors_and_recovers_after_the_cooldown() {
        let mut sampler = Initialization::default();
        let now = Instant::now();
        assert_eq!(
            sampler.get_or_init(|| now, || Err("unavailable".to_string())),
            Err("unavailable".to_string())
        );
        assert_eq!(
            sampler.get_or_init(
                || now + Duration::from_secs(1),
                || panic!("retry during cooldown")
            ),
            Err("unavailable".to_string())
        );
        assert_eq!(
            sampler.get_or_init(|| now + INITIALIZATION_RETRY_INTERVAL, || Ok(42)),
            Ok(&mut 42)
        );
        assert_eq!(
            sampler.get_or_init(
                || now + Duration::from_secs(6),
                || panic!("already initialized")
            ),
            Ok(&mut 42)
        );
    }
}
