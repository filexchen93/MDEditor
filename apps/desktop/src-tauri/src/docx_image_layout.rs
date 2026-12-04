//! Bound generated body drawings to their section's page area. Only numeric
//! drawing extents change; media, text, styles, relationships and sections stay intact.
use quick_xml::{
    events::{BytesStart, Event},
    name::ResolveResult,
    NsReader, XmlVersion,
};
use std::io::{Cursor, Read, Write};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

const DOCUMENT: &str = "word/document.xml";
// Keep the conversion's existing expanded-package ceiling; do not introduce a
// smaller document limit merely to adapt drawings.
const MAX_XML: u64 = 512 * 1024 * 1024;
const W: [&[u8]; 2] = [
    b"http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    b"http://purl.oclc.org/ooxml/wordprocessingml/main",
];
const WP: [&[u8]; 2] = [
    b"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    b"http://purl.oclc.org/ooxml/drawingml/wordprocessingDrawing",
];
const A: [&[u8]; 2] = [
    b"http://schemas.openxmlformats.org/drawingml/2006/main",
    b"http://purl.oclc.org/ooxml/drawingml/main",
];
const PIC: [&[u8]; 2] = [
    b"http://schemas.openxmlformats.org/drawingml/2006/picture",
    b"http://purl.oclc.org/ooxml/drawingml/picture",
];

fn namespace_is(namespace: &ResolveResult<'_>, expected: &[&[u8]]) -> bool {
    matches!(namespace, ResolveResult::Bound(value) if expected.contains(&value.as_ref()))
}

#[derive(Clone, Copy, PartialEq)]
enum Tag {
    Other,
    Body,
    Paragraph,
    ParagraphProperties,
    Section,
    PageSize,
    PageMargins,
    Inline,
    Extent,
    PictureProperties,
    Transform,
    TransformExtent,
}

fn tag(reader: &NsReader<&[u8]>, element: &BytesStart<'_>) -> Tag {
    let (namespace, name) = reader.resolver().resolve_element(element.name());
    let local = name.as_ref();
    if namespace_is(&namespace, &W) {
        match local {
            b"body" => Tag::Body,
            b"p" => Tag::Paragraph,
            b"pPr" => Tag::ParagraphProperties,
            b"sectPr" => Tag::Section,
            b"pgSz" => Tag::PageSize,
            b"pgMar" => Tag::PageMargins,
            _ => Tag::Other,
        }
    } else if namespace_is(&namespace, &WP) {
        match local {
            b"inline" => Tag::Inline,
            b"extent" => Tag::Extent,
            _ => Tag::Other,
        }
    } else if namespace_is(&namespace, &A) {
        match local {
            b"xfrm" => Tag::Transform,
            b"ext" => Tag::TransformExtent,
            _ => Tag::Other,
        }
    } else if namespace_is(&namespace, &PIC) && local == b"spPr" {
        Tag::PictureProperties
    } else {
        Tag::Other
    }
}

#[derive(Clone, Copy)]
struct Layout {
    width: i64,
    height: i64,
    top: i64,
    bottom: i64,
    left: i64,
    right: i64,
    gutter: i64,
}

impl Default for Layout {
    fn default() -> Self {
        // Word's implicit Letter canvas, verified against the existing default
        // and reference exports. Explicit section attributes always override it.
        Self {
            width: 12240,
            height: 15840,
            top: 1440,
            bottom: 1440,
            left: 1800,
            right: 1800,
            gutter: 0,
        }
    }
}

