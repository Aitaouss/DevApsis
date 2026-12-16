use super::{Confidence, DeclaredScript, IncompleteReason, ProjectCommandGroup, SuggestedCommand};
use quick_xml::{Reader, events::Event};
use std::{
    collections::{BTreeMap, BTreeSet},
    ffi::CStr,
    fs::File,
    io::Read,
    os::fd::{FromRawFd, RawFd},
    path::Path,
};

pub(super) type Findings = BTreeMap<&'static str, Confidence>;

const FILE_LIMIT: usize = 128 * 1024;
const TOTAL_LIMIT: usize = 2 * 1024 * 1024;
const READ_LIMIT: usize = 96;

#[derive(Default)]
pub(super) struct Stack {
    pub frameworks: Findings,
    pub managers: Findings,
    package: Option<String>,
    scripts: Vec<DeclaredScript>,
    command_sources: BTreeSet<&'static str>,
}

fn merge(findings: &mut Findings, name: &'static str, confidence: Confidence) {
    let existing = findings.entry(name).or_insert(confidence);
    *existing = (*existing).max(confidence);
}

impl Stack {
    pub fn add_directory(&mut self, mut directory: Self) {
        for family in [
            &["npm", "pnpm", "Yarn", "Bun"][..],
            &["Poetry", "uv"][..],
            &["Maven", "Gradle"][..],
        ] {
            if family
                .iter()
                .filter(|name| directory.managers.get(**name) == Some(&Confidence::Confirmed))
                .count()
                > 1
            {
                for name in family {
                    if let Some(confidence @ Confidence::Confirmed) =
                        directory.managers.get_mut(name)
                    {
                        *confidence = Confidence::Conflicting;
                    }
                }
            }
        }
        for (name, confidence) in directory.managers {
            merge(&mut self.managers, name, confidence);
        }
        for (name, confidence) in directory.frameworks {
            merge(&mut self.frameworks, name, confidence);
        }
    }

