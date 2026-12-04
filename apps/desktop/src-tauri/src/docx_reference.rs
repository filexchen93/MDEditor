//! An imported reference is an immutable app-owned copy, never a client-supplied path.
use crate::file_io::{atomic_save, read_document_with_limit};
use quick_xml::{events::Event, Reader, XmlVersion};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    io::{self, Cursor, Read, Write},
    path::{Path, PathBuf},
};
use zip::ZipArchive;

pub(crate) const MAX_REFERENCE_BYTES: u64 = 16 * 1024 * 1024;
const MAX_MANIFEST_BYTES: u64 = 8 * 1024;
const MAIN_CONTENT_TYPE: &str =
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct DocxReferenceTemplate {
    pub id: String,
    pub name: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    version: u8,
    template: DocxReferenceTemplate,
    disk_fingerprint: String,
}

fn owned_path(manifest: &Path, id: &str) -> Result<PathBuf, String> {
    let suffix = id
        .strip_prefix("ref-")
        .and_then(|value| value.strip_suffix(".docx"));
    if !suffix.is_some_and(|value| {
        (6..=32).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_alphanumeric())
    }) {
        return Err("DOCX 模板标识无效，请重新选择模板".to_owned());
    }
    let path = manifest.with_file_name(id);
    check_regular_file(&path)?;
    Ok(path)
}

fn check_regular_file(path: &Path) -> Result<(), String> {
    let metadata =
        fs::symlink_metadata(path).map_err(|error| format!("无法读取 DOCX 模板文件：{error}"))?;
    #[cfg(windows)]
    let linked = {
        use std::os::windows::fs::MetadataExt;
        metadata.file_attributes() & 0x400 != 0
    };
    #[cfg(not(windows))]
    let linked = metadata.file_type().is_symlink();
    if !metadata.is_file() || linked {
        return Err("DOCX 模板文件不能是目录或链接".to_owned());
    }
    Ok(())
}

fn root(manifest: &Path) -> Result<&Path, String> {
    let directory = manifest.parent().ok_or("DOCX 模板目录无效")?;
    fs::create_dir_all(directory).map_err(|error| format!("创建 DOCX 模板目录失败：{error}"))?;
    let metadata = fs::symlink_metadata(directory).map_err(|error| error.to_string())?;
    #[cfg(windows)]
    let linked = {
        use std::os::windows::fs::MetadataExt;
        metadata.file_attributes() & 0x400 != 0
    };
    #[cfg(not(windows))]
    let linked = metadata.file_type().is_symlink();
    if !metadata.is_dir() || linked {
        return Err("DOCX 模板目录不能是链接".to_owned());
    }
    Ok(directory)
}

fn read_manifest(path: &Path) -> Result<Option<(Manifest, String)>, String> {
    root(path)?;
    match fs::symlink_metadata(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("读取 DOCX 模板设置失败：{error}")),
        Ok(_) => check_regular_file(path)?,
    }
    let (bytes, fingerprint) = read_document_with_limit(path, MAX_MANIFEST_BYTES)
        .map_err(|error| format!("读取 DOCX 模板设置失败：{error}"))?;
    let manifest: Manifest = serde_json::from_slice(&bytes)
        .map_err(|_| "DOCX 模板设置损坏，请恢复默认样式或重新选择模板".to_owned())?;
    if manifest.version != 1
        || manifest.template.name.is_empty()
        || manifest.template.name.chars().count() > 120
        || manifest.template.name.chars().any(char::is_control)
    {
        return Err("DOCX 模板设置无效，请恢复默认样式".to_owned());
    }
    Ok(Some((manifest, fingerprint)))
}

fn snapshot(path: &Path, manifest: &Manifest) -> Result<Vec<u8>, String> {
    let copy = owned_path(path, &manifest.template.id)?;
    let (bytes, fingerprint) = read_document_with_limit(&copy, MAX_REFERENCE_BYTES)
        .map_err(|error| format!("读取 DOCX 模板失败：{error}"))?;
    if fingerprint != manifest.disk_fingerprint {
        return Err("本机 DOCX 模板副本已改变，请重新选择模板".to_owned());
    }
    validate_package(&bytes, MAX_REFERENCE_BYTES, 32 * 1024 * 1024, true)?;
    Ok(bytes)
}

pub(crate) fn get(path: &Path) -> Result<Option<DocxReferenceTemplate>, String> {
    let Some((manifest, _)) = read_manifest(path)? else {
        return Ok(None);
    };
    snapshot(path, &manifest)?;
    Ok(Some(manifest.template))
}

