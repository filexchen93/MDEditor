//! Text-only properties for newly generated exports. No document settings,
//! paths, commands, scripts or template code are interpreted here.
#[cfg(any(windows, test))]
use lopdf::{Dictionary, Document, IncrementalDocument, Object, StringFormat};
use quick_xml::{
    events::{BytesEnd, BytesStart, BytesText, Event},
    name::ResolveResult,
    NsReader, Writer,
};
use serde::Deserialize;
use std::io::{Cursor, Read, Write};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

const CORE: &str = "docProps/core.xml";
const DC: &str = "http://purl.org/dc/elements/1.1/";
const CP: &str = "http://schemas.openxmlformats.org/package/2006/metadata/core-properties";
#[cfg(any(windows, test))]
const MAXIMUM_PDF_BYTES: usize = 128 * 1024 * 1024;
const MAXIMUM_DOCX_BYTES: usize = 160 * 1024 * 1024;
const MAXIMUM_CORE_BYTES: u64 = 1024 * 1024;

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct DocumentExportMetadata {
    pub title: String,
    pub authors: Vec<String>,
    pub subject: String,
    pub description: String,
    pub keywords: Vec<String>,
}

fn valid_text(value: &str, maximum: usize) -> bool {
    value.chars().take(maximum + 1).count() <= maximum
        && !value
            .chars()
            .any(|c| matches!(c as u32, 0..=8 | 11 | 12 | 14..=31 | 127 | 0xfffe | 0xffff))
}

#[cfg(any(windows, test))]
fn pdf_text(value: &str) -> Object {
    let mut bytes = vec![0xfe, 0xff];
    for unit in value.encode_utf16() {
        bytes.extend_from_slice(&unit.to_be_bytes());
    }
    Object::String(bytes, StringFormat::Hexadecimal)
}

#[cfg(any(windows, test))]
fn pdf_property(info: &mut Dictionary, name: &str, value: &str) {
    if value.trim().is_empty() {
        info.remove(name.as_bytes());
    } else {
        info.set(name, pdf_text(value));
    }
}

impl DocumentExportMetadata {
    pub fn validate(&self) -> Result<(), String> {
        if ![
            (&self.title, 512),
            (&self.subject, 512),
            (&self.description, 4096),
        ]
        .into_iter()
        .all(|(value, maximum)| valid_text(value, maximum))
            || self.authors.len() > 32
            || self.keywords.len() > 32
            || self.authors.iter().any(|value| !valid_text(value, 256))
            || self.keywords.iter().any(|value| !valid_text(value, 128))
        {
            return Err("文档信息格式有误、包含不支持的字符或内容过长".to_owned());
        }
        Ok(())
    }

    fn authors_text(&self) -> String {
        self.authors
            .iter()
            .filter(|value| !value.trim().is_empty())
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join("; ")
    }

    fn keywords_text(&self) -> String {
        self.keywords
            .iter()
            .filter(|value| !value.trim().is_empty())
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join(", ")
    }