impl Layout {
    fn read(
        &mut self,
        reader: &NsReader<&[u8]>,
        element: &BytesStart<'_>,
        kind: Tag,
    ) -> Result<(), String> {
        for attribute in element.attributes() {
            let attribute = attribute.map_err(|error| error.to_string())?;
            let (namespace, name) = reader.resolver().resolve_attribute(attribute.key);
            if !namespace_is(&namespace, &W) {
                continue;
            }
            let target = match (kind, name.as_ref()) {
                (Tag::PageSize, b"w") => &mut self.width,
                (Tag::PageSize, b"h") => &mut self.height,
                (Tag::PageMargins, b"top") => &mut self.top,
                (Tag::PageMargins, b"bottom") => &mut self.bottom,
                (Tag::PageMargins, b"left") => &mut self.left,
                (Tag::PageMargins, b"right") => &mut self.right,
                (Tag::PageMargins, b"gutter") => &mut self.gutter,
                _ => continue,
            };
            let value: i64 = attribute
                .decoded_and_normalized_value(XmlVersion::Implicit1_0, reader.decoder())
                .map_err(|error| error.to_string())?
                .parse()
                .map_err(|_| "DOCX 页面尺寸不是有效整数")?;
            if !(-31680..=31680).contains(&value) {
                return Err("DOCX 页面尺寸超出 Word 支持范围".to_owned());
            }
            *target = value;
        }
        Ok(())
    }

    fn bounds(self) -> Result<(u64, u64), String> {
        let width = self.width - self.left.abs() - self.right.abs() - self.gutter.abs();
        // Leave one 24pt line for paragraph spacing/descent around an inline
        // image; do not make a full-page picture collide with the footer.
        let height = self.height - self.top.abs() - self.bottom.abs() - 480;
        if width <= 0 || height <= 0 {
            return Err("DOCX 页面没有足够空间容纳图片，请调整模板的纸张或边距".to_owned());
        }
        Ok((width as u64 * 635, height as u64 * 635))
    }
}

struct Extent {
    width: Dimension,
    height: Dimension,
}
struct Dimension {
    start: usize,
    end: usize,
    value: u64,
}
struct Drawing {
    depth: usize,
    end: usize,
    outer: Option<(u64, u64)>,
    extents: Vec<Extent>,
}
struct Section {
    end: usize,
    layout: Layout,
}

fn record_section(
    sections: &mut Vec<Section>,
    pending: &mut Option<(usize, usize)>,
    stack: &[Tag],
    end: usize,
    layout: Layout,
) -> Result<(), String> {
    // A paragraph's sectPr precedes its runs but governs the whole paragraph.
    // Its actual section boundary is the paragraph end, not the sectPr end.
    let paragraph = stack.ends_with(&[Tag::Paragraph, Tag::ParagraphProperties]);
    if paragraph {
        if pending.is_some() {
            return Err("DOCX 分节段落存在重复布局".to_owned());
        }
        *pending = Some((sections.len(), stack.len() - 1));
    }
    sections.push(Section {
        end: if paragraph { usize::MAX } else { end },
        layout,
    });
    Ok(())
}

fn extent(
    reader: &NsReader<&[u8]>,
    xml: &[u8],
    element: &BytesStart<'_>,
    start: usize,
    end: usize,
) -> Result<Extent, String> {
    let mut width = None;
    let mut height = None;
    for attribute in element.attributes() {
        let attribute = attribute.map_err(|error| error.to_string())?;
        let target = match attribute.key.as_ref() {
            b"cx" => &mut width,
            b"cy" => &mut height,
            _ => continue,
        };
        let value = attribute
            .decoded_and_normalized_value(XmlVersion::Implicit1_0, reader.decoder())
            .map_err(|error| error.to_string())?
            .parse::<u64>()
            .map_err(|_| "DOCX 图片尺寸不是有效整数")?;
        if value > i64::MAX as u64 {
            return Err("DOCX 图片尺寸超出范围".to_owned());
        }
        // NsReader<&[u8]>::read_event is zero-copy. Bind the original value's
        // exact byte span so quotes, namespaces and unrelated attributes never
        // need reserialization. Check the span before using it.
        let offset = attribute
            .value
            .as_ptr()
            .addr()
            .checked_sub(xml.as_ptr().addr())
            .ok_or("DOCX 图片属性范围无效")?;
        let value_end = offset
            .checked_add(attribute.value.len())
            .ok_or("DOCX 图片属性范围溢出")?;
        if offset < start || value_end > end || value_end > xml.len() {
            return Err("DOCX 图片属性范围越界".to_owned());
        }
        *target = Some(Dimension {
            start: offset,
            end: value_end,
            value,
        });
    }
    Ok(Extent {
        width: width.ok_or("DOCX 图片缺少宽度")?,
        height: height.ok_or("DOCX 图片缺少高度")?,
    })
}

