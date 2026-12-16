use serde::Serialize;
use std::path::Path;

#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "camelCase")]
enum Confidence {
    Possible,
    Confirmed,
    Conflicting,
}

#[derive(Debug, PartialEq, Serialize)]
struct Technology {
    name: &'static str,
    confidence: Confidence,
}

#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "camelCase")]
enum IncompleteReason {
    DepthLimit,
    DirectoryLimit,
    EntryLimit,
    UnreadableEntries,
    UnsupportedNames,
    ManifestBudgetLimit,
    ManifestTooLarge,
    MalformedManifest,
    MalformedScripts,
    ScriptLimit,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectCommandGroup {
    directory: String,
    package: Option<String>,
    node_managers: Vec<&'static str>,
    scripts: Vec<DeclaredScript>,
    suggestions: Vec<SuggestedCommand>,
}

#[derive(Serialize)]
struct DeclaredScript {
    name: String,
    command: String,
}

#[derive(Serialize)]
struct SuggestedCommand {
    manager: &'static str,
    command: String,
    executable: &'static str,
    args: &'static [&'static str],
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Detection {
    technologies: Vec<Technology>,
    frameworks: Vec<Technology>,
    package_managers: Vec<Technology>,
    command_groups: Vec<ProjectCommandGroup>,
    unavailable: bool,
    incomplete_reasons: Vec<IncompleteReason>,
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
#[path = "technology/stack.rs"]
mod stack;

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod native {
    use super::{
        stack::{Findings, ManifestBudget, Stack},
        *,
    };
    use crate::services::discovery::native::{
        Directory, entry_kind, excluded, open_absolute, open_dir,
    };
    use std::{
        collections::{BTreeMap, BTreeSet},
        ffi::OsStr,
        os::fd::{AsRawFd, OwnedFd},
    };

    const MAX_DIRECTORY_DEPTH: usize = 8;
    const MAX_DIRECTORIES: usize = 256;
    const MAX_ENTRIES: usize = 8_000;

    fn evidence(name: &str) -> Option<(&'static str, Confidence)> {
        let extension = Path::new(name)
            .extension()
            .and_then(OsStr::to_str)
            .unwrap_or("");
        // Ambiguous extensions such as .h and .m provide no language evidence.
        let source = match extension {
            "js" | "jsx" | "mjs" | "cjs" => "JavaScript",
            "ts" | "tsx" | "mts" | "cts" => "TypeScript",
            "py" | "pyi" | "pyw" => "Python",
            "rs" => "Rust",
            "go" => "Go",
            "java" => "Java",
            "kt" | "kts" => "Kotlin",
            "c" => "C",
            "cc" | "cpp" | "cxx" | "hh" | "hpp" | "hxx" | "C" => "C++",
            "cs" => "C#",
            "php" | "phtml" => "PHP",
            "rb" => "Ruby",
            "swift" => "Swift",
            "dart" => "Dart",
            _ => {
                let hint = match name {
                    "package.json" => "JavaScript",
                    "tsconfig.json" => "TypeScript",
                    "jsconfig.json" => "JavaScript",
                    "pyproject.toml" | "setup.cfg" | "requirements.txt" | "Pipfile" => "Python",
                    "Cargo.toml" => "Rust",
                    "go.mod" | "go.work" => "Go",
                    "pom.xml" => "Java",
                    "build.gradle.kts" | "settings.gradle.kts" => "Kotlin",
                    "composer.json" => "PHP",
                    "Gemfile" | "Rakefile" => "Ruby",
                    "pubspec.yaml" => "Dart",
                    _ if extension == "csproj" => "C#",
                    _ if extension == "gemspec" => "Ruby",
                    _ => return None,
                };
                return Some((hint, Confidence::Possible));
            }
        };
        let confidence = if matches!(
            name,
            "Package.swift" | "build.gradle.kts" | "settings.gradle.kts" | "setup.py"
        ) {
            Confidence::Possible
        } else {
            Confidence::Confirmed
        };
        Some((source, confidence))
    }

    fn excluded_from_detection(name: &[u8]) -> bool {
        excluded(name)
            || matches!(
                name,
                b"cache"
                    | b"caches"
                    | b"build-cache"
                    | b"_build"
                    | b"storybook-static"
                    | b"htmlcov"
                    | b"generated"
                    | b"__generated__"
                    | b"tmp"
                    | b"temp"
            )
    }

    fn directory_priority(name: &str) -> u8 {
        match name {
            "src" | "source" | "Sources" | "app" | "apps" | "lib" | "crates" | "packages"
            | "cmd" | "internal" | "include" => 0,
            "assets" | "docs" | "examples" | "static" | "public" => 2,
            _ => 1,
        }
    }

    struct Scanner {
        directories: usize,
        entries: usize,
        entry_limit: usize,
        evidence: Findings,
        stack: Stack,
        manifest_budget: ManifestBudget,
        command_groups: Vec<ProjectCommandGroup>,
        remaining_commands: usize,
        incomplete_reasons: BTreeSet<IncompleteReason>,
    }

    impl Scanner {
        fn scan_dir(&mut self, fd: OwnedFd, depth: usize, path: &Path, inherited: &[&'static str]) {
            use IncompleteReason::*;

            let raw = fd.as_raw_fd();
            let Ok(mut directory) = Directory::new(fd) else {
                self.incomplete_reasons.insert(UnreadableEntries);
                return;
            };
            let mut children = Vec::new();
            let mut directory_stack = Stack::default();
            loop {
                let (name, kind) = match directory.next() {
                    Ok(Some(entry)) => entry,
                    Ok(None) => break,
                    Err(_) => {
                        self.incomplete_reasons.insert(UnreadableEntries);
                        break;
                    }
                };
                if self.entries >= self.entry_limit {
                    self.incomplete_reasons.insert(EntryLimit);
                    break;
                }
                self.entries += 1;
                if excluded_from_detection(name.to_bytes()) {
                    continue;
                }
                let Ok(name_str) = name.to_str() else {
                    self.incomplete_reasons.insert(UnsupportedNames);
                    continue;
                };
                let kind = match kind {
                    libc::DT_DIR => Some(libc::S_IFDIR),
                    libc::DT_REG => Some(libc::S_IFREG),
                    libc::DT_UNKNOWN => entry_kind(raw, name),
                    _ => continue,
                };
                match kind {
                    Some(libc::S_IFDIR) if depth == MAX_DIRECTORY_DEPTH => {
                        self.incomplete_reasons.insert(DepthLimit);
                    }
                    Some(libc::S_IFDIR) => children.push(name_str.to_owned()),
                    None => {
                        self.incomplete_reasons.insert(UnreadableEntries);
                    }
                    Some(libc::S_IFREG) => {
                        self.manifest_budget.observe(
                            &mut directory_stack,
                            raw,
                            name,
                            name_str,
                            &mut self.incomplete_reasons,
                        );
                        if let Some((language, confidence)) = evidence(name_str) {
                            if confidence == Confidence::Confirmed {
                                self.evidence.insert(language, confidence);
                            } else {
                                self.evidence.entry(language).or_insert(confidence);
                            }
                        }
                    }
                    _ => {}
                }
            }

            let local_managers = directory_stack.node_managers();
            let node_managers = if local_managers.is_empty() {
                inherited
            } else {
                &local_managers
            };
            if let Some(group) = directory_stack.take_commands(
                path,
                node_managers,
                &mut self.remaining_commands,
                &mut self.incomplete_reasons,
            ) {
                self.command_groups.push(group);
            }
            self.stack.add_directory(directory_stack);

            // Gather local manifest and file evidence before spending the budget on children.
            children.sort_unstable_by(|a, b| {
                directory_priority(a)
                    .cmp(&directory_priority(b))
                    .then_with(|| a.cmp(b))
            });
            for child in children {
                if self.entries >= self.entry_limit {
                    self.incomplete_reasons.insert(EntryLimit);
                    break;
                }
                if self.directories >= MAX_DIRECTORIES {
                    self.incomplete_reasons.insert(DirectoryLimit);
                    break;
                }
                self.directories += 1;
                match open_dir(raw, OsStr::new(&child)) {
                    Ok(fd) => self.scan_dir(fd, depth + 1, &path.join(child), node_managers),
                    Err(_) => {
                        self.incomplete_reasons.insert(UnreadableEntries);
                    }
                }
            }
        }
    }

    pub fn detect_with_limit(root: &Path, entry_limit: usize) -> Detection {
        let Ok(directory) = open_absolute(root) else {
            return Detection {
                unavailable: true,
                ..Detection::default()
            };
        };
        let mut scanner = Scanner {
            directories: 1,
            entries: 0,
            entry_limit,
            evidence: BTreeMap::new(),
            stack: Stack::default(),
            manifest_budget: ManifestBudget::default(),
            command_groups: Vec::new(),
            remaining_commands: 256,
            incomplete_reasons: BTreeSet::new(),
        };
        scanner.scan_dir(directory, 0, Path::new("."), &[]);
        Detection {
            technologies: technologies(scanner.evidence),
            frameworks: technologies(scanner.stack.frameworks),
            package_managers: technologies(scanner.stack.managers),
            command_groups: scanner.command_groups,
            unavailable: false,
            incomplete_reasons: scanner.incomplete_reasons.into_iter().collect(),
        }
    }

    fn technologies(findings: Findings) -> Vec<Technology> {
        findings
            .into_iter()
            .map(|(name, confidence)| Technology { name, confidence })
            .collect()
    }

    pub fn detect(root: &Path) -> Detection {
        detect_with_limit(root, MAX_ENTRIES)
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
pub use native::detect;

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub fn detect(_: &Path) -> Detection {
    Detection {
        unavailable: true,
        ..Detection::default()
    }
}

#[cfg(all(test, any(target_os = "macos", target_os = "linux")))]
mod tests {
    use super::*;
    use std::{
        fs,
        os::unix::fs::symlink,
        path::PathBuf,
        sync::atomic::{AtomicUsize, Ordering},
    };

    pub(super) struct Fixture(pub(super) PathBuf);

    impl Fixture {
        pub(super) fn new() -> Self {
            static SEQUENCE: AtomicUsize = AtomicUsize::new(0);
            let temp = std::env::temp_dir().canonicalize().unwrap();
            loop {
                let dir = temp.join(format!(
                    "devapsis-technology-{}-{}",
                    std::process::id(),
                    SEQUENCE.fetch_add(1, Ordering::Relaxed)
                ));
                match fs::create_dir(&dir) {
                    Ok(()) => return Self(dir),
                    Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(error) => panic!("Could not create technology fixture: {error}"),
                }
            }
        }

        pub(super) fn file(&self, path: &str, contents: &[u8]) {
            let path = self.0.join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, contents).unwrap();
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn discovers_nested_scripts_and_reports_local_manager_conflicts() {
        let root = Fixture::new();
        root.file("pnpm-lock.yaml", b"");
        root.file("packages/web/package.json", br#"{"name":"web","scripts":{"build":"vite build","odd":"<script>$(touch never)</script>","invalid":1}}"#);
        root.file(
            "packages/api/package.json",
            br#"{"packageManager":"yarn@4.0.0","scripts":{"test":"node --test"}}"#,
        );
        root.file("packages/api/package-lock.json", b"");
        let result = detect(&root.0);
        assert!(
            result
                .incomplete_reasons
                .contains(&IncompleteReason::MalformedScripts)
        );
        let web = result
            .command_groups
            .iter()
            .find(|group| group.directory == "packages/web")
            .unwrap();
        assert_eq!(web.package.as_deref(), Some("web"));
        assert_eq!(web.node_managers, ["pnpm"]);
        assert_eq!(web.scripts.len(), 2);
        assert_eq!(web.scripts[1].command, "<script>$(touch never)</script>");
        assert!(!root.0.join("never").exists());
        let api = result
            .command_groups
            .iter()
            .find(|group| group.directory == "packages/api")
            .unwrap();
        assert_eq!(api.node_managers, ["npm", "Yarn"]);
    }

    #[test]
    fn suggests_only_from_local_evidence_and_reports_unusable_manifests() {
        let root = Fixture::new();
        root.file("rust/Cargo.toml", b"[workspace]");
        root.file("python/pyproject.toml", b"[project]");
        root.file("go/go.mod", b"module example.test/project");
        root.file("php/composer.json", b"{}");
        root.file(
            "java/pom.xml",
            b"<project><modelVersion>4.0.0</modelVersion><groupId>example</groupId><artifactId>fixture</artifactId><version>1</version></project>",
        );
        root.file("gradle/build.gradle", b"sample");
        root.file("bad/package.json", b"{");
        root.file("large/package.json", &vec![b' '; 129 * 1024]);
        root.file(
            "excluded/node_modules/pkg/package.json",
            br#"{"scripts":{"ignore":"true"}}"#,
        );
        fs::create_dir(root.0.join("linked")).unwrap();
        symlink(
            root.0.join("php/composer.json"),
            root.0.join("linked/package.json"),
        )
        .unwrap();
        symlink(root.0.join("go"), root.0.join("linked-dir")).unwrap();
        let result = detect(&root.0);
        assert!(
            result
                .incomplete_reasons
                .contains(&IncompleteReason::MalformedManifest)
        );
        assert!(
            result
                .incomplete_reasons
                .contains(&IncompleteReason::ManifestTooLarge)
        );
        let commands: Vec<_> = result
            .command_groups
            .iter()
            .flat_map(|group| group.suggestions.iter().map(|item| item.command.as_str()))
            .collect();
        for expected in [
            "cargo check",
            "python -m unittest discover",
            "go test ./...",
            "composer validate",
            "mvn test",
            "gradle test",
        ] {
            assert!(commands.contains(&expected), "missing {expected}");
        }
        assert!(
            result
                .command_groups
                .iter()
                .all(|group| group.scripts.is_empty())
        );
        assert_eq!(result.command_groups.len(), 6);
    }

    #[test]
    fn caps_command_count_and_preview_size() {
        let root = Fixture::new();
        let mut scripts = serde_json::Map::new();
        for index in 0..260 {
            scripts.insert(format!("example-{index}"), "echo example".into());
        }
        scripts.insert("oversized".into(), "a".repeat(2049).into());
        let manifest = serde_json::json!({ "scripts": scripts }).to_string();
        root.file("package.json", manifest.as_bytes());
        let result = detect(&root.0);
        assert_eq!(result.command_groups[0].scripts.len(), 256);
        assert!(
            result
                .incomplete_reasons
                .contains(&IncompleteReason::ScriptLimit)
        );
    }

    #[test]
    fn detects_all_supported_source_languages_and_prioritizes_source_evidence() {
        let project = Fixture::new();
        project.file("package.json", b"{}");
        let files = [
            ("app.jsx", "JavaScript"),
            ("client.tsx", "TypeScript"),
            ("worker.py", "Python"),
            ("lib.rs", "Rust"),
            ("main.go", "Go"),
            ("App.java", "Java"),
            ("Main.kt", "Kotlin"),
            ("client.c", "C"),
            ("widget.cpp", "C++"),
            ("Program.cs", "C#"),
            ("index.php", "PHP"),
            ("app.rb", "Ruby"),
            ("App.swift", "Swift"),
            ("main.dart", "Dart"),
        ];
        for (file, _) in files {
            project.file(&format!("src/{file}"), b"");
        }
        let result = detect(&project.0);
        assert_eq!(result.technologies.len(), files.len());
        for (_, name) in files {
            assert!(result.technologies.contains(&Technology {
                name,
                confidence: Confidence::Confirmed
            }));
        }
        assert!(!result.unavailable && result.incomplete_reasons.is_empty());
    }

    #[test]
    fn malformed_manifests_and_configuration_names_are_only_possible_evidence() {
        let project = Fixture::new();
        project.file("package.json", b"{ invalid manifest");
        project.file("tsconfig.json", b"{ broken config");
        project.file("Cargo.toml", b"[[unterminated");
        project.file("Package.swift", b"not valid Swift");
        let result = detect(&project.0);
        assert_eq!(result.technologies.len(), 4);
        assert!(
            result
                .technologies
                .iter()
                .all(|tech| tech.confidence == Confidence::Possible)
        );
    }

    #[test]
    fn distinguishes_unknown_projects_from_missing_directories() {
        let project = Fixture::new();
        project.file("README.md", b"");
        project.file("interface.h", b"");
        let result = detect(&project.0);
        assert!(result.technologies.is_empty());
        assert!(!result.unavailable);
        let missing = detect(&project.0.join("missing"));
        assert!(missing.unavailable);
        assert!(missing.technologies.is_empty());
    }

    #[test]
    fn ignores_symlinks_and_excluded_directories() {
        let project = Fixture::new();
        let outside = Fixture::new();
        outside.file("secret.py", b"");
        for directory in [
            "node_modules",
            "target",
            "dist",
            "vendor",
            ".hidden",
            "build",
        ] {
            project.file(&format!("{directory}/excluded.rs"), b"");
        }
        symlink(&outside.0, project.0.join("external")).unwrap();
        symlink(outside.0.join("secret.py"), project.0.join("app.py")).unwrap();
        symlink(outside.0.join("secret.py"), project.0.join("package.json")).unwrap();
        assert!(detect(&project.0).technologies.is_empty());
        assert!(detect(&project.0.join("external")).unavailable);
    }

    #[test]
    fn depth_directory_and_entry_limits_report_incomplete_results() {
        let project = Fixture::new();
        project.file("a/b/c/d/e/f/g/h/within-limit.go", b"");
        project.file("a/b/c/d/e/f/g/h/i/too-deep.rs", b"");
        let result = detect(&project.0);
        assert_eq!(result.incomplete_reasons, [IncompleteReason::DepthLimit]);
        assert_eq!(result.technologies.len(), 1);
        assert_eq!(result.technologies[0].name, "Go");
        assert_eq!(
            native::detect_with_limit(&project.0, 1).incomplete_reasons,
            [IncompleteReason::EntryLimit]
        );

        let wide = Fixture::new();
        for index in 0..256 {
            fs::create_dir(wide.0.join(format!("dir-{index}"))).unwrap();
        }
        assert_eq!(
            detect(&wide.0).incomplete_reasons,
            [IncompleteReason::DirectoryLimit]
        );
    }

    #[test]
    fn budgets_prioritize_root_evidence_and_source_over_assets() {
        let project = Fixture::new();
        project.file("Cargo.toml", b"");
        project.file("src/app.ts", b"");
        for index in 0..100 {
            project.file(&format!("assets/{index}.py"), b"");
        }
        let result = native::detect_with_limit(&project.0, 16);
        assert_eq!(result.incomplete_reasons, [IncompleteReason::EntryLimit]);
        assert_eq!(
            result
                .technologies
                .iter()
                .map(|tech| tech.name)
                .collect::<Vec<_>>(),
            ["Python", "Rust", "TypeScript"]
        );
    }

    #[test]
    fn generated_and_cache_directories_do_not_consume_scan_depth() {
        let project = Fixture::new();
        for dir in ["cache", "build-cache", "generated", "_build", "tmp"] {
            project.file(&format!("{dir}/a/b/c/d/e/f/g/h/i/generated.rs"), b"");
        }
        project.file("apps/web/src/app/settings/profile/ui/view.tsx", b"");
        let result = detect(&project.0);
        assert!(result.incomplete_reasons.is_empty());
        assert_eq!(result.technologies.len(), 1);
        assert_eq!(result.technologies[0].name, "TypeScript");
    }

    #[test]
    fn registry_lookup_accepts_ids_and_rejects_unregistered_paths() {
        use crate::services::project;
        let fixture = Fixture::new();
        let directory = fixture.0.join("registered");
        fs::create_dir(&directory).unwrap();
        let file = fixture.0.join("registry/projects.json");
        project::register(&file, &directory, "Registered").unwrap();
        assert_eq!(project::registered_path(&file, "1").unwrap(), directory);
        assert!(project::registered_path(&file, directory.to_str().unwrap()).is_err());
        project::remove(&file, "1").unwrap();
        assert!(project::registered_path(&file, "1").is_err());
    }
}

#[cfg(all(test, any(target_os = "macos", target_os = "linux")))]
mod stack_tests {
    use super::tests::Fixture as Project;
    use super::*;
    use std::os::unix::fs::symlink;

    fn has(items: &[Technology], name: &str, confidence: Confidence) -> bool {
        items
            .iter()
            .any(|item| item.name == name && item.confidence == confidence)
    }

    #[test]
    fn finds_frontend_backend_desktop_and_mobile_frameworks_in_manifests() {
        let project = Project::new();
        project.file("apps/web/package.json", br#"{
          "dependencies":{"react":"1","next":"1","vue":"1","nuxt":"1","@angular/core":"1","svelte":"1"},
          "devDependencies":{"@sveltejs/kit":"1","vite":"1","@nestjs/core":"1","express":"1","fastify":"1"},
          "optionalDependencies":{"electron":"1","react-native":"1","expo":"1"},
          "peerDependencies":{"@tauri-apps/api":"1"}
        }"#);
        project.file("apps/api/pyproject.toml", b"[project]\ndependencies = ['fastapi[standard]>=1', 'Django>=5']\n[project.optional-dependencies]\nweb = ['Flask>=3']\n");
        project.file(
            "apps/shop/composer.json",
            br#"{"require":{"laravel/framework":"^12"}}"#,
        );
        project.file("apps/spring/pom.xml", br#"<project xmlns="http://maven.apache.org/POM/4.0.0">
          <parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId></parent>
        </project>"#);
        project.file(
            "apps/flutter/pubspec.yaml",
            b"name: app\ndependencies:\n  flutter:\n    sdk: flutter\n",
        );
        let scan = detect(&project.0);
        for name in [
            "React",
            "Next.js",
            "Vue",
            "Nuxt",
            "Angular",
            "Svelte",
            "SvelteKit",
            "Vite",
            "NestJS",
            "Express",
            "Fastify",
            "FastAPI",
            "Django",
            "Flask",
            "Laravel",
            "Spring Boot",
            "Tauri",
            "Electron",
            "React Native",
            "Expo",
        ] {
            assert!(has(&scan.frameworks, name, Confidence::Confirmed), "{name}");
        }
        assert!(has(&scan.frameworks, "Flutter", Confidence::Possible));
        assert_eq!(scan.frameworks.len(), 21);
        assert!(scan.incomplete_reasons.is_empty());
    }

    #[test]
    fn distinct_monorepo_directories_can_use_all_supported_managers() {
        let project = Project::new();
        for (path, bytes) in [
            ("apps/npm/package-lock.json", &b""[..]),
            (
                "apps/pnpm/package.json",
                br#"{"packageManager":"pnpm@10.0.0"}"#,
            ),
            ("apps/yarn/yarn.lock", b""),
            ("apps/bun/bun.lockb", b""),
            (
                "apps/pip/requirements.txt",
                b"# pinned requirements\nFlask==3\n-r private-req.txt\n",
            ),
            (
                "apps/poetry/pyproject.toml",
                b"[tool.poetry]\n[tool.poetry.group.dev.dependencies]\ndjango = '^5'\n",
            ),
            ("apps/uv/uv.lock", b""),
            (
                "apps/rust/Cargo.toml",
                b"[workspace.dependencies]\nrenamed = { package = 'tauri', version = '2' }\n",
            ),
            ("apps/php/composer.lock", b""),
            ("apps/go/go.mod", b""),
            (
                "apps/maven/pom.xml",
                b"<project><modelVersion>4.0.0</modelVersion></project>",
            ),
            ("apps/gradle/gradle.lockfile", b""),
        ] {
            project.file(path, bytes);
        }
        let scan = detect(&project.0);
        for name in [
            "npm",
            "pnpm",
            "Yarn",
            "Bun",
            "Poetry",
            "uv",
            "Cargo",
            "Composer",
            "Go modules",
            "Maven",
            "Gradle",
        ] {
            assert!(
                has(&scan.package_managers, name, Confidence::Confirmed),
                "{name}"
            );
        }
        assert!(has(&scan.package_managers, "pip", Confidence::Possible));
        assert_eq!(scan.package_managers.len(), 12);
        assert!(has(&scan.frameworks, "Tauri", Confidence::Confirmed));
        assert!(has(&scan.frameworks, "Django", Confidence::Confirmed));
        assert!(has(&scan.frameworks, "Flask", Confidence::Confirmed));
        assert!(scan.incomplete_reasons.is_empty());
    }

    #[test]
    fn conflicting_lockfiles_and_declarations_are_scoped_to_one_directory() {
        let project = Project::new();
        project.file("apps/web/package-lock.json", b"");
        project.file(
            "apps/web/package.json",
            br#"{"packageManager":"pnpm@9","scripts":{"start":"next dev"}}"#,
        );
        project.file("apps/mobile/yarn.lock", b"");
        project.file(
            "apps/mobile/react-native.config.js",
            b"throw new Error('never evaluate');",
        );
        project.file(
            "apps/other/vite.config.ts",
            b"throw new Error('never evaluate');",
        );
        let scan = detect(&project.0);
        assert!(has(&scan.package_managers, "npm", Confidence::Conflicting));
        assert!(has(&scan.package_managers, "pnpm", Confidence::Conflicting));
        assert!(has(&scan.package_managers, "Yarn", Confidence::Confirmed));
        assert!(has(&scan.frameworks, "React Native", Confidence::Possible));
        assert!(has(&scan.frameworks, "Vite", Confidence::Possible));
        assert!(scan.frameworks.iter().all(|tech| tech.name != "Next.js"));
    }

    #[test]
    fn malformed_and_oversized_manifests_preserve_valid_partial_results() {
        let project = Project::new();
        project.file("bad/package.json", br#"{"dependencies":{"react":"1""#);
        project.file(
            "bad/pyproject.toml",
            b"[project\ndependencies = ['fastapi']",
        );
        project.file(
            "bad/pom.xml",
            b"<!DOCTYPE project SYSTEM 'file:///outside'><project></project>",
        );
        project.file("large/composer.json", &vec![b' '; 128 * 1024 + 1]);
        project.file("valid/package.json", br#"{"dependencies":{"vite":"1"}}"#);
        let scan = detect(&project.0);
        assert_eq!(
            scan.incomplete_reasons,
            [
                IncompleteReason::ManifestTooLarge,
                IncompleteReason::MalformedManifest
            ]
        );
        assert_eq!(scan.frameworks.len(), 1);
        assert!(has(&scan.frameworks, "Vite", Confidence::Confirmed));
    }

    #[test]
    fn does_not_follow_manifest_or_lockfile_symlinks_or_read_unlisted_files() {
        let project = Project::new();
        let outside = Project::new();
        outside.file("package.json", br#"{"dependencies":{"next":"1"}}"#);
        outside.file("pnpm-lock.yaml", b"");
        symlink(
            outside.0.join("package.json"),
            project.0.join("package.json"),
        )
        .unwrap();
        symlink(
            outside.0.join("pnpm-lock.yaml"),
            project.0.join("pnpm-lock.yaml"),
        )
        .unwrap();
        project.file(".env", br#"{"dependencies":{"electron":"1"}}"#);
        project.file("tsconfig.json", br#"{"dependencies":{"react":"1"}}"#);
        project.file(
            "pubspec.yaml",
            b"dependencies:\n  something:\n    flutter:\n      sdk: flutter\n",
        );
        let scan = detect(&project.0);
        assert!(scan.frameworks.is_empty());
        assert!(scan.package_managers.is_empty());
        assert!(scan.incomplete_reasons.is_empty());
    }

    #[test]
    fn manifest_open_budget_keeps_source_detection_available() {
        let project = Project::new();
        for index in 0..99 {
            project.file(&format!("packages/app-{index:02}/package.json"), b"{}");
        }
        project.file("z-last/app.ts", b"");
        let scan = detect(&project.0);
        assert_eq!(
            scan.incomplete_reasons,
            [IncompleteReason::ManifestBudgetLimit]
        );
        assert!(has(&scan.technologies, "TypeScript", Confidence::Confirmed));
    }
}