    /// Append properties to the fresh renderer result. The original page,
    /// bookmark, link, font and structure bytes remain an exact prefix.
    #[cfg(any(windows, test))]
    pub fn apply_to_pdf(&self, bytes: &[u8]) -> Result<Vec<u8>, String> {
        self.validate()?;
        if bytes.len() > MAXIMUM_PDF_BYTES {
            return Err("PDF 超过 128 MiB 限制".to_owned());
        }
        let previous =
            Document::load_mem(bytes).map_err(|error| format!("读取 PDF 文档属性失败：{error}"))?;
        let (reference, mut info) = match previous.trailer.get(b"Info").ok() {
            Some(Object::Reference(id)) => (
                Some(*id),
                previous
                    .get_dictionary(*id)
                    .map_err(|error| format!("读取 PDF 属性字典失败：{error}"))?
                    .clone(),
            ),
            Some(Object::Dictionary(info)) => (None, info.clone()),
            None => (None, Dictionary::new()),
            _ => return Err("PDF 文档属性字典无效".to_owned()),
        };
        // The browser/file title remains the fallback when no title was authored.
        if !self.title.trim().is_empty() {
            info.set("Title", pdf_text(&self.title));
        }
        pdf_property(&mut info, "Author", &self.authors_text());
        pdf_property(
            &mut info,
            "Subject",
            if self.subject.trim().is_empty() {
                &self.description
            } else {
                &self.subject
            },
        );
        pdf_property(&mut info, "Keywords", &self.keywords_text());
        let mut updated = IncrementalDocument::create_from(bytes.to_vec(), previous);
        let id = if let Some(id) = reference {
            updated
                .new_document
                .set_object(id, Object::Dictionary(info));
            id
        } else {
            updated.new_document.add_object(info)
        };
        updated.new_document.trailer.set("Info", id);
        let mut output = Vec::new();
        updated
            .save_to(&mut output)
            .map_err(|error| format!("写入 PDF 文档属性失败：{error}"))?;
        if output.len() > MAXIMUM_PDF_BYTES {
            return Err("PDF 超过 128 MiB 限制".to_owned());
        }
        Ok(output)
    }

    pub fn apply_to_docx(&self, bytes: &[u8]) -> Result<Vec<u8>, String> {
        self.validate()?;
        if bytes.len() > MAXIMUM_DOCX_BYTES {
            return Err("DOCX 超过 160 MiB 限制".to_owned());
        }
        let mut archive = ZipArchive::new(Cursor::new(bytes))
            .map_err(|error| format!("读取 DOCX 文档属性失败：{error}"))?;
        let core = {
            let entry = archive
                .by_name(CORE)
                .map_err(|_| "DOCX 缺少标准文档属性".to_owned())?;
            if entry.size() > MAXIMUM_CORE_BYTES {
                return Err("DOCX 文档属性超过 1 MiB 限制".to_owned());
            }
            let mut core = Vec::new();
            entry
                .take(MAXIMUM_CORE_BYTES + 1)
                .read_to_end(&mut core)
                .map_err(|error| format!("读取 DOCX 文档属性失败：{error}"))?;
            if core.len() as u64 > MAXIMUM_CORE_BYTES {
                return Err("DOCX 文档属性超过 1 MiB 限制".to_owned());
            }
            core
        };
        let core = self.core_properties(&core)?;
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        for index in 0..archive.len() {
            let entry = archive.by_index(index).map_err(|error| error.to_string())?;
            if entry.name() == CORE {
                writer
                    .start_file(
                        CORE,
                        SimpleFileOptions::default().compression_method(entry.compression()),
                    )
                    .map_err(|error| error.to_string())?;
                writer.write_all(&core).map_err(|error| error.to_string())?;
            } else {
                writer
                    .raw_copy_file(entry)
                    .map_err(|error| error.to_string())?;
            }
        }
        let output = writer
            .finish()
            .map_err(|error| error.to_string())?
            .into_inner();
        if output.len() > MAXIMUM_DOCX_BYTES {
            return Err("DOCX 超过 160 MiB 限制".to_owned());
        }
        Ok(output)
    }