fn scan_with_drawings(
    xml: &[u8],
    include_drawings: bool,
) -> Result<(Vec<Section>, Vec<Drawing>), String> {
    let mut reader = NsReader::from_reader(xml);
    let mut stack = Vec::new();
    let mut inherited = Layout::default();
    let mut section: Option<(usize, Layout)> = None;
    let mut sections = Vec::new();
    let mut pending_section: Option<(usize, usize)> = None;
    let mut drawing: Option<Drawing> = None;
    let mut drawings = Vec::new();
    loop {
        let start = reader.buffer_position() as usize;
        let event = reader.read_event().map_err(|error| error.to_string())?;
        let end = reader.buffer_position() as usize;
        let empty = matches!(&event, Event::Empty(_));
        match event {
            Event::Start(element) | Event::Empty(element) => {
                let kind = tag(&reader, &element);
                if kind == Tag::Section
                    && matches!(stack.last(), Some(Tag::Body | Tag::ParagraphProperties))
                    && section.is_none()
                {
                    if empty {
                        record_section(
                            &mut sections,
                            &mut pending_section,
                            &stack,
                            end,
                            inherited,
                        )?;
                    } else {
                        section = Some((stack.len() + 1, inherited));
                    }
                } else if let Some((depth, layout)) = &mut section {
                    if stack.len() == *depth && matches!(kind, Tag::PageSize | Tag::PageMargins) {
                        layout.read(&reader, &element, kind)?;
                    }
                }
                if include_drawings && kind == Tag::Inline && drawing.is_none() && !empty {
                    drawing = Some(Drawing {
                        depth: stack.len() + 1,
                        end: 0,
                        outer: None,
                        extents: Vec::new(),
                    });
                } else if let Some(current) = &mut drawing {
                    let outer = kind == Tag::Extent && stack.len() == current.depth;
                    let transform = kind == Tag::TransformExtent
                        && stack.ends_with(&[Tag::PictureProperties, Tag::Transform]);
                    if outer || transform {
                        let value = extent(&reader, xml, &element, start, end)?;
                        if outer {
                            if current.outer.is_some() {
                                return Err("DOCX 图片存在重复外框".to_owned());
                            }
                            current.outer = Some((value.width.value, value.height.value));
                        }
                        current.extents.push(value);
                    }
                }
                if !empty {
                    if stack.len() >= 256 {
                        return Err("DOCX 页面 XML 嵌套过深".to_owned());
                    }
                    stack.push(kind);
                }
            }
            Event::End(_) => {
                let kind = stack.pop().ok_or("DOCX 页面 XML 结束标记无效")?;
                if kind == Tag::Paragraph
                    && pending_section.is_some_and(|value| value.1 == stack.len() + 1)
                {
                    let (index, _) = pending_section.take().ok_or("DOCX 分节段落状态无效")?;
                    sections[index].end = end;
                }
                if kind == Tag::Inline
                    && drawing
                        .as_ref()
                        .is_some_and(|value| value.depth == stack.len() + 1)
                {
                    let mut value = drawing.take().ok_or("DOCX 图片状态无效")?;
                    value.end = end;
                    drawings.push(value);
                }
                if kind == Tag::Section
                    && section
                        .as_ref()
                        .is_some_and(|value| value.0 == stack.len() + 1)
                {
                    inherited = section.take().ok_or("DOCX 页面状态无效")?.1;
                    record_section(&mut sections, &mut pending_section, &stack, end, inherited)?;
                }
            }
            Event::DocType(_) => return Err("DOCX 页面 XML 不允许文档类型声明".to_owned()),
            Event::Eof => break,
            _ => {}
        }
    }
    if !stack.is_empty() {
        return Err("DOCX 页面 XML 未闭合".to_owned());
    }
    if sections.is_empty() {
        sections.push(Section {
            end: xml.len(),
            layout: inherited,
        });
    }
    Ok((sections, drawings))
}

