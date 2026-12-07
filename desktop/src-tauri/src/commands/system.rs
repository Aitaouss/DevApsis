use crate::models::system::CpuInfo;
use crate::models::system::MemoryInfo;
use crate::models::system::SystemInfo;
use crate::services::system;
use crate::state::system::SystemState;
use tauri::State;

#[tauri::command]
pub fn get_platform() -> String {
    std::env::consts::OS.to_string()
}

#[tauri::command]
pub fn get_system_info() -> SystemInfo {
    system::get_system_info()
}

#[tauri::command]
pub async fn get_cpu_info(state: State<'_, SystemState>) -> Result<CpuInfo, String> {
    system::get_cpu_info(state.inner())
}

#[tauri::command]
pub async fn get_memory_info(state: State<'_, SystemState>) -> Result<MemoryInfo, String> {
    system::get_memory_info(state.inner())
}
