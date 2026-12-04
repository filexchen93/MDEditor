use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::UNIX_EPOCH,
};

static TEMP_FILE_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug)]
pub enum SaveError {
    Conflict,
    Io(io::Error),
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum SaveStage {
    TemporaryCreated,
    DataWritten,
    DataSynced,
    BeforeReplace,
    ReplaceRetry,
    AfterReplace,
}

impl std::fmt::Display for SaveError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Conflict => write!(
                formatter,
                "文件已被其他程序修改；为避免覆盖外部更改，本次保存已取消"
            ),
            Self::Io(error) => write!(formatter, "文件写入失败：{error}"),
        }
    }
}

impl From<io::Error> for SaveError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

fn modified_nanos(metadata: &fs::Metadata) -> io::Result<u128> {
    Ok(metadata
        .modified()?
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos())
}

fn content_hash(bytes: &[u8]) -> u64 {
    const OFFSET_BASIS: u64 = 0xcbf29ce484222325;
    const PRIME: u64 = 0x100000001b3;

    bytes.iter().fold(OFFSET_BASIS, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(PRIME)
    })
}

fn fingerprint(metadata: &fs::Metadata, bytes: &[u8]) -> io::Result<String> {
    Ok(format!(
        "{}:{}:{:016x}",
        metadata.len(),
        modified_nanos(metadata)?,
        content_hash(bytes)
    ))
}

pub fn read_document(path: &Path) -> io::Result<(Vec<u8>, String)> {
    read_document_with_limit(path, u64::MAX - 1)
}

pub(crate) fn read_document_with_limit(path: &Path, limit: u64) -> io::Result<(Vec<u8>, String)> {
    let metadata_before = fs::metadata(path)?;
    if metadata_before.len() > limit {
        return Err(io::Error::other("文档超过读取大小上限"));
    }
    let mut bytes = Vec::new();
    File::open(path)?
        .take(limit.saturating_add(1))
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(io::Error::other("文档超过读取大小上限"));
    }
    let metadata_after = fs::metadata(path)?;

    if bytes.len() as u64 != metadata_after.len()
        || metadata_before.len() != metadata_after.len()
        || modified_nanos(&metadata_before)? != modified_nanos(&metadata_after)?
    {
        return Err(io::Error::other("文件在读取过程中发生变化，请重试"));
    }

    let disk_fingerprint = fingerprint(&metadata_after, &bytes)?;
    Ok((bytes, disk_fingerprint))
}

