use serde::Serialize;
use std::path::Path;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Confidence {
    Possible,
    Confirmed,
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
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Detection {
    technologies: Vec<Technology>,
    unavailable: bool,
    incomplete_reasons: Vec<IncompleteReason>,
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod native {
    use super::*;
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
        evidence: BTreeMap<&'static str, Confidence>,
        incomplete_reasons: BTreeSet<IncompleteReason>,
    }

    impl Scanner {
        fn scan_dir(&mut self, fd: OwnedFd, depth: usize) {
            use IncompleteReason::*;

            let raw = fd.as_raw_fd();
            let Ok(mut directory) = Directory::new(fd) else {
                self.incomplete_reasons.insert(UnreadableEntries);
                return;
            };
            let mut children = Vec::new();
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
                    return;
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
                    Ok(child) => self.scan_dir(child, depth + 1),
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
            incomplete_reasons: BTreeSet::new(),
        };
        scanner.scan_dir(directory, 0);
        Detection {
            technologies: scanner
                .evidence
                .into_iter()
                .map(|(name, confidence)| Technology { name, confidence })
                .collect(),
            unavailable: false,
            incomplete_reasons: scanner.incomplete_reasons.into_iter().collect(),
        }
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

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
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

        fn file(&self, path: &str, contents: &[u8]) {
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
