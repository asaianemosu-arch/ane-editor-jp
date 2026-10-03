//! 印刷: WKWebView の印刷操作を、指定した用紙サイズ・向き・余白ゼロで開く。
//! 余白・ヘッダ・フッタは画面側の組み版（HTML）で付けるので、OS 側の余白は 0 にする。

#[cfg(target_os = "macos")]
mod mac {
    use objc2::runtime::{AnyClass, AnyObject, Bool, Sel};
    use objc2::{msg_send, Encode, Encoding};

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct NSSize {
        width: f64,
        height: f64,
    }
    unsafe impl Encode for NSSize {
        const ENCODING: Encoding = Encoding::Struct("CGSize", &[Encoding::Double, Encoding::Double]);
    }

    const MM_TO_PT: f64 = 72.0 / 25.4;

    /// wk: WKWebView。width_mm/height_mm は縦向きでの用紙サイズ（向きは landscape で指定）
    pub unsafe fn run(wk: *mut AnyObject, width_mm: f64, height_mm: f64, landscape: bool) {
        if wk.is_null() {
            return;
        }
        let Some(cls) = AnyClass::get(c"NSPrintInfo") else { return };
        let shared: *mut AnyObject = msg_send![cls, sharedPrintInfo];
        let info: *mut AnyObject = msg_send![shared, copy];

        let size = NSSize { width: width_mm * MM_TO_PT, height: height_mm * MM_TO_PT };
        let _: () = msg_send![info, setPaperSize: size];
        let _: () = msg_send![info, setOrientation: if landscape { 1isize } else { 0isize }];
        let _: () = msg_send![info, setTopMargin: 0.0f64];
        let _: () = msg_send![info, setBottomMargin: 0.0f64];
        let _: () = msg_send![info, setLeftMargin: 0.0f64];
        let _: () = msg_send![info, setRightMargin: 0.0f64];
        let _: () = msg_send![info, setHorizontallyCentered: Bool::NO];
        let _: () = msg_send![info, setVerticallyCentered: Bool::NO];

        let op: *mut AnyObject = msg_send![wk, printOperationWithPrintInfo: info];
        if op.is_null() {
            return;
        }
        let _: () = msg_send![op, setCanSpawnSeparateThread: Bool::YES];
        let win: *mut AnyObject = msg_send![wk, window];
        let none: Option<Sel> = None;
        let _: () = msg_send![
            op,
            runOperationModalForWindow: win,
            delegate: std::ptr::null_mut::<AnyObject>(),
            didRunSelector: none,
            contextInfo: std::ptr::null_mut::<std::ffi::c_void>()
        ];
    }
}

/// 印刷ダイアログ（OS 標準。「PDF として保存」もここから）を開く
#[tauri::command]
pub fn print_page(window: tauri::WebviewWindow, width_mm: f64, height_mm: f64, landscape: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        window
            .with_webview(move |wv| unsafe { mac::run(wv.inner() as *mut objc2::runtime::AnyObject, width_mm, height_mm, landscape) })
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (width_mm, height_mm, landscape);
        window.print().map_err(|e| e.to_string())
    }
}
