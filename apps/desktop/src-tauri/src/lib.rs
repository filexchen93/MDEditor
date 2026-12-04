mod application_session;
mod byte_transport;
#[cfg(windows)]
mod clipboard_access;
mod closed_documents;
mod document_metadata;
mod docx_export;
mod docx_image_layout;
mod docx_note_images;
mod docx_reference;
mod file_io;
mod html_image;
mod pdf_export;
mod workspace_io;

use std::{
    collections::{HashMap, HashSet},
    ffi::OsStr,
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};

use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

use notify::RecommendedWatcher;

use crate::application_session::{ApplicationSession, DocumentPosition};
use crate::closed_documents::ClosedDocumentHistory;
use crate::document_metadata::DocumentExportMetadata;
use crate::docx_export::{convert_html_to_docx_at, detect_pandoc_at, PandocStatus};
use crate::docx_reference::DocxReferenceTemplate;
use crate::file_io::{
    atomic_save, move_file_exclusive, prepare_document_rename, read_document,
    read_document_with_limit, SaveError,
};
use crate::workspace_io::{
    consolidate_workspace_images_with_open_links,
    copy_workspace_entry as copy_workspace_entry_on_disk, copy_workspace_image_with_open_links,
    create_workspace_directory as create_workspace_directory_entry,
    create_workspace_document as create_workspace_document_entry, enumerate_workspace,
    import_workspace_image as import_workspace_image_on_disk,
    import_workspace_image_bytes as import_workspace_image_bytes_on_disk,
    inspect_workspace_image_references as inspect_workspace_image_references_on_disk,
    inspect_workspace_images as inspect_workspace_images_on_disk,
    move_workspace_document_with_open_links, move_workspace_entry as move_workspace_entry_on_disk,
    move_workspace_image_with_open_links,
    preview_workspace_document_move as preview_workspace_document_move_on_disk,
    preview_workspace_image_consolidation as preview_workspace_image_consolidation_on_disk,
    preview_workspace_image_move as preview_workspace_image_move_on_disk,
    rename_workspace_document_with_open_links, resolve_workspace_document_link,
    resolve_workspace_entry, resolve_workspace_file, resolve_workspace_image_link,
    search_workspace, validate_workspace_document, watch_workspace, ImageAssetDirectory,
    WorkspaceDocumentLink, WorkspaceDocumentMovePreview, WorkspaceEntry,
    WorkspaceImageConsolidationPreview, WorkspaceImageInspection, WorkspaceImageMovePreview,
    WorkspaceImageReference, WorkspaceImageReferenceInspection, WorkspaceSearchCompletion,
    WorkspaceSearchMatch, WorkspaceSearchOptions, MAX_WORKSPACE_ENTRIES,
    MAX_WORKSPACE_IMAGE_PREVIEW_BYTES,
};

const RECOVERY_DIRECTORY: &str = "recovery";
const RECOVERY_FILE: &str = "active.json";
const STATE_DIRECTORY: &str = "state";
const RECENT_FILE: &str = "recent.json";
const RECENT_WORKSPACE_FILE: &str = "recent-workspaces.json";
const RECENT_LIMIT: usize = 10;
#[derive(Default)]
struct DocxReferences(Mutex<()>);

#[derive(Default)]
struct AuthorizedPaths(Mutex<HashSet<PathBuf>>);

#[derive(Default)]
struct DroppedImages(Mutex<HashSet<PathBuf>>);

struct StartupPaths(Mutex<Vec<PathBuf>>);

#[derive(Default)]
struct AuthorizedRoots(Mutex<HashSet<PathBuf>>);

#[derive(Default)]
struct ActiveWorkspaceWatcher(Mutex<Option<RecommendedWatcher>>);

