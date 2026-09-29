use crate::file_io::{atomic_save, read_document};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    io::{self, Read},
    path::Path,
};

pub(crate) const MAX_SESSION_DOCUMENTS: usize = 64;
const MAX_SESSION_BYTES: u64 = 256 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct DocumentPosition {
    pub(crate) anchor: usize,
    pub(crate) head: usize,
    pub(crate) scroll_line: usize,
    pub(crate) scroll_fraction: f64,
    pub(crate) preview_line: Option<usize>,
    pub(crate) preview_fraction: Option<f64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct SessionDocument {
    pub(crate) path: String,
    pub(crate) position: DocumentPosition,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ApplicationSession {
    pub(crate) version: u8,
    pub(crate) workspace_root: Option<String>,
    pub(crate) active_path: Option<String>,
    pub(crate) editor_mode: String,
    pub(crate) view_layout: String,
    pub(crate) documents: Vec<SessionDocument>,
}

pub(crate) fn validate_session(session: &ApplicationSession) -> Result<(), String> {
    if session.version != 1
        || session.documents.len() > MAX_SESSION_DOCUMENTS
        || !matches!(session.editor_mode.as_str(), "source" | "hybrid")
        || !matches!(session.view_layout.as_str(), "single" | "split")
    {
        return Err("会话版本不支持或文档数量超过上限".to_owned());
    }
    let valid_path =
        |path: &str| !path.is_empty() && path.len() <= 32768 && Path::new(path).is_absolute();
    if session
        .workspace_root
        .as_deref()
        .is_some_and(|root| !valid_path(root))
    {
        return Err("会话文件夹路径无效".to_owned());
    }
    let mut seen = HashSet::new();
    for document in &session.documents {
        let position = &document.position;
        if !valid_path(&document.path)
            || !seen.insert(&document.path)
            || position.anchor > 100_000_000
            || position.head > 100_000_000
            || position.scroll_line == 0
            || position.scroll_line > 100_000_000
            || !position.scroll_fraction.is_finite()
            || !(0.0..=1.0).contains(&position.scroll_fraction)
            || position
                .preview_line
                .is_some_and(|line| line == 0 || line > 100_000_000)
            || position
                .preview_fraction
                .is_some_and(|fraction| !fraction.is_finite() || !(0.0..=1.0).contains(&fraction))
        {
            return Err("会话文档路径或阅读位置无效".to_owned());
        }
    }
    if session
        .active_path
        .as_ref()
        .is_some_and(|path| !seen.contains(path))
    {
        return Err("会话当前文档不在标签页中".to_owned());
    }
    Ok(())
}

pub(crate) fn save_session<F, G>(
    path: &Path,
    session: Option<&ApplicationSession>,
    mut document_authorized: F,
    mut root_authorized: G,
) -> Result<(), String>
where
    F: FnMut(&Path) -> bool,
    G: FnMut(&Path) -> bool,
{
    let Some(session) = session else {
        return match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(format!("清除上次会话失败：{error}")),
        };
    };
    validate_session(session)?;
    if session
        .documents
        .iter()
        .any(|document| !document_authorized(Path::new(&document.path)))
        || session
            .workspace_root
            .as_deref()
            .is_some_and(|root| !root_authorized(Path::new(root)))
    {
        return Err("拒绝记录未经授权的会话路径".to_owned());
    }
    let bytes = serde_json::to_vec(session).map_err(|error| error.to_string())?;
    if bytes.len() as u64 > MAX_SESSION_BYTES {
        return Err("会话记录超过大小上限".to_owned());
    }
    fs::create_dir_all(path.parent().ok_or("会话路径缺少父目录")?)
        .map_err(|error| error.to_string())?;
    let expected = match read_document(path) {
        Ok((_, fingerprint)) => Some(fingerprint),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(error.to_string()),
    };
    atomic_save(path, &bytes, expected.as_deref())
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub(crate) fn load_session(path: &Path) -> Result<Option<ApplicationSession>, String> {
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("读取上次会话失败：{error}")),
    };
    let mut bytes = Vec::new();
    file.take(MAX_SESSION_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    if bytes.len() as u64 > MAX_SESSION_BYTES {
        return Err("会话记录超过大小上限".to_owned());
    }
    let session =
        serde_json::from_slice(&bytes).map_err(|error| format!("会话记录无效：{error}"))?;
    validate_session(&session)?;
    Ok(Some(session))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn records_only_authorized_paths_and_preserves_metadata() {
        let directory = std::env::temp_dir().join(format!(
            "mdeditor-session-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&directory).unwrap();
        let root = fs::canonicalize(&directory).unwrap();
        let document = root.join("中文.md");
        let session = ApplicationSession {
            version: 1,
            workspace_root: Some(root.to_string_lossy().into_owned()),
            active_path: Some(document.to_string_lossy().into_owned()),
            editor_mode: "source".to_owned(),
            view_layout: "split".to_owned(),
            documents: vec![SessionDocument {
                path: document.to_string_lossy().into_owned(),
                position: DocumentPosition {
                    anchor: 2,
                    head: 5,
                    scroll_line: 40,
                    scroll_fraction: 0.25,
                    preview_line: None,
                    preview_fraction: None,
                },
            }],
        };
        let state = root.join("state/session.json");
        assert!(save_session(&state, Some(&session), |_| false, |_| true).is_err());
        assert!(!state.exists());
        assert!(save_session(&state, Some(&session), |_| true, |_| false).is_err());
        save_session(
            &state,
            Some(&session),
            |path| path == document,
            |path| path == root,
        )
        .unwrap();
        assert_eq!(load_session(&state).unwrap(), Some(session.clone()));
        let mut invalid = session.clone();
        invalid.documents[0].position.scroll_fraction = f64::NAN;
        assert!(save_session(&state, Some(&invalid), |_| true, |_| true).is_err());
        assert_eq!(load_session(&state).unwrap(), Some(session));
        save_session(&state, None, |_| false, |_| false).unwrap();
        assert_eq!(load_session(&state).unwrap(), None);
        fs::remove_dir_all(directory).unwrap();
    }
    #[test]
    fn rejects_duplicate_relative_paths_and_unsupported_versions() {
        let root = std::env::temp_dir();
        let mut session = ApplicationSession {
            version: 2,
            workspace_root: None,
            active_path: None,
            editor_mode: "hybrid".to_owned(),
            view_layout: "single".to_owned(),
            documents: vec![],
        };
        assert!(validate_session(&session).is_err());
        session.version = 1;
        let document = SessionDocument {
            path: "relative.md".to_owned(),
            position: DocumentPosition {
                anchor: 0,
                head: 0,
                scroll_line: 1,
                scroll_fraction: 0.0,
                preview_line: None,
                preview_fraction: None,
            },
        };
        session.documents.push(document);
        assert!(validate_session(&session).is_err());
        session.documents[0].path = root.join("a.md").to_string_lossy().into_owned();
        session.documents.push(session.documents[0].clone());
        assert!(validate_session(&session).is_err());
        session.documents.pop();
        session.active_path = Some(root.join("b.md").to_string_lossy().into_owned());
        assert!(validate_session(&session).is_err());
    }
}
