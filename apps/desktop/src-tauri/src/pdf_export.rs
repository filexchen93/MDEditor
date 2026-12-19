#[cfg(windows)]
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::{collections::HashMap, sync::Mutex};

use crate::document_metadata::DocumentExportMetadata;
#[cfg(any(windows, test))]
use dom_query::Document;
use tauri::http::Response;

#[cfg(any(windows, test))]
const MAXIMUM_HTML_BYTES: usize = 64 * 1024 * 1024;
#[cfg(any(windows, test))]
const MAXIMUM_PDF_BYTES: usize = 128 * 1024 * 1024;
// Native response policy cannot be relaxed by the document's own markup.
const PRINT_CSP: &str = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:; font-src data:; frame-src 'none'; object-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'";

#[derive(Default)]
pub struct PdfExports {
    documents: Mutex<HashMap<String, Vec<u8>>>,
    #[cfg(windows)]
    busy: AtomicBool,
    #[cfg(windows)]
    sequence: AtomicU64,
}

impl PdfExports {
    pub fn serve(&self, label: &str, method: &str, path: &str) -> Response<Vec<u8>> {
        let body =
            if method == "GET" && label.starts_with("pdf-export-") && path == format!("/{label}") {
                self.documents
                    .lock()
                    .ok()
                    .and_then(|mut jobs| jobs.remove(label))
            } else {
                None
            };
        Response::builder()
            .status(if body.is_some() { 200 } else { 404 })
            .header("Content-Type", "text/html; charset=utf-8")
            .header("Content-Security-Policy", PRINT_CSP)
            .header("Cache-Control", "no-store")
            .header("X-Content-Type-Options", "nosniff")
            .body(body.unwrap_or_default())
            .expect("Static PDF response headers are valid")
    }
}

#[cfg(any(windows, test))]
fn validate_html(bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() || bytes.len() > MAXIMUM_HTML_BYTES {
        return Err("PDF 文档为空或超过 64 MiB 限制".to_owned());
    }
    let html = std::str::from_utf8(bytes).map_err(|_| "PDF 文档不是有效的 UTF-8".to_owned())?;
    // Full HTML5 tree construction handles foreign namespaces and noscript
    // consistently with the scripts-disabled renderer. Do not reserialize it.
    let document = Document::from(html);
    if document
        .select("script,iframe,frame,frameset,object,embed")
        .exists()
    {
        return Err("PDF 文档包含不支持的活动标签".to_owned());
    }
    if document.select("meta[http-equiv]").iter().any(|node| {
        node.attr("http-equiv")
            .is_some_and(|value| value.trim_ascii().eq_ignore_ascii_case("refresh"))
    }) {
        return Err("PDF 文档包含不支持的活动标签：meta refresh".to_owned());
    }
    Ok(())
}

#[cfg(any(windows, test))]
fn validate_pdf(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() > MAXIMUM_PDF_BYTES
        || !bytes.starts_with(b"%PDF-")
        || !bytes.trim_ascii_end().ends_with(b"%%EOF")
    {
        return Err("PDF 生成结果无效或超过 128 MiB 限制".to_owned());
    }
    Ok(())
}

#[cfg(windows)]
mod windows_renderer {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    use serde_json::{json, Value};
    use std::{
        fs, io,
        path::{Path, PathBuf},
        sync::mpsc,
        time::{Duration, Instant},
    };
    use tauri::{
        webview::PageLoadEvent, AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    };
    use tauri_plugin_dialog::DialogExt;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;

    use super::*;
    use crate::{
        app_data_file, display_path,
        file_io::{atomic_save, read_document},
        normalize_destination_path, normalize_existing_path,
    };

