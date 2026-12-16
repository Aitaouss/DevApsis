mod commands;
mod models;
mod services;
mod state;

pub use services::git::run_worker as run_git_worker;

use commands::project::{
    DiscoveryPreview, PendingProject, detect_project_technologies, discover_projects,
    inspect_project_git, inspect_project_runtime, list_projects, list_run_profiles,
    pick_project_directory, register_discovered_projects, register_project, remove_project,
    remove_run_profile, rename_project, save_run_profile,
};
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
        .plugin(tauri_plugin_dialog::init())
        .manage(PendingProject::default())
        .manage(DiscoveryPreview::default())
        .manage(SystemState::default())
        .manage(ProcessState::default())
        .manage(PortDiscovery::default())
        .invoke_handler(tauri::generate_handler![
            get_platform,
            get_system_info,
            get_cpu_info,
            get_memory_info,
            get_disk_info,
            get_process_info,
            get_port_info,
            pick_project_directory,
            list_projects,
            register_project,
            rename_project,
            remove_project,
            discover_projects,
            detect_project_technologies,
            inspect_project_git,
            inspect_project_runtime,
            register_discovered_projects,
            list_run_profiles,
            save_run_profile,
            remove_run_profile
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