    pub fn node_managers(&self) -> Vec<&'static str> {
        ["npm", "pnpm", "Yarn", "Bun"]
            .into_iter()
            .filter(|name| self.managers.get(name) == Some(&Confidence::Confirmed))
            .collect()
    }

    pub fn take_commands(
        &mut self,
        path: &Path,
        node_managers: &[&'static str],
        remaining: &mut usize,
        reasons: &mut BTreeSet<IncompleteReason>,
    ) -> Option<ProjectCommandGroup> {
        let mut suggestions = Vec::new();
        for source in &self.command_sources {
            let (manager, executable, commands): (_, _, &[&[&str]]) = match *source {
                "Cargo" => ("Cargo", "cargo", &[&["build"], &["test"], &["check"]]),
                "Python" => {
                    let manager = ["Poetry", "uv"]
                        .into_iter()
                        .filter(|manager| {
                            self.managers.get(manager) == Some(&Confidence::Confirmed)
                        })
                        .collect::<Vec<_>>();
                    let manager = match manager.as_slice() {
                        [only] => *only,
                        [] if self.managers.contains_key("pip") => "pip",
                        [] => "Unknown",
                        _ => "Conflicting (Poetry, uv)",
                    };
                    (manager, "python", &[&["-m", "unittest", "discover"]])
                }
                "Go modules" => (
                    "Go modules",
                    "go",
                    &[&["build", "./..."], &["test", "./..."]],
                ),
                "Composer" => ("Composer", "composer", &[&["validate"]]),
                "Maven" => ("Maven", "mvn", &[&["test"], &["package"]]),
                "Gradle" => ("Gradle", "gradle", &[&["tasks"], &["test"]]),
                _ => continue,
            };
            suggestions.extend(commands.iter().map(|&args| SuggestedCommand {
                manager,
                executable,
                args,
                command: format!("{executable} {}", args.join(" ")),
            }));
        }
        let mut scripts = std::mem::take(&mut self.scripts);
        if scripts.len() + suggestions.len() > *remaining {
            reasons.insert(IncompleteReason::ScriptLimit);
            scripts.truncate(*remaining);
            suggestions.truncate(*remaining - scripts.len());
        }
        *remaining -= scripts.len() + suggestions.len();
        if scripts.is_empty() && suggestions.is_empty() {
            return None;
        }
        Some(ProjectCommandGroup {
            directory: path
                .strip_prefix(".")
                .unwrap_or(path)
                .to_str()
                .filter(|path| !path.is_empty())
                .unwrap_or(".")
                .to_owned(),
            package: self.package.take(),
            node_managers: node_managers.to_vec(),
            scripts,
            suggestions,
        })
    }

    fn package_scripts(
        &mut self,
        manifest: &serde_json::Map<String, serde_json::Value>,
        reasons: &mut BTreeSet<IncompleteReason>,
    ) {
        fn safe_text(text: &str) -> bool {
            !text.trim().is_empty()
                && !text.chars().any(|c| {
                    (c.is_control() && !matches!(c, '\r' | '\n' | '\t'))
                        || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                })
        }
        self.package = manifest
            .get("name")
            .and_then(serde_json::Value::as_str)
            .filter(|name| name.len() <= 256 && safe_text(name))
            .map(str::to_owned);
        let Some(scripts) = manifest.get("scripts") else {
            return;
        };
        let Some(scripts) = scripts.as_object() else {
            reasons.insert(IncompleteReason::MalformedScripts);
            return;
        };
        for (name, command) in scripts {
            let Some(command) = command.as_str().filter(|command| safe_text(command)) else {
                reasons.insert(IncompleteReason::MalformedScripts);
                continue;
            };
            if !safe_text(name) {
                reasons.insert(IncompleteReason::MalformedScripts);
                continue;
            }
            if name.len() > 256 || command.len() > 2048 || self.scripts.len() == 256 {
                reasons.insert(IncompleteReason::ScriptLimit);
                continue;
            }
            self.scripts.push(DeclaredScript {
                name: name.clone(),
                command: command.to_owned(),
            });
        }
    }

    fn dependency(&mut self, name: &str) {
        let framework = match name {
            "react" => "React",
            "next" => "Next.js",
            "vue" => "Vue",
            "nuxt" | "nuxt3" => "Nuxt",
            "@angular/core" => "Angular",
            "svelte" => "Svelte",
            "@sveltejs/kit" => "SvelteKit",
            "vite" => "Vite",
            "@nestjs/core" => "NestJS",
            "express" => "Express",
            "fastify" => "Fastify",
            "fastapi" => "FastAPI",
            "django" => "Django",
            "flask" => "Flask",
            "laravel/framework" => "Laravel",
            "tauri" | "@tauri-apps/api" | "@tauri-apps/cli" => "Tauri",
            "electron" => "Electron",
            "react-native" => "React Native",
            "expo" => "Expo",
            _ => return,
        };
        merge(&mut self.frameworks, framework, Confidence::Confirmed);
    }

    fn python_requirement(&mut self, requirement: &str) {
        let requirement = requirement.trim_start();
        let end = requirement
            .find(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')))
            .unwrap_or(requirement.len());
        if end > 0
            && requirement[end..]
                .chars()
                .next()
                .is_none_or(|c| c.is_ascii_whitespace() || "[<>=!~;@".contains(c))
            && let Some(name) = ["fastapi", "django", "flask"]
                .into_iter()
                .find(|name| requirement[..end].eq_ignore_ascii_case(name))
        {
            self.dependency(name);
        }
    }

    fn json(
        &mut self,
        file: &str,
        text: &str,
        reasons: &mut BTreeSet<IncompleteReason>,
    ) -> Option<()> {
        let manifest: serde_json::Value = serde_json::from_str(text).ok()?;
        let manifest = manifest.as_object()?;
        let sections: &[&str] = if file == "composer.json" {
            &["require", "require-dev"]
        } else {
            &[
                "dependencies",
                "devDependencies",
                "peerDependencies",
                "optionalDependencies",
            ]
        };
        for section in sections {
            if let Some(dependencies) = manifest.get(*section).and_then(|value| value.as_object()) {
                for (name, version) in dependencies {
                    if !version
                        .as_str()
                        .is_some_and(|value| !value.trim().is_empty())
                    {
                        continue;
                    }
                    if file == "composer.json" {
                        if name == "laravel/framework" {
                            self.dependency(name);
                        }
                    } else if name != "laravel/framework"
                        && !matches!(name.as_str(), "tauri" | "fastapi" | "django" | "flask")
                    {
                        self.dependency(name);
                    }
                }
            }
        }
        if file == "package.json" {
            self.package_scripts(manifest, reasons);
            if let Some((manager, version)) = manifest
                .get("packageManager")
                .and_then(|value| value.as_str())
                .and_then(|value| value.split_once('@'))
                && version.starts_with(|c: char| c.is_ascii_digit())
                && let Some(manager) = node_manager(manager)
            {
                merge(&mut self.managers, manager, Confidence::Confirmed);
            }
        } else {
            merge(&mut self.managers, "Composer", Confidence::Confirmed);
        }
        Some(())
    }

    fn toml(&mut self, file: &str, text: &str) -> Option<()> {
        let manifest: toml::Table = toml::from_str(text).ok()?;
        if file == "Cargo.toml" {
            if manifest.get("package").is_some_and(toml::Value::is_table)
                || manifest.get("workspace").is_some_and(toml::Value::is_table)
            {
                self.command_sources.insert("Cargo");
                merge(&mut self.managers, "Cargo", Confidence::Confirmed);
            }
            for scope in [
                Some(&manifest),
                manifest.get("workspace").and_then(toml::Value::as_table),
            ]
            .into_iter()
            .flatten()
            {
                for section in ["dependencies", "dev-dependencies", "build-dependencies"] {
                    if let Some(deps) = scope.get(section).and_then(toml::Value::as_table)
                        && deps.iter().any(|(name, declaration)| {
                            let package = declaration
                                .get("package")
                                .and_then(toml::Value::as_str)
                                .unwrap_or(name);
                            package == "tauri" && (declaration.is_str() || declaration.is_table())
                        })
                    {
                        self.dependency("tauri");
                    }
                }
            }
        } else {
            if let Some(project) = manifest.get("project") {
                if let Some(deps) = project.get("dependencies").and_then(toml::Value::as_array) {
                    for requirement in deps.iter().filter_map(toml::Value::as_str) {
                        self.python_requirement(requirement);
                    }
                }
                if let Some(groups) = project
                    .get("optional-dependencies")
                    .and_then(toml::Value::as_table)
                {
                    for deps in groups.values().filter_map(toml::Value::as_array) {
                        for requirement in deps.iter().filter_map(toml::Value::as_str) {
                            self.python_requirement(requirement);
                        }
                    }
                }
            }
            if let Some(tool) = manifest.get("tool") {
                if let Some(poetry) = tool.get("poetry").and_then(toml::Value::as_table) {
                    merge(&mut self.managers, "Poetry", Confidence::Confirmed);
                    for scope in std::iter::once(poetry).chain(
                        poetry
                            .get("group")
                            .and_then(toml::Value::as_table)
                            .into_iter()
                            .flat_map(|groups| groups.values().filter_map(toml::Value::as_table)),
                    ) {
                        for section in ["dependencies", "dev-dependencies"] {
                            if let Some(deps) = scope.get(section).and_then(toml::Value::as_table) {
                                for name in deps.keys() {
                                    self.python_requirement(name);
                                }
                            }
                        }
                    }
                }
                if tool.get("uv").is_some_and(toml::Value::is_table) {
                    merge(&mut self.managers, "uv", Confidence::Possible);
                }
            }
        }
        Some(())
    }
}

fn node_manager(name: &str) -> Option<&'static str> {
    match name {
        "npm" => Some("npm"),
        "pnpm" => Some("pnpm"),
        "yarn" => Some("Yarn"),
        "bun" => Some("Bun"),
        _ => None,
    }
}