#[derive(Default)]
struct ActiveWorkspaceSearches(Mutex<HashMap<String, (PathBuf, Arc<AtomicBool>)>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenDocumentResponse {
    path: String,
    #[serde(with = "byte_transport")]
    bytes: Vec<u8>,
    disk_fingerprint: String,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum ExternalDocumentEvent {
    Opened { document: OpenDocumentResponse },
    Error { path: String, message: String },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveDocumentRequest {
    path: String,
    #[serde(with = "byte_transport")]
    bytes: Vec<u8>,
    expected_fingerprint: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveDocumentAsRequest {
    #[serde(with = "byte_transport")]
    bytes: Vec<u8>,
    suggested_name: String,
    protected_path: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DocumentSaveError {
    code: &'static str,
    message: String,
}
impl From<String> for DocumentSaveError {
    fn from(message: String) -> Self {
        Self {
            code: "save-failed",
            message,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RestoredSessionDocument {
    document: OpenDocumentResponse,
    position: DocumentPosition,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RestoredApplicationSession {
    workspace: Option<OpenWorkspaceResponse>,
    active_path: Option<String>,
    editor_mode: String,
    view_layout: String,
    documents: Vec<RestoredSessionDocument>,
    warnings: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RenameDocumentRequest {
    path: String,
    new_name: String,
    expected_fingerprint: String,
    workspace_root: Option<String>,
    expected_link_preview: Option<WorkspaceDocumentMovePreview>,
    #[serde(default)]
    open_document_fingerprints: HashMap<String, String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RenamedDocumentResponse {
    path: String,
    disk_fingerprint: String,
    open_updates: Vec<workspace_io::OpenDocumentLinkUpdate>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceLinkMoveResponse {
    changed_documents: Vec<String>,
    open_updates: Vec<workspace_io::OpenDocumentLinkUpdate>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceDocumentLinkMoveRequest {
    root: String,
    source_relative_path: String,
    destination_relative_path: String,
    expected_preview: WorkspaceDocumentMovePreview,
    open_document_fingerprints: HashMap<String, String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceImageLinkRequest {
    root: String,
    source_relative_path: String,
    destination_relative_path: String,
    expected_preview: WorkspaceImageMovePreview,
    open_document_fingerprints: HashMap<String, String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceImageConsolidationRequest {
    root: String,
    destination_relative_path: String,
    expected_preview: WorkspaceImageConsolidationPreview,
    open_document_fingerprints: HashMap<String, String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportHtmlRequest {
    #[serde(with = "byte_transport")]
    bytes: Vec<u8>,
    suggested_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportPdfRequest {
    #[serde(with = "byte_transport")]
    bytes: Vec<u8>,
    suggested_name: String,
    #[serde(default)]
    metadata: Option<DocumentExportMetadata>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportImageRequest {
    #[serde(with = "byte_transport")]
    bytes: Vec<u8>,
    suggested_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportDocxRequest {
    #[serde(with = "byte_transport")]
    bytes: Vec<u8>,
    suggested_name: String,
    #[serde(default)]
    reference_template_id: Option<String>,
    #[serde(default)]
    metadata: Option<DocumentExportMetadata>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportDocxReferenceRequest {
    #[serde(with = "byte_transport")]
    bytes: Vec<u8>,
    file_name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportDocxResponse {
    path: String,
    warnings: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedDocumentResponse {
    path: String,
    disk_fingerprint: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenWorkspaceResponse {
    root: String,
    name: String,
    entries: Vec<WorkspaceEntry>,
}

#[derive(Serialize)]
#[serde(untagged, rename_all_fields = "camelCase")]
enum OpenWorkspaceLinkResponse {
    Opened {
        document: OpenDocumentResponse,
        relative_path: String,
        fragment: Option<String>,
    },
    Missing {
        missing_relative_path: String,
    },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedWorkspaceImageResponse {
    relative_path: String,
    markdown_path: String,
    suggested_alt: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceImagePreviewResponse {
    data_url: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceChangedEvent {
    root: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceRelocation {
    from_path: String,
    to_path: String,
}

#[derive(Clone, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum WorkspaceSearchEvent {
    Batch {
        request_id: String,
        matches: Vec<WorkspaceSearchMatch>,
    },
    Complete {
        request_id: String,
        truncated: bool,
    },
    Cancelled {
        request_id: String,
    },
    Error {
        request_id: String,
        message: String,
    },
}

fn cancel_workspace_searches(
    searches: &State<'_, ActiveWorkspaceSearches>,
    root: Option<&Path>,
) -> Result<(), String> {
    let mut searches = searches
        .0
        .lock()
        .map_err(|_| "工作区搜索状态不可用".to_owned())?;
    for (search_root, cancelled) in searches.values() {
        if root.is_none_or(|root| search_root == root) {
            cancelled.store(true, Ordering::Relaxed);
        }
    }
    searches.retain(|_, (search_root, _)| root.is_some_and(|root| search_root != root));
    Ok(())
}

fn normalize_existing_path(path: &Path) -> Result<PathBuf, String> {
    fs::canonicalize(path).map_err(|error| format!("无法解析文件路径：{error}"))
}

fn normalize_destination_path(path: &Path) -> Result<PathBuf, String> {
    let file_name = path
        .file_name()
        .ok_or_else(|| "目标路径缺少文件名".to_owned())?;
    let parent = path
        .parent()
        .ok_or_else(|| "目标路径缺少父目录".to_owned())?;
    let parent = fs::canonicalize(parent).map_err(|error| format!("无法解析目标目录：{error}"))?;
    Ok(parent.join(file_name))
}

fn display_path(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

#[cfg(feature = "test-data-override")]
fn test_data_file(root: &Path, directory: &str, file: &str) -> Result<PathBuf, String> {
    if !root.is_absolute() {
        return Err("原生测试数据目录必须使用绝对路径".to_owned());
    }
    Ok(root.join(directory).join(file))
}

fn app_data_file(app: &AppHandle, directory: &str, file: &str) -> Result<PathBuf, String> {
    #[cfg(feature = "test-data-override")]
    if let Some(root) = std::env::var_os("MDEDITOR_NATIVE_TEST_DATA") {
        let root = PathBuf::from(root);
        return test_data_file(&root, directory, file);
    }

    app.path()
        .app_data_dir()
        .map(|root| root.join(directory).join(file))
        .map_err(|error| format!("无法定位应用数据目录：{error}"))
}

#[cfg(all(test, feature = "test-data-override"))]
mod test_data_override_tests {
    use super::{test_data_file, RECENT_FILE, STATE_DIRECTORY};
    use std::path::Path;

    #[test]
    fn keeps_state_files_beneath_an_absolute_override_root() {
        let root = std::env::temp_dir().join("mdeditor-isolated-data");
        let resolved = test_data_file(&root, STATE_DIRECTORY, RECENT_FILE)
            .expect("absolute test root should be accepted");

        assert_eq!(resolved, root.join(STATE_DIRECTORY).join(RECENT_FILE));
        assert!(resolved.starts_with(root));
    }

    #[test]
    fn rejects_relative_override_roots() {
        let error = test_data_file(Path::new("relative-data"), STATE_DIRECTORY, RECENT_FILE)
            .expect_err("relative test root should be rejected");

        assert_eq!(error, "原生测试数据目录必须使用绝对路径");
    }
}

fn read_recent_paths(path: &Path, kind: &str) -> Result<Vec<String>, String> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(format!("读取最近{kind}失败：{error}")),
    };

    serde_json::from_slice::<Vec<String>>(&bytes)
        .map(|paths| paths.into_iter().take(RECENT_LIMIT).collect())
        .map_err(|error| format!("最近{kind}记录无效：{error}"))
}

fn write_recent_paths(state_path: &Path, kind: &str, recent: &[String]) -> Result<(), String> {
    let parent = state_path
        .parent()
        .ok_or_else(|| format!("最近{kind}记录路径缺少父目录"))?;
    fs::create_dir_all(parent).map_err(|error| format!("创建状态目录失败：{error}"))?;
    let bytes =
        serde_json::to_vec(recent).map_err(|error| format!("序列化最近{kind}失败：{error}"))?;
    let expected_fingerprint = match read_document(state_path) {
        Ok((_, fingerprint)) => Some(fingerprint),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(format!("检查最近{kind}记录失败：{error}")),
    };

    atomic_save(state_path, &bytes, expected_fingerprint.as_deref())
        .map(|_| ())
        .map_err(|error| format!("写入最近{kind}失败：{error}"))
}

fn read_recent_documents(app: &AppHandle) -> Result<Vec<String>, String> {
    read_recent_paths(&app_data_file(app, STATE_DIRECTORY, RECENT_FILE)?, "文件")
}

fn write_recent_documents(app: &AppHandle, recent: &[String]) -> Result<(), String> {
    write_recent_paths(
        &app_data_file(app, STATE_DIRECTORY, RECENT_FILE)?,
        "文件",
        recent,
    )
}

fn remember_recent_path(
    app: &AppHandle,
    file: &str,
    kind: &str,
    path: &Path,
) -> Result<(), String> {
    let history = app_data_file(app, STATE_DIRECTORY, file)?;
    let displayed = display_path(path);
    let mut recent = read_recent_paths(&history, kind).unwrap_or_default();
    recent.retain(|candidate| candidate != &displayed);
    recent.insert(0, displayed);
    recent.truncate(RECENT_LIMIT);
    write_recent_paths(&history, kind, &recent)
}

fn remember_recent_document(app: &AppHandle, path: &Path) -> Result<(), String> {
    remember_recent_path(app, RECENT_FILE, "文件", path)
}

fn read_recent_workspaces(app: &AppHandle) -> Result<Vec<String>, String> {
    read_recent_paths(
        &app_data_file(app, STATE_DIRECTORY, RECENT_WORKSPACE_FILE)?,
        "文件夹",
    )
}

fn relocate_recent_documents(app: &AppHandle, source: &Path, destination: &Path) {
    let Ok(mut recent) = read_recent_documents(app) else {
        return;
    };
    let mut changed = false;
    for candidate in &mut recent {
        let path = Path::new(candidate);
        if path == source || path.starts_with(source) {
            let suffix = path.strip_prefix(source).unwrap_or(Path::new(""));
            *candidate = display_path(&destination.join(suffix));
            changed = true;
        }
    }
    if changed {
        let mut seen = HashSet::new();
        recent.retain(|path| seen.insert(path.clone()));
        recent.truncate(RECENT_LIMIT);
        let _ = write_recent_documents(app, &recent);
    }
}

fn remove_recent_documents(app: &AppHandle, source: &Path) {
    let Ok(mut recent) = read_recent_documents(app) else {
        return;
    };
    let previous_len = recent.len();
    recent.retain(|candidate| {
        let path = Path::new(candidate);
        path != source && !path.starts_with(source)
    });
    if recent.len() != previous_len {
        let _ = write_recent_documents(app, &recent);
    }
}

fn authorize(state: &State<'_, AuthorizedPaths>, path: PathBuf) -> Result<(), String> {
    state
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?
        .insert(path);
    Ok(())
}

fn is_authorized(state: &State<'_, AuthorizedPaths>, path: &Path) -> Result<bool, String> {
    Ok(state
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?
        .contains(path))
}

fn authorized_image_document(
    authorized_paths: &State<'_, AuthorizedPaths>,
    document_path: &str,
) -> Result<(PathBuf, String), String> {
    let document = normalize_existing_path(Path::new(document_path))?;
    if !is_authorized(authorized_paths, &document)? {
        return Err("拒绝为未授权的文档访问本地图片".to_owned());
    }
    validate_workspace_document(&document)?;
    let root = document
        .parent()
        .ok_or_else(|| "文档缺少所在目录".to_owned())?
        .to_path_buf();
    let name = document
        .file_name()
        .and_then(OsStr::to_str)
        .ok_or_else(|| "文档文件名无效".to_owned())?
        .to_owned();
    Ok((root, name))
}

fn resolve_scoped_image_link(
    root: &Path,
    source_relative_path: &str,
    target: &str,
) -> Result<(PathBuf, &'static str), String> {
    if !Path::new(target).is_absolute() {
        return resolve_workspace_image_link(root, source_relative_path, target);
    }
    let image = normalize_existing_path(Path::new(target))?;
    let relative = image
        .strip_prefix(root)
        .map_err(|_| "拒绝读取当前文档目录或授权工作区外的图片".to_owned())?;
    let encoded = relative
        .components()
        .map(|component| {
            component
                .as_os_str()
                .to_str()
                .map(|part| urlencoding::encode(part).into_owned())
                .ok_or_else(|| "图片路径包含无法解析的字符".to_owned())
        })
        .collect::<Result<Vec<_>, _>>()?
        .join("/");
    resolve_workspace_image_link(root, source_relative_path, &encoded)
}

fn is_authorized_root(state: &State<'_, AuthorizedRoots>, root: &Path) -> Result<bool, String> {
    Ok(state
        .0
        .lock()
        .map_err(|_| "工作区授权状态不可用".to_owned())?
        .contains(root))
}

fn relocate_authorized_paths(
    paths: &mut HashSet<PathBuf>,
    source: &Path,
    destination: &Path,
) -> Vec<WorkspaceRelocation> {
    let affected = paths
        .iter()
        .filter(|path| path.as_path() == source || path.starts_with(source))
        .cloned()
        .collect::<Vec<_>>();
    let mut relocations = Vec::with_capacity(affected.len());
    for old_path in affected {
        let suffix = old_path.strip_prefix(source).unwrap_or(Path::new(""));
        let new_path = destination.join(suffix);
        paths.remove(&old_path);
        paths.insert(new_path.clone());
        relocations.push(WorkspaceRelocation {
            from_path: display_path(&old_path),
            to_path: display_path(&new_path),
        });
    }
    relocations
}

fn contains_authorized_path(paths: &HashSet<PathBuf>, source: &Path) -> bool {
    paths
        .iter()
        .any(|path| path.as_path() == source || path.starts_with(source))
}

fn create_workspace_watcher(app: AppHandle, root: &Path) -> Result<RecommendedWatcher, String> {
    let event_root = display_path(root);
    watch_workspace(root, move || {
        let _ = app.emit(
            "workspace-changed",
            WorkspaceChangedEvent {
                root: event_root.clone(),
            },
        );
    })
}

fn workspace_response(root: &Path) -> Result<OpenWorkspaceResponse, String> {
    let name = root
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| display_path(root));
    Ok(OpenWorkspaceResponse {
        root: display_path(root),
        name,
        entries: enumerate_workspace(root, MAX_WORKSPACE_ENTRIES)?,
    })
}

#[tauri::command]
async fn open_document(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
) -> Result<Option<OpenDocumentResponse>, String> {
    let selected = app
        .dialog()
        .file()
        .add_filter("Markdown", &["md", "markdown", "mdown", "mkd"])
        .blocking_pick_file();
    let Some(selected) = selected else {
        return Ok(None);
    };

    let selected = selected
        .into_path()
        .map_err(|_| "当前只支持打开本地文件".to_owned())?;
    let path = normalize_existing_path(&selected)?;
    let (bytes, disk_fingerprint) =
        read_document(&path).map_err(|error| format!("读取文件失败：{error}"))?;
    authorize(&authorized_paths, path.clone())?;
    let _ = remember_recent_document(&app, &path);

    Ok(Some(OpenDocumentResponse {
        path: display_path(&path),
        bytes,
        disk_fingerprint,
    }))
}

fn open_external_document(app: &AppHandle, selected: &Path) -> ExternalDocumentEvent {
    let result = (|| {
        let path = normalize_existing_path(selected)?;
        validate_workspace_document(&path)?;
        let (bytes, disk_fingerprint) =
            read_document(&path).map_err(|error| format!("读取文件失败：{error}"))?;
        validate_workspace_document(&path)?;
        authorize(&app.state::<AuthorizedPaths>(), path.clone())?;
        let _ = remember_recent_document(app, &path);
        Ok::<_, String>(OpenDocumentResponse {
            path: display_path(&path),
            bytes,
            disk_fingerprint,
        })
    })();
    match result {
        Ok(document) => ExternalDocumentEvent::Opened { document },
        Err(message) => ExternalDocumentEvent::Error {
            path: display_path(selected),
            message,
        },
    }
}

#[tauri::command]
async fn open_startup_documents(
    app: AppHandle,
    startup_paths: State<'_, StartupPaths>,
) -> Result<Vec<ExternalDocumentEvent>, String> {
    let paths = std::mem::take(
        &mut *startup_paths
            .0
            .lock()
            .map_err(|_| "启动文件列表不可用".to_owned())?,
    );
    let mut seen = HashSet::new();
    Ok(paths
        .into_iter()
        .filter(|path| seen.insert(path.clone()))
        .map(|path| open_external_document(&app, &path))
        .collect())
}

fn workspace_picker_directory(
    root: &str,
    current_root: bool,
    recent: &[String],
) -> Option<PathBuf> {
    if !current_root && !recent.iter().any(|candidate| candidate == root) {
        return None;
    }
    let path = Path::new(root);
    if !path.is_absolute() || !path.is_dir() {
        return None;
    }
    // The Windows dialog handles verbatim drive paths itself, but UNC hints
    // need their network prefix restored before passing them to the shell.
    #[cfg(windows)]
    if let Some(network_path) = root.strip_prefix(r"\\?\UNC\") {
        return Some(PathBuf::from(format!(r"\\{network_path}")));
    }
    Some(path.to_path_buf())
}

#[cfg(test)]
mod recent_workspace_tests {
    use super::{
        display_path, read_recent_paths, workspace_picker_directory, write_recent_paths,
        RECENT_LIMIT,
    };
    use std::fs;

    #[test]
    fn directory_hint_accepts_current_or_recent_existing_folders() {
        let directory = tempfile::tempdir().expect("workspace fixture");
        let root = display_path(directory.path());
        let file = directory.path().join("file.md");
        fs::write(&file, b"# Fixture").expect("workspace file");
        let missing = display_path(&directory.path().join("missing"));
        let recent = vec![root.clone(), display_path(&file), missing.clone()];
        assert_eq!(
            workspace_picker_directory(&root, false, &recent).as_deref(),
            Some(directory.path())
        );
        assert_eq!(
            workspace_picker_directory(&root, true, &[]).as_deref(),
            Some(directory.path())
        );
        assert_eq!(workspace_picker_directory(&root, false, &[]), None);
        assert_eq!(
            workspace_picker_directory(&display_path(&file), false, &recent),
            None
        );
        assert_eq!(workspace_picker_directory(&missing, false, &recent), None);
        assert_eq!(workspace_picker_directory("relative", true, &[]), None);
    }

    #[test]
    fn recent_folder_history_round_trips_and_reads_at_most_the_limit() {
        let directory = tempfile::tempdir().expect("history fixture");
        let history = directory.path().join("state").join("recent-folders.json");
        assert!(read_recent_paths(&history, "文件夹").unwrap().is_empty());
        let roots = (0..=RECENT_LIMIT)
            .map(|index| display_path(&directory.path().join(format!("资料 {index}"))))
            .collect::<Vec<_>>();
        write_recent_paths(&history, "文件夹", &roots).unwrap();
        assert_eq!(
            read_recent_paths(&history, "文件夹").unwrap(),
            roots[..RECENT_LIMIT]
        );
        write_recent_paths(&history, "文件夹", &roots[1..3]).unwrap();
        assert_eq!(read_recent_paths(&history, "文件夹").unwrap(), roots[1..3]);
    }
}

fn pick_workspace_path(
    app: &AppHandle,
    initial_directory: Option<PathBuf>,
) -> Result<Option<PathBuf>, String> {
    // Native WebDriver cannot operate the OS folder picker. This override is
    // absent from normal builds; the selected path still passes the same
    // canonicalization and authorization checks as a picker result.
    #[cfg(feature = "webdriver")]
    if let Some(path) = std::env::var_os("MDEDITOR_NATIVE_WORKSPACE_ROOT") {
        return Ok(Some(PathBuf::from(path)));
    }

    let dialog = app.dialog().file();
    let dialog = match initial_directory {
        Some(path) => dialog.set_directory(path),
        None => dialog,
    };
    dialog
        .blocking_pick_folder()
        .map(|selected| {
            selected
                .into_path()
                .map_err(|_| "当前只支持打开本地文件夹".to_owned())
        })
        .transpose()
}

fn pick_image_path(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    // Native WebDriver cannot operate the OS picker. This override is absent
    // from normal builds; the selected file still passes image validation.
    #[cfg(feature = "webdriver")]
    if let Some(path) = std::env::var_os("MDEDITOR_NATIVE_IMAGE_PATH") {
        return Ok(Some(PathBuf::from(path)));
    }

    app.dialog()
        .file()
        .add_filter("图片", &["avif", "gif", "jpeg", "jpg", "png", "webp"])
        .blocking_pick_file()
        .map(|selected| {
            selected
                .into_path()
                .map_err(|_| "当前只支持导入本地图片".to_owned())
        })
        .transpose()
}

#[tauri::command]
async fn open_workspace(
    app: AppHandle,
    authorized_roots: State<'_, AuthorizedRoots>,
    active_watcher: State<'_, ActiveWorkspaceWatcher>,
    active_searches: State<'_, ActiveWorkspaceSearches>,
    initial_root: Option<String>,
) -> Result<Option<OpenWorkspaceResponse>, String> {
    let initial_directory = if let Some(root) = initial_root {
        let current = is_authorized_root(&authorized_roots, Path::new(&root))?;
        workspace_picker_directory(
            &root,
            current,
            &read_recent_workspaces(&app).unwrap_or_default(),
        )
    } else {
        None
    };
    let selected = pick_workspace_path(&app, initial_directory)?;
    let Some(selected) = selected else {
        return Ok(None);
    };
    let root = normalize_existing_path(&selected)?;
    if !root.is_dir() {
        return Err("选择的工作区不是文件夹".to_owned());
    }
    let response = workspace_response(&root)?;
    let watcher = create_workspace_watcher(app.clone(), &root)?;
    cancel_workspace_searches(&active_searches, None)?;
    let mut roots = authorized_roots
        .0
        .lock()
        .map_err(|_| "工作区授权状态不可用".to_owned())?;
    let mut active_watcher = active_watcher
        .0
        .lock()
        .map_err(|_| "工作区监听状态不可用".to_owned())?;
    roots.clear();
    roots.insert(root.clone());
    *active_watcher = Some(watcher);
    let _ = remember_recent_path(&app, RECENT_WORKSPACE_FILE, "文件夹", &root);
    Ok(Some(response))
}

#[tauri::command]
async fn refresh_workspace(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
) -> Result<OpenWorkspaceResponse, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝枚举未经文件夹选择器授权的工作区".to_owned());
    }
    workspace_response(&root)
}

#[tauri::command]
async fn close_workspace(
    authorized_roots: State<'_, AuthorizedRoots>,
    active_watcher: State<'_, ActiveWorkspaceWatcher>,
    active_searches: State<'_, ActiveWorkspaceSearches>,
    root: String,
) -> Result<(), String> {
    // The selected root may have been renamed or removed externally. The UI
    // sends back the exact canonical path issued by `open_workspace`, so
    // revocation must not depend on that path still existing on disk.
    let root = PathBuf::from(root);
    let removed = authorized_roots
        .0
        .lock()
        .map_err(|_| "工作区授权状态不可用".to_owned())?
        .remove(&root);
    if removed {
        cancel_workspace_searches(&active_searches, Some(&root))?;
        active_watcher
            .0
            .lock()
            .map_err(|_| "工作区监听状态不可用".to_owned())?
            .take();
    }
    Ok(())
}

fn authorized_workspace_document_path(
    authorized_roots: &State<'_, AuthorizedRoots>,
    root: &str,
    relative_path: &str,
) -> Result<PathBuf, String> {
    let root = normalize_existing_path(Path::new(root))?;
    if !is_authorized_root(authorized_roots, &root)? {
        return Err("拒绝访问未经文件夹选择器授权的工作区".to_owned());
    }
    let path = resolve_workspace_file(&root, relative_path)?;
    validate_workspace_document(&path)?;
    Ok(path)
}

#[tauri::command]
async fn read_workspace_document(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    relative_path: String,
) -> Result<OpenDocumentResponse, String> {
    let path = authorized_workspace_document_path(&authorized_roots, &root, &relative_path)?;
    let (bytes, disk_fingerprint) =
        read_document_with_limit(&path, workspace_io::MAX_WORKSPACE_DOCUMENT_BYTES)
            .map_err(|error| format!("读取工作区文件失败：{error}"))?;
    Ok(OpenDocumentResponse {
        path: display_path(&path),
        bytes,
        disk_fingerprint,
    })
}

#[tauri::command]
async fn open_workspace_document(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    relative_path: String,
) -> Result<OpenDocumentResponse, String> {
    let path = authorized_workspace_document_path(&authorized_roots, &root, &relative_path)?;
    let (bytes, disk_fingerprint) =
        read_document(&path).map_err(|error| format!("读取工作区文件失败：{error}"))?;
    authorize(&authorized_paths, path.clone())?;
    let _ = remember_recent_document(&app, &path);
    Ok(OpenDocumentResponse {
        path: display_path(&path),
        bytes,
        disk_fingerprint,
    })
}

#[tauri::command]
async fn open_workspace_link(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    source_relative_path: String,
    target: String,
) -> Result<OpenWorkspaceLinkResponse, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝访问未经文件夹选择器授权的工作区链接".to_owned());
    }
    let (path, relative_path, fragment) =
        match resolve_workspace_document_link(&root, &source_relative_path, &target)? {
            WorkspaceDocumentLink::Existing {
                path,
                relative_path,
                fragment,
            } => (path, relative_path, fragment),
            WorkspaceDocumentLink::Missing { relative_path } => {
                return Ok(OpenWorkspaceLinkResponse::Missing {
                    missing_relative_path: relative_path,
                });
            }
        };
    let (bytes, disk_fingerprint) =
        read_document(&path).map_err(|error| format!("读取链接文档失败：{error}"))?;
    authorize(&authorized_paths, path.clone())?;
    let _ = remember_recent_document(&app, &path);
    Ok(OpenWorkspaceLinkResponse::Opened {
        document: OpenDocumentResponse {
            path: display_path(&path),
            bytes,
            disk_fingerprint,
        },
        relative_path,
        fragment,
    })
}

#[tauri::command]
async fn import_workspace_image(
    app: AppHandle,
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    source_relative_path: String,
    asset_directory: Option<ImageAssetDirectory>,
) -> Result<Option<ImportedWorkspaceImageResponse>, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝向未经文件夹选择器授权的工作区导入图片".to_owned());
    }
    let selected = pick_image_path(&app)?;
    let Some(selected) = selected else {
        return Ok(None);
    };
    let (relative_path, markdown_path, suggested_alt) = import_workspace_image_on_disk(
        &root,
        &source_relative_path,
        &selected,
        asset_directory.unwrap_or_default(),
    )?;
    Ok(Some(ImportedWorkspaceImageResponse {
        relative_path,
        markdown_path,
        suggested_alt,
    }))
}

#[tauri::command]
async fn import_workspace_image_data(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    source_relative_path: String,
    file_name: String,
    bytes: String,
    asset_directory: Option<ImageAssetDirectory>,
) -> Result<ImportedWorkspaceImageResponse, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝向未经文件夹选择器授权的工作区导入图片数据".to_owned());
    }
    let bytes = byte_transport::decode(&bytes)?;
    let (relative_path, markdown_path, suggested_alt) = import_workspace_image_bytes_on_disk(
        &root,
        &source_relative_path,
        &file_name,
        &bytes,
        asset_directory.unwrap_or_default(),
    )?;
    Ok(ImportedWorkspaceImageResponse {
        relative_path,
        markdown_path,
        suggested_alt,
    })
}

#[tauri::command]
async fn read_workspace_image(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    source_relative_path: String,
    target: String,
) -> Result<WorkspaceImagePreviewResponse, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝读取未经文件夹选择器授权的工作区图片".to_owned());
    }
    let (path, mime) = resolve_scoped_image_link(&root, &source_relative_path, &target)?;
    let file = fs::File::open(&path).map_err(|error| format!("打开本地图片失败：{error}"))?;
    let mut bytes = Vec::new();
    file.take(MAX_WORKSPACE_IMAGE_PREVIEW_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("读取本地图片失败：{error}"))?;
    if bytes.len() as u64 > MAX_WORKSPACE_IMAGE_PREVIEW_BYTES {
        return Err("本地图片在读取期间超过预览大小上限".to_owned());
    }
    Ok(WorkspaceImagePreviewResponse {
        data_url: format!("data:{mime};base64,{}", BASE64_STANDARD.encode(bytes)),
    })
}

#[tauri::command]
async fn import_document_image(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    document_path: String,
    asset_directory: Option<ImageAssetDirectory>,
) -> Result<Option<ImportedWorkspaceImageResponse>, String> {
    let (root, source_relative_path) =
        authorized_image_document(&authorized_paths, &document_path)?;
    let selected = pick_image_path(&app)?;
    let Some(selected) = selected else {
        return Ok(None);
    };
    let (relative_path, markdown_path, suggested_alt) = import_workspace_image_on_disk(
        &root,
        &source_relative_path,
        &selected,
        asset_directory.unwrap_or_default(),
    )?;
    Ok(Some(ImportedWorkspaceImageResponse {
        relative_path,
        markdown_path,
        suggested_alt,
    }))
}

#[tauri::command]
async fn import_document_image_data(
    authorized_paths: State<'_, AuthorizedPaths>,
    document_path: String,
    file_name: String,
    bytes: String,
    asset_directory: Option<ImageAssetDirectory>,
) -> Result<ImportedWorkspaceImageResponse, String> {
    let (root, source_relative_path) =
        authorized_image_document(&authorized_paths, &document_path)?;
    let bytes = byte_transport::decode(&bytes)?;
    let (relative_path, markdown_path, suggested_alt) = import_workspace_image_bytes_on_disk(
        &root,
        &source_relative_path,
        &file_name,
        &bytes,
        asset_directory.unwrap_or_default(),
    )?;
    Ok(ImportedWorkspaceImageResponse {
        relative_path,
        markdown_path,
        suggested_alt,
    })
}

#[tauri::command]
async fn import_dropped_document_image(
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    dropped_images: State<'_, DroppedImages>,
    document_path: String,
    dropped_path: String,
    asset_directory: Option<ImageAssetDirectory>,
    workspace_root: Option<String>,
) -> Result<ImportedWorkspaceImageResponse, String> {
    let (mut root, mut source_relative_path) =
        authorized_image_document(&authorized_paths, &document_path)?;
    if let Some(workspace_root) = workspace_root {
        let document = root.join(&source_relative_path);
        let workspace_root = normalize_existing_path(Path::new(&workspace_root))?;
        if !is_authorized_root(&authorized_roots, &workspace_root)? {
            return Err("拒绝向未经文件夹选择器授权的工作区导入拖放图片".to_owned());
        }
        let relative = document
            .strip_prefix(&workspace_root)
            .map_err(|_| "图片所属文档不在授权工作区内".to_owned())?
            .to_str()
            .ok_or("文档路径不是有效 Unicode")?
            .replace('\\', "/");
        if resolve_workspace_file(&workspace_root, &relative)? != document {
            return Err("图片所属文档路径已变化".to_owned());
        }
        root = workspace_root;
        source_relative_path = relative;
    }
    let selected = normalize_existing_path(Path::new(&dropped_path))?;
    if !dropped_images
        .0
        .lock()
        .map_err(|_| "拖放图片授权状态不可用".to_owned())?
        .remove(&selected)
    {
        return Err("图片未经系统拖放授权".to_owned());
    }
    let (relative_path, markdown_path, suggested_alt) = import_workspace_image_on_disk(
        &root,
        &source_relative_path,
        &selected,
        asset_directory.unwrap_or_default(),
    )?;
    Ok(ImportedWorkspaceImageResponse {
        relative_path,
        markdown_path,
        suggested_alt,
    })
}

#[tauri::command]
async fn read_document_image(
    authorized_paths: State<'_, AuthorizedPaths>,
    document_path: String,
    target: String,
) -> Result<WorkspaceImagePreviewResponse, String> {
    let (root, source_relative_path) =
        authorized_image_document(&authorized_paths, &document_path)?;
    let (path, mime) = resolve_scoped_image_link(&root, &source_relative_path, &target)?;
    let file = fs::File::open(&path).map_err(|error| format!("打开本地图片失败：{error}"))?;
    let mut bytes = Vec::new();
    file.take(MAX_WORKSPACE_IMAGE_PREVIEW_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("读取本地图片失败：{error}"))?;
    if bytes.len() as u64 > MAX_WORKSPACE_IMAGE_PREVIEW_BYTES {
        return Err("本地图片在读取期间超过预览大小上限".to_owned());
    }
    Ok(WorkspaceImagePreviewResponse {
        data_url: format!("data:{mime};base64,{}", BASE64_STANDARD.encode(bytes)),
    })
}

#[tauri::command]
async fn reveal_document_image(
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    document_path: String,
    target: String,
    workspace_root: Option<String>,
) -> Result<(), String> {
    let document = normalize_existing_path(Path::new(&document_path))?;
    let root = workspace_root
        .map(|value| normalize_existing_path(Path::new(&value)))
        .transpose()?;
    let root_authorized = match &root {
        Some(root) => is_authorized_root(&authorized_roots, root)?,
        None => true,
    };
    let path = resolve_reveal_image_path(
        &document,
        is_authorized(&authorized_paths, &document)?,
        root.as_deref(),
        root_authorized,
        &target,
    )?;
    tauri_plugin_opener::reveal_item_in_dir(path)
        .map_err(|error| format!("无法在文件夹中显示图片：{error}"))
}

fn resolve_reveal_image_path(
    document: &Path,
    document_authorized: bool,
    workspace_root: Option<&Path>,
    root_authorized: bool,
    target: &str,
) -> Result<PathBuf, String> {
    if !document_authorized {
        return Err("拒绝从未经授权的文档定位图片".to_owned());
    }
    validate_workspace_document(document)?;
    if workspace_root.is_some() && !root_authorized {
        return Err("拒绝定位未经授权的工作区图片".to_owned());
    }
    let root = workspace_root
        .or_else(|| document.parent())
        .ok_or_else(|| "文档缺少所在目录".to_owned())?;
    let source = document
        .strip_prefix(root)
        .map_err(|_| "文档不属于指定的授权工作区".to_owned())?
        .to_str()
        .ok_or_else(|| "文档路径无效".to_owned())?
        .replace('\\', "/");
    resolve_scoped_image_link(root, &source, target).map(|(path, _)| path)
}

#[tauri::command]
async fn inspect_workspace_images(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
) -> Result<WorkspaceImageInspection, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝检查未经文件夹选择器授权的工作区图片引用".to_owned());
    }
    inspect_workspace_images_on_disk(&root)
}

#[tauri::command]
async fn inspect_workspace_image_references(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    source_relative_path: String,
) -> Result<WorkspaceImageReferenceInspection, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中扫描图片引用".to_owned());
    }
    inspect_workspace_image_references_on_disk(&root, &source_relative_path)
}

#[tauri::command]
async fn preview_workspace_image_move(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    source_relative_path: String,
    destination_relative_path: String,
) -> Result<WorkspaceImageMovePreview, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中预览图片移动".to_owned());
    }
    preview_workspace_image_move_on_disk(&root, &source_relative_path, &destination_relative_path)
}

#[tauri::command]
async fn move_workspace_image_with_references(
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    request: WorkspaceImageLinkRequest,
) -> Result<WorkspaceLinkMoveResponse, String> {
    let root = normalize_existing_path(Path::new(&request.root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中整理图片".to_owned());
    }
    let paths = authorized_paths
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?;
    let approved =
        approved_open_link_fingerprints(&root, &paths, request.open_document_fingerprints)?;
    let result = move_workspace_image_with_open_links(
        &root,
        &request.source_relative_path,
        &request.destination_relative_path,
        &request.expected_preview,
        &approved,
        |document| paths.contains(document),
    )?;
    Ok(WorkspaceLinkMoveResponse {
        changed_documents: result.changed_documents,
        open_updates: result.open_updates,
    })
}

#[tauri::command]
async fn copy_workspace_image_with_references(
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    request: WorkspaceImageLinkRequest,
) -> Result<WorkspaceLinkMoveResponse, String> {
    let root = normalize_existing_path(Path::new(&request.root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中整理图片".to_owned());
    }
    let paths = authorized_paths
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?;
    let approved =
        approved_open_link_fingerprints(&root, &paths, request.open_document_fingerprints)?;
    let result = copy_workspace_image_with_open_links(
        &root,
        &request.source_relative_path,
        &request.destination_relative_path,
        &request.expected_preview,
        &approved,
        |document| paths.contains(document),
    )?;
    Ok(WorkspaceLinkMoveResponse {
        changed_documents: result.changed_documents,
        open_updates: result.open_updates,
    })
}

#[tauri::command]
async fn preview_workspace_image_consolidation(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    destination_relative_path: String,
) -> Result<WorkspaceImageConsolidationPreview, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中预览图片归拢".to_owned());
    }
    preview_workspace_image_consolidation_on_disk(&root, &destination_relative_path)
}

#[tauri::command]
async fn consolidate_workspace_images(
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    request: WorkspaceImageConsolidationRequest,
) -> Result<WorkspaceLinkMoveResponse, String> {
    let root = normalize_existing_path(Path::new(&request.root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中归拢图片".to_owned());
    }
    let paths = authorized_paths
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?;
    let approved =
        approved_open_link_fingerprints(&root, &paths, request.open_document_fingerprints)?;
    let result = consolidate_workspace_images_with_open_links(
        &root,
        &request.destination_relative_path,
        &request.expected_preview,
        &approved,
        |document| paths.contains(document),
    )?;
    Ok(WorkspaceLinkMoveResponse {
        changed_documents: result.changed_documents,
        open_updates: result.open_updates,
    })
}

#[tauri::command]
async fn preview_workspace_document_move(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    source_relative_path: String,
    destination_relative_path: String,
) -> Result<WorkspaceDocumentMovePreview, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中预览文档移动".to_owned());
    }
    preview_workspace_document_move_on_disk(
        &root,
        &source_relative_path,
        &destination_relative_path,
    )
}

#[tauri::command]
async fn move_workspace_document_with_links(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    request: WorkspaceDocumentLinkMoveRequest,
) -> Result<WorkspaceLinkMoveResponse, String> {
    let WorkspaceDocumentLinkMoveRequest {
        root,
        source_relative_path,
        destination_relative_path,
        expected_preview,
        open_document_fingerprints,
    } = request;
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中移动文档".to_owned());
    }
    let mut paths = authorized_paths
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?;
    let preview = preview_workspace_document_move_on_disk(
        &root,
        &source_relative_path,
        &destination_relative_path,
    )?;
    if preview != expected_preview || preview.truncated {
        return Err("文档链接已变化，请重新检查后再移动".to_owned());
    }
    let open_fingerprints =
        approved_open_link_fingerprints(&root, &paths, open_document_fingerprints)?;
    let result = move_workspace_document_with_open_links(
        &root,
        &source_relative_path,
        &destination_relative_path,
        &open_fingerprints,
        |document| paths.contains(document),
    )?;
    relocate_authorized_paths(&mut paths, &result.source, &result.destination);
    drop(paths);
    relocate_recent_documents(&app, &result.source, &result.destination);
    Ok(WorkspaceLinkMoveResponse {
        changed_documents: result.changed_documents,
        open_updates: result.open_updates,
    })
}

fn approved_open_link_fingerprints(
    root: &Path,
    authorized_paths: &HashSet<PathBuf>,
    fingerprints: HashMap<String, String>,
) -> Result<HashMap<PathBuf, String>, String> {
    let mut approved = HashMap::new();
    for (path, fingerprint) in fingerprints {
        let path = normalize_existing_path(Path::new(&path))?;
        if !authorized_paths.contains(&path) || !path.starts_with(root) {
            return Err("链接同步只接受已授权工作区内的打开文档".to_owned());
        }
        if approved.insert(path, fingerprint).is_some() {
            return Err("打开文档的链接同步快照重复".to_owned());
        }
    }
    Ok(approved)
}

#[tauri::command]
async fn create_workspace_file(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    relative_path: String,
) -> Result<OpenDocumentResponse, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中新建文档".to_owned());
    }
    let path = create_workspace_document_entry(&root, &relative_path)?;
    let created = (|| {
        let (bytes, disk_fingerprint) =
            read_document(&path).map_err(|error| format!("读取新建文档失败：{error}"))?;
        authorize(&authorized_paths, path.clone())?;
        Ok(OpenDocumentResponse {
            path: display_path(&path),
            bytes,
            disk_fingerprint,
        })
    })();
    if created.is_err() {
        let _ = fs::remove_file(&path);
    } else {
        let _ = remember_recent_document(&app, &path);
    }
    created
}

#[tauri::command]
async fn create_workspace_directory(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    relative_path: String,
) -> Result<(), String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中新建文件夹".to_owned());
    }
    create_workspace_directory_entry(&root, &relative_path).map(|_| ())
}

#[tauri::command]
async fn move_workspace_entry(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    source_relative_path: String,
    destination_relative_path: String,
) -> Result<Vec<WorkspaceRelocation>, String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中移动条目".to_owned());
    }
    let mut paths = authorized_paths
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?;
    let (source, destination) =
        move_workspace_entry_on_disk(&root, &source_relative_path, &destination_relative_path)?;
    let relocations = relocate_authorized_paths(&mut paths, &source, &destination);
    drop(paths);
    relocate_recent_documents(&app, &source, &destination);
    Ok(relocations)
}

