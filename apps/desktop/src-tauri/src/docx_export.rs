use crate::{docx_reference::validate_package, file_io::read_document_with_limit};
use serde::{Deserialize, Serialize};
use std::{
    ffi::OsStr,
    fs::{self, File},
    io::{self, Read},
    path::Path,
    process::{Command, ExitStatus, Stdio},
    thread,
    time::{Duration, Instant},
};

pub(crate) const PANDOC_INSTALL_URL: &str = "https://pandoc.org/installing.html";
const MAXIMUM_HTML_BYTES: usize = 160 * 1024 * 1024;
const MAXIMUM_DOCX_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PandocStatus {
    pub available: bool,
    pub version: Option<String>,
    pub install_url: String,
}

#[derive(Debug)]
pub(crate) struct DocxConversion {
    pub bytes: Vec<u8>,
    pub warnings: Vec<String>,
}

#[derive(Deserialize)]
struct PandocMessage {
    #[serde(rename = "type")]
    kind: String,
    verbosity: String,
    pretty: Option<String>,
}

fn conversion_warnings(log: &[u8]) -> Result<Vec<String>, String> {
    let messages: Vec<PandocMessage> = serde_json::from_slice(log)
        .map_err(|_| "Pandoc 转换日志无效，未写入导出目标".to_owned())?;
    let mut fallback_language = false;
    for message in messages {
        if matches!(message.verbosity.as_str(), "INFO" | "DEBUG") {
            continue;
        }
        if message.verbosity == "WARNING"
            && matches!(
                message.kind.as_str(),
                "CouldNotLoadTranslations" | "NoTranslation"
            )
        {
            fallback_language = true;
        } else {
            return Err(format!(
                "Pandoc 未完整转换文档，未写入导出目标：{}",
                message.pretty.unwrap_or(message.kind)
            ));
        }
    }
    Ok(if fallback_language {
        vec!["部分自动标签使用默认语言，可在 Word 中调整".to_owned()]
    } else {
        Vec::new()
    })
}

fn bounded_text(path: &Path) -> Result<String, String> {
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| file.take(8 * 1024).read_to_end(&mut bytes))
        .map_err(|error| error.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).trim().to_owned())
}

/// Capture to private files rather than pipes so a noisy process cannot deadlock the caller.
fn run(
    command: &mut Command,
    directory: &Path,
    timeout: Duration,
) -> Result<(ExitStatus, String, String), String> {
    let stdout = directory.join("stdout.log");
    let stderr = directory.join("stderr.log");
    command
        .stdin(Stdio::null())
        .stdout(File::create(&stdout).map_err(|error| error.to_string())?)
        .stderr(File::create(&stderr).map_err(|error| error.to_string())?);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = command.spawn().map_err(|error| {
        if error.kind() == io::ErrorKind::NotFound {
            format!("未检测到 Pandoc，请先安装：{PANDOC_INSTALL_URL}")
        } else {
            format!("无法启动 Pandoc：{error}")
        }
    })?;
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                return Ok((status, bounded_text(&stdout)?, bounded_text(&stderr)?))
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("读取 Pandoc 状态失败：{error}"));
            }
            Ok(None) => (),
        }
        let log_limit = [&stdout, &stderr]
            .iter()
            .any(|path| fs::metadata(path).is_ok_and(|metadata| metadata.len() > 1024 * 1024));
        if Instant::now() >= deadline || log_limit {
            let _ = child.kill();
            let _ = child.wait();
            return Err(if log_limit {
                "Pandoc 日志超过大小限制".to_owned()
            } else {
                format!(
                    "Pandoc 超过 {} 秒仍未完成，已停止转换，请缩小文档或检查模板",
                    timeout.as_secs()
                )
            });
        }
        thread::sleep(Duration::from_millis(20));
    }
}

pub(crate) fn detect_pandoc_at(program: &OsStr) -> PandocStatus {
    let version = tempfile::Builder::new()
        .prefix("mdeditor-pandoc-check-")
        .tempdir()
        .ok()
        .and_then(|directory| {
            let (status, stdout, _) = run(
                Command::new(program).arg("--version"),
                directory.path(),
                Duration::from_secs(5),
            )
            .ok()?;
            if !status.success() {
                return None;
            }
            stdout
                .lines()
                .next()
                .map(str::trim)
                .filter(|line| line.starts_with("pandoc "))
                .map(|line| line.chars().take(200).collect())
        });
    PandocStatus {
        available: version.is_some(),
        version,
        install_url: PANDOC_INSTALL_URL.to_owned(),
    }
}