    struct ExportGuard<'a> {
        state: &'a PdfExports,
        label: String,
        window: Option<WebviewWindow>,
    }

    impl Drop for ExportGuard<'_> {
        fn drop(&mut self) {
            if let Some(window) = &self.window {
                let _ = window.close();
            }
            if let Ok(mut documents) = self.state.documents.lock() {
                documents.remove(&self.label);
            }
            self.state.busy.store(false, Ordering::Release);
        }
    }

    fn cdp(
        window: &WebviewWindow,
        method: &str,
        params: Value,
        deadline: Instant,
    ) -> Result<Value, String> {
        let remaining = deadline
            .checked_duration_since(Instant::now())
            .ok_or("PDF 生成超时，请减少文档大小后重试")?;
        let (tx, rx) = mpsc::channel();
        let method = method.to_owned();
        let params = params.to_string();
        window
            .with_webview(move |view| {
                let completed = tx.clone();
                let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                    move |status, result| {
                        let result = status.map_err(|error| error.to_string()).and_then(|()| {
                            serde_json::from_str::<Value>(&result)
                                .map_err(|error| error.to_string())
                        });
                        let _ = completed.send(result);
                        Ok(())
                    },
                ));
                let sent = unsafe {
                    view.controller().CoreWebView2().and_then(|core| {
                        core.CallDevToolsProtocolMethod(
                            &HSTRING::from(method),
                            &HSTRING::from(params),
                            &handler,
                        )
                    })
                };
                if let Err(error) = sent {
                    let _ = tx.send(Err(error.to_string()));
                }
            })
            .map_err(|error| format!("无法读取 PDF 渲染窗口：{error}"))?;
        let result = rx
            .recv_timeout(remaining)
            .map_err(|_| "PDF 生成超时或渲染窗口已关闭".to_owned())??;
        if let Some(error) = result.get("error") {
            return Err(format!(
                "WebView2 PDF 生成失败：{error}。请更新 WebView2 后重试"
            ));
        }
        Ok(result)
    }

    fn disable_page_scripts(window: &WebviewWindow) -> Result<(), String> {
        let (tx, rx) = mpsc::channel();
        window
            .with_webview(move |view| {
                let result = unsafe {
                    view.controller().CoreWebView2().and_then(|core| {
                        let settings = core.Settings()?;
                        settings.SetIsScriptEnabled(false)?;
                        settings.SetAreDefaultScriptDialogsEnabled(false)?;
                        Ok(())
                    })
                };
                let _ = tx.send(result.map_err(|error| error.to_string()));
            })
            .map_err(|error| error.to_string())?;
        rx.recv_timeout(Duration::from_secs(10))
            .map_err(|_| "无法初始化 PDF 渲染窗口".to_owned())?
    }

    fn read_stream(
        window: &WebviewWindow,
        handle: &str,
        deadline: Instant,
    ) -> Result<Vec<u8>, String> {
        let mut bytes = Vec::new();
        loop {
            let chunk = cdp(
                window,
                "IO.read",
                json!({"handle":handle,"size":1024 * 1024}),
                deadline,
            )?;
            let data = chunk
                .get("data")
                .and_then(Value::as_str)
                .ok_or("PDF 数据流缺少内容")?;
            let data = if chunk.get("base64Encoded").and_then(Value::as_bool) == Some(true) {
                STANDARD.decode(data).map_err(|_| "PDF 数据流编码无效")?
            } else {
                data.as_bytes().to_vec()
            };
            if bytes.len().saturating_add(data.len()) > MAXIMUM_PDF_BYTES {
                return Err("PDF 超过 128 MiB 限制".to_owned());
            }
            let eof = chunk
                .get("eof")
                .and_then(Value::as_bool)
                .ok_or("PDF 数据流缺少结束状态")?;
            if data.is_empty() && !eof {
                return Err("PDF 数据流意外中断".to_owned());
            }
            bytes.extend_from_slice(&data);
            if eof {
                return Ok(bytes);
            }
        }
    }

    fn render(window: &WebviewWindow, deadline: Instant) -> Result<Vec<u8>, String> {
        let readiness = cdp(
            window,
            "Runtime.evaluate",
            json!({
                "expression": "Promise.race([Promise.all([document.fonts.ready,...[...document.images].map(async(image,index)=>{try{await image.decode()}catch{throw new Error('图片加载失败：第 '+(index+1)+' 张'+(image.alt?'（'+image.alt.trim().slice(0,120)+'）':''))}})]),new Promise((_,reject)=>setTimeout(()=>reject(new Error('图片或字体加载超时')),15000))]).then(()=>true)",
                "awaitPromise":true,"returnByValue":true
            }),
            deadline,
        )?;
        if let Some(details) = readiness.get("exceptionDetails") {
            let description = details
                .pointer("/exception/description")
                .and_then(Value::as_str)
                .or_else(|| details.get("text").and_then(Value::as_str))
                .unwrap_or("无法完成 PDF 布局");
            return Err(format!(
                "PDF 布局失败：{}",
                description.lines().next().unwrap_or(description)
            ));
        }
        if readiness.pointer("/result/value").and_then(Value::as_bool) != Some(true) {
            return Err("PDF 布局尚未就绪".to_owned());
        }
        let printed = cdp(
            window,
            "Page.printToPDF",
            json!({"printBackground":true,"preferCSSPageSize":true,"generateTaggedPDF":true,"generateDocumentOutline":true,"transferMode":"ReturnAsStream"}),
            deadline,
        )?;
        let handle = printed
            .get("stream")
            .and_then(Value::as_str)
            .ok_or("WebView2 未返回 PDF 数据流，请更新 WebView2 后重试")?;
        let bytes = read_stream(window, handle, deadline);
        let closed = cdp(window, "IO.close", json!({"handle":handle}), deadline);
        let bytes = bytes?;
        closed?;
        validate_pdf(&bytes)?;
        Ok(bytes)
    }

    fn destination(app: &AppHandle, suggested_name: &str) -> Result<Option<PathBuf>, String> {
        #[cfg(feature = "webdriver")]
        if let Some(path) = std::env::var_os("MDEDITOR_NATIVE_PDF_EXPORT_PATH") {
            let path = PathBuf::from(path);
            if !path.is_absolute() {
                return Err("原生 PDF 测试目标必须是绝对路径".to_owned());
            }
            return Ok(Some(path));
        }
        app.dialog()
            .file()
            .add_filter("PDF", &["pdf"])
            .set_file_name(suggested_name)
            .blocking_save_file()
            .map(|selected| {
                selected
                    .into_path()
                    .map_err(|_| "当前只支持导出到本地文件".to_owned())
            })
            .transpose()
    }

    pub fn export(
        app: &AppHandle,
        bytes: Vec<u8>,
        suggested_name: &str,
        metadata: Option<&DocumentExportMetadata>,
    ) -> Result<Option<String>, String> {
        validate_html(&bytes)?;
        if let Some(metadata) = metadata {
            metadata.validate()?;
        }
        let state = app.state::<PdfExports>();
        state
            .busy
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .map_err(|_| "已有 PDF 正在导出，请稍后重试".to_owned())?;
        let label = format!(
            "pdf-export-{}",
            state.sequence.fetch_add(1, Ordering::Relaxed)
        );
        let mut guard = ExportGuard {
            state: &state,
            label: label.clone(),
            window: None,
        };
        let Some(selected) = destination(app, suggested_name)? else {
            return Ok(None);
        };
        let path = normalize_destination_path(&selected)?;
        // Capture overwrite authority before rendering, not after the slow work.
        let fingerprint = match read_document(&path) {
            Ok((_, fingerprint)) => Some(fingerprint),
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(error) => return Err(format!("检查 PDF 导出目标失败：{error}")),
        };
        let profile = app_data_file(app, "pdf-renderer", "profile")?;
        fs::create_dir_all(&profile).map_err(|error| format!("创建 PDF 渲染目录失败：{error}"))?;
        state
            .documents
            .lock()
            .map_err(|_| "PDF 渲染状态不可用".to_owned())?
            .insert(label.clone(), bytes);
        let deadline = Instant::now() + Duration::from_secs(90);
        let (loaded, load) = mpsc::channel();
        let expected_label = label.clone();
        let navigation_label = label.clone();
        let window = WebviewWindowBuilder::new(
            app,
            &label,
            WebviewUrl::CustomProtocol(
                format!("mdeditor-pdf://localhost/{label}")
                    .parse()
                    .map_err(|_| "PDF 渲染地址无效")?,
            ),
        )
        .visible(false)
        .focused(false)
        .incognito(true)
        .data_directory(profile)
        .on_navigation(move |url| {
            url.path() == format!("/{navigation_label}")
                && ((url.scheme() == "mdeditor-pdf" && url.host_str() == Some("localhost"))
                    || (url.scheme() == "http" && url.host_str() == Some("mdeditor-pdf.localhost")))
        })
        .on_page_load(move |_window, payload| {
            if payload.event() == PageLoadEvent::Finished
                && payload.url().path() == format!("/{expected_label}")
            {
                let _ = loaded.send(());
            }
        })
        .build()
        .map_err(|error| format!("创建 PDF 渲染窗口失败：{error}"))?;
        guard.window = Some(window.clone());
        disable_page_scripts(&window)?;
        load.recv_timeout(Duration::from_secs(20))
            .map_err(|_| "PDF 文档加载超时".to_owned())?;
        let bytes = render(&window, deadline)?;
        let bytes = if let Some(metadata) = metadata {
            metadata.apply_to_pdf(&bytes)?
        } else {
            bytes
        };
        save(&path, &bytes, fingerprint.as_deref())?;
        Ok(Some(display_path(&normalize_existing_path(&path)?)))
    }

    pub(super) fn save(path: &Path, bytes: &[u8], fingerprint: Option<&str>) -> Result<(), String> {
        validate_pdf(bytes)?;
        atomic_save(path, bytes, fingerprint).map_err(|error| format!("导出 PDF 失败：{error}"))?;
        Ok(())
    }
}

