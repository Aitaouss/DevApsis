pub mod discovery;
pub mod disk;
pub mod git;
pub mod port;
pub mod process;
pub mod project;
pub mod project_runtime;
pub mod system;
pub mod technology;

use std::time::{SystemTime, UNIX_EPOCH};

fn sampled_at_ms() -> Option<u64> {
    epoch_millis(SystemTime::now())
}

fn epoch_millis(time: SystemTime) -> Option<u64> {
    // Keep the wire value representable by a JavaScript Date.
    let millis = time.duration_since(UNIX_EPOCH).ok()?.as_millis();
    (millis > 0 && millis <= 8_640_000_000_000_000).then_some(millis as u64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn invalid_wall_clock_times_are_unavailable() {
        assert_eq!(epoch_millis(UNIX_EPOCH - Duration::from_secs(1)), None);
        assert_eq!(epoch_millis(UNIX_EPOCH), None);
        assert_eq!(
            epoch_millis(UNIX_EPOCH + Duration::from_millis(123)),
            Some(123)
        );
        assert_eq!(
            epoch_millis(UNIX_EPOCH + Duration::from_millis(8_640_000_000_000_001)),
            None
        );
    }
}