fn spring_boot_pom(text: &str) -> Option<bool> {
    let mut reader = Reader::from_str(text);
    reader.config_mut().trim_text(true);
    let mut path = Vec::new();
    let mut group = None;
    let mut artifact = None;
    let mut found_root = false;
    let mut spring = false;
    loop {
        match reader.read_event().ok()? {
            Event::Start(tag) => {
                if path.len() >= 32 {
                    return None;
                }
                let name = tag.local_name().as_ref().to_owned();
                if path.is_empty() {
                    if found_root || name != "project" {
                        return None;
                    }
                    found_root = true;
                }
                if matches!(name.as_str(), "dependency" | "parent" | "plugin") {
                    group = None;
                    artifact = None;
                }
                path.push(name);
            }
            Event::Text(value) => {
                let names: Vec<_> = path.iter().map(String::as_str).collect();
                match names.as_slice() {
                    ["project", "parent", "groupId"]
                    | ["project", "dependencies", "dependency", "groupId"]
                    | ["project", "build", "plugins", "plugin", "groupId"] => {
                        group = Some(value.as_ref() == "org.springframework.boot");
                    }
                    ["project", "parent", "artifactId"]
                    | ["project", "dependencies", "dependency", "artifactId"]
                    | ["project", "build", "plugins", "plugin", "artifactId"] => {
                        artifact = Some(value.as_ref().starts_with("spring-boot"));
                    }
                    [] => return None,
                    _ => {}
                }
            }
            Event::End(_) => {
                if matches!(path.pop()?.as_str(), "dependency" | "parent" | "plugin") {
                    spring |= group.take() == Some(true) && artifact.take() == Some(true);
                }
            }
            Event::DocType(_) => return None,
            Event::Eof => return (found_root && path.is_empty()).then_some(spring),
            _ => {}
        }
    }
}

