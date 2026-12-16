use super::{Path, Registry, lock_registry, validated_name};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, path::Component};

const MAX_PROFILES: usize = 32;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProfileConfig {
    name: String,
    executable: String,
    args: Vec<String>,
    directory: String,
}

impl ProfileConfig {
    fn validate(&self) -> Result<(), String> {
        validated_name(&self.name)?;
        if !valid_text(&self.executable, 1024) || self.executable.trim().is_empty() {
            return Err("Enter a single executable name or path (up to 1,024 bytes).".into());
        }
        if self.args.len() > 64 || self.args.iter().any(|arg| !valid_text(arg, 1024)) {
            return Err(
                "Use at most 64 arguments, each up to 1,024 bytes without control characters."
                    .into(),
            );
        }
        if !valid_text(&self.directory, 1024)
            || self.directory.is_empty()
            || self.directory.contains(['\\', ':'])
            || (self.directory != "."
                && !Path::new(&self.directory)
                    .components()
                    .all(|part| matches!(part, Component::Normal(_))))
        {
            return Err(
                "Use . for the project root or a relative directory without parent traversal."
                    .into(),
            );
        }
        Ok(())
    }
}

fn valid_text(value: &str, max: usize) -> bool {
    value.len() <= max
        && !value.chars().any(|c| {
            c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Profile {
    id: String,
    config: ProfileConfig,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ProfileSet {
    next_id: u64,
    entries: Vec<Profile>,
}

impl Default for ProfileSet {
    fn default() -> Self {
        Self {
            next_id: 1,
            entries: Vec::new(),
        }
    }
}

impl ProfileSet {
    pub(super) fn is_valid(&self) -> bool {
        let mut ids = HashSet::new();
        self.next_id > 0
            && self.entries.len() <= MAX_PROFILES
            && self.entries.iter().all(|entry| {
                matches!(entry.id.parse::<u64>(), Ok(id) if id > 0 && id < self.next_id)
                    && ids.insert(&entry.id)
                    && entry.config.validate().is_ok()
            })
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum DirectoryStatus {
    Available,
    Missing,
    Inaccessible,
    Unsafe,
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    Unsupported,
}

#[derive(Serialize)]
pub struct ProfileEntry {
    #[serde(flatten)]
    profile: Profile,
    status: DirectoryStatus,
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn directory_status(root: &Path, relative: &str) -> DirectoryStatus {
    use crate::services::discovery::native::{open_absolute, open_dir};
    use std::{io::ErrorKind, os::fd::AsRawFd};

    let check = || {
        let mut dir = open_absolute(root)?;
        for part in Path::new(relative).components() {
            if let Component::Normal(name) = part {
                dir = open_dir(dir.as_raw_fd(), name)?;
            }
        }
        Ok::<_, std::io::Error>(())
    };
    match check() {
        Ok(()) => DirectoryStatus::Available,
        Err(error) => match error.kind() {
            ErrorKind::NotFound => DirectoryStatus::Missing,
            _ if matches!(error.raw_os_error(), Some(libc::ELOOP | libc::ENOTDIR)) => {
                DirectoryStatus::Unsafe
            }
            _ => DirectoryStatus::Inaccessible,
        },
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn directory_status(_: &Path, _: &str) -> DirectoryStatus {
    DirectoryStatus::Unsupported
}

pub fn list(file: &Path, project_id: &str) -> Result<Vec<ProfileEntry>, String> {
    let mut registry = Registry::load(file)?;
    let project = registry
        .projects
        .iter()
        .find(|project| project.id == project_id)
        .ok_or("This project is no longer registered.")?;
    Ok(registry
        .run_profiles
        .remove(project_id)
        .unwrap_or_default()
        .entries
        .into_iter()
        .map(|profile| ProfileEntry {
            status: directory_status(&project.path, &profile.config.directory),
            profile,
        })
        .collect())
}

pub fn save(
    file: &Path,
    project_id: &str,
    id: Option<&str>,
    mut config: ProfileConfig,
) -> Result<(), String> {
    config.name = validated_name(&config.name)?.to_owned();
    config.executable = config.executable.trim().to_owned();
    config.validate()?;
    let _lock = lock_registry(file)?;
    let mut registry = Registry::load(file)?;
    let project = registry
        .projects
        .iter()
        .find(|project| project.id == project_id)
        .ok_or("This project is no longer registered.")?;
    match directory_status(&project.path, &config.directory) {
        DirectoryStatus::Available => {}
        DirectoryStatus::Missing => {
            return Err(
                "The working directory is missing. Existing profiles were preserved.".into(),
            );
        }
        DirectoryStatus::Unsafe => {
            return Err(
                "The working directory contains a symlink or a non-directory component.".into(),
            );
        }
        _ => return Err("The working directory could not be safely opened.".into()),
    }
    let set = registry
        .run_profiles
        .entry(project_id.to_owned())
        .or_default();
    if let Some(id) = id {
        let profile = set
            .entries
            .iter_mut()
            .find(|entry| entry.id == id)
            .ok_or("This run profile no longer exists.")?;
        profile.config = config;
    } else {
        if set.entries.len() >= MAX_PROFILES {
            return Err("This project already has 32 run profiles.".into());
        }
        let id = set.next_id.to_string();
        set.next_id = set
            .next_id
            .checked_add(1)
            .ok_or("The run profile ID limit was reached.")?;
        set.entries.push(Profile { id, config });
    }
    registry.save(file)
}

pub fn remove(file: &Path, project_id: &str, id: &str) -> Result<(), String> {
    let _lock = lock_registry(file)?;
    let mut registry = Registry::load(file)?;
    let set = registry
        .run_profiles
        .get_mut(project_id)
        .ok_or("This run profile no longer exists.")?;
    let index = set
        .entries
        .iter()
        .position(|entry| entry.id == id)
        .ok_or("This run profile no longer exists.")?;
    set.entries.remove(index);
    registry.save(file)
}