#[cfg(test)]
mod workspace_authorization_tests {
    use super::{
        contains_authorized_path, relocate_authorized_paths, resolve_reveal_image_path,
        resolve_scoped_image_link, validate_copy_destination, WorkspaceSearchEvent,
    };
    use crate::workspace_io::WorkspaceSearchMatch;
    use std::{collections::HashSet, fs, path::PathBuf, time::SystemTime};

    #[test]
    fn copy_destination_cannot_alias_or_recreate_the_protected_original() {
        let fixture = std::env::temp_dir().join(format!(
            "mdeditor-copy-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(SystemTime::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&fixture).unwrap();
        let original = fixture.join("原文件.md");
        fs::write(&original, "external").unwrap();
        assert!(validate_copy_destination(&fixture.join("./原文件.md"), &original).is_err());
        assert!(validate_copy_destination(&fixture.join("副本.md"), &original).is_ok());
        fs::remove_file(&original).unwrap();
        assert!(validate_copy_destination(&original, &original).is_err());
        assert!(validate_copy_destination(&fixture.join("副本.md"), &original).is_ok());

        let removed_directory = fixture.join("已删除目录").join("子目录");
        fs::create_dir_all(&removed_directory).unwrap();
        let missing_original = removed_directory.join("原文件.md");
        fs::write(&missing_original, "external").unwrap();
        let missing_original = fs::canonicalize(missing_original).unwrap();
        fs::remove_dir_all(fixture.join("已删除目录")).unwrap();
        assert!(validate_copy_destination(&fixture.join("副本.md"), &missing_original).is_ok());
        assert!(validate_copy_destination(&missing_original, &missing_original).is_err());
        fs::create_dir_all(&removed_directory).unwrap();
        assert!(validate_copy_destination(
            &removed_directory.join("./原文件.md"),
            &missing_original
        )
        .is_err());
        fs::remove_dir_all(fixture).unwrap();
    }

    #[test]
    fn resolves_absolute_images_only_inside_the_document_directory() {
        let fixture = std::env::temp_dir().join(format!(
            "mdeditor-absolute-image-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(SystemTime::UNIX_EPOCH)
                .expect("current time")
                .as_nanos()
        ));
        let root = fixture.join("文档");
        fs::create_dir_all(&root).expect("create document directory");
        fs::write(root.join("说明.md"), "# 图片").expect("write document");
        let inside = root.join("截图.png");
        fs::write(&inside, [1, 2, 3]).expect("write image");
        let outside = fixture.join("外部.png");
        fs::write(&outside, [1, 2, 3]).expect("write outside image");
        let root = fs::canonicalize(root).expect("canonicalize document directory");

        let (resolved, mime) = resolve_scoped_image_link(
            &root,
            "说明.md",
            inside.to_str().expect("image path is UTF-8"),
        )
        .expect("preview image beside document");
        assert_eq!(
            resolved,
            fs::canonicalize(inside).expect("canonicalize image")
        );
        assert_eq!(mime, "image/png");
        assert!(resolve_scoped_image_link(
            &root,
            "说明.md",
            outside.to_str().expect("outside path is UTF-8")
        )
        .is_err());
        fs::remove_dir_all(fixture).expect("remove image fixture");
    }

    #[test]
    fn image_reveal_requires_document_and_workspace_authorization_and_preserves_containment() {
        let fixture = std::env::temp_dir().join(format!(
            "mdeditor-reveal-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(SystemTime::UNIX_EPOCH)
                .expect("time")
                .as_nanos()
        ));
        fs::create_dir_all(fixture.join("文档")).expect("create document directory");
        fs::create_dir_all(fixture.join("assets")).expect("create assets directory");
        fs::write(fixture.join("文档/说明.md"), "# 图片").expect("write document");
        fs::write(fixture.join("assets/图.png"), [1, 2, 3]).expect("write image");
        let root = fs::canonicalize(&fixture).expect("canonical root");
        let document = root.join("文档/说明.md");
        let target = "../assets/%E5%9B%BE.png";
        assert!(resolve_reveal_image_path(&document, false, Some(&root), true, target).is_err());
        assert!(resolve_reveal_image_path(&document, true, Some(&root), false, target).is_err());
        assert!(resolve_reveal_image_path(&document, true, None, true, target).is_err());
        assert_eq!(
            resolve_reveal_image_path(&document, true, Some(&root), true, target)
                .expect("authorized workspace image"),
            root.join("assets/图.png")
        );
        assert!(resolve_reveal_image_path(
            &document,
            true,
            Some(&root.join("assets")),
            true,
            target
        )
        .is_err());
        for target in [
            "https://example.com/a.png",
            "data:image/png;base64,AA==",
            "../../outside.png",
            "../文档/说明.md",
        ] {
            assert!(resolve_reveal_image_path(&document, true, Some(&root), true, target).is_err());
        }
        fs::remove_dir_all(fixture).expect("remove fixture");
    }

    #[test]
    fn relocates_only_authorized_documents_beneath_the_moved_entry() {
        let source = PathBuf::from("C:/workspace/docs");
        let destination = PathBuf::from("C:/workspace/archive");
        let nested = source.join("nested/note.md");
        let unrelated = PathBuf::from("C:/workspace/other.md");
        let mut paths = HashSet::from([nested.clone(), unrelated.clone()]);

        let relocations = relocate_authorized_paths(&mut paths, &source, &destination);

        assert_eq!(relocations.len(), 1);
        assert!(!paths.contains(&nested));
        assert!(paths.contains(&destination.join("nested/note.md")));
        assert!(paths.contains(&unrelated));
    }

    #[test]
    fn detects_only_authorized_documents_beneath_the_entry() {
        let source = PathBuf::from("C:/workspace/docs");
        let paths = HashSet::from([
            source.join("nested/note.md"),
            PathBuf::from("C:/workspace/other.md"),
        ]);

        assert!(contains_authorized_path(&paths, &source));
        assert!(!contains_authorized_path(
            &paths,
            PathBuf::from("C:/workspace/images").as_path(),
        ));
    }

    #[test]
    fn serializes_workspace_search_events_for_the_renderer_contract() {
        let value = serde_json::to_value(WorkspaceSearchEvent::Batch {
            request_id: "request-1".to_owned(),
            matches: vec![WorkspaceSearchMatch {
                relative_path: "文档/说明.md".to_owned(),
                line: 2,
                column: 3,
                preview: "命中".to_owned(),
            }],
        })
        .expect("serialize event");

        assert_eq!(value["kind"], "batch");
        assert_eq!(value["requestId"], "request-1");
        assert_eq!(value["matches"][0]["relativePath"], "文档/说明.md");
    }
}

#[tauri::command]
async fn copy_workspace_entry(
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    source_relative_path: String,
    destination_relative_path: String,
) -> Result<(), String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中复制条目".to_owned());
    }
    copy_workspace_entry_on_disk(&root, &source_relative_path, &destination_relative_path)
        .map(|_| ())
}

