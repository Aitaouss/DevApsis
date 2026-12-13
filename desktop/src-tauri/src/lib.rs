mod commands;
mod models;
mod services;
mod state;

use commands::system::{
    get_cpu_info, get_disk_info, get_memory_info, get_platform, get_system_info,
};
use commands::{port::get_port_info, process::get_process_info};
use services::port::PortDiscovery;
use state::process::ProcessState;
use state::system::SystemState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(SystemState::default())
        .manage(ProcessState::default())
        .manage(PortDiscovery::default())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_platform,
            get_system_info,
            get_cpu_info,
            get_memory_info,
            get_disk_info,
            get_process_info,
            get_port_info
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
