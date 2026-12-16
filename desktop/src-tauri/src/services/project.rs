#[path = "project_profiles.rs"]
pub mod profiles;

use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    id: String,
    name: String,
    path: PathBuf,
    registered_at: u64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Availability {
    Available,
    Missing,
    Inaccessible,
}

#[derive(Serialize)]
pub struct ProjectEntry {
    #[serde(flatten)]
    project: Project,
    availability: Availability,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Selection {
    pub path: PathBuf,
    default_name: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Registry {
    version: u32,
    next_id: u64,
    projects: Vec<Project>,
    #[serde(default)]
    run_profiles: BTreeMap<String, profiles::ProfileSet>,
}

fn availability(path: &Path) -> Availability {
    // Opening the directory verifies access without iterating its entries.
    match fs::read_dir(path) {
        Ok(_) => Availability::Available,
        Err(error) if error.kind() == io::ErrorKind::NotFound => Availability::Missing,
        Err(_) => Availability::Inaccessible,
    }
}

pub fn validate_selection(path: &Path) -> Result<Selection, String> {
    if !path.is_absolute() {
        return Err("Select an absolute directory path.".into());
    }
    let path = fs::canonicalize(path).map_err(|error| match error.kind() {
        io::ErrorKind::NotFound => "The selected directory could not be found.",
        io::ErrorKind::PermissionDenied => {
            "Permission to access the selected directory was denied."
        }
        _ => "The selected directory could not be resolved.",
    })?;
    if path.to_str().is_none() {
        return Err("The directory path cannot be represented as Unicode.".into());
    }
    match availability(&path) {
        Availability::Available => {}
        Availability::Missing => return Err("The selected directory could not be found.".into()),
        Availability::Inaccessible => {
            return Err("The selected path is not an accessible directory.".into());
        }
    }
    Ok(Selection {
        default_name: default_name(&path),
        path,
    })
}

pub(super) fn default_name(path: &Path) -> String {
    let name: String = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("Project")
        .trim()
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(120)
        .collect();
    if name.trim().is_empty() {
        "Project".into()
    } else {
        name.trim().into()
    }
}

fn validated_name(name: &str) -> Result<&str, String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 120 || name.chars().any(char::is_control) {
        return Err("Enter a name of 1–120 characters without control characters.".into());
    }
    Ok(name)
}

impl Registry {
    fn load(file: &Path) -> Result<Self, String> {
        let bytes = match fs::read(file) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return Ok(Self {
                    version: 2,
                    next_id: 1,
                    projects: Vec::new(),
                    run_profiles: BTreeMap::new(),
                });
            }
            Err(_) => return Err("The project registry could not be read.".into()),
        };
        let invalid = "The project registry is invalid or uses an unsupported version. Existing data was preserved.";
        let mut registry: Self = serde_json::from_slice(&bytes).map_err(|_| invalid)?;
        let mut ids = HashSet::new();
        let mut paths = HashSet::new();
        if !matches!(registry.version, 1 | 2)
            || (registry.version == 1 && !registry.run_profiles.is_empty())
            || registry.next_id == 0
            || registry.projects.iter().any(|project| {
                !matches!(project.id.parse::<u64>(), Ok(id) if id > 0 && id < registry.next_id)
                    || !ids.insert(&project.id)
                    || !project.path.is_absolute()
                    || !paths.insert(&project.path)
                    || validated_name(&project.name).is_err()
                    || project.registered_at == 0
            })
        {
            return Err(invalid.into());
        }
        if registry
            .run_profiles
            .iter()
            .any(|(id, profiles)| !ids.contains(id) || !profiles.is_valid())
        {
            return Err(invalid.into());
        }
        registry.version = 2;
        Ok(registry)
    }

    fn save(&self, file: &Path) -> Result<(), String> {
        static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);
        let failed = "The project registry could not be saved.";
        let parent = file.parent().ok_or(failed)?;
        fs::create_dir_all(parent).map_err(|_| failed)?;
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let (pending, mut output) = loop {
            let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
            let pending = parent.join(format!(".projects-{}-{sequence}.tmp", std::process::id()));
            match options.open(&pending) {
                Ok(output) => break (pending, output),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(_) => return Err(failed.into()),
            }
        };
        let result = (|| -> io::Result<()> {
            serde_json::to_writer_pretty(&mut output, self)?;
            output.write_all(b"\n")?;
            output.sync_all()?;
            drop(output);
            fs::rename(&pending, file)
        })();
        if result.is_err() {
            let _ = fs::remove_file(&pending);
        }
        result.map_err(|_| failed.into())
    }
}