#[tauri::command]
async fn release_document_authorization(
    authorized_paths: State<'_, AuthorizedPaths>,
    closed_documents: State<'_, Mutex<ClosedDocumentHistory>>,
    path: String,
    remember_closed: Option<bool>,
) -> Result<(), String> {
    let supplied = PathBuf::from(path);
    let normalized = normalize_existing_path(&supplied).unwrap_or_else(|_| supplied.clone());
    let mut paths = authorized_paths
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?;
    if remember_closed == Some(true) && paths.contains(&supplied) {
        closed_documents
            .lock()
            .map_err(|_| "关闭文件记录不可用".to_owned())?
            .remember(supplied.clone());
        paths.remove(&supplied);
    } else {
        paths.remove(&normalized);
    }
    Ok(())
}

#[tauri::command]
async fn delete_workspace_entry(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    relative_path: String,
) -> Result<(), String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中删除条目".to_owned());
    }
    let source = resolve_workspace_entry(&root, &relative_path)?;
    let paths = authorized_paths
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?;
    if contains_authorized_path(&paths, &source) {
        return Err("条目仍有已打开文档，请先关闭相关标签页".to_owned());
    }
    trash::delete(&source).map_err(|error| format!("移到系统回收站失败：{error}"))?;
    drop(paths);
    remove_recent_documents(&app, &source);
    Ok(())
}

