//! Complete part-local image relationships omitted by some Pandoc DOCX writers.
use quick_xml::{
    events::{BytesEnd, BytesStart, Event},
    Reader, Writer, XmlVersion,
};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::{Cursor, Read, Write},
};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

const NOTES: &str = "word/footnotes.xml";
const NOTE_RELS: &str = "word/_rels/footnotes.xml.rels";
const BODY_RELS: &str = "word/_rels/document.xml.rels";
const IMAGE: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
const REL_NS: &str = "http://schemas.openxmlformats.org/package/2006/relationships";

#[derive(Clone)]
struct Relationship {
    kind: String,
    target: String,
    mode: String,
}

fn part(
    zip: &mut ZipArchive<Cursor<&[u8]>>,
    name: &str,
    limit: u64,
) -> Result<Option<Vec<u8>>, String> {
    let entry = match zip.by_name(name) {
        Ok(entry) => entry,
        Err(zip::result::ZipError::FileNotFound) => return Ok(None),
        Err(error) => return Err(format!("读取 DOCX 关系失败：{error}")),
    };
    if entry.size() > limit {
        return Err(format!("DOCX 关系内容过大：{name}"));
    }
    let mut bytes = Vec::new();
    entry
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("读取 DOCX 关系失败：{error}"))?;
    if bytes.len() as u64 > limit {
        return Err(format!("DOCX 关系内容过大：{name}"));
    }
    Ok(Some(bytes))
}

fn attributes(
    element: &BytesStart<'_>,
    reader: &Reader<&[u8]>,
) -> Result<BTreeMap<String, String>, String> {
    element
        .attributes()
        .map(|attribute| {
            let attribute = attribute.map_err(|_| "DOCX 图片关系属性无效".to_owned())?;
            let name = std::str::from_utf8(attribute.key.as_ref())
                .map_err(|_| "DOCX 图片关系名称无效".to_owned())?
                .to_owned();
            let value = attribute
                .decoded_and_normalized_value(XmlVersion::Implicit1_0, reader.decoder())
                .map_err(|_| "DOCX 图片关系属性无效".to_owned())?
                .into_owned();
            Ok((name, value))
        })
        .collect()
}

