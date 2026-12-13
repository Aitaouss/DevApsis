use crate::models::system::CpuInfo;
use crate::models::system::DiskSnapshot;
use crate::models::system::MemoryInfo;
use crate::models::system::SystemInfo;
use crate::services::{disk, system};
use crate::state::system::SystemState;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub fn get_platform() -> String {
    std::env::consts::OS.to_string()
}

#[tauri::command]
pub fn get_system_info() -> SystemInfo {
    system::get_system_info()
}

#[tauri::command]
pub async fn get_cpu_info(app: AppHandle) -> Result<CpuInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        system::get_cpu_info(app.state::<SystemState>().inner())
    })
    .await
    .map_err(|_| "CPU monitoring task did not complete".to_string())?
}

#[tauri::command]
pub async fn get_memory_info(app: AppHandle) -> Result<MemoryInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        system::get_memory_info(app.state::<SystemState>().inner())
    })
    .await
    .map_err(|_| "Memory monitoring task did not complete".to_string())?
}

#[tauri::command]
pub async fn get_disk_info() -> Result<DiskSnapshot, String> {
    tauri::async_runtime::spawn_blocking(disk::get_disk_snapshot)
        .await
        .map_err(|_| "Disk monitoring task did not complete".to_string())?
}
