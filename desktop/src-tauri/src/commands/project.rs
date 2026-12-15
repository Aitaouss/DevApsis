use crate::services::project::{self, ProjectEntry, Selection};
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub struct PendingProject(Mutex<Option<PathBuf>>);

async fn run<T: Send + 'static>(
    window: WebviewWindow,
    operation: impl FnOnce(&WebviewWindow, &Path) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let directory = window
            .path()
            .app_data_dir()
            .map_err(|_| "The application data directory is unavailable.")?;
        operation(&window, &directory.join("projects.json"))
    })
    .await
    .map_err(|_| "The project registry task did not complete.".to_string())?
}

#[tauri::command]
pub async fn pick_project_directory(window: WebviewWindow) -> Result<Option<Selection>, String> {
    run(window, |window, _| {
        let state = window.state::<PendingProject>();
        let mut pending = state
            .0
            .try_lock()
            .map_err(|_| "The project picker is busy or unavailable.")?;
        *pending = None;
        let selected = window
            .dialog()
            .file()
            .set_parent(window)
            .set_title("Select a project directory")
            .blocking_pick_folder();
        let Some(selected) = selected else {
            return Ok(None);
        };
        let path = selected
            .into_path()
            .map_err(|_| "Select a local directory.")?;
        let selection = project::validate_selection(&path)?;
        *pending = Some(selection.path.clone());
        Ok(Some(selection))
    })
    .await
}

#[tauri::command]
pub async fn list_projects(window: WebviewWindow) -> Result<Vec<ProjectEntry>, String> {
    run(window, |_, file| project::list(file)).await
}

#[tauri::command]
pub async fn register_project(
    window: WebviewWindow,
    path: String,
    name: String,
) -> Result<(), String> {
    run(window, move |window, file| {
        let state = window.state::<PendingProject>();
        let mut pending = state
            .0
            .try_lock()
            .map_err(|_| "The project picker is busy or unavailable.")?;
        let path = Path::new(&path);
        if pending.as_deref() != Some(path) {
            return Err("Select the directory again before registering it.".into());
        }
        project::register(file, path, &name)?;
        *pending = None;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn rename_project(window: WebviewWindow, id: String, name: String) -> Result<(), String> {
    run(window, move |_, file| project::rename(file, &id, &name)).await
}

#[tauri::command]
pub async fn remove_project(window: WebviewWindow, id: String) -> Result<(), String> {
    run(window, move |_, file| project::remove(file, &id)).await
}