pub(crate) fn export_snapshot(path: &Path, id: Option<&str>) -> Result<Option<Vec<u8>>, String> {
    let Some(id) = id else {
        return Ok(None);
    };
    let Some((manifest, _)) = read_manifest(path)? else {
        return Err("DOCX 模板已移除，请重新打开导出菜单".to_owned());
    };
    if manifest.template.id != id {
        return Err("DOCX 模板已更换，请重新打开导出菜单".to_owned());
    }
    snapshot(path, &manifest).map(Some)
}

pub(crate) fn import(
    path: &Path,
    name: &str,
    bytes: &[u8],
) -> Result<DocxReferenceTemplate, String> {
    let name = name.trim();
    if name.is_empty()
        || name.chars().count() > 120
        || name.chars().any(|c| c.is_control() || "/\\".contains(c))
        || !name.to_ascii_lowercase().ends_with(".docx")
    {
        return Err("请选择文件名不超过 120 个字符的 .docx 模板".to_owned());
    }
    validate_package(bytes, MAX_REFERENCE_BYTES, 32 * 1024 * 1024, true)?;
    let directory = root(path)?;
    // A malformed pointer is recoverable by clearing first; never overwrite it blindly.
    let previous = read_manifest(path)?;
    let mut temporary = tempfile::Builder::new()
        .prefix("ref-")
        .suffix(".docx")
        .tempfile_in(directory)
        .map_err(|error| error.to_string())?;
    temporary
        .write_all(bytes)
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|error| format!("保存 DOCX 模板副本失败：{error}"))?;
    let copy = temporary
        .into_temp_path()
        .keep()
        .map_err(|error| error.to_string())?;
    let result = (|| {
        let (_, fingerprint) = read_document_with_limit(&copy, MAX_REFERENCE_BYTES)
            .map_err(|error| error.to_string())?;
        let template = DocxReferenceTemplate {
            id: copy.file_name().unwrap().to_string_lossy().into_owned(),
            name: name.to_owned(),
        };
        let manifest = Manifest {
            version: 1,
            template: template.clone(),
            disk_fingerprint: fingerprint,
        };
        let json = serde_json::to_vec(&manifest).map_err(|error| error.to_string())?;
        atomic_save(
            path,
            &json,
            previous
                .as_ref()
                .map(|(_, fingerprint)| fingerprint.as_str()),
        )
        .map_err(|error| format!("保存 DOCX 模板设置失败：{error}"))?;
        Ok(template)
    })();
    if result.is_err() {
        let _ = fs::remove_file(copy);
    } else if let Some((previous, _)) = previous {
        if let Ok(copy) = owned_path(path, &previous.template.id) {
            let _ = fs::remove_file(copy);
        }
    }
    result
}

pub(crate) fn clear(path: &Path) -> Result<(), String> {
    root(path)?;
    // Even damaged settings can be reset. Only remove a validated app-owned file.
    let previous = read_manifest(path).ok().flatten();
    match fs::remove_file(path) {
        Ok(()) => (),
        Err(error) if error.kind() == io::ErrorKind::NotFound => (),
        Err(error) => return Err(format!("恢复 DOCX 默认样式失败：{error}")),
    }
    if let Some((previous, _)) = previous {
        if let Ok(copy) = owned_path(path, &previous.template.id) {
            let _ = fs::remove_file(copy);
        }
    }
    Ok(())
}

/// Parse rather than extracting OOXML. CRC, expansion limits and all relationships are checked.
pub(crate) fn validate_package(
    bytes: &[u8],
    maximum_bytes: u64,
    maximum_expanded: u64,
    reference: bool,
) -> Result<(), String> {
    if bytes.len() as u64 > maximum_bytes {
        return Err("DOCX 超过大小限制（模板最多 16 MiB）".to_owned());
    }
    let mut zip = ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| "文件不是有效的 DOCX ZIP 容器".to_owned())?;
    if zip.len() > 1024 {
        return Err("DOCX 容器包含过多文件".to_owned());
    }
    let mut names = HashSet::new();
    let mut expanded = 0u64;
    let mut main_type = false;
    for index in 0..zip.len() {
        let entry = zip
            .by_index(index)
            .map_err(|error| format!("读取 DOCX 容器失败：{error}"))?;
        let name = entry.name().to_owned();
        if entry.enclosed_name().is_none()
            || name.contains(['\\', ':'])
            || name.split('/').any(|part| part == "." || part == "..")
            || !names.insert(name.clone())
            || entry.encrypted()
        {
            return Err(format!("DOCX 包含无效、重复或加密的文件：{name}"));
        }
        let lower = name.to_ascii_lowercase();
        if lower.contains("vbaproject") || lower.starts_with("word/embeddings/") {
            return Err(format!("DOCX 不支持宏或嵌入程序：{name}"));
        }
        expanded = expanded
            .checked_add(entry.size())
            .ok_or("DOCX 解压大小无效")?;
        if expanded > maximum_expanded {
            return Err("DOCX 解压内容超过大小限制".to_owned());
        }
        if entry.is_dir() {
            continue;
        }
        let xml = name.ends_with(".xml") || name.ends_with(".rels");
        let limit = if xml {
            if reference {
                4 * 1024 * 1024
            } else {
                maximum_expanded
            }
        } else {
            maximum_expanded
        };
        if entry.size() > limit {
            return Err(format!("DOCX 文件过大：{name}"));
        }
        let mut content = Vec::new();
        entry
            .take(limit + 1)
            .read_to_end(&mut content)
            .map_err(|error| format!("DOCX 文件损坏（{name}）：{error}"))?;
        if content.len() as u64 > limit {
            return Err(format!("DOCX 文件过大：{name}"));
        }
        if xml {
            main_type |= validate_xml(&content, &name)?;
        }
    }
    if [
        "[Content_Types].xml",
        "_rels/.rels",
        "word/document.xml",
        "word/styles.xml",
    ]
    .iter()
    .any(|name| !names.contains(*name))
        || !main_type
    {
        return Err("DOCX 缺少正文、样式或 Word 文档类型，请选择普通 .docx 文件".to_owned());
    }
    Ok(())
}