pub(crate) fn prepare_document_rename(
    source: &Path,
    name: &str,
    expected: &str,
) -> Result<PathBuf, String> {
    let reserved = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_uppercase();
    if name.is_empty()
        || name.trim() != name
        || name.ends_with(['.', ' '])
        || name
            .chars()
            .any(|character| character.is_control() || "<>:\"/\\|?*".contains(character))
        || matches!(reserved.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || reserved
            .strip_prefix("COM")
            .or_else(|| reserved.strip_prefix("LPT"))
            .is_some_and(|suffix| {
                matches!(
                    suffix,
                    "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            })
    {
        return Err("文件名无效：不能使用路径、系统保留名称、特殊字符或末尾的点和空格".to_owned());
    }
    let metadata =
        fs::metadata(source).map_err(|error| format!("读取待重命名文件失败：{error}"))?;
    if !metadata.is_file() || metadata.permissions().readonly() {
        return Err("不能重命名目录或只读文件".to_owned());
    }
    let (_, actual) =
        read_document(source).map_err(|error| format!("检查待重命名文件失败：{error}"))?;
    if actual != expected {
        return Err("文件已被其他程序修改，请重新打开后再重命名".to_owned());
    }
    let destination = source.with_file_name(name);
    if source == destination {
        return Err("新文件名与原文件名相同".to_owned());
    }
    let case_only = cfg!(windows)
        && source
            .as_os_str()
            .to_string_lossy()
            .eq_ignore_ascii_case(&destination.as_os_str().to_string_lossy());
    if destination.exists() && !case_only {
        return Err("目标文件已存在，不会覆盖，请使用其他名称".to_owned());
    }
    Ok(destination)
}

/// Never replace a destination created after validation.
#[cfg(windows)]
pub(crate) fn move_file_exclusive(source: &Path, destination: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn MoveFileExW(
            existing_file_name: *const u16,
            new_file_name: *const u16,
            flags: u32,
        ) -> i32;
    }
    let source: Vec<u16> = source.as_os_str().encode_wide().chain(Some(0)).collect();
    let destination: Vec<u16> = destination
        .as_os_str()
        .encode_wide()
        .chain(Some(0))
        .collect();
    // WRITE_THROUGH, deliberately without REPLACE_EXISTING.
    if unsafe { MoveFileExW(source.as_ptr(), destination.as_ptr(), 0x8) } == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
pub(crate) fn move_file_exclusive(source: &Path, destination: &Path) -> io::Result<()> {
    fs::hard_link(source, destination)?;
    if let Err(error) = fs::remove_file(source) {
        fs::remove_file(destination)?;
        return Err(error);
    }
    Ok(())
}

fn current_fingerprint(path: &Path) -> Result<Option<String>, SaveError> {
    match read_document(path) {
        Ok((_, fingerprint)) => Ok(Some(fingerprint)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

fn ensure_expected_state(path: &Path, expected: Option<&str>) -> Result<(), SaveError> {
    let current = current_fingerprint(path)?;
    if current.as_deref() == expected {
        Ok(())
    } else {
        Err(SaveError::Conflict)
    }
}

fn temporary_path(target: &Path) -> io::Result<PathBuf> {
    let parent = target
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "目标文件没有父目录"))?;
    let name = target
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("document");
    let sequence = TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);

    Ok(parent.join(format!(
        ".{name}.mdeditor-{}-{sequence}.tmp",
        std::process::id()
    )))
}

fn create_temporary_file(target: &Path) -> io::Result<(PathBuf, File)> {
    for _ in 0..100 {
        let temporary = temporary_path(target)?;
        match OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&temporary)
        {
            Ok(file) => return Ok((temporary, file)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }

    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "无法分配唯一的临时文件名",
    ))
}

#[cfg(windows)]
fn replace_file(source: &Path, target: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;

    const MOVEFILE_REPLACE_EXISTING: u32 = 0x1;
    const MOVEFILE_WRITE_THROUGH: u32 = 0x8;

    #[link(name = "Kernel32")]
    unsafe extern "system" {
        fn MoveFileExW(
            existing_file_name: *const u16,
            new_file_name: *const u16,
            flags: u32,
        ) -> i32;
    }

    let source: Vec<u16> = source.as_os_str().encode_wide().chain(Some(0)).collect();
    let target: Vec<u16> = target.as_os_str().encode_wide().chain(Some(0)).collect();
    let result = unsafe {
        MoveFileExW(
            source.as_ptr(),
            target.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };

    if result == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
fn replace_file(source: &Path, target: &Path) -> io::Result<()> {
    fs::rename(source, target)
}

#[cfg(unix)]
fn sync_parent_directory(target: &Path) -> io::Result<()> {
    if let Some(parent) = target.parent() {
        File::open(parent)?.sync_all()?;
    }
    Ok(())
}

#[cfg(not(unix))]
fn sync_parent_directory(_target: &Path) -> io::Result<()> {
    Ok(())
}

fn retryable_replace_error(error: &io::Error) -> bool {
    cfg!(windows) && matches!(error.raw_os_error(), Some(5 | 32 | 33))
}

fn replace_with_retries<F>(
    source: &Path,
    target: &Path,
    expected: Option<&str>,
    hook: &mut F,
) -> Result<(), SaveError>
where
    F: FnMut(SaveStage) -> io::Result<()>,
{
    // Windows readers/scanners may temporarily deny deletion. Keep the flushed
    // temporary file, but recheck the disk snapshot before every replacement.
    for attempt in 0..=12 {
        ensure_expected_state(target, expected)?;
        hook(SaveStage::BeforeReplace)?;
        match replace_file(source, target) {
            Ok(()) => return Ok(()),
            Err(error) if attempt < 12 && retryable_replace_error(&error) => {
                hook(SaveStage::ReplaceRetry)?;
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            Err(error) => return Err(error.into()),
        }
    }
    unreachable!("the final replacement attempt always returns")
}

pub fn atomic_save(
    target: &Path,
    bytes: &[u8],
    expected_fingerprint: Option<&str>,
) -> Result<String, SaveError> {
    atomic_save_with_hook(target, bytes, expected_fingerprint, |_| Ok(()))
}

fn atomic_save_with_hook<F>(
    target: &Path,
    bytes: &[u8],
    expected_fingerprint: Option<&str>,
    mut hook: F,
) -> Result<String, SaveError>
where
    F: FnMut(SaveStage) -> io::Result<()>,
{
    ensure_expected_state(target, expected_fingerprint)?;

    let existing_permissions = fs::metadata(target)
        .ok()
        .map(|metadata| metadata.permissions());
    let (temporary, mut file) = create_temporary_file(target)?;

    let preparation = (|| -> Result<(), SaveError> {
        hook(SaveStage::TemporaryCreated)?;
        file.write_all(bytes)?;
        hook(SaveStage::DataWritten)?;
        file.sync_all()?;
        hook(SaveStage::DataSynced)?;

        if let Some(permissions) = existing_permissions {
            fs::set_permissions(&temporary, permissions)?;
        }

        Ok(())
    })();
    drop(file);

    if let Err(error) = preparation {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }

    let replacement = (|| -> Result<(), SaveError> {
        // Recheck after the potentially slow write so a concurrent external edit
        // is not silently overwritten at the final rename boundary.
        replace_with_retries(&temporary, target, expected_fingerprint, &mut hook)?;
        hook(SaveStage::AfterReplace)?;
        sync_parent_directory(target)?;
        Ok(())
    })();

    if let Err(error) = replacement {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }

    let (saved_bytes, saved_fingerprint) = read_document(target)?;
    if saved_bytes != bytes {
        return Err(SaveError::Io(io::Error::other("保存后校验失败")));
    }

    Ok(saved_fingerprint)
}

#[cfg(test)]
mod tests {
    use super::{
        atomic_save, atomic_save_with_hook, move_file_exclusive, prepare_document_rename,
        read_document, read_document_with_limit, SaveError, SaveStage,
    };
    use std::{fs, io, path::PathBuf, time::SystemTime};

    fn test_directory(name: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock should be after epoch")
            .as_nanos();
        std::env::temp_dir().join(format!("mdeditor-{name}-{}-{unique}", std::process::id()))
    }

    #[test]
    fn bounded_reads_reject_oversized_documents_without_changing_bytes() {
        let directory = test_directory("bounded-read");
        fs::create_dir_all(&directory).unwrap();
        let target = directory.join("document.md");
        fs::write(&target, b"12345").unwrap();
        assert!(read_document_with_limit(&target, 4).is_err());
        assert_eq!(
            read_document_with_limit(&target, 5).unwrap(),
            read_document(&target).unwrap()
        );
        assert_eq!(fs::read(&target).unwrap(), b"12345");
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn saves_and_returns_a_new_fingerprint() {
        let directory = test_directory("save");
        fs::create_dir_all(&directory).expect("create test directory");
        let target = directory.join("note.md");

        let fingerprint = atomic_save(&target, b"first\n", None).expect("initial save");
        let next = atomic_save(&target, b"second\n", Some(&fingerprint)).expect("second save");

        assert_ne!(fingerprint, next);
        assert_eq!(fs::read(&target).expect("read target"), b"second\n");
        fs::remove_dir_all(directory).expect("remove test directory");
    }

    #[test]
    fn renames_unicode_file_without_changing_bytes_or_fingerprint() {
        let directory = test_directory("rename-unicode");
        fs::create_dir_all(&directory).unwrap();
        let source = directory.join("原稿.md");
        let bytes = b"\xef\xbb\xbf# original\r\n\tcode\r\n";
        fs::write(&source, bytes).unwrap();
        let (_, fingerprint) = read_document(&source).unwrap();
        let destination = prepare_document_rename(&source, "中文 新名称.md", &fingerprint).unwrap();
        move_file_exclusive(&source, &destination).unwrap();
        assert!(!source.exists());
        assert_eq!(
            read_document(&destination).unwrap(),
            (bytes.to_vec(), fingerprint)
        );
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn rejects_invalid_rename_names_without_touching_source() {
        let directory = test_directory("rename-invalid");
        fs::create_dir_all(&directory).unwrap();
        let source = directory.join("original.md");
        fs::write(&source, b"original").unwrap();
        let (_, fingerprint) = read_document(&source).unwrap();
        for name in [
            "",
            "..",
            "../other.md",
            "folder\\other.md",
            "CON.md",
            "con .md",
            "LPT1.md",
            "LPT\u{b9}.md",
            "bad?.md",
            "bad\0.md",
            "a.md ",
            "a.",
        ] {
            assert!(
                prepare_document_rename(&source, name, &fingerprint).is_err(),
                "{name:?}"
            );
        }
        assert_eq!(fs::read(&source).unwrap(), b"original");
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn rename_rejects_external_changes_and_existing_destination() {
        let directory = test_directory("rename-conflict");
        fs::create_dir_all(&directory).unwrap();
        let source = directory.join("original.md");
        let destination = directory.join("existing.md");
        fs::write(&source, b"original").unwrap();
        fs::write(&destination, b"existing").unwrap();
        let (_, fingerprint) = read_document(&source).unwrap();
        assert!(prepare_document_rename(&source, "existing.md", &fingerprint).is_err());
        fs::write(&source, b"external").unwrap();
        assert!(prepare_document_rename(&source, "new.md", &fingerprint).is_err());
        assert_eq!(fs::read(&source).unwrap(), b"external");
        assert_eq!(fs::read(&destination).unwrap(), b"existing");
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn rename_never_overwrites_a_destination_created_after_validation() {
        let directory = test_directory("rename-race");
        fs::create_dir_all(&directory).unwrap();
        let source = directory.join("original.md");
        fs::write(&source, b"original").unwrap();
        let (_, fingerprint) = read_document(&source).unwrap();
        let destination = prepare_document_rename(&source, "race.md", &fingerprint).unwrap();
        fs::write(&destination, b"other application").unwrap();
        assert!(move_file_exclusive(&source, &destination).is_err());
        assert_eq!(fs::read(&source).unwrap(), b"original");
        assert_eq!(fs::read(&destination).unwrap(), b"other application");
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn rename_rejects_readonly_files() {
        let directory = test_directory("rename-readonly");
        fs::create_dir_all(&directory).unwrap();
        let source = directory.join("original.md");
        fs::write(&source, b"original").unwrap();
        let (_, fingerprint) = read_document(&source).unwrap();
        let original_permissions = fs::metadata(&source).unwrap().permissions();
        let mut permissions = original_permissions.clone();
        permissions.set_readonly(true);
        fs::set_permissions(&source, permissions).unwrap();
        assert!(prepare_document_rename(&source, "new.md", &fingerprint).is_err());
        fs::set_permissions(&source, original_permissions).unwrap();
        fs::remove_dir_all(directory).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn rename_supports_case_only_changes_on_windows() {
        let directory = test_directory("rename-case");
        fs::create_dir_all(&directory).unwrap();
        let source = directory.join("original.md");
        fs::write(&source, b"original").unwrap();
        let (_, fingerprint) = read_document(&source).unwrap();
        let destination = prepare_document_rename(&source, "ORIGINAL.MD", &fingerprint).unwrap();
        move_file_exclusive(&source, &destination).unwrap();
        assert_eq!(
            fs::read_dir(&directory)
                .unwrap()
                .next()
                .unwrap()
                .unwrap()
                .file_name(),
            "ORIGINAL.MD"
        );
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn refuses_to_overwrite_external_changes() {
        let directory = test_directory("conflict");
        fs::create_dir_all(&directory).expect("create test directory");
        let target = directory.join("note.md");
        fs::write(&target, b"original").expect("seed target");
        let (_, fingerprint) = read_document(&target).expect("fingerprint target");
        fs::write(&target, b"external").expect("write external change");

        let error = atomic_save(&target, b"editor", Some(&fingerprint))
            .expect_err("save must detect the conflict");

        assert!(matches!(error, SaveError::Conflict));
        assert_eq!(fs::read(&target).expect("read target"), b"external");
        fs::remove_dir_all(directory).expect("remove test directory");
    }

    #[cfg(windows)]
    fn block_replacement(path: &std::path::Path) -> fs::File {
        use std::os::windows::fs::OpenOptionsExt;
        // Permit reads and writes, but withhold FILE_SHARE_DELETE.
        fs::OpenOptions::new()
            .read(true)
            .share_mode(0x1 | 0x2)
            .open(path)
            .unwrap()
    }

    #[cfg(windows)]
    #[test]
    fn retries_a_temporarily_blocked_windows_replacement_without_rewriting_the_temp_file() {
        let directory = test_directory("sharing-release");
        fs::create_dir_all(&directory).unwrap();
        let target = directory.join("note.md");
        fs::write(&target, b"original").unwrap();
        let fingerprint = read_document(&target).unwrap().1;
        let mut blocker = Some(block_replacement(&target));
        let mut retries = 0;
        let mut writes = 0;
        let saved = atomic_save_with_hook(&target, b"saved", Some(&fingerprint), |stage| {
            if stage == SaveStage::ReplaceRetry {
                retries += 1;
                drop(blocker.take());
            }
            if stage == SaveStage::DataWritten {
                writes += 1;
            }
            Ok(())
        })
        .unwrap();
        assert_eq!(retries, 1);
        assert_eq!(writes, 1);
        assert_eq!(fs::read(&target).unwrap(), b"saved");
        assert_eq!(read_document(&target).unwrap().1, saved);
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 1);
        fs::remove_dir_all(directory).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn refuses_an_external_edit_during_a_windows_replacement_retry() {
        let directory = test_directory("sharing-conflict");
        fs::create_dir_all(&directory).unwrap();
        let target = directory.join("note.md");
        fs::write(&target, b"original").unwrap();
        let fingerprint = read_document(&target).unwrap().1;
        let blocker = block_replacement(&target);
        let mut retries = 0;
        let error = atomic_save_with_hook(&target, b"editor", Some(&fingerprint), |stage| {
            if stage == SaveStage::ReplaceRetry {
                retries += 1;
                fs::write(&target, b"external")?;
            }
            Ok(())
        })
        .unwrap_err();
        drop(blocker);
        assert!(matches!(error, SaveError::Conflict));
        assert_eq!(retries, 1);
        assert_eq!(fs::read(&target).unwrap(), b"external");
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 1);
        fs::remove_dir_all(directory).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn stops_retrying_a_permanently_blocked_windows_replacement_and_cleans_up() {
        let directory = test_directory("sharing-permanent");
        fs::create_dir_all(&directory).unwrap();
        let target = directory.join("note.md");
        fs::write(&target, b"original").unwrap();
        let fingerprint = read_document(&target).unwrap().1;
        let blocker = block_replacement(&target);
        let mut retries = 0;
        let error = atomic_save_with_hook(&target, b"editor", Some(&fingerprint), |stage| {
            if stage == SaveStage::ReplaceRetry {
                retries += 1;
            }
            Ok(())
        })
        .unwrap_err();
        drop(blocker);
        assert!(matches!(error, SaveError::Io(ref error) if super::retryable_replace_error(error)));
        assert_eq!(retries, 12);
        assert_eq!(fs::read(&target).unwrap(), b"original");
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 1);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn injected_failures_never_leave_partial_target_content() {
        let stages = [
            SaveStage::TemporaryCreated,
            SaveStage::DataWritten,
            SaveStage::DataSynced,
            SaveStage::BeforeReplace,
            SaveStage::AfterReplace,
        ];

        for stage in stages {
            let directory = test_directory(&format!("fault-{stage:?}"));
            fs::create_dir_all(&directory).expect("create test directory");
            let target = directory.join("note.md");
            fs::write(&target, b"original-content\n").expect("seed target");
            let (_, fingerprint) = read_document(&target).expect("fingerprint target");

            let error = atomic_save_with_hook(
                &target,
                b"complete-new-content\n",
                Some(&fingerprint),
                |current| {
                    if current == stage {
                        Err(io::Error::other("injected failure"))
                    } else {
                        Ok(())
                    }
                },
            )
            .expect_err("injected save must fail");

            assert!(matches!(error, SaveError::Io(_)));
            let target_bytes = fs::read(&target).expect("read target after failure");
            if stage == SaveStage::AfterReplace {
                assert_eq!(target_bytes, b"complete-new-content\n");
            } else {
                assert_eq!(target_bytes, b"original-content\n");
            }

            let leftovers = fs::read_dir(&directory)
                .expect("read test directory")
                .filter_map(Result::ok)
                .filter(|entry| entry.path() != target)
                .count();
            assert_eq!(leftovers, 0, "temporary file leaked at {stage:?}");
            fs::remove_dir_all(directory).expect("remove test directory");
        }
    }
}