    fn write_core_properties(&self, writer: &mut Writer<Vec<u8>>) -> Result<(), String> {
        let authors = self.authors_text();
        let keywords = self.keywords_text();
        for (name, namespace, value) in [
            ("dc:title", DC, self.title.as_str()),
            ("dc:creator", DC, authors.as_str()),
            ("dc:subject", DC, self.subject.as_str()),
            ("dc:description", DC, self.description.as_str()),
            ("cp:keywords", CP, keywords.as_str()),
        ] {
            if value.trim().is_empty() {
                continue;
            }
            let mut element = BytesStart::new(name);
            element.push_attribute((
                if namespace == DC {
                    "xmlns:dc"
                } else {
                    "xmlns:cp"
                },
                namespace,
            ));
            writer
                .write_event(Event::Start(element))
                .map_err(|error| error.to_string())?;
            writer
                .write_event(Event::Text(BytesText::new(value)))
                .map_err(|error| error.to_string())?;
            writer
                .write_event(Event::End(BytesEnd::new(name)))
                .map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    fn core_properties(&self, xml: &[u8]) -> Result<Vec<u8>, String> {
        let mut reader = NsReader::from_reader(xml);
        let mut writer = Writer::new(Vec::new());
        let mut depth = 0usize;
        let mut skipped = 0usize;
        let mut found = false;
        let mut closed = false;
        loop {
            let (namespace, event) = reader
                .read_resolved_event()
                .map_err(|_| "DOCX 文档属性 XML 无效".to_owned())?;
            if skipped > 0 {
                match event {
                    Event::Start(_) => skipped += 1,
                    Event::End(_) => skipped -= 1,
                    Event::Eof => return Err("DOCX 文档属性 XML 未闭合".to_owned()),
                    _ => {}
                }
                continue;
            }
            match event {
                Event::DocType(_) => return Err("DOCX 文档属性不支持文档类型声明".to_owned()),
                Event::Start(element) if depth == 0 => {
                    if found
                        || !namespace_is(&namespace, CP)
                        || element.local_name().as_ref() != b"coreProperties"
                    {
                        return Err("DOCX 文档属性根元素无效".to_owned());
                    }
                    found = true;
                    writer
                        .write_event(Event::Start(element.into_owned()))
                        .map_err(|error| error.to_string())?;
                    depth = 1;
                }
                Event::Empty(element) if depth == 0 => {
                    if found
                        || !namespace_is(&namespace, CP)
                        || element.local_name().as_ref() != b"coreProperties"
                    {
                        return Err("DOCX 文档属性根元素无效".to_owned());
                    }
                    let name = std::str::from_utf8(element.name().as_ref())
                        .map_err(|_| "DOCX 文档属性名称无效".to_owned())?
                        .to_owned();
                    writer
                        .write_event(Event::Start(element.into_owned()))
                        .map_err(|error| error.to_string())?;
                    self.write_core_properties(&mut writer)?;
                    writer
                        .write_event(Event::End(BytesEnd::new(name)))
                        .map_err(|error| error.to_string())?;
                    found = true;
                    closed = true;
                }
                Event::Start(element)
                    if depth == 1 && known_property(&namespace, element.local_name().as_ref()) =>
                {
                    skipped = 1
                }
                Event::Empty(element)
                    if depth == 1 && known_property(&namespace, element.local_name().as_ref()) => {}
                Event::Start(element) => {
                    depth += 1;
                    writer
                        .write_event(Event::Start(element.into_owned()))
                        .map_err(|error| error.to_string())?;
                }
                Event::End(element) if depth == 1 => {
                    self.write_core_properties(&mut writer)?;
                    writer
                        .write_event(Event::End(element.into_owned()))
                        .map_err(|error| error.to_string())?;
                    depth = 0;
                    closed = true;
                }
                Event::End(element) => {
                    depth = depth.checked_sub(1).ok_or("DOCX 文档属性 XML 无效")?;
                    writer
                        .write_event(Event::End(element.into_owned()))
                        .map_err(|error| error.to_string())?;
                }
                Event::Eof => break,
                Event::Decl(_) if found => return Err("DOCX 文档属性 XML 声明位置无效".to_owned()),
                Event::CData(_) | Event::GeneralRef(_) if depth == 0 => {
                    return Err("DOCX 文档属性根元素之外存在文本".to_owned())
                }
                Event::Text(text) if depth == 0 && !text.iter().all(u8::is_ascii_whitespace) => {
                    return Err("DOCX 文档属性根元素之外存在文本".to_owned())
                }
                event => writer
                    .write_event(event.into_owned())
                    .map_err(|error| error.to_string())?,
            }
        }
        if !found || !closed || depth != 0 {
            return Err("DOCX 文档属性 XML 未闭合".to_owned());
        }
        Ok(writer.into_inner())
    }
}

fn namespace_is(namespace: &ResolveResult<'_>, expected: &str) -> bool {
    matches!(namespace, ResolveResult::Bound(value) if value.as_ref() == expected.as_bytes())
}
fn known_property(namespace: &ResolveResult<'_>, local: &[u8]) -> bool {
    (namespace_is(namespace, DC)
        && [b"title".as_slice(), b"creator", b"subject", b"description"].contains(&local))
        || (namespace_is(namespace, CP) && local == b"keywords")
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;

    fn metadata() -> DocumentExportMetadata {
        DocumentExportMetadata {
            title: "项目周报 & <测试> 😀".to_owned(),
            authors: vec!["林川".to_owned(), "苏禾".to_owned()],
            subject: "进展".to_owned(),
            description: "项目摘要".to_owned(),
            keywords: vec!["项目".to_owned(), "进展".to_owned()],
        }
    }
    fn pdf() -> Vec<u8> {
        let mut doc = Document::with_version("1.4");
        let pages =
            doc.add_object(dictionary! {"Type"=>"Pages","Count"=>0,"Kids"=>Vec::<Object>::new()});
        let root = doc.add_object(dictionary! {"Type"=>"Catalog","Pages"=>pages});
        let info = doc.add_object(dictionary! {"Title"=>Object::string_literal("file.md"),"Author"=>Object::string_literal("old"),"Creator"=>Object::string_literal("Renderer"),"CreationDate"=>Object::string_literal("D:20261019000000Z")});
        doc.trailer.set("Root", root);
        doc.trailer.set("Info", info);
        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        bytes
    }
    fn decoded(object: &Object) -> String {
        let bytes = object.as_str().unwrap();
        assert_eq!(&bytes[..2], &[0xfe, 0xff]);
        String::from_utf16(
            &bytes[2..]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|part| u16::from_be_bytes([part[0], part[1]]))
                .collect::<Vec<_>>(),
        )
        .unwrap()
    }
    fn package(core: Option<&str>) -> Vec<u8> {
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, bytes) in [
            (
                "word/document.xml",
                b"<body>UNCHANGED_BODY</body>".as_slice(),
            ),
            ("word/styles.xml", b"<styles>UNCHANGED_STYLES</styles>"),
            ("word/media/image.bin", &[0, 1, 2, 255]),
        ] {
            writer
                .start_file(name, SimpleFileOptions::default())
                .unwrap();
            writer.write_all(bytes).unwrap();
        }
        if let Some(core) = core {
            writer
                .start_file(CORE, SimpleFileOptions::default())
                .unwrap();
            writer.write_all(core.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }
    fn part(bytes: &[u8], name: &str) -> Vec<u8> {
        let mut archive = ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut result = Vec::new();
        archive
            .by_name(name)
            .unwrap()
            .read_to_end(&mut result)
            .unwrap();
        result
    }
    #[test]
    fn validates_text_only_properties() {
        assert!(metadata().validate().is_ok());
        for bad in [
            "bad\0text".to_owned(),
            "bad\u{ffff}".to_owned(),
            "x".repeat(513),
        ] {
            assert!(DocumentExportMetadata {
                title: bad,
                ..Default::default()
            }
            .validate()
            .is_err());
        }
        assert!(serde_json::from_str::<DocumentExportMetadata>(
            r#"{"appendHead":"<script>bad()</script>"}"#
        )
        .is_err());
    }
    #[test]
    fn appends_unicode_pdf_properties_without_rewriting_the_renderer_bytes() {
        let before = pdf();
        let after = metadata().apply_to_pdf(&before).unwrap();
        assert!(after.starts_with(&before));
        let original = Document::load_mem(&before).unwrap();
        let updated = Document::load_mem(&after).unwrap();
        assert_eq!(
            original
                .trailer
                .get(b"Root")
                .unwrap()
                .as_reference()
                .unwrap(),
            updated
                .trailer
                .get(b"Root")
                .unwrap()
                .as_reference()
                .unwrap()
        );
        let info = updated
            .get_dictionary(
                updated
                    .trailer
                    .get(b"Info")
                    .unwrap()
                    .as_reference()
                    .unwrap(),
            )
            .unwrap();
        assert_eq!(decoded(info.get(b"Title").unwrap()), metadata().title);
        assert_eq!(decoded(info.get(b"Author").unwrap()), "林川; 苏禾");
        assert_eq!(decoded(info.get(b"Keywords").unwrap()), "项目, 进展");
        assert_eq!(info.get(b"Creator").unwrap().as_str().unwrap(), b"Renderer");
        assert_eq!(
            info.get(b"CreationDate").unwrap().as_str().unwrap(),
            b"D:20261019000000Z"
        );
    }
    #[test]
    fn keeps_the_pdf_file_title_fallback_and_uses_description_when_subject_is_empty() {
        let value = DocumentExportMetadata {
            description: "摘要".to_owned(),
            ..Default::default()
        };
        let bytes = value.apply_to_pdf(&pdf()).unwrap();
        let doc = Document::load_mem(&bytes).unwrap();
        let info = doc
            .get_dictionary(doc.trailer.get(b"Info").unwrap().as_reference().unwrap())
            .unwrap();
        assert_eq!(info.get(b"Title").unwrap().as_str().unwrap(), b"file.md");
        assert!(info.get(b"Author").is_err());
        assert_eq!(decoded(info.get(b"Subject").unwrap()), "摘要");
    }
    #[test]
    fn changes_only_the_docx_core_part_and_preserves_other_namespaces_and_dates() {
        let core = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><p:coreProperties xmlns:p="{CP}" xmlns:d="{DC}" xmlns:x="urn:other" xmlns:t="http://purl.org/dc/terms/"><d:title>old</d:title><d:creator>old</d:creator><x:title>KEEP_CUSTOM</x:title><t:created>FIXED_DATE</t:created></p:coreProperties>"#
        );
        let before = package(Some(&core));
        let after = metadata().apply_to_docx(&before).unwrap();
        for name in [
            "word/document.xml",
            "word/styles.xml",
            "word/media/image.bin",
        ] {
            assert_eq!(part(&before, name), part(&after, name));
        }
        let xml = String::from_utf8(part(&after, CORE)).unwrap();
        assert!(xml.contains("项目周报 &amp; &lt;测试&gt; 😀"));
        assert!(xml.contains("林川; 苏禾"));
        assert!(xml.contains("<x:title>KEEP_CUSTOM</x:title>"));
        assert!(xml.contains("FIXED_DATE"));
        assert!(!xml.contains(">old<"));
    }
    #[test]
    fn rejects_invalid_generated_packages_and_pdf_inputs() {
        assert!(metadata().apply_to_pdf(b"not a PDF").is_err());
        assert!(metadata().apply_to_docx(&package(None)).is_err());
        assert!(metadata().apply_to_docx(&package(Some("<bad/>"))).is_err());
    }
    #[test]
    fn supports_an_empty_core_root_and_clears_only_authored_property_names() {
        let empty = format!(r#"<coreProperties xmlns="{CP}"/>"#);
        let after = metadata().apply_to_docx(&package(Some(&empty))).unwrap();
        let xml = String::from_utf8(part(&after, CORE)).unwrap();
        assert!(xml.contains("项目周报 &amp; &lt;测试&gt; 😀"));
        let before = format!(
            r#"<cp:coreProperties xmlns:cp="{CP}" xmlns:dc="{DC}"><dc:title>Old</dc:title><cp:lastModifiedBy>KEEP</cp:lastModifiedBy></cp:coreProperties>"#
        );
        let after = DocumentExportMetadata::default()
            .apply_to_docx(&package(Some(&before)))
            .unwrap();
        let xml = String::from_utf8(part(&after, CORE)).unwrap();
        assert!(!xml.contains("<dc:title>"));
        assert!(xml.contains(">KEEP<"));
    }
}