fn validate_xml(bytes: &[u8], part: &str) -> Result<bool, String> {
    let text = std::str::from_utf8(bytes).map_err(|_| format!("DOCX XML 不是 UTF-8：{part}"))?;
    let mut reader = Reader::from_str(text);
    let mut depth = 0usize;
    let mut roots = 0usize;
    let mut main_type = false;
    loop {
        let event = reader
            .read_event()
            .map_err(|_| format!("DOCX XML 损坏：{part}"))?;
        match event {
            Event::Start(ref element) | Event::Empty(ref element) => {
                if depth == 0 {
                    roots += 1;
                    let expected = match part {
                        "word/document.xml" => Some(b"document".as_slice()),
                        "word/styles.xml" => Some(b"styles".as_slice()),
                        "[Content_Types].xml" => Some(b"Types".as_slice()),
                        _ if part.ends_with(".rels") => Some(b"Relationships".as_slice()),
                        _ => None,
                    };
                    if expected.is_some_and(|name| element.local_name().as_ref() != name) {
                        return Err(format!("DOCX XML 根元素无效：{part}"));
                    }
                }
                let mut mode = String::new();
                let mut kind = String::new();
                let mut content_type = String::new();
                let mut part_name = String::new();
                for attribute in element.attributes() {
                    let attribute = attribute.map_err(|_| format!("DOCX XML 属性无效：{part}"))?;
                    let value = attribute
                        .decoded_and_normalized_value(XmlVersion::Implicit1_0, reader.decoder())
                        .map_err(|_| format!("DOCX XML 属性编码无效：{part}"))?;
                    match attribute.key.as_ref() {
                        b"TargetMode" => mode = value.into_owned(),
                        b"Type" => kind = value.into_owned(),
                        b"ContentType" => content_type = value.into_owned(),
                        b"PartName" => part_name = value.into_owned(),
                        _ => (),
                    }
                }
                if part.ends_with(".rels")
                    && element.local_name().as_ref() == b"Relationship"
                    && mode.eq_ignore_ascii_case("External")
                    && !kind.ends_with("/hyperlink")
                {
                    return Err(format!("DOCX 不支持外部图片、模板或嵌入对象：{part}"));
                }
                if content_type.to_ascii_lowercase().contains("macroenabled") {
                    return Err("DOCX 不支持宏模板".to_owned());
                }
                if part == "[Content_Types].xml"
                    && part_name == "/word/document.xml"
                    && content_type == MAIN_CONTENT_TYPE
                {
                    main_type = true;
                }
                if matches!(event, Event::Start(_)) {
                    depth += 1;
                    if depth > 256 {
                        return Err(format!("DOCX XML 嵌套过深：{part}"));
                    }
                }
            }
            Event::End(_) => {
                depth = depth
                    .checked_sub(1)
                    .ok_or_else(|| format!("DOCX XML 损坏：{part}"))?
            }
            Event::DocType(_) => return Err(format!("DOCX 不支持 XML DTD：{part}")),
            Event::Eof => {
                if depth != 0 || roots != 1 {
                    return Err(format!("DOCX XML 不完整：{part}"));
                }
                return Ok(main_type);
            }
            _ => (),
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use zip::{write::SimpleFileOptions, ZipWriter};

    pub(crate) fn package_with(extra: &[(&str, &str)]) -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        let parts = [
            ("[Content_Types].xml", format!(r#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="{MAIN_CONTENT_TYPE}"/></Types>"#)),
            ("_rels/.rels", r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>"#.to_owned()),
            ("word/document.xml", r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>"#.to_owned()),
            ("word/styles.xml", r#"<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>"#.to_owned()),
        ];
        for (name, value) in parts
            .iter()
            .map(|(name, value)| (*name, value.as_str()))
            .chain(extra.iter().copied())
        {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(value.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn persists_a_private_copy_and_rejects_stale_template_ids() {
        let directory = tempfile::tempdir().unwrap();
        let manifest = directory.path().join("templates/current.json");
        let bytes = package_with(&[]);
        let source = directory.path().join("source.docx");
        fs::write(&source, &bytes).unwrap();
        let first = import(&manifest, "周报.docx", &bytes).unwrap();
        assert_eq!(get(&manifest).unwrap(), Some(first.clone()));
        assert_eq!(
            export_snapshot(&manifest, Some(&first.id)).unwrap(),
            Some(bytes.clone())
        );
        fs::write(&source, b"changed original").unwrap();
        assert_eq!(
            export_snapshot(&manifest, Some(&first.id)).unwrap(),
            Some(bytes.clone())
        );
        let second = import(&manifest, "新模板.docx", &bytes).unwrap();
        assert_ne!(first.id, second.id);
        assert!(!manifest.with_file_name(first.id.clone()).exists());
        assert!(export_snapshot(&manifest, Some(&first.id)).is_err());
        assert!(export_snapshot(&manifest, Some("../source.docx")).is_err());
        clear(&manifest).unwrap();
        assert_eq!(get(&manifest).unwrap(), None);
        assert!(!manifest.with_file_name(second.id).exists());
        assert_eq!(fs::read(source).unwrap(), b"changed original");
    }

    #[test]
    fn failed_import_preserves_the_current_template_and_settings() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("current.json");
        let template = import(&path, "模板.docx", &package_with(&[])).unwrap();
        let original = fs::read(&path).unwrap();
        for (name, bytes) in [
            ("坏.docx", b"PK\x03\x04not a zip".as_slice()),
            ("../模板.docx", b"bad".as_slice()),
        ] {
            assert!(import(&path, name, bytes).is_err());
            assert_eq!(fs::read(&path).unwrap(), original);
        }
        assert_eq!(get(&path).unwrap(), Some(template));
    }

    #[test]
    fn detects_changed_copies_and_can_reset_damaged_manifest_without_deleting_other_files() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("current.json");
        let template = import(&path, "模板.docx", &package_with(&[])).unwrap();
        fs::write(path.with_file_name(&template.id), b"external change").unwrap();
        assert!(get(&path).unwrap_err().contains("已改变"));
        assert!(export_snapshot(&path, Some(&template.id)).is_err());
        fs::write(
            &path,
            br#"{"version":1,"template":{"id":"../original.docx"}}"#,
        )
        .unwrap();
        let untouched = directory.path().join("original.docx");
        fs::write(&untouched, b"untouched").unwrap();
        clear(&path).unwrap();
        assert_eq!(get(&path).unwrap(), None);
        assert_eq!(fs::read(untouched).unwrap(), b"untouched");
    }

    #[test]
    fn checks_zip_expansion_xml_and_external_relationships() {
        let safe = package_with(&[]);
        assert!(validate_package(&safe, safe.len() as u64, 32 * 1024 * 1024, true).is_ok());
        assert!(validate_package(&safe, 2, 32 * 1024 * 1024, true).is_err());
        assert!(validate_package(&safe, MAX_REFERENCE_BYTES, 10, true).is_err());
        for parts in [
            vec![("../outside.xml", "<x/>")],
            vec![("word/vbaProject.bin", "macro")],
            vec![("word/embeddings/object.bin", "object")],
            vec![("word/bad.xml", "<x><y></x>")],
            vec![("word/bad.xml", "<x/><x/>")],
            vec![(
                "word/bad.xml",
                "<!DOCTYPE x [<!ENTITY foo SYSTEM 'file:///secret'>]><x/>",
            )],
            vec![(
                "word/_rels/header1.xml.rels",
                r#"<Relationships><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" TargetMode="External" Target="https://example.com/pixel"/></Relationships>"#,
            )],
        ] {
            assert!(
                validate_package(
                    &package_with(&parts),
                    MAX_REFERENCE_BYTES,
                    32 * 1024 * 1024,
                    true
                )
                .is_err(),
                "{parts:?}"
            );
        }
        assert!(validate_package(&package_with(&[("word/_rels/header1.xml.rels", r#"<Relationships><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" TargetMode="External" Target="https://example.com/"/></Relationships>"#)]), MAX_REFERENCE_BYTES, 32 * 1024 * 1024, true).is_ok());
    }
}