// Recognize only the conventional block-form Flutter SDK declaration.
// This narrow filename/content signal is possible evidence, not a general YAML parse.
fn flutter_sdk(text: &str) -> bool {
    let mut dependencies = false;
    let mut dependency_indent = None;
    let mut flutter = false;
    let mut flutter_field_indent = None;
    for line in text.lines() {
        let line = line.split('#').next().unwrap_or("").trim_end();
        if line.trim().is_empty() {
            continue;
        }
        let field = line.trim_start_matches(' ');
        let indent = line.len() - field.len();
        if indent == 0 {
            dependencies = matches!(field, "dependencies:" | "dev_dependencies:");
            dependency_indent = None;
            flutter = false;
        } else if dependencies {
            let section_indent = *dependency_indent.get_or_insert(indent);
            if indent == section_indent {
                flutter = matches!(field, "flutter:" | "'flutter':" | "\"flutter\":");
                flutter_field_indent = None;
            } else if flutter && indent > section_indent {
                let sdk_indent = *flutter_field_indent.get_or_insert(indent);
                if indent == sdk_indent
                    && matches!(
                        field,
                        "sdk: flutter" | "sdk: 'flutter'" | "sdk: \"flutter\""
                    )
                {
                    return true;
                }
            }
        }
    }
    false
}

#[derive(Default)]
pub(super) struct ManifestBudget {
    files: usize,
    bytes: usize,
}

impl ManifestBudget {
    fn read(&mut self, dir: RawFd, name: &CStr) -> Result<String, IncompleteReason> {
        use IncompleteReason::*;
        let remaining = TOTAL_LIMIT - self.bytes;
        if self.files >= READ_LIMIT || remaining == 0 {
            return Err(ManifestBudgetLimit);
        }
        self.files += 1;
        // The directory stream owns dir and name is a single NUL-terminated entry.
        // O_NOFOLLOW rejects replacements by symlinks and O_NONBLOCK avoids waiting on FIFOs.
        let fd = unsafe {
            libc::openat(
                dir,
                name.as_ptr(),
                libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_CLOEXEC | libc::O_NONBLOCK,
            )
        };
        if fd < 0 {
            return Err(UnreadableEntries);
        }
        // openat succeeded and transferred ownership of this descriptor.
        let file = unsafe { File::from_raw_fd(fd) };
        let metadata = file.metadata().map_err(|_| UnreadableEntries)?;
        if !metadata.is_file() {
            return Err(UnreadableEntries);
        }
        if metadata.len() > FILE_LIMIT as u64 {
            return Err(ManifestTooLarge);
        }
        if metadata.len() >= remaining as u64 {
            return Err(ManifestBudgetLimit);
        }
        let mut bytes = Vec::new();
        let result = file
            .take((FILE_LIMIT + 1).min(remaining) as u64)
            .read_to_end(&mut bytes);
        self.bytes += bytes.len();
        result.map_err(|_| UnreadableEntries)?;
        if bytes.len() > FILE_LIMIT {
            return Err(ManifestTooLarge);
        }
        if bytes.len() == remaining {
            return Err(ManifestBudgetLimit);
        }
        String::from_utf8(bytes).map_err(|_| MalformedManifest)
    }

