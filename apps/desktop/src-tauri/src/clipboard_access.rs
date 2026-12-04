use tauri::{App, Manager, Url};
use webview2_com::{
    take_pwstr, Microsoft::Web::WebView2::Win32::*, PermissionRequestedEventHandler,
};
use windows::core::{Interface, BOOL, PWSTR};

pub(super) fn install(app: &App) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let use_https = app
        .config()
        .app
        .windows
        .iter()
        .any(|config| config.label == "main" && config.use_https_scheme);
    let bundled_url = if use_https {
        "https://tauri.localhost"
    } else {
        "http://tauri.localhost"
    };
    let origin = app
        .config()
        .build
        .dev_url
        .clone()
        .filter(|_| tauri::is_dev())
        .unwrap_or_else(|| Url::parse(bundled_url).expect("valid bundled app URL"))
        .origin();

    window.with_webview(move |view| {
        let result = unsafe {
            view.controller().CoreWebView2().and_then(|webview| {
                let handler = PermissionRequestedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else { return Ok(()) };
                    let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                    args.PermissionKind(&mut kind)?;
                    if kind != COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ {
                        return Ok(());
                    }
                    let Ok(profile) = args.cast::<ICoreWebView2PermissionRequestedEventArgs3>()
                    else {
                        return Ok(());
                    };
                    let mut user_initiated = BOOL::default();
                    let mut uri = PWSTR::null();
                    args.IsUserInitiated(&mut user_initiated)?;
                    args.Uri(&mut uri)?;
                    let local =
                        Url::parse(&take_pwstr(uri)).is_ok_and(|url| url.origin() == origin);
                    // Authorize the gesture without saving an origin-wide grant in the profile.
                    profile.SetSavesInProfile(false)?;
                    args.SetState(if user_initiated.as_bool() && local {
                        COREWEBVIEW2_PERMISSION_STATE_ALLOW
                    } else {
                        COREWEBVIEW2_PERMISSION_STATE_DENY
                    })
                }));
                webview.add_PermissionRequested(&handler, &mut 0)
            })
        };
        if let Err(error) = result {
            eprintln!("Could not register the editor clipboard permission handler: {error}");
        }
    })
}