pub fn list(file: &Path) -> Result<Vec<ProjectEntry>, String> {
    Ok(Registry::load(file)?
        .projects
        .into_iter()
        .map(|project| ProjectEntry {
            availability: availability(&project.path),
            project,
        })
        .collect())
}

// Serialize read/modify/write transactions even across separate app instances.
fn lock_registry(file: &Path) -> Result<File, String> {
    let failed = "The project registry is unavailable for editing.";
    let parent = file.parent().ok_or(failed)?;
    fs::create_dir_all(parent).map_err(|_| failed)?;
    let lock = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(parent.join("projects.lock"))
        .map_err(|_| failed)?;
    lock.lock().map_err(|_| failed)?;
    Ok(lock)
}

pub fn register(file: &Path, path: &Path, name: &str) -> Result<(), String> {
    let name = validated_name(name)?;
    let _lock = lock_registry(file)?;
    let mut registry = Registry::load(file)?;
    let selected = validate_selection(path)?;
    if selected.path != path {
        return Err("The selected directory changed. Select it again.".into());
    }
    if registry
        .projects
        .iter()
        .any(|project| project.path == selected.path)
    {
        return Err("This directory is already registered.".into());
    }
    registry.append(selected.path, name)?;
    registry.save(file)
}

impl Registry {
    fn append(&mut self, path: PathBuf, name: &str) -> Result<(), String> {
        let registered_at =
            super::sampled_at_ms().ok_or("The registration time is unavailable.")?;
        let id = self.next_id.to_string();
        self.next_id = self
            .next_id
            .checked_add(1)
            .ok_or("The project ID limit was reached.")?;
        self.projects.push(Project {
            id,
            name: name.into(),
            path,
            registered_at,
        });
        Ok(())
    }
}

pub fn registered_path(file: &Path, id: &str) -> Result<PathBuf, String> {
    Registry::load(file)?
        .projects
        .into_iter()
        .find(|project| project.id == id)
        .map(|project| project.path)
        .ok_or_else(|| "This project is no longer registered.".into())
}

#[cfg(target_os = "macos")]
pub fn registered_roots(file: &Path, id: &str) -> Result<(PathBuf, HashSet<PathBuf>), String> {
    let registry = Registry::load(file)?;
    let target = registry
        .projects
        .iter()
        .find(|project| project.id == id)
        .ok_or("This project is no longer registered.")?
        .path
        .clone();
    Ok((
        target,
        registry
            .projects
            .into_iter()
            .map(|project| project.path)
            .collect(),
    ))
}

pub fn registered_paths(file: &Path) -> Result<HashSet<PathBuf>, String> {
    Ok(Registry::load(file)?
        .projects
        .into_iter()
        .map(|project| project.path)
        .collect())
}

#[derive(Serialize)]
pub struct RegistrationResult {
    pub path: PathBuf,
    pub error: Option<String>,
}

pub fn register_discovered(
    file: &Path,
    paths: Vec<PathBuf>,
    preview: &std::collections::HashMap<PathBuf, String>,
) -> Result<Vec<RegistrationResult>, String> {
    let _lock = lock_registry(file)?;
    let mut registry = Registry::load(file)?;
    let mut registered: HashSet<_> = registry
        .projects
        .iter()
        .map(|project| project.path.clone())
        .collect();
    let mut results = Vec::with_capacity(paths.len());
    for path in paths {
        let result = (|| {
            let name = preview
                .get(&path)
                .ok_or("The directory is outside the discovery preview.")?;
            if registered.contains(&path) {
                return Err("This directory is already registered.".into());
            }
            super::discovery::validate_candidate(&path)?;
            registry.append(path.clone(), validated_name(name)?)?;
            registered.insert(path.clone());
            Ok(())
        })();
        results.push(RegistrationResult {
            path,
            error: result.err(),
        });
    }
    if results.iter().any(|result| result.error.is_none()) {
        registry.save(file)?;
    }
    Ok(results)
}