#[tauri::command]
async fn delete_workspace_image(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    root: String,
    relative_path: String,
    expected_references: Vec<WorkspaceImageReference>,
) -> Result<(), String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝在未经文件夹选择器授权的工作区中删除图片".to_owned());
    }
    let inspection = inspect_workspace_image_references_on_disk(&root, &relative_path)?;
    if inspection.truncated {
        return Err("图片引用扫描达到安全上限，不会删除图片".to_owned());
    }
    if inspection.references != expected_references {
        return Err("图片引用在确认后发生变化，请重新预览后再删除".to_owned());
    }
    let source = resolve_workspace_file(&root, &relative_path)?;
    let paths = authorized_paths
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?;
    if contains_authorized_path(&paths, &source) {
        return Err("图片仍被已打开文件授权占用，无法删除".to_owned());
    }
    trash::delete(&source).map_err(|error| format!("移到系统回收站失败：{error}"))?;
    drop(paths);
    remove_recent_documents(&app, &source);
    Ok(())
}

#[tauri::command]
async fn start_workspace_search(
    app: AppHandle,
    authorized_roots: State<'_, AuthorizedRoots>,
    active_searches: State<'_, ActiveWorkspaceSearches>,
    root: String,
    request_id: String,
    query: String,
    options: WorkspaceSearchOptions,
) -> Result<(), String> {
    let root = normalize_existing_path(Path::new(&root))?;
    if !is_authorized_root(&authorized_roots, &root)? {
        return Err("拒绝搜索未经文件夹选择器授权的工作区".to_owned());
    }
    if request_id.is_empty() || request_id.len() > 128 {
        return Err("工作区搜索请求标识无效".to_owned());
    }
    let cancelled = Arc::new(AtomicBool::new(false));
    if let Some((_, previous)) = active_searches
        .0
        .lock()
        .map_err(|_| "工作区搜索状态不可用".to_owned())?
        .insert(request_id.clone(), (root.clone(), cancelled.clone()))
    {
        previous.store(true, Ordering::Relaxed);
    }

    tauri::async_runtime::spawn_blocking(move || {
        let emit_app = app.clone();
        let emit_request = request_id.clone();
        let completion = search_workspace(&root, &query, options, &cancelled, move |matches| {
            emit_app
                .emit(
                    "workspace-search",
                    WorkspaceSearchEvent::Batch {
                        request_id: emit_request.clone(),
                        matches,
                    },
                )
                .map_err(|error| format!("发送工作区搜索结果失败：{error}"))
        });

        if let Ok(mut searches) = app.state::<ActiveWorkspaceSearches>().0.lock() {
            let is_current = searches
                .get(&request_id)
                .is_some_and(|(_, current)| Arc::ptr_eq(current, &cancelled));
            if is_current {
                searches.remove(&request_id);
            }
        }

        let event = match completion {
            Ok(WorkspaceSearchCompletion::Complete { truncated }) => {
                WorkspaceSearchEvent::Complete {
                    request_id,
                    truncated,
                }
            }
            Ok(WorkspaceSearchCompletion::Cancelled) => {
                WorkspaceSearchEvent::Cancelled { request_id }
            }
            Err(message) => WorkspaceSearchEvent::Error {
                request_id,
                message,
            },
        };
        let _ = app.emit("workspace-search", event);
    });
    Ok(())
}