pub(crate) fn validate_pandoc_html(bytes: &[u8], maximum_bytes: usize) -> Result<(), String> {
    if bytes.len() > maximum_bytes {
        return Err("DOCX 导出 HTML 超过 160 MiB 限制".to_owned());
    }
    let html = std::str::from_utf8(bytes).map_err(|_| "DOCX 导出 HTML 不是 UTF-8".to_owned())?;
    if !html.trim_start().starts_with("<!doctype html>") {
        return Err("DOCX 导出输入不是完整 HTML 文档".to_owned());
    }
    Ok(())
}

pub(crate) fn convert_html_to_docx_at(
    program: &OsStr,
    html: &[u8],
    reference: Option<&[u8]>,
) -> Result<DocxConversion, String> {
    validate_pandoc_html(html, MAXIMUM_HTML_BYTES)?;
    let directory = tempfile::Builder::new()
        .prefix("mdeditor-pandoc-")
        .tempdir()
        .map_err(|error| format!("无法创建 Pandoc 临时目录：{error}"))?;
    let input = directory.path().join("input.html");
    let output = directory.path().join("output.docx");
    let log = directory.path().join("messages.json");
    let code_filter = directory.path().join("code-whitespace.lua");
    fs::write(&code_filter, include_str!("docx-code.lua"))
        .map_err(|error| format!("无法准备 DOCX 代码文本转换：{error}"))?;
    fs::write(&input, html).map_err(|error| format!("无法写入 Pandoc 临时输入：{error}"))?;
    let mut command = Command::new(program);
    command
        .arg("--sandbox")
        .arg("--from=html")
        .arg("--to=docx")
        .arg("--lua-filter")
        .arg(&code_filter)
        .arg("--log")
        .arg(&log)
        .arg("--output")
        .arg(&output);
    if let Some(reference) = reference {
        let path = directory.path().join("reference.docx");
        fs::write(&path, reference).map_err(|error| format!("无法准备 DOCX 模板：{error}"))?;
        command.arg("--reference-doc").arg(path);
    }
    command.arg(&input);
    let (status, _, stderr) = run(&mut command, directory.path(), Duration::from_secs(60))?;
    if !status.success() {
        return Err(if stderr.is_empty() {
            format!("Pandoc 转换失败（退出状态 {status}）")
        } else {
            format!("Pandoc 转换失败：{stderr}")
        });
    }
    // Missing translations affect generated labels; missing images and unknown
    // warnings remain fatal. Do not classify localized stderr strings.
    let (messages, _) = read_document_with_limit(&log, 1024 * 1024)
        .map_err(|error| format!("读取 Pandoc 转换日志失败：{error}"))?;
    let mut warnings = conversion_warnings(&messages)?;
    let (mut bytes, _) = read_document_with_limit(&output, MAXIMUM_DOCX_BYTES)
        .map_err(|error| format!("读取 DOCX 结果失败：{error}"))?;
    validate_package(&bytes, MAXIMUM_DOCX_BYTES, 512 * 1024 * 1024, false)
        .map_err(|error| format!("Pandoc 结果无效：{error}"))?;
    if let Some(corrected) = crate::docx_note_images::repair_note_images(&bytes, 512 * 1024 * 1024)?
    {
        validate_package(&corrected, MAXIMUM_DOCX_BYTES, 512 * 1024 * 1024, false)
            .map_err(|error| format!("DOCX 脚注图片修复结果无效：{error}"))?;
        bytes = corrected;
    }
    if let Some(fitted) = crate::docx_image_layout::fit_body_images(&bytes)? {
        validate_package(&fitted.bytes, MAXIMUM_DOCX_BYTES, 512 * 1024 * 1024, false)
            .map_err(|error| format!("DOCX 图片页面适配结果无效：{error}"))?;
        bytes = fitted.bytes;
        warnings.push(format!(
            "已等比缩小 {} 张超出页面的正文图片；长流程建议使用纵向模板或拆分图表",
            fitted.count
        ));
    }
    Ok(DocxConversion { bytes, warnings })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

    #[test]
    fn only_translation_warnings_can_export_with_a_visible_notice() {
        let safe = br#"[{"type":"CouldNotLoadTranslations","verbosity":"WARNING","pretty":"missing language"},{"type":"NoTranslation","verbosity":"WARNING","pretty":"missing label"}]"#;
        assert_eq!(conversion_warnings(safe).unwrap().len(), 1);
        assert!(conversion_warnings(
            br#"[{"type":"CouldNotFetchResource","verbosity":"WARNING","pretty":"missing image"}]"#
        )
        .unwrap_err()
        .contains("missing image"));
        assert!(conversion_warnings(
            br#"[{"type":"UnknownFutureWarning","verbosity":"WARNING","pretty":null}]"#
        )
        .is_err());
        assert!(conversion_warnings(
            br#"[{"type":"NoTranslation","verbosity":"ERROR","pretty":null}]"#
        )
        .is_err());
        assert!(conversion_warnings(b"invalid JSON").is_err());
        assert!(conversion_warnings(b"[]").unwrap().is_empty());
    }

    fn part(bytes: &[u8], name: &str) -> String {
        let mut zip = ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut value = String::new();
        zip.by_name(name)
            .unwrap()
            .read_to_string(&mut value)
            .unwrap();
        value
    }

    #[test]
    #[ignore = "Requires MDEDITOR_TEST_PANDOC pointing to an actual Pandoc binary"]
    fn real_pandoc_restores_literal_inline_code_without_replacing_unicode_spaces() {
        let program =
            std::env::var_os("MDEDITOR_TEST_PANDOC").expect("explicit Pandoc test binary");
        let html = "<!doctype html><html><body><p>TEXT <code data-md-code-text=\"CODE    &amp; &lt;中文&gt;\u{a0}END\">CODE    &amp; &lt;中文&gt;\u{a0}END</code></p><pre><code>BLOCK    TEXT</code></pre></body></html>";
        let result = convert_html_to_docx_at(&program, html.as_bytes(), None).unwrap();
        let xml = part(&result.bytes, "word/document.xml");
        // Word may split East Asian characters into a different font run.
        let text = regex::Regex::new(r"<w:t(?:\s[^>]*)?>([\s\S]*?)</w:t>")
            .unwrap()
            .captures_iter(&xml)
            .map(|capture| capture[1].to_owned())
            .collect::<String>();
        assert!(
            text.contains("CODE    &amp; &lt;中文&gt;\u{a0}END"),
            "{xml}"
        );
        assert!(xml.contains("BLOCK    TEXT"), "{xml}");
        assert!(!xml.contains("md-code-text"));
    }

    #[cfg(windows)]
    #[test]
    fn stops_a_process_that_does_not_finish() {
        let directory = tempfile::tempdir().unwrap();
        let started = Instant::now();
        let result = run(
            Command::new("powershell.exe").args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Start-Sleep -Seconds 20",
            ]),
            directory.path(),
            Duration::from_millis(200),
        );
        assert!(result.unwrap_err().contains("已停止"));
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    #[ignore = "Requires MDEDITOR_TEST_PANDOC pointing to an actual Pandoc binary"]
    fn real_pandoc_keeps_continuation_caption_with_drawing_and_escapes_text() {
        let program =
            std::env::var_os("MDEDITOR_TEST_PANDOC").expect("explicit Pandoc test binary");
        let html = br#"<!doctype html><html><body><div data-md-diagram-caption="true"><p>FLOW &amp; &lt;NEXT&gt;</p></div><p>DRAWING_PLACEHOLDER</p><p>AFTER</p></body></html>"#;
        let result = convert_html_to_docx_at(&program, html, None).unwrap();
        let xml = part(&result.bytes, "word/document.xml");
        assert!(xml.contains("FLOW &amp; &lt;NEXT&gt;"), "{xml}");
        let caption = xml.find("FLOW &amp;").unwrap();
        let previous = &xml[..caption];
        let properties = previous.rsplit("<w:p>").next().unwrap();
        assert!(
            properties.contains("<w:keepNext/>") && properties.contains("<w:keepLines/>"),
            "{xml}"
        );
        assert!(xml.find("DRAWING_PLACEHOLDER").unwrap() > caption);
        assert!(!xml.contains("md-diagram-caption"));
    }

    #[test]
    #[ignore = "Requires MDEDITOR_TEST_PANDOC pointing to an actual Pandoc binary"]
    fn real_pandoc_preserves_template_styles_layout_header_and_body_assets() {
        let program =
            std::env::var_os("MDEDITOR_TEST_PANDOC").expect("explicit Pandoc test binary");
        assert!(detect_pandoc_at(&program).available);
        let default = Command::new(&program)
            .args(["--print-default-data-file", "reference.docx"])
            .output()
            .unwrap();
        assert!(default.status.success());
        let mut input = ZipArchive::new(Cursor::new(default.stdout)).unwrap();
        let mut output = ZipWriter::new(Cursor::new(Vec::new()));
        let fonts = regex::Regex::new(r"<w:rFonts\b[^>]*/>").unwrap();
        for index in 0..input.len() {
            let mut entry = input.by_index(index).unwrap();
            let name = entry.name().to_owned();
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            if name == "word/styles.xml" {
                let text = String::from_utf8(bytes).unwrap();
                bytes = fonts.replace(&text, "<w:rFonts w:ascii=\"Microsoft YaHei\" w:eastAsia=\"Microsoft YaHei\" w:hAnsi=\"Microsoft YaHei\" w:cs=\"Microsoft YaHei\"/>").into_owned().into_bytes();
            } else if name == "word/document.xml" {
                let text = String::from_utf8(bytes).unwrap().replace(
                    "<w:body>",
                    "<w:body><w:p><w:r><w:t>TEMPLATE BODY MUST NOT APPEAR</w:t></w:r></w:p>",
                );
                let text = text.replace(
                        "<w:sectPr>",
                        "<w:sectPr><w:headerReference w:type=\"default\" r:id=\"rIdTestHeader\"/><w:footerReference w:type=\"default\" r:id=\"rIdTestFooter\"/><w:pgSz w:w=\"15840\" w:h=\"12240\" w:orient=\"landscape\"/>",
                    );
                bytes = text.into_bytes();
            } else if name == "word/_rels/document.xml.rels" {
                bytes = String::from_utf8(bytes).unwrap().replace("</Relationships>", "<Relationship Id=\"rIdTestHeader\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/header\" Target=\"header1.xml\"/><Relationship Id=\"rIdTestFooter\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer\" Target=\"footer1.xml\"/></Relationships>").into_bytes();
            } else if name == "[Content_Types].xml" {
                bytes = String::from_utf8(bytes).unwrap().replace("</Types>", "<Override PartName=\"/word/header1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/><Override PartName=\"/word/footer1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml\"/></Types>").into_bytes();
            }
            output
                .start_file(name, SimpleFileOptions::default())
                .unwrap();
            output.write_all(&bytes).unwrap();
        }
        output
            .start_file("word/header1.xml", SimpleFileOptions::default())
            .unwrap();
        output.write_all(br#"<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>REFERENCE HEADER</w:t></w:r></w:p></w:hdr>"#).unwrap();
        output
            .start_file("word/footer1.xml", SimpleFileOptions::default())
            .unwrap();
        output.write_all(br#"<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>REFERENCE FOOTER</w:t></w:r></w:p></w:ftr>"#).unwrap();
        let reference = output.finish().unwrap().into_inner();
        assert!(part(&reference, "word/document.xml").contains("landscape"));
        assert!(part(&reference, "word/document.xml").contains("rIdTestHeader"));
        assert!(part(&reference, "word/styles.xml").contains("Microsoft YaHei"));
        validate_package(&reference, 16 * 1024 * 1024, 32 * 1024 * 1024, true).unwrap();
        let html = r#"<!doctype html><html lang="zh-CN"><body><h1>模板导出验收</h1><p>中文正文与 <a href="https://example.com/">外链</a>。</p><table><thead><tr><th>列</th></tr></thead><tbody><tr><td>内容</td></tr></tbody></table><pre><code>last_code_line 中文</code></pre><math xmlns="http://www.w3.org/1998/Math/MathML"><msup><mi>x</mi><mn>2</mn></msup></math><img alt="点" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZj8AAAAASUVORK5CYII="></body></html>"#;
        let bytes = convert_html_to_docx_at(&program, html.as_bytes(), Some(&reference))
            .unwrap()
            .bytes;
        let document = part(&bytes, "word/document.xml");
        assert!(document.contains("模板导出验收"));
        assert!(document.contains("last_code_line"));
        assert!(document.contains("<w:tbl>"));
        assert!(document.contains("<m:oMath"));
        assert!(document.contains("<w:drawing>"));
        assert!(document.contains("landscape"));
        assert!(!document.contains("TEMPLATE BODY MUST NOT APPEAR"));
        assert!(part(&bytes, "word/styles.xml").contains("Microsoft YaHei"));
        assert!(part(&bytes, "word/header1.xml").contains("REFERENCE HEADER"));
        assert!(part(&bytes, "word/footer1.xml").contains("REFERENCE FOOTER"));
        assert!(part(&bytes, "word/_rels/document.xml.rels").contains("https://example.com/"));
        assert!(ZipArchive::new(Cursor::new(&bytes))
            .unwrap()
            .file_names()
            .any(|name| name.starts_with("word/media/")));
        let normal = convert_html_to_docx_at(&program, html.as_bytes(), None)
            .unwrap()
            .bytes;
        assert!(!part(&normal, "word/document.xml").contains("landscape"));
        assert!(!part(&normal, "word/styles.xml").contains("Microsoft YaHei"));
        // Retain only when explicitly requested by the integration/visual QA workflow.
        if let Some(directory) = std::env::var_os("MDEDITOR_DOCX_TEST_OUTPUT") {
            let directory = std::path::PathBuf::from(directory);
            fs::create_dir_all(&directory).unwrap();
            fs::write(directory.join("reference.docx"), &reference).unwrap();
            fs::write(directory.join("template-output.docx"), &bytes).unwrap();
            fs::write(directory.join("default-output.docx"), &normal).unwrap();
        }
    }

    #[test]
    #[ignore = "Requires MDEDITOR_TEST_PANDOC pointing to an actual Pandoc binary"]
    fn real_pandoc_cover_is_explicit_and_has_no_trailing_page_for_cover_only() {
        let program =
            std::env::var_os("MDEDITOR_TEST_PANDOC").expect("explicit Pandoc test binary");
        let cover = r#"<section class="md-document-cover"><div data-custom-style="Title"><p>深海项目周报</p></div><div data-custom-style="Author"><p>林川、苏禾</p></div></section>"#;
        for (body, page_breaks) in [("<h1>正文开始</h1><p>BODY_START</p>", 1), ("", 0)] {
            let html = format!("<!doctype html><html><body>{cover}{body}</body></html>");
            let result = convert_html_to_docx_at(&program, html.as_bytes(), None).unwrap();
            let xml = part(&result.bytes, "word/document.xml");
            assert_eq!(xml.matches("w:type=\"page\"").count(), page_breaks, "{xml}");
            assert!(xml.contains("w:val=\"Title\""), "{xml}");
            assert!(xml.contains("深海项目周报"), "{xml}");
            assert_eq!(xml.matches("BODY_START").count(), page_breaks, "{xml}");
        }
        let result =
            convert_html_to_docx_at(&program, b"<!doctype html><p>BODY_ONLY</p>", None).unwrap();
        let xml = part(&result.bytes, "word/document.xml");
        assert!(!xml.contains("w:type=\"page\""), "{xml}");
        assert!(!xml.contains("w:val=\"Title\""), "{xml}");
    }

    #[test]
    #[ignore = "Requires MDEDITOR_TEST_PANDOC pointing to an actual Pandoc binary"]
    fn real_pandoc_missing_images_fail_instead_of_silent_alt_text_replacement() {
        let program =
            std::env::var_os("MDEDITOR_TEST_PANDOC").expect("explicit Pandoc test binary");
        let error = convert_html_to_docx_at(&program, b"<!doctype html><p>safe</p><img src='file:///no-such-mdeditor-image.png' alt='MISSING IMAGE'>", None).unwrap_err();
        assert!(error.contains("未完整转换"));
        assert!(error.contains("no-such-mdeditor-image"));
    }
}