pub fn rename(file: &Path, id: &str, name: &str) -> Result<(), String> {
    let name = validated_name(name)?;
    let _lock = lock_registry(file)?;
    let mut registry = Registry::load(file)?;
    let project = registry
        .projects
        .iter_mut()
        .find(|project| project.id == id)
        .ok_or("The project registration could not be found.")?;
    project.name = name.into();
    registry.save(file)
}

pub fn remove(file: &Path, id: &str) -> Result<(), String> {
    let _lock = lock_registry(file)?;
    let mut registry = Registry::load(file)?;
    let index = registry
        .projects
        .iter()
        .position(|project| project.id == id)
        .ok_or("The project registration could not be found.")?;
    registry.projects.remove(index);
    registry.run_profiles.remove(id);
    registry.save(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture {
        root: PathBuf,
        registry: PathBuf,
        folder: PathBuf,
    }

    impl Fixture {
        fn new() -> Self {
            static SEQUENCE: AtomicU64 = AtomicU64::new(0);
            let root = loop {
                let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
                let candidate = std::env::temp_dir().join(format!(
                    "devapsis-project-registry-test-{}-{sequence}",
                    std::process::id()
                ));
                match fs::create_dir(&candidate) {
                    Ok(()) => break candidate,
                    Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                    Err(error) => panic!("could not create fixture: {error}"),
                }
            };
            let folder = root.join("Example project");
            fs::create_dir(&folder).unwrap();
            Self {
                registry: root.join("app-data/projects.json"),
                folder: folder.canonicalize().unwrap(),
                root,
            }
        }

        fn register(&self) -> String {
            register(&self.registry, &self.folder, "  Custom project  ").unwrap();
            list(&self.registry).unwrap().remove(0).project.id
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    fn run_config(directory: &str, name: &str, args: Vec<String>) -> profiles::ProfileConfig {
        serde_json::from_value(serde_json::json!({
            "name": name, "executable": "node", "args": args, "directory": directory,
        }))
        .unwrap()
    }

    #[test]
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    fn profiles_migrate_persist_edit_duplicate_and_remove() {
        let fixture = Fixture::new();
        let project = fixture.register();
        let mut old: serde_json::Value =
            serde_json::from_slice(&fs::read(&fixture.registry).unwrap()).unwrap();
        old["version"] = 1.into();
        old.as_object_mut().unwrap().remove("runProfiles");
        fs::write(&fixture.registry, serde_json::to_vec(&old).unwrap()).unwrap();
        assert!(
            profiles::list(&fixture.registry, &project)
                .unwrap()
                .is_empty()
        );
        let args = vec!["two words".into(), "".into(), "$(touch never)".into()];
        profiles::save(
            &fixture.registry,
            &project,
            None,
            run_config(".", "First", args.clone()),
        )
        .unwrap();
        profiles::save(
            &fixture.registry,
            &project,
            Some("1"),
            run_config(".", "Edited", args.clone()),
        )
        .unwrap();
        profiles::save(
            &fixture.registry,
            &project,
            None,
            run_config(".", "Edited (copy)", args.clone()),
        )
        .unwrap();
        let stored =
            serde_json::to_value(profiles::list(&fixture.registry, &project).unwrap()).unwrap();
        assert_eq!(stored[0]["id"], "1");
        assert_eq!(stored[0]["config"]["name"], "Edited");
        assert_eq!(stored[0]["config"]["args"], serde_json::json!(args));
        assert_eq!(stored[1]["id"], "2");
        assert!(!fixture.folder.join("never").exists());
        profiles::remove(&fixture.registry, &project, "1").unwrap();
        assert_eq!(
            profiles::list(&fixture.registry, &project).unwrap().len(),
            1
        );
    }

    #[test]
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    fn profiles_enforce_boundaries_and_retain_missing_directories_until_confirmed_removal() {
        use std::os::unix::fs::symlink;
        let fixture = Fixture::new();
        let project = fixture.register();
        let child = fixture.folder.join("child");
        fs::create_dir(&child).unwrap();
        symlink(&child, fixture.folder.join("link")).unwrap();
        for path in ["../", "/tmp", "child/../../tmp", "link", "missing"] {
            assert!(
                profiles::save(
                    &fixture.registry,
                    &project,
                    None,
                    run_config(path, "Invalid", vec![])
                )
                .is_err(),
                "{path}"
            );
        }
        assert!(
            profiles::save(
                &fixture.registry,
                "999",
                None,
                run_config(".", "Unauthorized", vec![])
            )
            .is_err()
        );
        profiles::save(
            &fixture.registry,
            &project,
            None,
            run_config("child", "Saved", vec![]),
        )
        .unwrap();
        fs::rename(&child, fixture.folder.join("moved")).unwrap();
        let stored =
            serde_json::to_value(profiles::list(&fixture.registry, &project).unwrap()).unwrap();
        assert_eq!(stored[0]["status"], "missing");
        assert!(
            profiles::save(
                &fixture.registry,
                &project,
                Some("1"),
                run_config("child", "Invalid edit", vec![])
            )
            .is_err()
        );
        remove(&fixture.registry, &project).unwrap();
        assert!(profiles::list(&fixture.registry, &project).is_err());
        assert!(
            Registry::load(&fixture.registry)
                .unwrap()
                .run_profiles
                .is_empty()
        );
        assert!(fixture.folder.join("moved").exists());
        let new_project = fixture.register();
        assert!(
            profiles::list(&fixture.registry, &new_project)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    fn profiles_enforce_field_and_count_limits() {
        let fixture = Fixture::new();
        let project = fixture.register();
        for config in [
            run_config(".", &"a".repeat(121), vec![]),
            run_config(".", "Too many", vec![String::new(); 65]),
            run_config(".", "Too long", vec!["a".repeat(1025)]),
            run_config(".", "Control", vec!["a\0".into()]),
        ] {
            assert!(profiles::save(&fixture.registry, &project, None, config).is_err());
        }
        for _ in 0..32 {
            profiles::save(
                &fixture.registry,
                &project,
                None,
                run_config(".", "Valid", vec![]),
            )
            .unwrap();
        }
        assert!(
            profiles::save(
                &fixture.registry,
                &project,
                None,
                run_config(".", "Excess", vec![])
            )
            .is_err()
        );
    }

    #[test]
    fn registration_defaults_and_persistence() {
        let fixture = Fixture::new();
        assert!(list(&fixture.registry).unwrap().is_empty());
        let selection = validate_selection(&fixture.folder).unwrap();
        assert_eq!(selection.default_name, "Example project");
        let id = fixture.register();
        let reopened = list(&fixture.registry).unwrap();
        assert_eq!(reopened[0].project.id, id);
        assert_eq!(reopened[0].project.name, "Custom project");
        assert_eq!(reopened[0].project.path, selection.path);
        assert!(reopened[0].project.registered_at > 0);
        assert_eq!(reopened[0].availability, Availability::Available);
    }

    #[test]
    fn duplicate_paths_are_rejected() {
        let fixture = Fixture::new();
        fixture.register();
        let path = fixture.folder.join(".");
        let canonical = validate_selection(&path).unwrap().path;
        assert_eq!(
            register(&fixture.registry, &canonical, "Duplicate").unwrap_err(),
            "This directory is already registered."
        );
        assert_eq!(list(&fixture.registry).unwrap().len(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_selection_resolves_to_the_same_registration() {
        let fixture = Fixture::new();
        fixture.register();
        let link = fixture.root.join("Alias");
        std::os::unix::fs::symlink(&fixture.folder, &link).unwrap();
        let canonical = validate_selection(&link).unwrap().path;
        assert_eq!(canonical, fixture.folder);
        assert!(register(&fixture.registry, &canonical, "Duplicate").is_err());
    }

    #[test]
    fn invalid_paths_and_names_are_rejected() {
        let fixture = Fixture::new();
        let file = fixture.root.join("file");
        fs::write(&file, []).unwrap();
        for path in [
            file.as_path(),
            Path::new("relative"),
            &fixture.root.join("missing"),
        ] {
            assert!(validate_selection(path).is_err());
        }
        for name in ["", " \t", "A\nB", &"x".repeat(121)] {
            assert!(register(&fixture.registry, &fixture.folder, name).is_err());
        }
        assert!(list(&fixture.registry).unwrap().is_empty());
    }

    #[test]
    fn moved_directories_remain_registered_and_recover_when_restored() {
        let fixture = Fixture::new();
        fixture.register();
        let moved = fixture.root.join("Moved");
        fs::rename(&fixture.folder, &moved).unwrap();
        assert_eq!(
            list(&fixture.registry).unwrap()[0].availability,
            Availability::Missing
        );
        fs::write(&fixture.folder, []).unwrap();
        assert_eq!(
            list(&fixture.registry).unwrap()[0].availability,
            Availability::Inaccessible
        );
        fs::remove_file(&fixture.folder).unwrap();
        fs::rename(moved, &fixture.folder).unwrap();
        assert_eq!(
            list(&fixture.registry).unwrap()[0].availability,
            Availability::Available
        );
    }

    #[test]
    fn rename_preserves_identity_and_removal_preserves_files() {
        let fixture = Fixture::new();
        let id = fixture.register();
        let original_time = list(&fixture.registry).unwrap()[0].project.registered_at;
        assert!(rename(&fixture.registry, &id, "").is_err());
        rename(&fixture.registry, &id, "Renamed").unwrap();
        let entries = list(&fixture.registry).unwrap();
        assert_eq!(entries[0].project.name, "Renamed");
        assert_eq!(entries[0].project.id, id);
        assert_eq!(entries[0].project.registered_at, original_time);
        let marker = fixture.folder.join("keep.txt");
        fs::write(&marker, b"keep").unwrap();
        remove(&fixture.registry, &id).unwrap();
        assert!(list(&fixture.registry).unwrap().is_empty());
        assert_eq!(fs::read(marker).unwrap(), b"keep");
        assert_ne!(fixture.register(), id);
    }

    #[test]
    fn corrupt_and_unsupported_registries_are_preserved() {
        let fixture = Fixture::new();
        fs::create_dir_all(fixture.registry.parent().unwrap()).unwrap();
        for bytes in [
            b"partial JSON".as_slice(),
            br#"{"version":3,"nextId":1,"projects":[]}"#.as_slice(),
        ] {
            fs::write(&fixture.registry, bytes).unwrap();
            assert!(list(&fixture.registry).is_err());
            assert!(register(&fixture.registry, &fixture.folder, "New").is_err());
            assert!(rename(&fixture.registry, "1", "New").is_err());
            assert!(remove(&fixture.registry, "1").is_err());
            assert_eq!(fs::read(&fixture.registry).unwrap(), bytes);
        }
    }

    #[test]
    fn concurrent_registration_rejects_one_duplicate() {
        let fixture = Fixture::new();
        let successes = std::thread::scope(|scope| {
            let first = scope.spawn(|| register(&fixture.registry, &fixture.folder, "First"));
            let second = scope.spawn(|| register(&fixture.registry, &fixture.folder, "Second"));
            usize::from(first.join().unwrap().is_ok()) + usize::from(second.join().unwrap().is_ok())
        });
        assert_eq!(successes, 1);
        assert_eq!(list(&fixture.registry).unwrap().len(), 1);
    }
}