#[tauri::command]
async fn cancel_workspace_search(
    active_searches: State<'_, ActiveWorkspaceSearches>,
    request_id: String,
) -> Result<(), String> {
    if let Some((_, cancelled)) = active_searches
        .0
        .lock()
        .map_err(|_| "工作区搜索状态不可用".to_owned())?
        .remove(&request_id)
    {
        cancelled.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
async fn list_recent_documents(app: AppHandle) -> Result<Vec<String>, String> {
    read_recent_documents(&app)
}

#[tauri::command]
async fn list_recent_workspaces(app: AppHandle) -> Result<Vec<String>, String> {
    read_recent_workspaces(&app)
}

#[tauri::command]
async fn open_recent_document(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    closed_documents: State<'_, Mutex<ClosedDocumentHistory>>,
    path: String,
    reopen_closed: Option<bool>,
) -> Result<OpenDocumentResponse, String> {
    let supplied = PathBuf::from(&path);
    let closed = reopen_closed == Some(true)
        && closed_documents
            .lock()
            .map_err(|_| "关闭文件记录不可用".to_owned())?
            .contains(&supplied);
    if !closed
        && !read_recent_documents(&app)?
            .iter()
            .any(|recent| recent == &path)
    {
        return Err("拒绝打开不在最近文件记录中的路径".to_owned());
    }

    let path = normalize_existing_path(&supplied)?;
    if closed && path != supplied {
        return Err("关闭的文件路径已变化，请重新选择文件".to_owned());
    }
    let (bytes, disk_fingerprint) =
        read_document(&path).map_err(|error| format!("读取文件失败：{error}"))?;
    authorize(&authorized_paths, path.clone())?;
    if closed {
        closed_documents
            .lock()
            .map_err(|_| "关闭文件记录不可用".to_owned())?
            .forget(&supplied);
    }
    let _ = remember_recent_document(&app, &path);

    Ok(OpenDocumentResponse {
        path: display_path(&path),
        bytes,
        disk_fingerprint,
    })
}

#[tauri::command]
async fn save_document(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    request: SaveDocumentRequest,
) -> Result<SavedDocumentResponse, DocumentSaveError> {
    let issued = Path::new(&request.path);
    if !is_authorized(&authorized_paths, issued)? {
        return Err("拒绝写入未经文件选择器授权的路径".to_owned().into());
    }
    let path = fs::canonicalize(issued).map_err(|error| DocumentSaveError {
        code: if error.kind() == io::ErrorKind::NotFound {
            "external-change"
        } else {
            "save-failed"
        },
        message: format!("无法读取原文件，当前编辑仍保留：{error}"),
    })?;
    if path != issued {
        return Err(DocumentSaveError {
            code: "external-change",
            message: "原文件路径已被其他程序替换，当前编辑仍保留".to_owned(),
        });
    }

    let disk_fingerprint = atomic_save(&path, &request.bytes, Some(&request.expected_fingerprint))
        .map_err(|error| DocumentSaveError {
            code: if matches!(error, SaveError::Conflict) {
                "external-change"
            } else {
                "save-failed"
            },
            message: error.to_string(),
        })?;
    let _ = remember_recent_document(&app, &path);

    Ok(SavedDocumentResponse {
        path: display_path(&path),
        disk_fingerprint,
    })
}

#[tauri::command]
async fn rename_document(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    request: RenameDocumentRequest,
) -> Result<RenamedDocumentResponse, String> {
    let source = normalize_existing_path(Path::new(&request.path))?;
    let mut paths = authorized_paths
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用".to_owned())?;
    if !paths.contains(&source) {
        return Err("拒绝重命名未经文件选择器授权的文档".to_owned());
    }
    let destination =
        prepare_document_rename(&source, &request.new_name, &request.expected_fingerprint)?;
    if !workspace_io::is_markdown_path(&destination) {
        return Err("重命名后必须保留 Markdown 扩展名".to_owned());
    }
    let mut open_updates = Vec::new();
    if let Some(root) = request.workspace_root {
        let root = normalize_existing_path(Path::new(&root))?;
        if !is_authorized_root(&authorized_roots, &root)? {
            return Err("拒绝在未经授权的工作区中更新重命名链接".to_owned());
        }
        let source_relative = source
            .strip_prefix(&root)
            .map_err(|_| "文档不在指定工作区内".to_owned())?
            .to_string_lossy()
            .replace('\\', "/");
        let destination_relative = destination
            .strip_prefix(&root)
            .map_err(|_| "目标不在指定工作区内".to_owned())?
            .to_string_lossy()
            .replace('\\', "/");
        let preview = preview_workspace_document_move_on_disk(
            &root,
            &source_relative,
            &destination_relative,
        )?;
        if request.expected_link_preview.as_ref() != Some(&preview) || preview.truncated {
            return Err("文档链接已变化，请重新检查后再重命名".to_owned());
        }
        let open_fingerprints =
            approved_open_link_fingerprints(&root, &paths, request.open_document_fingerprints)?;
        open_updates = rename_workspace_document_with_open_links(
            &root,
            &source_relative,
            &destination_relative,
            &open_fingerprints,
            |path| paths.contains(path),
        )?
        .open_updates;
    } else {
        if request.expected_link_preview.is_some() {
            return Err("链接更新缺少已授权的工作区".to_owned());
        }
        move_file_exclusive(&source, &destination)
            .map_err(|error| format!("重命名失败，目标已存在或文件无法移动：{error}"))?;
    }
    relocate_authorized_paths(&mut paths, &source, &destination);
    drop(paths);
    relocate_recent_documents(&app, &source, &destination);
    let disk_fingerprint = open_updates
        .iter()
        .find(|update| update.path == display_path(&destination))
        .map_or(request.expected_fingerprint, |update| {
            update.disk_fingerprint.clone()
        });
    Ok(RenamedDocumentResponse {
        path: display_path(&destination),
        disk_fingerprint,
        open_updates,
    })
}

#[tauri::command]
async fn save_document_as(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    request: SaveDocumentAsRequest,
) -> Result<Option<SavedDocumentResponse>, String> {
    #[cfg(feature = "webdriver")]
    if let Some(path) = std::env::var_os("MDEDITOR_NATIVE_SAVE_COPY_PATH") {
        return save_document_copy(&app, &authorized_paths, request, &PathBuf::from(path));
    }
    let selected = app
        .dialog()
        .file()
        .add_filter("Markdown", &["md", "markdown", "mdown", "mkd"])
        .set_file_name(&request.suggested_name)
        .blocking_save_file();
    let Some(selected) = selected else {
        return Ok(None);
    };

    let selected = selected
        .into_path()
        .map_err(|_| "当前只支持保存到本地文件".to_owned())?;
    save_document_copy(&app, &authorized_paths, request, &selected)
}

fn save_document_copy(
    app: &AppHandle,
    authorized_paths: &State<'_, AuthorizedPaths>,
    request: SaveDocumentAsRequest,
    selected: &Path,
) -> Result<Option<SavedDocumentResponse>, String> {
    let path = normalize_destination_path(selected)?;
    if let Some(protected) = request.protected_path {
        validate_copy_destination(&path, Path::new(&protected))?;
    }
    let expected_fingerprint = match read_document(&path) {
        Ok((_, fingerprint)) => Some(fingerprint),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(format!("检查目标文件失败：{error}")),
    };
    let disk_fingerprint = atomic_save(&path, &request.bytes, expected_fingerprint.as_deref())
        .map_err(|error| error.to_string())?;
    let path = normalize_existing_path(&path)?;
    authorize(authorized_paths, path.clone())?;
    let _ = remember_recent_document(app, &path);

    Ok(Some(SavedDocumentResponse {
        path: display_path(&path),
        disk_fingerprint,
    }))
}

fn validate_copy_destination(destination: &Path, protected: &Path) -> Result<(), String> {
    // The protected document and any of its parents may have been deleted.
    // Resolve the surviving ancestor, retaining the missing path components.
    let mut ancestor = protected;
    let mut missing = Vec::new();
    let protected = loop {
        match fs::canonicalize(ancestor) {
            Ok(mut resolved) => {
                for component in missing.iter().rev() {
                    resolved.push(component);
                }
                break resolved;
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                missing.push(ancestor.file_name().ok_or("原文件路径无效")?);
                ancestor = ancestor.parent().ok_or("原文件路径缺少父目录")?;
            }
            Err(error) => return Err(format!("无法解析原文件路径：{error}")),
        }
    };
    let destination = normalize_existing_path(destination)
        .or_else(|_| normalize_destination_path(destination))?;
    if destination == protected {
        return Err("另存副本需要选择不同的文件名或位置，原文件未更改".to_owned());
    }
    Ok(())
}

fn authorized_document_path(
    paths: &State<'_, AuthorizedPaths>,
    path: &str,
) -> Result<PathBuf, String> {
    let issued = Path::new(path);
    if !is_authorized(paths, issued)? {
        return Err("拒绝访问未经文件选择器授权的文档".to_owned());
    }
    let resolved = normalize_existing_path(issued)?;
    if resolved != issued {
        return Err("文档路径已变化，请通过文件选择器重新打开".to_owned());
    }
    validate_workspace_document(&resolved)?;
    Ok(resolved)
}

#[tauri::command]
async fn read_authorized_document(
    authorized_paths: State<'_, AuthorizedPaths>,
    path: String,
) -> Result<OpenDocumentResponse, String> {
    let path = authorized_document_path(&authorized_paths, &path)?;
    let (bytes, disk_fingerprint) =
        read_document_with_limit(&path, workspace_io::MAX_WORKSPACE_DOCUMENT_BYTES)
            .map_err(|error| error.to_string())?;
    Ok(OpenDocumentResponse {
        path: display_path(&path),
        bytes,
        disk_fingerprint,
    })
}

#[tauri::command]
async fn reveal_document(
    authorized_paths: State<'_, AuthorizedPaths>,
    path: String,
) -> Result<(), String> {
    let path = authorized_document_path(&authorized_paths, &path)?;
    tauri_plugin_opener::reveal_item_in_dir(path)
        .map_err(|error| format!("显示文件位置失败：{error}"))
}

#[tauri::command]
async fn save_application_session(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    session: Option<ApplicationSession>,
) -> Result<(), String> {
    let path = app_data_file(&app, STATE_DIRECTORY, "session.json")?;
    let paths = authorized_paths
        .0
        .lock()
        .map_err(|_| "文件授权状态不可用")?;
    let roots = authorized_roots
        .0
        .lock()
        .map_err(|_| "工作区授权状态不可用")?;
    application_session::save_session(
        &path,
        session.as_ref(),
        |path| paths.contains(path),
        |root| roots.contains(root),
    )
}

#[tauri::command]
async fn restore_application_session(
    app: AppHandle,
    authorized_paths: State<'_, AuthorizedPaths>,
    authorized_roots: State<'_, AuthorizedRoots>,
    active_watcher: State<'_, ActiveWorkspaceWatcher>,
) -> Result<RestoredApplicationSession, String> {
    let path = app_data_file(&app, STATE_DIRECTORY, "session.json")?;
    let session = application_session::load_session(&path)?;
    let mut restored = RestoredApplicationSession {
        workspace: None,
        active_path: None,
        editor_mode: "hybrid".to_owned(),
        view_layout: "single".to_owned(),
        documents: vec![],
        warnings: vec![],
    };
    let Some(session) = session else {
        return Ok(restored);
    };
    restored.editor_mode = session.editor_mode;
    restored.view_layout = session.view_layout;
    if let Some(root) = session.workspace_root {
        let result = (|| {
            let resolved = normalize_existing_path(Path::new(&root))?;
            if resolved != Path::new(&root) {
                return Err("上次文件夹路径已变化".to_owned());
            }
            let workspace = workspace_response(&resolved)?;
            let watcher = create_workspace_watcher(app.clone(), &resolved)?;
            authorized_roots
                .0
                .lock()
                .map_err(|_| "工作区授权状态不可用")?
                .insert(resolved.clone());
            *active_watcher
                .0
                .lock()
                .map_err(|_| "工作区监听状态不可用")? = Some(watcher);
            let _ = remember_recent_path(&app, RECENT_WORKSPACE_FILE, "文件夹", &resolved);
            Ok::<_, String>(workspace)
        })();
        match result {
            Ok(workspace) => restored.workspace = Some(workspace),
            Err(error) => restored.warnings.push(format!("未恢复文件夹：{error}")),
        }
    }
    let mut total_bytes = 0;
    for item in session.documents {
        let result = (|| {
            let path = normalize_existing_path(Path::new(&item.path))?;
            if path != Path::new(&item.path) {
                return Err("路径已变化".to_owned());
            }
            validate_workspace_document(&path)?;
            let (bytes, disk_fingerprint) = read_document_with_limit(
                &path,
                workspace_io::MAX_WORKSPACE_DOCUMENT_BYTES.min(64 * 1024 * 1024 - total_bytes),
            )
            .map_err(|error| error.to_string())?;
            total_bytes += bytes.len() as u64;
            authorize(&authorized_paths, path.clone())?;
            Ok::<_, String>(OpenDocumentResponse {
                path: display_path(&path),
                bytes,
                disk_fingerprint,
            })
        })();
        match result {
            Ok(document) => restored.documents.push(RestoredSessionDocument {
                document,
                position: item.position,
            }),
            Err(error) => restored.warnings.push(format!(
                "未恢复“{}”：{error}",
                Path::new(&item.path)
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
            )),
        }
    }
    restored.active_path = session.active_path.filter(|path| {
        restored
            .documents
            .iter()
            .any(|item| item.document.path == *path)
    });
    Ok(restored)
}

fn export_html_to_path(path: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    let path = normalize_destination_path(path)?;
    let expected_fingerprint = match read_document(&path) {
        Ok((_, fingerprint)) => Some(fingerprint),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(format!("检查 HTML 导出目标失败：{error}")),
    };
    atomic_save(&path, bytes, expected_fingerprint.as_deref())
        .map_err(|error| format!("导出 HTML 失败：{error}"))?;
    normalize_existing_path(&path)
}

#[tauri::command]
async fn export_html(app: AppHandle, request: ExportHtmlRequest) -> Result<Option<String>, String> {
    let selected = app
        .dialog()
        .file()
        .add_filter("HTML", &["html", "htm"])
        .set_file_name(&request.suggested_name)
        .blocking_save_file();
    let Some(selected) = selected else {
        return Ok(None);
    };

    let selected = selected
        .into_path()
        .map_err(|_| "当前只支持导出到本地文件".to_owned())?;
    let path = export_html_to_path(&selected, &request.bytes)?;
    Ok(Some(display_path(&path)))
}

#[tauri::command]
async fn export_pdf(app: AppHandle, request: ExportPdfRequest) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        pdf_export::export(
            &app,
            request.bytes,
            &request.suggested_name,
            request.metadata.as_ref(),
        )
    })
    .await
    .map_err(|error| format!("PDF 导出任务失败：{error}"))?
}

