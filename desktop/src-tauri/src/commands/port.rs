use crate::models::port::PortSnapshot;
use crate::services::port::PortDiscovery;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub async fn get_port_info(app: AppHandle) -> Result<PortSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<PortDiscovery>().discover())
        .await
        .map_err(|_| "Port discovery task did not complete".to_string())?
}