    pub fn observe(
        &mut self,
        stack: &mut Stack,
        dir: RawFd,
        entry: &CStr,
        name: &str,
        reasons: &mut BTreeSet<IncompleteReason>,
    ) {
        use Confidence::{Confirmed, Possible};
        if name == "go.mod" {
            stack.command_sources.insert("Go modules");
        }
        if matches!(name, "build.gradle" | "build.gradle.kts") {
            stack.command_sources.insert("Gradle");
        }
        let lock = match name {
            "package-lock.json" | "npm-shrinkwrap.json" => Some("npm"),
            "pnpm-lock.yaml" => Some("pnpm"),
            "yarn.lock" => Some("Yarn"),
            "bun.lock" | "bun.lockb" => Some("Bun"),
            "poetry.lock" => Some("Poetry"),
            "uv.lock" => Some("uv"),
            "Cargo.lock" => Some("Cargo"),
            "composer.lock" => Some("Composer"),
            "go.mod" | "go.sum" | "go.work.sum" => Some("Go modules"),
            "gradle.lockfile" => Some("Gradle"),
            _ => None,
        };
        if let Some(manager) = lock {
            merge(&mut stack.managers, manager, Confirmed);
            return;
        }
        if let Some(manager) = match name {
            "pnpm-workspace.yaml" => Some("pnpm"),
            "bunfig.toml" => Some("Bun"),
            "go.work" => Some("Go modules"),
            "build.gradle"
            | "build.gradle.kts"
            | "settings.gradle"
            | "settings.gradle.kts"
            | "gradlew" => Some("Gradle"),
            _ => None,
        } {
            merge(&mut stack.managers, manager, Possible);
        }
        if let Some(framework) = config_framework(name) {
            merge(&mut stack.frameworks, framework, Possible);
        }
        // Only these exact filenames may reach the file reader.
        if !matches!(
            name,
            "package.json"
                | "composer.json"
                | "Cargo.toml"
                | "pyproject.toml"
                | "requirements.txt"
                | "pom.xml"
                | "pubspec.yaml"
        ) {
            return;
        }
        let text = match self.read(dir, entry) {
            Ok(text) => text,
            Err(reason) => {
                reasons.insert(reason);
                return;
            }
        };
        let valid = match name {
            "package.json" | "composer.json" => stack.json(name, &text, reasons),
            "Cargo.toml" | "pyproject.toml" => stack.toml(name, &text),
            "requirements.txt" => {
                merge(&mut stack.managers, "pip", Possible);
                for line in text.lines() {
                    stack.python_requirement(line.split('#').next().unwrap_or(""));
                }
                Some(())
            }
            "pom.xml" => spring_boot_pom(&text).map(|spring| {
                merge(&mut stack.managers, "Maven", Confirmed);
                if spring {
                    merge(&mut stack.frameworks, "Spring Boot", Confirmed);
                }
            }),
            "pubspec.yaml" => {
                if flutter_sdk(&text) {
                    merge(&mut stack.frameworks, "Flutter", Possible);
                }
                Some(())
            }
            _ => unreachable!("manifest allowlist already checked"),
        };
        if valid.is_some() {
            match name {
                "pyproject.toml" | "requirements.txt" => {
                    stack.command_sources.insert("Python");
                }
                "composer.json" => {
                    stack.command_sources.insert("Composer");
                }
                "pom.xml" => {
                    stack.command_sources.insert("Maven");
                }
                _ => {}
            }
        }
        if valid.is_none() {
            reasons.insert(IncompleteReason::MalformedManifest);
        }
    }
}

fn config_framework(name: &str) -> Option<&'static str> {
    let (stem, extension) = name.rsplit_once('.')?;
    if matches!(extension, "js" | "mjs" | "cjs" | "ts" | "mts" | "cts") {
        return match stem {
            "next.config" => Some("Next.js"),
            "nuxt.config" => Some("Nuxt"),
            "vue.config" => Some("Vue"),
            "svelte.config" => Some("Svelte"),
            "vite.config" => Some("Vite"),
            "electron.vite.config" | "electron-builder.config" | "forge.config" => Some("Electron"),
            "react-native.config" => Some("React Native"),
            _ => None,
        };
    }
    match name {
        "angular.json" => Some("Angular"),
        "nest-cli.json" => Some("NestJS"),
        "tauri.conf.json" | "tauri.conf.json5" | "Tauri.toml" => Some("Tauri"),
        "electron-builder.yml" | "electron-builder.yaml" => Some("Electron"),
        _ => None,
    }
}