fn export_image_to_path(path: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
    const MAXIMUM_PNG_BYTES: usize = 128 * 1024 * 1024;
    if !bytes.starts_with(PNG_SIGNATURE) {
        return Err("图片导出数据不是有效的 PNG".to_owned());
    }
    if bytes.len() > MAXIMUM_PNG_BYTES {
        return Err("图片导出数据超过 128 MiB 限制".to_owned());
    }
    let path = normalize_destination_path(path)?;
    let expected_fingerprint = match read_document(&path) {
        Ok((_, fingerprint)) => Some(fingerprint),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(format!("检查 PNG 导出目标失败：{error}")),
    };
    atomic_save(&path, bytes, expected_fingerprint.as_deref())
        .map_err(|error| format!("导出 PNG 失败：{error}"))?;
    normalize_existing_path(&path)
}

#[tauri::command]
async fn export_image(
    app: AppHandle,
    request: ExportImageRequest,
) -> Result<Option<String>, String> {
    let selected = app
        .dialog()
        .file()
        .add_filter("PNG image", &["png"])
        .set_file_name(&request.suggested_name)
        .blocking_save_file();
    let Some(selected) = selected else {
        return Ok(None);
    };

    let selected = selected
        .into_path()
        .map_err(|_| "当前只支持导出到本地文件".to_owned())?;
    let path = export_image_to_path(&selected, &request.bytes)?;
    Ok(Some(display_path(&path)))
}

fn export_docx_to_path(
    path: &Path,
    html: &[u8],
    program: &OsStr,
    reference: Option<&[u8]>,
    metadata: Option<&DocumentExportMetadata>,
) -> Result<(PathBuf, Vec<String>), String> {
    if let Some(metadata) = metadata {
        metadata.validate()?;
    }
    let path = normalize_destination_path(path)?;
    let expected_fingerprint = match read_document(&path) {
        Ok((_, fingerprint)) => Some(fingerprint),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(format!("检查 DOCX 导出目标失败：{error}")),
    };
    let mut converted = convert_html_to_docx_at(program, html, reference)?;
    if let Some(metadata) = metadata {
        converted.bytes = metadata.apply_to_docx(&converted.bytes)?;
        docx_reference::validate_package(
            &converted.bytes,
            160 * 1024 * 1024,
            512 * 1024 * 1024,
            false,
        )
        .map_err(|error| format!("DOCX 文档属性结果无效：{error}"))?;
    }
    atomic_save(&path, &converted.bytes, expected_fingerprint.as_deref())
        .map_err(|error| format!("导出 DOCX 失败：{error}"))?;
    Ok((normalize_existing_path(&path)?, converted.warnings))
}

#[tauri::command]
async fn get_pandoc_status() -> Result<PandocStatus, String> {
    tauri::async_runtime::spawn_blocking(|| detect_pandoc_at(OsStr::new("pandoc")))
        .await
        .map_err(|error| format!("检测 Pandoc 失败：{error}"))
}

#[tauri::command]
async fn export_docx(
    app: AppHandle,
    request: ExportDocxRequest,
) -> Result<Option<ExportDocxResponse>, String> {
    if let Some(metadata) = &request.metadata {
        metadata.validate()?;
    }
    let reference_app = app.clone();
    let id = request.reference_template_id;
    let reference = tauri::async_runtime::spawn_blocking(move || {
        let state = reference_app.state::<DocxReferences>();
        let _guard = state
            .0
            .lock()
            .map_err(|_| "DOCX 模板状态不可用".to_owned())?;
        docx_reference::export_snapshot(
            &app_data_file(&reference_app, "docx-templates", "current.json")?,
            id.as_deref(),
        )
    })
    .await
    .map_err(|error| format!("检查 DOCX 模板失败：{error}"))??;
    #[cfg(feature = "webdriver")]
    let test_path = std::env::var_os("MDEDITOR_NATIVE_DOCX_EXPORT_PATH").map(PathBuf::from);
    #[cfg(not(feature = "webdriver"))]
    let test_path: Option<PathBuf> = None;
    let selected = if let Some(path) = test_path {
        if !path.is_absolute() {
            return Err("原生 DOCX 测试目标必须是绝对路径".to_owned());
        }
        path
    } else {
        let selected = app
            .dialog()
            .file()
            .add_filter("Word document", &["docx"])
            .set_file_name(&request.suggested_name)
            .blocking_save_file();
        let Some(selected) = selected else {
            return Ok(None);
        };
        selected
            .into_path()
            .map_err(|_| "当前只支持导出到本地文件".to_owned())?
    };
    let (path, warnings) = tauri::async_runtime::spawn_blocking(move || {
        export_docx_to_path(
            &selected,
            &request.bytes,
            OsStr::new("pandoc"),
            reference.as_deref(),
            request.metadata.as_ref(),
        )
    })
    .await
    .map_err(|error| format!("等待 Pandoc 转换失败：{error}"))??;
    Ok(Some(ExportDocxResponse {
        path: display_path(&path),
        warnings,
    }))
}

#[tauri::command]
async fn get_docx_reference_template(
    app: AppHandle,
) -> Result<Option<DocxReferenceTemplate>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<DocxReferences>();
        let _guard = state
            .0
            .lock()
            .map_err(|_| "DOCX 模板状态不可用".to_owned())?;
        docx_reference::get(&app_data_file(&app, "docx-templates", "current.json")?)
    })
    .await
    .map_err(|error| format!("读取 DOCX 模板失败：{error}"))?
}

