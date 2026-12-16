use crate::services::{
    discovery::{self, Scan},
    project::{self, ProjectEntry, RegistrationResult, Selection},
    technology::{self, Detection},
};
use std::{
    collections::HashMap,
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
        let Some(path) = pick_directory(window, "Select a project directory")? else {
            return Ok(None);
        };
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

fn pick_directory(window: &WebviewWindow, title: &str) -> Result<Option<PathBuf>, String> {
    window
        .dialog()
        .file()
        .set_parent(window)
        .set_title(title)
        .blocking_pick_folder()
        .map(|selected| {
            selected
                .into_path()
                .map_err(|_| "Select a local directory.".into())
        })
        .transpose()
}

#[derive(Default)]
pub struct DiscoveryPreview(Mutex<HashMap<PathBuf, String>>);

#[tauri::command]
pub async fn discover_projects(
    window: WebviewWindow,
    include_nested: Option<bool>,
) -> Result<Option<Scan>, String> {
    run(window, move |window, file| {
        let state = window.state::<DiscoveryPreview>();
        let mut preview = state
            .0
            .try_lock()
            .map_err(|_| "Project discovery is busy or unavailable.")?;
        preview.clear();
        let picker = window.state::<PendingProject>();
        let picker_guard = picker
            .0
            .try_lock()
            .map_err(|_| "The project picker is busy or unavailable.")?;
        let selected = pick_directory(window, "Select a directory to discover projects")?;
        drop(picker_guard);
        let Some(root) = selected else {
            return Ok(None);
        };
        let result = discovery::scan(
            &root,
            &project::registered_paths(file)?,
            include_nested.unwrap_or_default(),
        )?;
        preview.extend(
            result
                .candidates
                .iter()
                .map(|candidate| (candidate.path.clone(), candidate.name.clone())),
        );
        Ok(Some(result))
    })
    .await
}

#[tauri::command]
pub async fn register_discovered_projects(
    window: WebviewWindow,
    paths: Vec<PathBuf>,
) -> Result<Vec<RegistrationResult>, String> {
    if paths.is_empty() || paths.len() > discovery::RESULT_LIMIT {
        return Err("Select projects from the discovery preview.".into());
    }
    run(window, move |window, file| {
        let state = window.state::<DiscoveryPreview>();
        let mut preview = state
            .0
            .try_lock()
            .map_err(|_| "Project discovery is busy or unavailable.")?;
        let results = project::register_discovered(file, paths, &preview)?;
        for result in &results {
            if result.error.is_none() {
                preview.remove(&result.path);
            }
        }
        Ok(results)
    })
    .await
}

#[tauri::command]
pub async fn detect_project_technologies(
    window: WebviewWindow,
    id: String,
) -> Result<Detection, String> {
    run(window, move |_, file| {
        let path = project::registered_path(file, &id)?;
        Ok(technology::detect(&path))
    })
    .await
}

#[tauri::command]
pub async fn inspect_project_git(
    window: WebviewWindow,
    id: String,
) -> Result<crate::services::git::Inspection, String> {
    run(window, move |_, file| {
        let path = project::registered_path(file, &id)?;
        Ok(crate::services::git::inspect(&path))
    })
    .await
}

#[tauri::command]
pub async fn inspect_project_runtime(
    window: WebviewWindow,
    id: String,
) -> Result<crate::services::project_runtime::RuntimeSnapshot, String> {
    run(window, move |window, file| {
        use crate::{
            services::{port::PortDiscovery, project_runtime},
            state::process::ProcessState,
        };
        project_runtime::inspect(
            file,
            &id,
            window.state::<ProcessState>().inner(),
            window.state::<PortDiscovery>().inner(),
        )
    })
    .await
}

#[tauri::command]
pub async fn list_run_profiles(
    window: WebviewWindow,
    project_id: String,
) -> Result<Vec<project::profiles::ProfileEntry>, String> {
    run(window, move |_, file| {
        project::profiles::list(file, &project_id)
    })
    .await
}

#[tauri::command]
pub async fn save_run_profile(
    window: WebviewWindow,
    project_id: String,
    id: Option<String>,
    config: project::profiles::ProfileConfig,
) -> Result<(), String> {
    run(window, move |_, file| {
        project::profiles::save(file, &project_id, id.as_deref(), config)
    })
    .await
}

#[tauri::command]
pub async fn remove_run_profile(
    window: WebviewWindow,
    project_id: String,
    id: String,
) -> Result<(), String> {
    run(window, move |_, file| {
        project::profiles::remove(file, &project_id, &id)
    })
    .await
}