fn scan(xml: &[u8]) -> Result<(Vec<Section>, Vec<Drawing>), String> {
    scan_with_drawings(xml, true)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DocxPageBounds {
    pub width_points: f64,
    pub height_points: f64,
}

/// Read only page geometry from an already validated app-owned reference.
pub(crate) fn export_page_bounds(reference: Option<&[u8]>) -> Result<DocxPageBounds, String> {
    let (width, height) = if let Some(bytes) = reference {
        let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|error| error.to_string())?;
        let file = archive
            .by_name(DOCUMENT)
            .map_err(|error| error.to_string())?;
        if file.size() > MAX_XML {
            return Err("DOCX 页面 XML 过大".to_owned());
        }
        let mut xml = Vec::new();
        file.take(MAX_XML + 1)
            .read_to_end(&mut xml)
            .map_err(|error| error.to_string())?;
        if xml.len() as u64 > MAX_XML {
            return Err("DOCX 页面 XML 过大".to_owned());
        }
        let (sections, _) = scan_with_drawings(&xml, false)?;
        let mut bounds = (u64::MAX, u64::MAX);
        for section in sections {
            let next = section.layout.bounds()?;
            bounds.0 = bounds.0.min(next.0);
            bounds.1 = bounds.1.min(next.1);
        }
        bounds
    } else {
        Layout::default().bounds()?
    };
    Ok(DocxPageBounds {
        width_points: width as f64 / 12700.0,
        height_points: height as f64 / 12700.0,
    })
}

type Replacement = (usize, usize, Vec<u8>);

fn plan_changes(xml: &[u8]) -> Result<Option<(Vec<Replacement>, usize)>, String> {
    if xml.len() as u64 > MAX_XML {
        return Err("DOCX 页面 XML 过大".to_owned());
    }
    std::str::from_utf8(xml).map_err(|_| "DOCX 页面 XML 不是 UTF-8")?;
    let (sections, drawings) = scan(xml)?;
    let mut edits = Vec::new();
    let mut count = 0;
    for drawing in drawings {
        let Some((width, height)) = drawing.outer else {
            continue;
        };
        if width == 0 || height == 0 {
            continue;
        }
        let section = sections
            .iter()
            .find(|value| value.end >= drawing.end)
            .or_else(|| sections.last())
            .ok_or("DOCX 缺少页面布局")?;
        let (maximum_width, maximum_height) = section.layout.bounds()?;
        let ratio = (maximum_width as f64 / width as f64)
            .min(maximum_height as f64 / height as f64)
            .min(1.0);
        if ratio >= 1.0 {
            continue;
        }
        count += 1;
        for value in drawing.extents {
            for dimension in [value.width, value.height] {
                let number = ((dimension.value as f64 * ratio).floor() as u64).max(1);
                edits.push((
                    dimension.start,
                    dimension.end,
                    number.to_string().into_bytes(),
                ));
            }
        }
    }
    if edits.is_empty() {
        return Ok(None);
    }
    edits.sort_by_key(|value| value.0);
    if edits.windows(2).any(|pair| pair[0].1 > pair[1].0) {
        return Err("DOCX 图片修改范围重叠".to_owned());
    }
    if edits
        .iter()
        .any(|(start, end, value)| value.len() > end - start)
    {
        return Err("DOCX 缩小图片后的数值范围异常".to_owned());
    }
    Ok(Some((edits, count)))
}

fn apply_changes(output: &mut Vec<u8>, edits: Vec<Replacement>) {
    // Every replacement is no longer than its original numeric value. Compact
    // once in source order instead of repeatedly shifting a long document.
    let mut read = 0;
    let mut written = 0;
    for (start, end, replacement) in edits {
        output.copy_within(read..start, written);
        written += start - read;
        output[written..written + replacement.len()].copy_from_slice(&replacement);
        written += replacement.len();
        read = end;
    }
    let remaining = output.len() - read;
    output.copy_within(read.., written);
    output.truncate(written + remaining);
}

