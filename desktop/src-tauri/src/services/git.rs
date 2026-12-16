use serde::{Deserialize, Serialize};
use std::path::Path;

const WORKER_FLAG: &str = "--devapsis-inspect-git";

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Inspection {
    Repository { repository: Snapshot },
    NotRepository,
    Unavailable,
    Failed,
    TimedOut,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    head: Head,
    working_tree: WorkingTree,
    upstream: Option<Divergence>,
    latest_commit: Option<Commit>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
enum Head {
    Branch { name: String },
    Detached,
    Unborn { name: String },
}

#[derive(Debug, Default, Deserialize, PartialEq, Serialize)]
struct WorkingTree {
    staged: usize,
    modified: usize,
    untracked: usize,
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
struct Divergence {
    ahead: usize,
    behind: usize,
}

#[derive(Debug, Deserialize, Serialize)]
struct Commit {
    hash: String,
    subject: String,
    timestamp: i64,
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod native {
    use super::*;
    use git2::{ConfigLevel, ErrorCode, Repository, RepositoryOpenFlags, Status, StatusOptions};
    use std::{
        ffi::OsStr,
        fs::{self, OpenOptions},
        io::{self, Read},
        os::{fd::AsRawFd, unix::fs::OpenOptionsExt},
        path::PathBuf,
        process::{Child, Command, Stdio},
        thread,
        time::{Duration, Instant},
    };

    const MAX_RESPONSE: u64 = 8192;
    const DEADLINE: Duration = Duration::from_secs(3);

    pub fn inspect(root: &Path) -> Inspection {
        let Ok(executable) = std::env::current_exe() else {
            return Inspection::Failed;
        };
        let Ok(mut child) = Command::new(executable)
            .arg(WORKER_FLAG)
            .arg(root)
            .env_clear()
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
        else {
            return Inspection::Failed;
        };
        finish_worker(&mut child, DEADLINE)
    }

    fn finish_worker(child: &mut Child, timeout: Duration) -> Inspection {
        let result = read_worker_response(child, timeout);
        if !matches!(child.try_wait(), Ok(Some(_))) {
            let _ = child.kill();
            let _ = child.wait();
        }
        result
    }

    fn read_worker_response(child: &mut Child, timeout: Duration) -> Inspection {
        let Some(mut output) = child.stdout.take() else {
            return Inspection::Failed;
        };
        let fd = output.as_raw_fd();
        // SAFETY: output owns fd for this call. fcntl changes only its status flags.
        let nonblocking = unsafe {
            let flags = libc::fcntl(fd, libc::F_GETFL);
            flags >= 0 && libc::fcntl(fd, libc::F_SETFL, flags | libc::O_NONBLOCK) == 0
        };
        if !nonblocking {
            return Inspection::Failed;
        }
        let deadline = Instant::now() + timeout;
        let mut data = Vec::new();
        let mut eof = false;
        let mut buffer = [0; 4096];
        while Instant::now() < deadline {
            if !eof {
                match output.read(&mut buffer) {
                    Ok(0) => eof = true,
                    Ok(count) => {
                        if (data.len() + count) as u64 > MAX_RESPONSE {
                            return Inspection::Failed;
                        }
                        data.extend_from_slice(&buffer[..count]);
                        continue;
                    }
                    Err(error)
                        if matches!(
                            error.kind(),
                            io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted
                        ) => {}
                    Err(_) => return Inspection::Failed,
                }
            }
            match child.try_wait() {
                Ok(Some(status)) if !status.success() => return Inspection::Failed,
                Ok(Some(_)) if eof => {
                    return serde_json::from_slice(&data).unwrap_or(Inspection::Failed);
                }
                Ok(_) => thread::sleep(Duration::from_millis(10)),
                Err(_) => return Inspection::Failed,
            }
        }
        Inspection::TimedOut
    }

    pub fn worker_inspect(root: &Path) -> Inspection {
        // This runs before Tauri starts, in a dedicated process with no other libgit2 callers.
        let isolated = unsafe {
            [
                ConfigLevel::System,
                ConfigLevel::Global,
                ConfigLevel::XDG,
                ConfigLevel::ProgramData,
            ]
            .into_iter()
            .all(|level| git2::opts::set_search_path(level, "").is_ok())
        };
        if !isolated {
            return Inspection::Failed;
        }
        local_snapshot(root)
    }

    fn read_metadata(path: &Path, limit: u64) -> io::Result<String> {
        let file = OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_CLOEXEC | libc::O_NOFOLLOW | libc::O_NONBLOCK)
            .open(path)?;
        if !file.metadata()?.is_file() {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let mut value = String::new();
        file.take(limit + 1).read_to_string(&mut value)?;
        if value.len() as u64 > limit {
            return Err(io::ErrorKind::InvalidData.into());
        }
        Ok(value)
    }

    fn secure_directory(path: &Path) -> io::Result<()> {
        crate::services::discovery::native::open_absolute(path).map(|_| ())
    }

    fn canonical_directory(path: &Path) -> io::Result<PathBuf> {
        let canonical = path.canonicalize()?;
        secure_directory(&canonical)?;
        Ok(canonical)
    }

    fn linked_admin(root: &Path, marker: &Path) -> io::Result<(PathBuf, PathBuf)> {
        let pointer = read_metadata(marker, 4096)?;
        let target = pointer
            .strip_prefix("gitdir: ")
            .ok_or(io::ErrorKind::InvalidData)?;
        let target = canonical_directory(&root.join(target.trim_end()))?;
        let worktrees = target
            .parent()
            .filter(|parent| parent.file_name() == Some(OsStr::new("worktrees")))
            .ok_or(io::ErrorKind::InvalidData)?;
        let common = worktrees
            .parent()
            .ok_or(io::ErrorKind::InvalidData)?
            .to_owned();
        let backlink = read_metadata(&target.join("gitdir"), 4096)?;
        let common_pointer = read_metadata(&target.join("commondir"), 4096)?;
        if target.join(backlink.trim_end()).canonicalize()? != marker
            || canonical_directory(&target.join(common_pointer.trim_end()))? != common
        {
            return Err(io::ErrorKind::InvalidData.into());
        }
        Ok((target, common))
    }

    fn unsafe_config_line(line: &str) -> bool {
        let line = line.trim_start_matches(['\u{feff}', ' ', '\t']);
        if let Some(section) = line.strip_prefix('[') {
            // Git's include sections also support a deprecated dotted subsection syntax.
            return section
                .trim_start()
                .to_ascii_lowercase()
                .starts_with("include");
        }
        let key = line
            .split(|c: char| c.is_ascii_whitespace() || c == '=')
            .next()
            .unwrap_or_default();
        key.eq_ignore_ascii_case("attributesfile") || key.eq_ignore_ascii_case("excludesfile")
    }

    fn validate_metadata(admin: &Path, common: &Path) -> io::Result<()> {
        for config in [common.join("config"), admin.join("config.worktree")] {
            match read_metadata(&config, 256 * 1024) {
                Ok(contents) if contents.lines().any(unsafe_config_line) => {
                    return Err(io::ErrorKind::InvalidData.into());
                }
                Ok(_) => {}
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(error),
            }
        }
        for path in [
            admin.join("HEAD"),
            admin.join("index"),
            common.join("packed-refs"),
            common.join("objects"),
            common.join("objects/info"),
            common.join("objects/pack"),
            common.join("refs"),
            common.join("info"),
        ] {
            if fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_symlink()) {
                return Err(io::ErrorKind::InvalidData.into());
            }
        }
        match fs::symlink_metadata(common.join("objects/info/alternates")) {
            Ok(_) => Err(io::ErrorKind::InvalidData.into()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error),
        }
    }

    pub(super) fn local_snapshot(root: &Path) -> Inspection {
        if secure_directory(root).is_err() {
            return Inspection::Unavailable;
        }
        let marker = root.join(".git");
        let (admin, common) = match fs::symlink_metadata(&marker) {
            Ok(metadata) if metadata.is_dir() => (marker.clone(), marker),
            Ok(metadata) if metadata.is_file() => match linked_admin(root, &marker) {
                Ok(paths) => paths,
                Err(_) => return Inspection::Failed,
            },
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return Inspection::NotRepository;
            }
            _ => return Inspection::Failed,
        };
        if validate_metadata(&admin, &common).is_err() {
            return Inspection::Failed;
        }
        let flags = RepositoryOpenFlags::NO_SEARCH | RepositoryOpenFlags::NO_DOTGIT;
        let Ok(repository) = Repository::open_ext(&admin, flags, std::iter::empty::<&OsStr>())
        else {
            return Inspection::Failed;
        };
        if repository
            .workdir()
            .and_then(|path| path.canonicalize().ok())
            .as_deref()
            != Some(root)
            || repository.path().canonicalize().ok().as_deref() != Some(admin.as_path())
            || repository.commondir().canonicalize().ok().as_deref() != Some(common.as_path())
        {
            return Inspection::Failed;
        }
        match snapshot(&repository) {
            Ok(repository) => Inspection::Repository { repository },
            Err(_) => Inspection::Failed,
        }
    }

    fn label(value: &str, limit: usize) -> String {
        value
            .chars()
            .filter(|c| !c.is_control())
            .take(limit)
            .collect()
    }

    fn snapshot(repo: &Repository) -> Result<Snapshot, git2::Error> {
        let (head, latest_commit, upstream) = match repo.head() {
            Ok(reference) => {
                let commit = reference.peel_to_commit()?;
                let head = if repo.head_detached()? {
                    Head::Detached
                } else {
                    Head::Branch {
                        name: label(reference.shorthand().unwrap_or("Unknown"), 128),
                    }
                };
                let upstream = if let Head::Branch { .. } = &head {
                    let branch = git2::Branch::wrap(reference);
                    match branch.upstream() {
                        Ok(remote) => {
                            let remote = remote.get().peel_to_commit()?;
                            let (ahead, behind) =
                                repo.graph_ahead_behind(commit.id(), remote.id())?;
                            Some(Divergence { ahead, behind })
                        }
                        Err(error) if error.code() == ErrorCode::NotFound => None,
                        Err(error) => return Err(error),
                    }
                } else {
                    None
                };
                let latest = Commit {
                    hash: commit.id().to_string(),
                    subject: label(commit.summary().ok().flatten().unwrap_or(""), 240),
                    timestamp: commit.time().seconds(),
                };
                (head, Some(latest), upstream)
            }
            Err(error) if error.code() == ErrorCode::UnbornBranch => {
                let reference = repo.find_reference("HEAD")?;
                let name = reference
                    .symbolic_target()?
                    .and_then(|target| target.strip_prefix("refs/heads/"))
                    .ok_or(error)?;
                (
                    Head::Unborn {
                        name: label(name, 128),
                    },
                    None,
                    None,
                )
            }
            Err(error) => return Err(error),
        };
        let mut options = StatusOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .exclude_submodules(true)
            .include_ignored(false)
            .update_index(false);
        let mut working_tree = WorkingTree::default();
        for entry in repo.statuses(Some(&mut options))?.iter() {
            let status = entry.status();
            if status.intersects(
                Status::INDEX_NEW
                    | Status::INDEX_MODIFIED
                    | Status::INDEX_DELETED
                    | Status::INDEX_RENAMED
                    | Status::INDEX_TYPECHANGE,
            ) {
                working_tree.staged += 1;
            }
            if status.intersects(
                Status::WT_MODIFIED
                    | Status::WT_DELETED
                    | Status::WT_TYPECHANGE
                    | Status::WT_RENAMED
                    | Status::CONFLICTED,
            ) {
                working_tree.modified += 1;
            }
            if status.contains(Status::WT_NEW) {
                working_tree.untracked += 1;
            }
        }
        Ok(Snapshot {
            head,
            working_tree,
            upstream,
            latest_commit,
        })
    }
    #[cfg(test)]
    mod worker_tests {
        use super::*;

        #[test]
        fn worker_timeout_kills_and_reaps_the_child() {
            let mut child = Command::new("/bin/sleep")
                .arg("5")
                .stdout(Stdio::piped())
                .spawn()
                .unwrap();
            assert!(matches!(
                finish_worker(&mut child, Duration::from_millis(60)),
                Inspection::TimedOut
            ));
            assert!(child.try_wait().unwrap().is_some());
        }

        #[test]
        fn worker_stops_excess_output_before_deadline() {
            let mut child = Command::new("/usr/bin/yes")
                .stdout(Stdio::piped())
                .spawn()
                .unwrap();
            assert!(matches!(
                finish_worker(&mut child, DEADLINE),
                Inspection::Failed
            ));
            assert!(child.try_wait().unwrap().is_some());
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
pub use native::inspect;

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub fn inspect(_: &Path) -> Inspection {
    Inspection::Unavailable
}

pub fn run_worker() -> bool {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new(WORKER_FLAG)) {
        return false;
    }
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    let result = args
        .next()
        .filter(|_| args.next().is_none())
        .map_or(Inspection::Failed, |root| {
            native::worker_inspect(Path::new(&root))
        });
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    let result = Inspection::Unavailable;
    let _ = serde_json::to_writer(std::io::stdout().lock(), &result);
    true
}

#[cfg(all(test, any(target_os = "macos", target_os = "linux")))]
mod tests {
    use super::*;
    use git2::{Oid, Repository, RepositoryInitOptions, Signature};
    use std::{
        fs,
        path::PathBuf,
        sync::atomic::{AtomicUsize, Ordering},
    };

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let temp = std::env::temp_dir().canonicalize().unwrap();
            loop {
                let candidate = temp.join(format!(
                    "devapsis-git-{}-{}",
                    std::process::id(),
                    NEXT.fetch_add(1, Ordering::Relaxed)
                ));
                match fs::create_dir(&candidate) {
                    Ok(()) => return Self(candidate),
                    Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(error) => panic!("Could not create Git fixture: {error}"),
                }
            }
        }

        fn repo(&self) -> Repository {
            let mut options = RepositoryInitOptions::new();
            options.initial_head("main").external_template(false);
            Repository::init_opts(&self.0, &options).unwrap()
        }

        fn snapshot(&self) -> Snapshot {
            snapshot(&self.0)
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn snapshot(path: &Path) -> Snapshot {
        let result = native::local_snapshot(path);
        match result {
            Inspection::Repository { repository } => repository,
            other => panic!("Expected a repository snapshot, got {other:?}"),
        }
    }

    fn commit(repo: &Repository, update: Option<&str>, subject: &str, parent: Option<Oid>) -> Oid {
        let mut index = repo.index().unwrap();
        let tree_id = index.write_tree().unwrap();
        let tree = repo.find_tree(tree_id).unwrap();
        let author = Signature::now("Fixture", "fixture@example.invalid").unwrap();
        let parents: Vec<_> = parent
            .iter()
            .map(|id| repo.find_commit(*id).unwrap())
            .collect();
        repo.commit(
            update,
            &author,
            &author,
            subject,
            &tree,
            &parents.iter().collect::<Vec<_>>(),
        )
        .unwrap()
    }

    fn stage(repo: &Repository, name: &str) {
        let mut index = repo.index().unwrap();
        index.add_path(Path::new(name)).unwrap();
        index.write().unwrap();
    }

    #[test]
    fn clean_and_dirty_counts_and_latest_commit_do_not_change_index() {
        let fixture = Fixture::new();
        let repo = fixture.repo();
        fs::write(fixture.0.join("tracked"), "one").unwrap();
        stage(&repo, "tracked");
        let id = commit(&repo, Some("HEAD"), "Initial snapshot\n\nDetails", None);
        let clean = fixture.snapshot();
        assert!(matches!(clean.head, Head::Branch { name } if name == "main"));
        assert_eq!(clean.working_tree, WorkingTree::default());
        assert!(clean.upstream.is_none());
        let latest = clean.latest_commit.unwrap();
        assert_eq!(latest.hash, id.to_string());
        assert_eq!(latest.subject, "Initial snapshot");
        assert_eq!(
            latest.timestamp,
            repo.find_commit(id).unwrap().time().seconds()
        );

        fs::write(fixture.0.join("tracked"), "two").unwrap();
        stage(&repo, "tracked");
        fs::write(fixture.0.join("tracked"), "three").unwrap();
        fs::create_dir(fixture.0.join("new")).unwrap();
        fs::write(fixture.0.join("new/a"), "").unwrap();
        fs::write(fixture.0.join("new/b"), "").unwrap();
        let index = fixture.0.join(".git/index");
        let before = (
            fs::read(&index).unwrap(),
            fs::metadata(&index).unwrap().modified().unwrap(),
        );
        assert_eq!(
            fixture.snapshot().working_tree,
            WorkingTree {
                staged: 1,
                modified: 1,
                untracked: 2
            }
        );
        assert_eq!(
            before,
            (
                fs::read(&index).unwrap(),
                fs::metadata(&index).unwrap().modified().unwrap()
            )
        );
    }

    #[test]
    fn unborn_and_detached_heads_are_distinct() {
        let fixture = Fixture::new();
        let repo = fixture.repo();
        let unborn = fixture.snapshot();
        assert!(matches!(unborn.head, Head::Unborn { name } if name == "main"));
        assert!(unborn.latest_commit.is_none());
        let id = commit(&repo, Some("HEAD"), "Initial", None);
        repo.set_head_detached(id).unwrap();
        let detached = fixture.snapshot();
        assert!(matches!(detached.head, Head::Detached));
        assert!(detached.upstream.is_none());
        assert_eq!(detached.latest_commit.unwrap().hash, id.to_string());
    }

    #[test]
    fn reports_divergence_using_local_refs_and_handles_a_missing_tracking_ref() {
        let fixture = Fixture::new();
        let repo = fixture.repo();
        let first = commit(&repo, Some("HEAD"), "Initial", None);
        commit(&repo, Some("HEAD"), "Local change", Some(first));
        let remote1 = commit(&repo, None, "Remote change one", Some(first));
        let remote2 = commit(&repo, None, "Remote change two", Some(remote1));
        let mut config = repo.config().unwrap();
        config.set_str("branch.main.remote", "origin").unwrap();
        config
            .set_str("branch.main.merge", "refs/heads/main")
            .unwrap();
        config
            .set_str("remote.origin.url", "https://example.invalid/fixture")
            .unwrap();
        config
            .set_str("remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*")
            .unwrap();
        assert!(fixture.snapshot().upstream.is_none());
        repo.reference("refs/remotes/origin/main", remote2, false, "Fixture")
            .unwrap();
        assert_eq!(
            fixture.snapshot().upstream,
            Some(Divergence {
                ahead: 1,
                behind: 2
            })
        );
    }

    #[test]
    fn linked_worktree_uses_its_own_branch_and_working_tree() {
        let primary = Fixture::new();
        let worktrees = Fixture::new();
        let repo = primary.repo();
        let id = commit(&repo, Some("HEAD"), "First", None);
        let linked = worktrees.0.join("linked");
        repo.worktree("linked", &linked, None).unwrap();
        fs::write(linked.join("new"), "").unwrap();
        let result = snapshot(&linked);
        assert!(matches!(result.head, Head::Branch { name } if name == "linked"));
        assert_eq!(result.latest_commit.unwrap().hash, id.to_string());
        assert_eq!(result.working_tree.untracked, 1);
        assert_eq!(primary.snapshot().working_tree.untracked, 0);
    }

    #[test]
    fn denies_unverified_metadata_pointers_and_distinguishes_failures() {
        let fixture = Fixture::new();
        let source = Fixture::new();
        source.repo();
        let nested = source.0.join("nested");
        fs::create_dir(&nested).unwrap();
        assert!(matches!(
            native::local_snapshot(&nested),
            Inspection::NotRepository
        ));
        assert!(matches!(
            native::local_snapshot(&fixture.0.join("missing")),
            Inspection::Unavailable
        ));
        fs::write(
            fixture.0.join(".git"),
            format!("gitdir: {}\n", source.0.join(".git").display()),
        )
        .unwrap();
        assert!(matches!(
            native::local_snapshot(&fixture.0),
            Inspection::Failed
        ));
        let config = source.0.join(".git/config");
        fs::write(config, "[include]\npath = /outside\n").unwrap();
        assert!(matches!(
            native::local_snapshot(&source.0),
            Inspection::Failed
        ));
    }
}