#[tauri::command]
async fn get_docx_export_page_bounds(
    app: AppHandle,
    reference_template_id: Option<String>,
) -> Result<docx_image_layout::DocxPageBounds, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<DocxReferences>();
        let _guard = state
            .0
            .lock()
            .map_err(|_| "DOCX 模板状态不可用".to_owned())?;
        let reference = docx_reference::export_snapshot(
            &app_data_file(&app, "docx-templates", "current.json")?,
            reference_template_id.as_deref(),
        )?;
        docx_image_layout::export_page_bounds(reference.as_deref())
    })
    .await
    .map_err(|error| format!("读取 DOCX 页面失败：{error}"))?
}

#[tauri::command]
async fn import_docx_reference_template(
    app: AppHandle,
    request: ImportDocxReferenceRequest,
) -> Result<DocxReferenceTemplate, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<DocxReferences>();
        let _guard = state
            .0
            .lock()
            .map_err(|_| "DOCX 模板状态不可用".to_owned())?;
        docx_reference::import(
            &app_data_file(&app, "docx-templates", "current.json")?,
            &request.file_name,
            &request.bytes,
        )
    })
    .await
    .map_err(|error| format!("保存 DOCX 模板失败：{error}"))?
}

#[tauri::command]
async fn clear_docx_reference_template(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<DocxReferences>();
        let _guard = state
            .0
            .lock()
            .map_err(|_| "DOCX 模板状态不可用".to_owned())?;
        docx_reference::clear(&app_data_file(&app, "docx-templates", "current.json")?)
    })
    .await
    .map_err(|error| format!("清除 DOCX 模板失败：{error}"))?
}

fn recovery_path(app: &AppHandle) -> Result<PathBuf, String> {
    app_data_file(app, RECOVERY_DIRECTORY, RECOVERY_FILE)
}

fn load_recovery_snapshot_from_path(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("读取恢复稿失败：{error}")),
    }
}

fn save_recovery_snapshot_to_path(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "恢复稿路径缺少父目录".to_owned())?;
    fs::create_dir_all(parent).map_err(|error| format!("创建恢复目录失败：{error}"))?;

    let expected_fingerprint = match read_document(path) {
        Ok((_, fingerprint)) => Some(fingerprint),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(format!("检查现有恢复稿失败：{error}")),
    };

    atomic_save(path, bytes, expected_fingerprint.as_deref())
        .map(|_| ())
        .map_err(|error| format!("写入恢复稿失败：{error}"))
}

fn clear_recovery_snapshot_at_path(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("删除恢复稿失败：{error}")),
    }
}

#[tauri::command]
async fn load_recovery_snapshot(app: AppHandle) -> Result<Option<String>, String> {
    load_recovery_snapshot_from_path(&recovery_path(&app)?)
        .map(|snapshot| snapshot.map(|bytes| byte_transport::encode(&bytes)))
}

#[tauri::command]
async fn save_recovery_snapshot(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("恢复稿必须使用原始字节传输".to_owned());
    };
    save_recovery_snapshot_to_path(&recovery_path(&app)?, bytes)
}

#[tauri::command]
async fn clear_recovery_snapshot(app: AppHandle) -> Result<(), String> {
    clear_recovery_snapshot_at_path(&recovery_path(&app)?)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_paths = std::env::args_os()
        .skip(1)
        .filter(|argument| !argument.to_string_lossy().starts_with('-'))
        .map(PathBuf::from)
        .collect();
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());
    #[cfg(feature = "webdriver")]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());
    #[cfg(windows)]
    let builder = builder.setup(|app| Ok(clipboard_access::install(app)?));

    builder
        .manage(AuthorizedPaths::default())
        .manage(Mutex::new(ClosedDocumentHistory::default()))
        .manage(StartupPaths(Mutex::new(startup_paths)))
        .manage(AuthorizedRoots::default())
        .manage(ActiveWorkspaceWatcher::default())
        .manage(ActiveWorkspaceSearches::default())
        .manage(DroppedImages::default())
        .manage(DocxReferences::default())
        .manage(pdf_export::PdfExports::default())
        .register_uri_scheme_protocol("mdeditor-pdf", |context, request| {
            context
                .app_handle()
                .state::<pdf_export::PdfExports>()
                .serve(
                    context.webview_label(),
                    request.method().as_str(),
                    request.uri().path(),
                )
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                let app = window.app_handle().clone();
                let paths = paths.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    for path in paths {
                        let is_image = path
                            .extension()
                            .and_then(OsStr::to_str)
                            .map(|extension| {
                                matches!(
                                    extension.to_ascii_lowercase().as_str(),
                                    "avif" | "gif" | "jpeg" | "jpg" | "png" | "webp"
                                )
                            })
                            .unwrap_or(false);
                        if is_image {
                            if let Ok(path) = normalize_existing_path(&path) {
                                if let Ok(mut authorized) = app.state::<DroppedImages>().0.lock() {
                                    authorized.insert(path.clone());
                                }
                                let _ = app.emit("external-image-dropped", display_path(&path));
                            }
                            continue;
                        }
                        let opened = open_external_document(&app, &path);
                        let _ = app.emit("external-document-opened", opened);
                    }
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            read_authorized_document,
            reveal_document,
            save_application_session,
            restore_application_session,
            open_document,
            open_startup_documents,
            open_workspace,
            refresh_workspace,
            close_workspace,
            open_workspace_document,
            read_workspace_document,
            open_workspace_link,
            import_workspace_image,
            import_workspace_image_data,
            read_workspace_image,
            import_document_image,
            import_document_image_data,
            import_dropped_document_image,
            read_document_image,
            reveal_document_image,
            inspect_workspace_images,
            inspect_workspace_image_references,
            preview_workspace_image_move,
            move_workspace_image_with_references,
            copy_workspace_image_with_references,
            preview_workspace_image_consolidation,
            consolidate_workspace_images,
            preview_workspace_document_move,
            move_workspace_document_with_links,
            create_workspace_file,
            create_workspace_directory,
            move_workspace_entry,
            copy_workspace_entry,
            delete_workspace_entry,
            delete_workspace_image,
            release_document_authorization,
            start_workspace_search,
            cancel_workspace_search,
            open_recent_document,
            list_recent_documents,
            list_recent_workspaces,
            save_document,
            rename_document,
            save_document_as,
            export_html,
            export_pdf,
            export_image,
            get_pandoc_status,
            get_docx_reference_template,
            get_docx_export_page_bounds,
            import_docx_reference_template,
            clear_docx_reference_template,
            export_docx,
            load_recovery_snapshot,
            save_recovery_snapshot,
            clear_recovery_snapshot
        ])
        .run(tauri::generate_context!())
        .expect("error while running MDEditor");
}

#[cfg(test)]
mod export_tests {
    use super::{detect_pandoc_at, export_html_to_path, export_image_to_path};
    use crate::{docx_export::validate_pandoc_html, docx_reference::validate_package};
    use std::{ffi::OsStr, fs, time::SystemTime};

    #[test]
    fn exports_complete_html_bytes_and_replaces_an_existing_target() {
        let unique = SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock should be after epoch")
            .as_nanos();
        let directory =
            std::env::temp_dir().join(format!("mdeditor-export-{}-{unique}", std::process::id()));
        fs::create_dir_all(&directory).expect("create export test directory");
        let target = directory.join("示例 export.html");
        fs::write(&target, b"old").expect("seed export target");
        let html = "<!doctype html><title>示例</title>".as_bytes();

        let exported = export_html_to_path(&target, html).expect("export html");

        assert_eq!(
            exported,
            fs::canonicalize(&target).expect("canonical target")
        );
        assert_eq!(fs::read(&target).expect("read exported html"), html);
        fs::remove_dir_all(directory).expect("remove export test directory");
    }

    #[test]
    fn exports_only_bounded_png_bytes() {
        let unique = SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock should be after epoch")
            .as_nanos();
        let directory = std::env::temp_dir().join(format!(
            "mdeditor-image-export-{}-{unique}",
            std::process::id()
        ));
        fs::create_dir_all(&directory).expect("create image export directory");
        let target = directory.join("示例.png");
        let png = b"\x89PNG\r\n\x1a\nfixture";

        let exported = export_image_to_path(&target, png).expect("export png");
        assert_eq!(fs::read(&exported).expect("read png"), png);
        assert!(export_image_to_path(&target, b"not png").is_err());
        fs::remove_dir_all(directory).expect("remove image export directory");
    }

    #[test]
    fn reports_a_missing_optional_pandoc_without_affecting_startup() {
        let status = detect_pandoc_at(OsStr::new("mdeditor-pandoc-command-that-does-not-exist"));
        assert!(!status.available);
        assert!(status.version.is_none());
        assert_eq!(status.install_url, "https://pandoc.org/installing.html");
    }

    #[test]
    fn validates_bounded_html_and_docx_conversion_boundaries() {
        assert!(validate_pandoc_html(b"<!doctype html><p>safe</p>", 64).is_ok());
        assert!(validate_pandoc_html(b"not html", 64).is_err());
        assert!(validate_pandoc_html(b"<!doctype html>", 8).is_err());
        assert!(validate_package(b"PK\x03\x04docx", 16, 32, true).is_err());
        assert!(validate_package(b"not docx", 16, 32, true).is_err());
    }
}

#[cfg(test)]
mod recovery_tests {
    use super::{
        clear_recovery_snapshot_at_path, load_recovery_snapshot_from_path,
        save_recovery_snapshot_to_path,
    };
    use std::{fs, path::PathBuf, time::SystemTime};

    fn test_directory() -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock should be after epoch")
            .as_nanos();
        std::env::temp_dir().join(format!("mdeditor-recovery-{}-{unique}", std::process::id()))
    }

    #[test]
    fn recovery_snapshot_round_trips_replaces_and_clears_exact_bytes() {
        let directory = test_directory();
        let target = directory.join("nested").join("active.json");
        let first = br#"{"version":2,"tabs":[{"markdown":"draft\r\n"}]}"#;
        let second = "{\"version\":2,\"tabs\":[{\"markdown\":\"中文🙂\\n\"}]}".as_bytes();

        assert_eq!(
            load_recovery_snapshot_from_path(&target).expect("load missing snapshot"),
            None
        );
        clear_recovery_snapshot_at_path(&target).expect("clear missing snapshot");

        save_recovery_snapshot_to_path(&target, first).expect("save first snapshot");
        assert_eq!(
            load_recovery_snapshot_from_path(&target).expect("load first snapshot"),
            Some(first.to_vec())
        );

        save_recovery_snapshot_to_path(&target, second).expect("replace snapshot");
        assert_eq!(
            load_recovery_snapshot_from_path(&target).expect("load replaced snapshot"),
            Some(second.to_vec())
        );
        assert_eq!(
            fs::read_dir(target.parent().expect("snapshot parent"))
                .expect("read snapshot directory")
                .count(),
            1,
            "atomic replacement must not leak a temporary file"
        );

        clear_recovery_snapshot_at_path(&target).expect("clear snapshot");
        assert_eq!(
            load_recovery_snapshot_from_path(&target).expect("load cleared snapshot"),
            None
        );
        fs::remove_dir_all(directory).expect("remove recovery test directory");
    }
}
