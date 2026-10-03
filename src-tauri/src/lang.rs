//! macOS: アプリの UI 言語を日本語に固定する。
//! 「開く」「保存」などの OS 標準パネルは、アプリの言語設定（AppleLanguages）に従う。
//! 開発中の実行ファイルは「アプリの包み(.app)」ではなく日本語リソースも無いため、既定のままだと英語で出る。

use objc2::msg_send;
use objc2::runtime::{AnyClass, AnyObject};

unsafe fn nsstring(s: &std::ffi::CStr) -> *mut AnyObject {
    let cls = AnyClass::get(c"NSString").expect("NSString");
    msg_send![cls, stringWithUTF8String: s.as_ptr()]
}

/// アプリが解決している UI 言語の一覧（例: "ja" / "en"）
unsafe fn preferred_localizations() -> String {
    let bundle: *mut AnyObject = msg_send![AnyClass::get(c"NSBundle").unwrap(), mainBundle];
    let arr: *mut AnyObject = msg_send![bundle, preferredLocalizations];
    let count: usize = msg_send![arr, count];
    let mut out = Vec::new();
    for i in 0..count {
        let s: *mut AnyObject = msg_send![arr, objectAtIndex: i];
        let c: *const std::ffi::c_char = msg_send![s, UTF8String];
        out.push(std::ffi::CStr::from_ptr(c).to_string_lossy().into_owned());
    }
    out.join(",")
}

/// AppleLanguages を ["ja"] にする（アプリごとの言語設定と同じ仕組み）。NSApplication の初期化より前に呼ぶ
pub fn force_japanese() {
    unsafe {
        let before = preferred_localizations();
        let defaults: *mut AnyObject = msg_send![AnyClass::get(c"NSUserDefaults").unwrap(), standardUserDefaults];
        let ja = nsstring(c"ja");
        let arr: *mut AnyObject = msg_send![AnyClass::get(c"NSArray").unwrap(), arrayWithObject: ja];
        let _: () = msg_send![defaults, setObject: arr, forKey: nsstring(c"AppleLanguages")];
        eprintln!("[ane] UI 言語: {before} → {}", preferred_localizations());
    }
}