#[cfg(windows)]
pub use windows_renderer::export;

#[cfg(not(windows))]
pub fn export(
    _app: &tauri::AppHandle,
    _bytes: Vec<u8>,
    _suggested_name: &str,
    _metadata: Option<&DocumentExportMetadata>,
) -> Result<Option<String>, String> {
    Err("当前平台请使用“打印 / PDF”导出".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn source_response_is_once_only_scoped_to_its_exact_window() {
        let state = PdfExports::default();
        state
            .documents
            .lock()
            .unwrap()
            .insert("pdf-export-1".into(), b"private document".to_vec());
        assert_eq!(state.serve("main", "GET", "/pdf-export-1").status(), 404);
        assert_eq!(
            state
                .serve("pdf-export-1", "POST", "/pdf-export-1")
                .status(),
            404
        );
        assert_eq!(
            state.serve("pdf-export-2", "GET", "/pdf-export-1").status(),
            404
        );
        let response = state.serve("pdf-export-1", "GET", "/pdf-export-1");
        assert_eq!(response.status(), 200);
        assert_eq!(response.body(), b"private document");
        assert_eq!(response.headers()["Cache-Control"], "no-store");
        assert!(response.headers()["Content-Security-Policy"]
            .to_str()
            .unwrap()
            .contains("script-src 'none'"));
        assert_eq!(
            state.serve("pdf-export-1", "GET", "/pdf-export-1").status(),
            404
        );
    }

    #[test]
    fn rejects_invalid_source_and_incomplete_runtime_output() {
        assert!(validate_html(b"").is_err());
        assert!(validate_html(&[0xff]).is_err());
        assert!(validate_html("<h1>中文</h1>".as_bytes()).is_ok());
        assert!(validate_pdf(b"not a PDF").is_err());
        assert!(validate_pdf(b"%PDF-1.7\ntruncated").is_err());
        assert!(validate_pdf(b"%PDF-1.7\n%%EOF\r\n").is_ok());
    }

    #[test]
    fn rejects_real_active_elements_before_creating_a_render_window() {
        for html in [
            "<script>run()</script>",
            "<IFRAME srcdoc='<p>private</p>'></IFRAME>",
            "<frameset><frame src='file:///private'></frameset>",
            "<frameset></frameset>",
            "<object data='x'></object>",
            "<embed src='x'>",
            "<meta HTTP-EQUIV='Refresh' content='0;url=https://example.com'>",
            "<meta http-equiv=' ReFrEsH ' content='0;url=https://example.com'>",
            "<svg><style><embed src='x'></svg>",
            "<body><noscript><iframe srcdoc='x'></iframe></noscript>",
        ] {
            assert!(
                validate_html(html.as_bytes())
                    .unwrap_err()
                    .contains("活动标签"),
                "{html}"
            );
        }
    }

    #[test]
    fn keeps_tag_literals_in_escaped_code_attributes_and_raw_text() {
        let html = r#"<!doctype html><html><head><title>Literal <iframe> title</title><style>p::before{content:'<iframe>'}</style></head><body><!-- <iframe> --><p title='<iframe srcdoc="text">'>中文</p><pre>&lt;script&gt;literal&lt;/script&gt;</pre><textarea><iframe>literal</textarea></body></html>"#;
        assert!(validate_html(html.as_bytes()).is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn preserves_destination_when_render_data_is_bad_or_target_changes() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("中文.pdf");
        std::fs::write(&path, b"original").unwrap();
        let fingerprint = crate::file_io::read_document(&path).unwrap().1;
        assert!(windows_renderer::save(&path, b"bad", Some(&fingerprint)).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        std::fs::write(&path, b"external change").unwrap();
        assert!(windows_renderer::save(&path, b"%PDF-1.7\n%%EOF", Some(&fingerprint)).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"external change");
    }
}
