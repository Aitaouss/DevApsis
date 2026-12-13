use crate::services::process::ProcessSampler;
use std::sync::Mutex;

#[derive(Default)]
pub struct ProcessState {
    pub sampler: Mutex<ProcessSampler>,
}