#[cfg(test)]
fn fit_document(xml: &[u8]) -> Result<Option<(Vec<u8>, usize)>, String> {
    let Some((edits, count)) = plan_changes(xml)? else {
        return Ok(None);
    };
    let mut output = xml.to_vec();
    apply_changes(&mut output, edits);
    Ok(Some((output, count)))
}

pub(crate) struct FittedImages {
    pub bytes: Vec<u8>,
    pub count: usize,
}

pub(crate) fn fit_body_images(bytes: &[u8]) -> Result<Option<FittedImages>, String> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|error| error.to_string())?;
    if archive
        .file_names()
        .filter(|name| *name == DOCUMENT)
        .count()
        != 1
    {
        return Err("DOCX 正文条目缺失或重复".to_owned());
    }
    let mut xml = Vec::new();
    let file = archive
        .by_name(DOCUMENT)
        .map_err(|error| error.to_string())?;
    if file.size() > MAX_XML {
        return Err("DOCX 页面 XML 过大".to_owned());
    }
    file.take(MAX_XML + 1)
        .read_to_end(&mut xml)
        .map_err(|error| error.to_string())?;
    let Some((edits, count)) = plan_changes(&xml)? else {
        return Ok(None);
    };
    apply_changes(&mut xml, edits);
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    for index in 0..archive.len() {
        let file = archive.by_index(index).map_err(|error| error.to_string())?;
        if file.name() == DOCUMENT {
            writer
                .start_file(
                    DOCUMENT,
                    SimpleFileOptions::default().compression_method(file.compression()),
                )
                .map_err(|error| error.to_string())?;
            writer.write_all(&xml).map_err(|error| error.to_string())?;
        } else {
            writer
                .raw_copy_file(file)
                .map_err(|error| error.to_string())?;
        }
    }
    let bytes = writer
        .finish()
        .map_err(|error| error.to_string())?
        .into_inner();
    Ok(Some(FittedImages { bytes, count }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn document(drawing: &str, section: &str) -> String {
        document_body(
            &format!("<w:p><w:r><w:t>中文 &amp; 原样</w:t>{drawing}</w:r></w:p>"),
            section,
        )
    }
    fn document_body(body: &str, section: &str) -> String {
        format!(
            r#"<?xml version="1.0"?><w:document xmlns:w="{}" xmlns:wp="{}" xmlns:a="{}" xmlns:pic="{}"><w:body>{body}<w:sectPr>{section}</w:sectPr></w:body></w:document>"#,
            String::from_utf8_lossy(W[0]),
            String::from_utf8_lossy(WP[0]),
            String::from_utf8_lossy(A[0]),
            String::from_utf8_lossy(PIC[0])
        )
    }
    fn image(width: u64, height: u64) -> String {
        format!(
            r#"<w:drawing><wp:inline><wp:extent cx="{width}" cy="{height}" custom="保留 &amp; 注释"/><a:graphic><pic:pic><pic:spPr><a:xfrm><a:ext cx="{width}" cy="{height}"/></a:xfrm></pic:spPr></pic:pic></a:graphic></wp:inline></w:drawing>"#
        )
    }
    fn sizes(xml: &[u8]) -> Vec<(u64, u64)> {
        scan(xml)
            .unwrap()
            .1
            .into_iter()
            .flat_map(|value| {
                value
                    .extents
                    .into_iter()
                    .map(|value| (value.width.value, value.height.value))
            })
            .collect()
    }
    #[test]
    fn shrinks_both_extents_and_keeps_every_other_xml_byte() {
        let xml = document(&image(2_540_000, 12_700_000), "");
        let (updated, count) = fit_document(xml.as_bytes()).unwrap().unwrap();
        assert_eq!(count, 1);
        assert_eq!(sizes(&updated), vec![(1_584_960, 7_924_800); 2]);
        assert!(String::from_utf8(updated.clone())
            .unwrap()
            .contains("custom=\"保留 &amp; 注释\""));
        assert_eq!(
            updated,
            xml.replace("2540000", "1584960")
                .replace("12700000", "7924800")
                .into_bytes()
        );
    }
    #[test]
    fn leaves_fitting_and_hidden_drawings_byte_identical() {
        for dimensions in [(1_270_000, 1_270_000), (0, 12_700_000)] {
            assert!(
                fit_document(document(&image(dimensions.0, dimensions.1), "").as_bytes())
                    .unwrap()
                    .is_none()
            );
        }
    }
    #[test]
    fn wide_drawings_fit_content_width_with_explicit_end_tags_and_reordered_attributes() {
        let drawing = image(12_700_000, 1_270_000).replace(
            r#"<a:ext cx="12700000" cy="1270000"/>"#,
            r#"<a:ext cy='1270000' cx='12700000'></a:ext>"#,
        );
        let xml = document(&drawing, "");
        let (updated, count) = fit_document(xml.as_bytes()).unwrap().unwrap();
        assert_eq!(count, 1);
        assert_eq!(sizes(&updated), vec![(5_486_400, 548_640); 2]);
        assert_eq!(
            updated,
            xml.replace("12700000", "5486400")
                .replace("1270000", "548640")
                .into_bytes()
        );
    }
    #[test]
    fn retains_single_quoted_unknown_attributes_with_literal_double_quotes() {
        let drawing = image(2_540_000, 12_700_000).replace(
            r#"custom="保留 &amp; 注释""#,
            r#"custom='保留 "原样" &amp; 注释'"#,
        );
        let xml = document(&drawing, "");
        let (updated, _) = fit_document(xml.as_bytes()).unwrap().unwrap();
        assert_eq!(
            updated,
            xml.replace("2540000", "1584960")
                .replace("12700000", "7924800")
                .into_bytes()
        );
    }
    #[test]
    fn uses_explicit_reference_size_margins_and_aspect_ratio() {
        let xml = document(
            &image(2_540_000, 12_700_000),
            r#"<w:pgSz w:w="15840" w:h="12240"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1800" w:right="1800"/>"#,
        );
        let (updated, _) = fit_document(xml.as_bytes()).unwrap().unwrap();
        assert_eq!(sizes(&updated), vec![(1_127_760, 5_638_800); 2]);
        assert!(String::from_utf8(updated)
            .unwrap()
            .contains(r#"<w:pgSz w:w="15840" w:h="12240"/>"#));
    }
    #[test]
    fn respects_section_boundaries_and_inheritance() {
        let first = format!(
            r#"<w:p><w:pPr><w:sectPr><w:pgSz w:w="10000" w:h="10000"/><w:pgMar w:top="1000" w:bottom="1000" w:left="1000" w:right="1000"/></w:sectPr></w:pPr><w:r>{}</w:r></w:p>"#,
            image(12_700_000, 12_700_000)
        );
        let xml = document_body(
            &(first + &format!("<w:p><w:r>{}</w:r></w:p>", image(12_700_000, 12_700_000))),
            "",
        );
        let (updated, count) = fit_document(xml.as_bytes()).unwrap().unwrap();
        assert_eq!(count, 2);
        assert_eq!(sizes(&updated), vec![(4_775_200, 4_775_200); 4]);
    }
    #[test]
    fn last_paragraph_drawing_uses_its_own_section_instead_of_the_next() {
        let first = format!(
            r#"<w:p><w:pPr><w:sectPr><w:pgSz w:w="10000" w:h="10000"/><w:pgMar w:top="1000" w:bottom="1000" w:left="1000" w:right="1000"/></w:sectPr></w:pPr><w:r>{}</w:r></w:p>"#,
            image(12_700_000, 12_700_000)
        );
        let body = first + &format!("<w:p><w:r>{}</w:r></w:p>", image(12_700_000, 12_700_000));
        let xml = document_body(
            &body,
            r#"<w:pgSz w:w="15840" w:h="12240"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1800" w:right="1800"/>"#,
        );
        let (updated, count) = fit_document(xml.as_bytes()).unwrap().unwrap();
        assert_eq!(count, 2);
        assert_eq!(
            sizes(&updated),
            vec![
                (4_775_200, 4_775_200),
                (4_775_200, 4_775_200),
                (5_638_800, 5_638_800),
                (5_638_800, 5_638_800)
            ]
        );
    }
    #[test]
    fn ignores_same_named_foreign_elements_and_supports_namespace_aliases() {
        let xml = document(&image(2_540_000, 12_700_000), "")
            .replace("xmlns:wp=", "xmlns:d=")
            .replace("<wp:", "<d:")
            .replace("</wp:", "</d:");
        assert_eq!(fit_document(xml.as_bytes()).unwrap().unwrap().1, 1);
        let foreign = xml.replace(&String::from_utf8_lossy(WP[0]).to_string(), "urn:foreign");
        assert!(fit_document(foreign.as_bytes()).unwrap().is_none());
        let strict = xml
            .replace(
                &String::from_utf8_lossy(W[0]).to_string(),
                &String::from_utf8_lossy(W[1]),
            )
            .replace(
                &String::from_utf8_lossy(WP[0]).to_string(),
                &String::from_utf8_lossy(WP[1]),
            );
        assert_eq!(fit_document(strict.as_bytes()).unwrap().unwrap().1, 1);
    }
    #[test]
    fn rejects_invalid_geometry_and_xml_without_an_output() {
        for xml in [
            document(&image(2_540_000, 12_700_000), r#"<w:pgSz w:h="0"/>"#),
            document(&image(2_540_000, 12_700_000), "")
                .replace("cy=\"12700000\"", "cy=\"invalid\""),
            "<!DOCTYPE x><x/>".to_owned(),
            "<x>".to_owned(),
        ] {
            assert!(fit_document(xml.as_bytes()).is_err());
        }
    }
    #[test]
    fn preserves_other_zip_parts_and_returns_no_copy_for_fitting_images() {
        let make = |xml: &str| {
            let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
            for (name, content) in [
                (DOCUMENT, xml.as_bytes()),
                ("word/media/image.svg", b"exact SVG media bytes".as_slice()),
                ("word/styles.xml", b"exact template styles"),
            ] {
                writer
                    .start_file(name, SimpleFileOptions::default())
                    .unwrap();
                writer.write_all(content).unwrap();
            }
            writer.finish().unwrap().into_inner()
        };
        let original = make(&document(&image(2_540_000, 12_700_000), ""));
        let updated = fit_body_images(&original).unwrap().unwrap();
        assert_eq!(updated.count, 1);
        let mut archive = ZipArchive::new(Cursor::new(updated.bytes)).unwrap();
        for (name, expected) in [
            ("word/media/image.svg", "exact SVG media bytes"),
            ("word/styles.xml", "exact template styles"),
        ] {
            let mut actual = String::new();
            archive
                .by_name(name)
                .unwrap()
                .read_to_string(&mut actual)
                .unwrap();
            assert_eq!(actual, expected);
        }
        assert!(fit_body_images(&make(&document(&image(10, 10), "")))
            .unwrap()
            .is_none());
    }

    fn page_bounds_package(xml: &str) -> Vec<u8> {
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        writer
            .start_file(DOCUMENT, SimpleFileOptions::default())
            .unwrap();
        writer.write_all(xml.as_bytes()).unwrap();
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn reads_default_and_conservative_inherited_reference_page_bounds() {
        let default = export_page_bounds(None).unwrap();
        assert_eq!(
            (default.width_points, default.height_points),
            (432.0, 624.0)
        );
        let xml = document_body(
            r#"<w:p><w:pPr><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:pPr></w:p>"#,
            r#"<w:pgSz w:w="15840" w:h="12240"/>"#,
        );
        let actual = export_page_bounds(Some(&page_bounds_package(&xml))).unwrap();
        assert_eq!((actual.width_points, actual.height_points), (432.0, 444.0));
    }

    #[test]
    fn reference_bounds_ignore_unused_drawings_but_reject_invalid_pages() {
        let xml = document(&image(0, 0), "");
        let actual = export_page_bounds(Some(&page_bounds_package(&xml))).unwrap();
        assert_eq!(actual.height_points, 624.0);
        let invalid = document("", r#"<w:pgSz w:h="0"/>"#);
        assert!(export_page_bounds(Some(&page_bounds_package(&invalid))).is_err());
    }
}