fn relationships(xml: &[u8]) -> Result<BTreeMap<String, Relationship>, String> {
    let mut reader = Reader::from_reader(xml);
    let mut result = BTreeMap::new();
    loop {
        match reader
            .read_event()
            .map_err(|_| "DOCX 图片关系 XML 无效".to_owned())?
        {
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == b"Relationship" =>
            {
                let mut attrs = attributes(&element, &reader)?;
                let id = attrs.remove("Id").ok_or("DOCX 图片关系缺少标识")?;
                let relationship = Relationship {
                    kind: attrs.remove("Type").ok_or("DOCX 图片关系缺少类型")?,
                    target: attrs.remove("Target").ok_or("DOCX 图片关系缺少目标")?,
                    mode: attrs.remove("TargetMode").unwrap_or_default(),
                };
                if result.insert(id, relationship).is_some() {
                    return Err("DOCX 图片关系标识重复".to_owned());
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(result)
}

fn image_references(xml: &[u8]) -> Result<BTreeSet<String>, String> {
    let mut reader = Reader::from_reader(xml);
    let mut result = BTreeSet::new();
    loop {
        match reader
            .read_event()
            .map_err(|_| "DOCX 脚注 XML 无效".to_owned())?
        {
            Event::Start(element) | Event::Empty(element) => {
                let attrs = attributes(&element, &reader)?;
                if let Some(id) = attrs.get("r:embed").or_else(|| {
                    (element.local_name().as_ref() == b"imagedata")
                        .then(|| attrs.get("r:id"))
                        .flatten()
                }) {
                    result.insert(id.clone());
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(result)
}

fn valid_image(zip: &mut ZipArchive<Cursor<&[u8]>>, rel: &Relationship) -> bool {
    rel.kind == IMAGE
        && (rel.mode.is_empty() || rel.mode == "Internal")
        && rel.target.starts_with("media/")
        && !rel.target.contains(['\\', ':', '?', '#'])
        && !rel
            .target
            .split('/')
            .any(|piece| piece.is_empty() || piece == "." || piece == "..")
        && zip
            .by_name(&format!("word/{}", rel.target))
            .is_ok_and(|entry| !entry.is_dir())
}

fn append_relationships(
    xml: &[u8],
    additions: &BTreeMap<String, Relationship>,
) -> Result<Vec<u8>, String> {
    let mut reader = Reader::from_reader(xml);
    let mut writer = Writer::new(Vec::new());
    let mut inserted = false;
    loop {
        let event = reader
            .read_event()
            .map_err(|_| "DOCX 脚注关系 XML 无效".to_owned())?;
        match event {
            Event::End(ref end) if end.local_name().as_ref() == b"Relationships" => {
                write_additions(&mut writer, additions)?;
                inserted = true;
            }
            Event::Empty(ref start) if start.local_name().as_ref() == b"Relationships" => {
                writer
                    .write_event(Event::Start(start.to_owned()))
                    .map_err(|error| error.to_string())?;
                write_additions(&mut writer, additions)?;
                let name = std::str::from_utf8(start.name().as_ref())
                    .map_err(|_| "DOCX 脚注关系名称无效".to_owned())?
                    .to_owned();
                writer
                    .write_event(Event::End(BytesEnd::new(name)))
                    .map_err(|error| error.to_string())?;
                inserted = true;
                continue;
            }
            Event::Eof => break,
            _ => {}
        }
        writer
            .write_event(event.into_owned())
            .map_err(|error| error.to_string())?;
    }
    if !inserted {
        return Err("DOCX 脚注关系缺少根元素".to_owned());
    }
    Ok(writer.into_inner())
}

fn write_additions(
    writer: &mut Writer<Vec<u8>>,
    additions: &BTreeMap<String, Relationship>,
) -> Result<(), String> {
    for (id, relationship) in additions {
        let mut element = BytesStart::new("Relationship");
        element.push_attribute(("xmlns", REL_NS));
        element.push_attribute(("Id", id.as_str()));
        element.push_attribute(("Type", IMAGE));
        element.push_attribute(("Target", relationship.target.as_str()));
        writer
            .write_event(Event::Empty(element))
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// The caller validates the entire package before and after this bounded repair.
pub(crate) fn repair_note_images(
    bytes: &[u8],
    maximum_expanded: u64,
) -> Result<Option<Vec<u8>>, String> {
    let mut zip = ZipArchive::new(Cursor::new(bytes)).map_err(|error| error.to_string())?;
    let Some(notes) = part(&mut zip, NOTES, maximum_expanded)? else {
        return Ok(None);
    };
    let referenced = image_references(&notes)?;
    if referenced.is_empty() {
        return Ok(None);
    }
    let existing = part(&mut zip, NOTE_RELS, maximum_expanded)?
        .unwrap_or_else(|| format!("<Relationships xmlns=\"{REL_NS}\"/>").into_bytes());
    let note_rels = relationships(&existing)?;
    let body_rels = if referenced.iter().any(|id| !note_rels.contains_key(id)) {
        let body_xml =
            part(&mut zip, BODY_RELS, maximum_expanded)?.ok_or("DOCX 缺少正文图片关系")?;
        relationships(&body_xml)?
    } else {
        BTreeMap::new()
    };
    let mut additions = BTreeMap::new();
    for id in referenced {
        if let Some(rel) = note_rels.get(&id) {
            if !valid_image(&mut zip, rel) {
                return Err("DOCX 脚注图片关系无效，未写入导出目标".to_owned());
            }
        } else {
            let rel = body_rels
                .get(&id)
                .ok_or("DOCX 脚注图片缺少可用关系，未写入导出目标")?;
            if !valid_image(&mut zip, rel) {
                return Err("DOCX 脚注图片目标无效，未写入导出目标".to_owned());
            }
            additions.insert(id, rel.clone());
        }
    }
    if additions.is_empty() {
        return Ok(None);
    }
    let corrected = append_relationships(&existing, &additions)?;
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let mut replaced = false;
    for index in 0..zip.len() {
        let entry = zip.by_index(index).map_err(|error| error.to_string())?;
        if entry.name() == NOTE_RELS {
            writer
                .start_file(NOTE_RELS, SimpleFileOptions::default())
                .map_err(|error| error.to_string())?;
            writer
                .write_all(&corrected)
                .map_err(|error| error.to_string())?;
            replaced = true;
        } else {
            writer
                .raw_copy_file(entry)
                .map_err(|error| error.to_string())?;
        }
    }
    if !replaced {
        writer
            .start_file(NOTE_RELS, SimpleFileOptions::default())
            .map_err(|error| error.to_string())?;
        writer
            .write_all(&corrected)
            .map_err(|error| error.to_string())?;
    }
    Ok(Some(
        writer
            .finish()
            .map_err(|error| error.to_string())?
            .into_inner(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOTES_XML: &str = r#"<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:footnote w:id="1"><w:p><w:r><w:t>中文脚注😀</w:t></w:r><a:blip r:embed="rImg"/><a:blip r:embed="rImg"/></w:p></w:footnote></w:footnotes>"#;

    fn image_rel(target: &str, mode: &str) -> String {
        format!(r#"<Relationship Id="rImg" Type="{IMAGE}" Target="{target}"{mode}/>"#)
    }

    fn rels(entries: &str) -> String {
        format!(r#"<Relationships xmlns="{REL_NS}">{entries}</Relationships>"#)
    }

    fn package(
        notes: Option<&str>,
        body_rels: Option<&str>,
        note_rels: Option<&str>,
        media: bool,
    ) -> Vec<u8> {
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        let mut parts = vec![
            ("word/document.xml", "<w:document>正文保持</w:document>"),
            ("word/styles.xml", "<styles>模板字体保持</styles>"),
            ("word/header1.xml", "<header>页眉保持</header>"),
        ];
        parts.extend(notes.map(|xml| (NOTES, xml)));
        parts.extend(body_rels.map(|xml| (BODY_RELS, xml)));
        parts.extend(note_rels.map(|xml| (NOTE_RELS, xml)));
        if media {
            // The repair resolves existing media parts; it never decodes or changes them.
            parts.push(("word/media/pic&a.png", "unchanged image bytes"));
        }
        for (name, value) in parts {
            writer
                .start_file(name, SimpleFileOptions::default())
                .unwrap();
            writer.write_all(value.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    fn contents(bytes: &[u8]) -> BTreeMap<String, Vec<u8>> {
        let mut zip = ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut result = BTreeMap::new();
        for index in 0..zip.len() {
            let mut entry = zip.by_index(index).unwrap();
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            result.insert(entry.name().to_owned(), bytes);
        }
        result
    }

    #[test]
    fn repairs_shared_images_in_notes_and_preserves_every_other_part() {
        let link = r#"<Relationship Id="rLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/?a=1&amp;b=2" TargetMode="External"/>"#;
        let input = package(
            Some(NOTES_XML),
            Some(&rels(&image_rel("media/pic&amp;a.png", ""))),
            Some(&rels(link)),
            true,
        );
        let output = repair_note_images(&input, 1024 * 1024).unwrap().unwrap();
        let before = contents(&input);
        let after = contents(&output);
        assert_eq!(before.len(), after.len());
        for (name, bytes) in &before {
            if name != NOTE_RELS {
                assert_eq!(&after[name], bytes, "part changed: {name}");
            }
        }
        let corrected = relationships(&after[NOTE_RELS]).unwrap();
        assert_eq!(
            corrected.len(),
            2,
            "repeated image references share one relationship"
        );
        assert_eq!(corrected["rImg"].target, "media/pic&a.png");
        assert_eq!(corrected["rLink"].target, "https://example.com/?a=1&b=2");
        assert_eq!(corrected["rLink"].mode, "External");
        assert!(repair_note_images(&output, 1024 * 1024).unwrap().is_none());
    }

    #[test]
    fn creates_a_missing_relationship_part_and_expands_an_empty_root() {
        for existing in [
            None,
            Some(
                r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>"#,
            ),
        ] {
            let input = package(
                Some(NOTES_XML),
                Some(&rels(&image_rel(
                    "media/pic&amp;a.png",
                    r#" TargetMode="Internal""#,
                ))),
                existing,
                true,
            );
            let output = repair_note_images(&input, 1024 * 1024).unwrap().unwrap();
            let parts = contents(&output);
            let found = relationships(&parts[NOTE_RELS]).unwrap();
            assert_eq!(found.len(), 1);
            assert_eq!(found["rImg"].target, "media/pic&a.png");
        }
    }

    #[test]
    fn an_existing_valid_note_image_needs_no_body_relationship_or_rewrite() {
        let input = package(
            Some(NOTES_XML),
            None,
            Some(&rels(&image_rel("media/pic&amp;a.png", ""))),
            true,
        );
        assert!(repair_note_images(&input, 1024 * 1024).unwrap().is_none());
    }

    #[test]
    fn notes_without_images_and_documents_without_notes_are_untouched() {
        for notes in [None, Some("<footnotes><note>中文说明</note></footnotes>")] {
            let input = package(notes, None, None, false);
            assert!(repair_note_images(&input, 1024 * 1024).unwrap().is_none());
        }
    }

    #[test]
    fn rejects_unresolved_external_missing_and_unsafe_image_targets() {
        for (target, mode, media) in [
            ("media/pic&amp;a.png", "", false),
            ("media/pic&amp;a.png", r#" TargetMode="External""#, true),
            ("https://example.com/image.png", "", true),
            ("/word/media/pic&amp;a.png", "", true),
            ("media/../pic&amp;a.png", "", true),
            ("media/./pic&amp;a.png", "", true),
            ("media//pic&amp;a.png", "", true),
            ("media\\pic&amp;a.png", "", true),
            ("media/pic&amp;a.png#fragment", "", true),
        ] {
            let input = package(
                Some(NOTES_XML),
                Some(&rels(&image_rel(target, mode))),
                None,
                media,
            );
            assert!(
                repair_note_images(&input, 1024 * 1024).is_err(),
                "{target} {mode}"
            );
        }
        for body_rels in [None, Some("<Relationships/>")] {
            let input = package(Some(NOTES_XML), body_rels, None, true);
            assert!(repair_note_images(&input, 1024 * 1024).is_err());
        }
    }

    #[test]
    fn never_overwrites_a_conflicting_note_relationship() {
        let wrong = r#"<Relationship Id="rImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/" TargetMode="External"/>"#;
        let input = package(
            Some(NOTES_XML),
            Some(&rels(&image_rel("media/pic&amp;a.png", ""))),
            Some(&rels(wrong)),
            true,
        );
        assert!(repair_note_images(&input, 1024 * 1024).is_err());
    }

    #[test]
    fn duplicate_ids_malformed_xml_and_oversized_parts_fail() {
        let entry = image_rel("media/pic&amp;a.png", "");
        let duplicate = rels(&format!("{entry}{entry}"));
        for bad in [&duplicate, "<Relationships><Relationship></Relationships>"] {
            let input = package(Some(NOTES_XML), Some(bad), None, true);
            assert!(repair_note_images(&input, 1024 * 1024).is_err());
        }
        let input = package(Some(NOTES_XML), Some(&rels(&entry)), Some(&duplicate), true);
        assert!(repair_note_images(&input, 1024 * 1024).is_err());
        assert!(repair_note_images(&input, 10).is_err());
        let bad_notes = package(Some("<notes><note></notes>"), None, None, false);
        assert!(repair_note_images(&bad_notes, 1024 * 1024).is_err());
    }

    #[test]
    fn includes_vml_and_svg_fallback_relationships() {
        let notes = r#"<notes xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><imagedata r:id="rImg"/><svgBlip r:embed="rSvg"/></notes>"#;
        let entry = image_rel("media/pic&amp;a.png", "");
        let body = rels(&format!("{entry}{}", entry.replace("rImg", "rSvg")));
        let input = package(Some(notes), Some(&body), None, true);
        let output = repair_note_images(&input, 1024 * 1024).unwrap().unwrap();
        let corrected = relationships(&contents(&output)[NOTE_RELS]).unwrap();
        assert_eq!(corrected.len(), 2);
        assert!(corrected.contains_key("rImg") && corrected.contains_key("rSvg"));
    }
}
