use crate::models::process::ProcessSnapshot;
use crate::services::process;
use crate::state::process::ProcessState;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub async fn get_process_info(app: AppHandle) -> Result<ProcessSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        process::get_process_info(app.state::<ProcessState>().inner())
    })
    .await
    .map_err(|_| "Process discovery task did not complete".to_string())?
}
