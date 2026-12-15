use serde::Serialize;
use std::path::{Path, PathBuf};

pub const RESULT_LIMIT: usize = 250;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub path: PathBuf,
    pub name: String,
    markers: Vec<&'static str>,
    already_registered: bool,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scan {
    pub candidates: Vec<Candidate>,
    truncated: bool,
    skipped: usize,
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(super) mod native {
    use super::*;
    use std::{
        collections::HashSet,
        ffi::{CStr, CString, OsStr},
        io,
        os::{
            fd::{AsRawFd, FromRawFd, OwnedFd, RawFd},
            unix::ffi::OsStrExt,
        },
        path::Component,
    };

    const MARKERS: [&str; 7] = [
        ".git",
        "package.json",
        "Cargo.toml",
        "pyproject.toml",
        "go.mod",
        "pom.xml",
        "composer.json",
    ];

    struct Limits {
        depth: usize,
        directories: usize,
        entries: usize,
        results: usize,
    }

    pub(crate) fn open_dir(parent: RawFd, name: &OsStr) -> io::Result<OwnedFd> {
        let name = CString::new(name.as_bytes())?;
        // The name is NUL-terminated and the caller keeps the parent descriptor open.
        let fd = unsafe {
            libc::openat(
                parent,
                name.as_ptr(),
                libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
            )
        };
        if fd < 0 {
            return Err(io::Error::last_os_error());
        }
        // A successful openat transfers ownership of a fresh descriptor.
        Ok(unsafe { OwnedFd::from_raw_fd(fd) })
    }

    pub fn open_absolute(path: &Path) -> io::Result<OwnedFd> {
        if !path.is_absolute() {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let mut directory = open_dir(libc::AT_FDCWD, OsStr::new("/"))?;
        for component in path.components().skip(1) {
            let Component::Normal(name) = component else {
                return Err(io::ErrorKind::InvalidInput.into());
            };
            directory = open_dir(directory.as_raw_fd(), name)?;
        }
        Ok(directory)
    }

    fn descriptor_path(directory: &OwnedFd) -> io::Result<PathBuf> {
        #[cfg(target_os = "macos")]
        {
            let mut buffer = [0u8; libc::MAXPATHLEN as usize];
            // F_GETPATH writes a terminated path into a writable MAXPATHLEN buffer.
            if unsafe { libc::fcntl(directory.as_raw_fd(), libc::F_GETPATH, buffer.as_mut_ptr()) }
                < 0
            {
                return Err(io::Error::last_os_error());
            }
            let path = CStr::from_bytes_until_nul(&buffer).map_err(io::Error::other)?;
            Ok(PathBuf::from(OsStr::from_bytes(path.to_bytes())))
        }
        #[cfg(target_os = "linux")]
        {
            std::fs::read_link(format!("/proc/self/fd/{}", directory.as_raw_fd()))
        }
    }

    pub(crate) struct Directory(*mut libc::DIR);

    impl Directory {
        pub(crate) fn new(fd: OwnedFd) -> io::Result<Self> {
            // fdopendir takes ownership only on success.
            let stream = unsafe { libc::fdopendir(fd.as_raw_fd()) };
            if stream.is_null() {
                return Err(io::Error::last_os_error());
            }
            std::mem::forget(fd);
            Ok(Self(stream))
        }

        pub(crate) fn next(&mut self) -> io::Result<Option<(&CStr, u8)>> {
            // readdir leaves errno unchanged at EOF. Reset the thread-local value first.
            unsafe {
                #[cfg(target_os = "macos")]
                let errno = libc::__error();
                #[cfg(target_os = "linux")]
                let errno = libc::__errno_location();
                *errno = 0;
                let entry = libc::readdir(self.0);
                if entry.is_null() {
                    return if *errno == 0 {
                        Ok(None)
                    } else {
                        Err(io::Error::from_raw_os_error(*errno))
                    };
                }
                // The name is terminated and stays valid until the next readdir call.
                Ok(Some((
                    CStr::from_ptr((*entry).d_name.as_ptr()),
                    (*entry).d_type,
                )))
            }
        }
    }

    impl Drop for Directory {
        fn drop(&mut self) {
            // This wrapper unconditionally owns the stream after fdopendir succeeds.
            unsafe { libc::closedir(self.0) };
        }
    }

    pub(crate) fn entry_kind(fd: RawFd, name: &CStr) -> Option<libc::mode_t> {
        let mut stat = std::mem::MaybeUninit::<libc::stat>::uninit();
        // fstatat writes a full stat on success and does not resolve a symlink entry.
        let result = unsafe {
            libc::fstatat(
                fd,
                name.as_ptr(),
                stat.as_mut_ptr(),
                libc::AT_SYMLINK_NOFOLLOW,
            )
        };
        (result == 0).then(|| unsafe { stat.assume_init() }.st_mode & libc::S_IFMT)
    }

    pub(crate) fn excluded(name: &[u8]) -> bool {
        name.starts_with(b".")
            || matches!(
                name,
                b"node_modules"
                    | b"vendor"
                    | b"target"
                    | b"dist"
                    | b"build"
                    | b"out"
                    | b"coverage"
                    | b"__pycache__"
                    | b"venv"
                    | b"site-packages"
                    | b"Pods"
                    | b"DerivedData"
                    | b"bin"
                    | b"obj"
            )
    }

    struct Walker<'a> {
        limits: Limits,
        include_nested: bool,
        registered: &'a HashSet<PathBuf>,
        seen: HashSet<PathBuf>,
        visited: usize,
        entries: usize,
        scan: Scan,
    }

    impl Walker<'_> {
        fn visit(&mut self, fd: OwnedFd, path: PathBuf, depth: usize) {
            let raw = fd.as_raw_fd();
            let Ok(mut directory) = Directory::new(fd) else {
                self.scan.skipped += 1;
                return;
            };

            let markers: Vec<_> = MARKERS
                .into_iter()
                .filter(|marker| {
                    let name = CString::new(*marker).expect("fixed marker contains no NUL");
                    let kind = entry_kind(raw, &name);
                    kind == Some(libc::S_IFREG)
                        || (*marker == ".git" && kind == Some(libc::S_IFDIR))
                })
                .collect();
            let is_project = !markers.is_empty();
            if is_project && self.seen.insert(path.clone()) {
                if self.scan.candidates.len() == self.limits.results {
                    self.scan.truncated = true;
                    return;
                }
                self.scan.candidates.push(Candidate {
                    name: super::super::project::default_name(&path),
                    already_registered: self.registered.contains(&path),
                    path: path.clone(),
                    markers,
                });
            }

            if is_project && !self.include_nested {
                return;
            }

            loop {
                let (name, kind) = match directory.next() {
                    Ok(Some(entry)) => entry,
                    Ok(None) => break,
                    Err(_) => {
                        self.scan.skipped += 1;
                        break;
                    }
                };
                if self.entries == self.limits.entries
                    || self.scan.candidates.len() == self.limits.results
                {
                    self.scan.truncated = true;
                    break;
                }
                self.entries += 1;
                if excluded(name.to_bytes())
                    || !(kind == libc::DT_DIR
                        || (kind == libc::DT_UNKNOWN
                            && entry_kind(raw, name) == Some(libc::S_IFDIR)))
                {
                    continue;
                }
                if depth == self.limits.depth {
                    self.scan.truncated = true;
                    continue;
                }
                if self.visited == self.limits.directories {
                    self.scan.truncated = true;
                    break;
                }
                let Ok(name) = name.to_str() else {
                    self.scan.skipped += 1;
                    continue;
                };
                self.visited += 1;
                match open_dir(raw, OsStr::new(name)) {
                    Ok(child) => self.visit(child, path.join(name), depth + 1),
                    Err(_) => self.scan.skipped += 1,
                }
            }
        }
    }

    fn scan_with_limits(
        root: &Path,
        registered: &HashSet<PathBuf>,
        limits: Limits,
        include_nested: bool,
    ) -> Result<Scan, String> {
        let directory = open_absolute(root)
            .map_err(|error| format!("Could not open the scan directory: {error}"))?;
        let root =
            descriptor_path(&directory).map_err(|_| "Could not resolve the scan directory.")?;
        if root.to_str().is_none() {
            return Err("The selected directory cannot be represented as Unicode.".into());
        }
        let mut walker = Walker {
            limits,
            include_nested,
            registered,
            seen: HashSet::new(),
            visited: 1,
            entries: 0,
            scan: Scan::default(),
        };
        walker.visit(directory, root, 0);
        walker
            .scan
            .candidates
            .sort_unstable_by(|a, b| a.path.cmp(&b.path));
        Ok(walker.scan)
    }

    pub fn scan(
        root: &Path,
        registered: &HashSet<PathBuf>,
        include_nested: bool,
    ) -> Result<Scan, String> {
        scan_with_limits(
            root,
            registered,
            Limits {
                depth: 5,
                directories: 2_000,
                entries: 25_000,
                results: RESULT_LIMIT,
            },
            include_nested,
        )
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        use crate::services::project;
        use std::{
            collections::HashMap,
            fs,
            os::unix::fs::{PermissionsExt, symlink},
            sync::atomic::{AtomicUsize, Ordering},
        };

        struct Fixture(PathBuf);

        impl Fixture {
            fn new() -> Self {
                static NEXT: AtomicUsize = AtomicUsize::new(0);
                let temp = std::env::temp_dir().canonicalize().unwrap();
                loop {
                    let path = temp.join(format!(
                        "devapsis-discovery-{}-{}",
                        std::process::id(),
                        NEXT.fetch_add(1, Ordering::Relaxed)
                    ));
                    match fs::create_dir(&path) {
                        Ok(()) => return Self(path),
                        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                        Err(error) => panic!("could not create discovery fixture: {error}"),
                    }
                }
            }

            fn project(&self, name: &str, marker: &str) -> PathBuf {
                let path = self.0.join(name);
                fs::create_dir_all(&path).unwrap();
                fs::write(path.join(marker), b"malformed fixture").unwrap();
                path
            }
        }

        impl Drop for Fixture {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }

        fn paths(scan: &Scan) -> Vec<&Path> {
            scan.candidates
                .iter()
                .map(|candidate| candidate.path.as_path())
                .collect()
        }

        #[test]
        fn discovers_all_markers_and_deduplicates_by_path() {
            let fixture = Fixture::new();
            let registered = fixture.project("registered", "go.mod");
            let nested = fixture.project("parent/nested", "composer.json");
            for marker in MARKERS.into_iter().filter(|marker| *marker != ".git") {
                fs::write(fixture.0.join(marker), b"invalid content").unwrap();
            }
            fs::create_dir(fixture.0.join(".git")).unwrap();
            let scan = scan(&fixture.0, &HashSet::from([registered.clone()]), true).unwrap();
            assert_eq!(paths(&scan), [fixture.0.as_path(), &nested, &registered]);
            assert_eq!(scan.candidates[0].markers, MARKERS);
            assert!(scan.candidates[2].already_registered);
            assert!(!scan.truncated);
        }

        #[test]
        fn nested_projects_are_opt_in_even_below_registered_roots() {
            let fixture = Fixture::new();
            let parent = fixture.project("parent", "package.json");
            let nested = fixture.project("parent/nested", "Cargo.toml");
            let sibling = fixture.project("sibling", "go.mod");
            let registered = HashSet::from([parent.clone()]);

            let default_scan = scan(&fixture.0, &registered, false).unwrap();
            assert_eq!(paths(&default_scan), [parent.as_path(), &sibling]);
            assert!(default_scan.candidates[0].already_registered);
            assert!(!default_scan.truncated);

            let nested_scan = scan(&fixture.0, &registered, true).unwrap();
            assert_eq!(paths(&nested_scan), [parent.as_path(), &nested, &sibling]);

            let root_scan = scan(&parent, &registered, false).unwrap();
            assert_eq!(paths(&root_scan), [parent.as_path()]);
            assert!(!root_scan.truncated);
        }

        #[test]
        fn ignores_hidden_dependency_artifact_and_symlink_entries() {
            let fixture = Fixture::new();
            let outside = Fixture::new();
            let external = outside.project("external", "Cargo.toml");
            for directory in [
                ".hidden",
                "node_modules",
                "vendor",
                "target",
                "dist",
                "build",
                "coverage",
            ] {
                fixture.project(directory, "package.json");
            }
            let real = fixture.project("real", "pyproject.toml");
            fs::create_dir(fixture.0.join("fake")).unwrap();
            fs::create_dir(fixture.0.join("manifest-directory")).unwrap();
            fs::create_dir(fixture.0.join("manifest-directory/Cargo.toml")).unwrap();
            symlink(&external, fixture.0.join("outside")).unwrap();
            symlink(&real, fixture.0.join("alias")).unwrap();
            symlink(
                external.join("Cargo.toml"),
                fixture.0.join("fake/Cargo.toml"),
            )
            .unwrap();
            symlink(&fixture.0, real.join("cycle")).unwrap();
            let scan_result = scan(&fixture.0, &HashSet::new(), false).unwrap();
            assert_eq!(paths(&scan_result), [real.as_path()]);
            assert!(scan(&fixture.0.join("outside"), &HashSet::new(), false).is_err());
            assert!(scan(&fixture.0.join("outside/nested"), &HashSet::new(), false).is_err());
        }

        #[test]
        fn each_bound_reports_incomplete_results() {
            let fixture = Fixture::new();
            fixture.project("a", "Cargo.toml");
            fixture.project("b", "go.mod");
            for limits in [
                Limits {
                    depth: 0,
                    directories: 20,
                    entries: 100,
                    results: 10,
                },
                Limits {
                    depth: 5,
                    directories: 1,
                    entries: 100,
                    results: 10,
                },
                Limits {
                    depth: 5,
                    directories: 20,
                    entries: 1,
                    results: 10,
                },
                Limits {
                    depth: 5,
                    directories: 20,
                    entries: 100,
                    results: 1,
                },
            ] {
                let result = scan_with_limits(&fixture.0, &HashSet::new(), limits, true).unwrap();
                assert!(result.truncated);
                assert!(result.candidates.len() <= 1);
            }
        }

        #[test]
        fn inaccessible_child_does_not_hide_accessible_siblings() {
            let fixture = Fixture::new();
            let accessible = fixture.project("accessible", "go.mod");
            let denied = fixture.project("denied", "go.mod");
            fs::set_permissions(&denied, fs::Permissions::from_mode(0o000)).unwrap();
            let access_denied = open_absolute(&denied).is_err();
            let result = scan(&fixture.0, &HashSet::new(), false);
            fs::set_permissions(&denied, fs::Permissions::from_mode(0o700)).unwrap();
            let result = result.unwrap();
            assert!(paths(&result).contains(&accessible.as_path()));
            if access_denied {
                assert_eq!(paths(&result), [accessible.as_path()]);
                assert_eq!(result.skipped, 1);
            }
        }

        #[test]
        fn bulk_registration_uses_preview_and_preserves_partial_success() {
            let fixture = Fixture::new();
            let outside = Fixture::new();
            let good = fixture.project("accepted", "Cargo.toml");
            let unselected = fixture.project("unselected", "go.mod");
            let changed = fixture.project("changed", "go.mod");
            let foreign = outside.project("foreign", "go.mod");
            let file = outside.0.join("registry/projects.json");
            let preview: HashMap<_, _> = scan(&fixture.0, &HashSet::new(), false)
                .unwrap()
                .candidates
                .into_iter()
                .map(|candidate| (candidate.path, candidate.name))
                .collect();
            assert!(project::registered_paths(&file).unwrap().is_empty());
            fs::rename(&changed, fixture.0.join("moved")).unwrap();
            symlink(&foreign, &changed).unwrap();
            let result = project::register_discovered(
                &file,
                vec![good.clone(), changed, foreign, good.clone()],
                &preview,
            )
            .unwrap();
            assert_eq!(result.len(), 4);
            assert_eq!(result[0].error, None);
            assert!(result[1..].iter().all(|entry| entry.error.is_some()));
            assert_eq!(
                project::registered_paths(&file).unwrap(),
                HashSet::from([good])
            );
            assert!(unselected.join("go.mod").is_file());
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
pub use native::scan;

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub fn scan(_: &Path, _: &std::collections::HashSet<PathBuf>, _: bool) -> Result<Scan, String> {
    Err("Project discovery is unavailable on this platform.".into())
}

pub fn validate_candidate(path: &Path) -> Result<(), String> {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        native::open_absolute(path)
            .map_err(|_| "The directory is missing, inaccessible or changed since discovery.")?;
        Ok(())
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        let _ = path;
        Err("Project discovery is unavailable on this platform.".into())
    }
}
