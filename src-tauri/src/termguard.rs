//! macOS: Dock の「終了」などの終了要求を、未保存の確認が済むまで止める。
//!
//! 使っているウィンドウ管理ライブラリ(tao)のアプリデリゲートは `applicationWillTerminate:`（終了が確定した後の通知）しか
//! 持たないため、`RunEvent::ExitRequested` では Dock からの終了を止められない。
//! そこでデリゲートのクラスに `applicationShouldTerminate:` を実行時に追加し、いったんキャンセルしてフロントに確認させる。

use objc2::ffi;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{msg_send, sel};
use std::sync::atomic::Ordering;
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter};

static HANDLE: OnceLock<AppHandle> = OnceLock::new();

const NS_TERMINATE_CANCEL: usize = 0;
const NS_TERMINATE_NOW: usize = 1;

extern "C" fn should_terminate(_this: *mut AnyObject, _cmd: Sel, _sender: *mut AnyObject) -> usize {
    if crate::ALLOW_EXIT.load(Ordering::SeqCst) {
        return NS_TERMINATE_NOW;
    }
    eprintln!("[ane] 終了要求を受け取りました。未保存の確認をフロントに依頼します");
    if let Some(app) = HANDLE.get() {
        let _ = app.emit("quit-requested", ());
    }
    NS_TERMINATE_CANCEL // 確認が済むまで終了しない。許可は exit_app が出す
}

/// メインスレッドから1回だけ呼ぶ（Tauri の setup 内）
pub fn install(app: &AppHandle) {
    let _ = HANDLE.set(app.clone());
    unsafe {
        let Some(ns_app_class) = AnyClass::get(c"NSApplication") else { return };
        let ns_app: *mut AnyObject = msg_send![ns_app_class, sharedApplication];
        let delegate: *mut AnyObject = msg_send![ns_app, delegate];
        if delegate.is_null() {
            eprintln!("[ane] アプリデリゲートが見つかりません。終了確認(Dock)は無効です");
            return;
        }
        let cls: *const AnyClass = msg_send![delegate, class];
        let imp: Imp = std::mem::transmute::<extern "C" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize, Imp>(should_terminate);
        // 戻り値は NSApplicationTerminateReply(NSUInteger) → "Q"
        let added = ffi::class_addMethod(cls as *mut AnyClass, sel!(applicationShouldTerminate:), imp, c"Q@:@".as_ptr());
        eprintln!("[ane] applicationShouldTerminate: を{}", if added.as_bool() { "追加しました" } else { "追加できませんでした（既に存在）" });
    }
}
