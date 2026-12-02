//! Finder から開くファイルの受け渡し: ファイルのダブルクリック（関連付け）・Dock アイコンへのドロップ。
//!
//! macOS からは `RunEvent::Opened` で届く。起動直後はフロントの準備ができていないことがあるため、
//! パスはいったんここに溜め、"open-files" で知らせる。フロントは準備ができ次第 take_pending_files で受け取る。

use std::path::Path;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Url};

static PENDING: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// 通常のファイルだけを残す（フォルダ・存在しないパスは除く）
fn only_files(paths: impl IntoIterator<Item = String>) -> Vec<String> {
    paths.into_iter().filter(|p| Path::new(p).is_file()).collect()
}

/// macOS から届いた file:// URL を溜めて、フロントに知らせる
pub fn queue_urls(app: &AppHandle, urls: &[Url]) {
    let paths = only_files(
        urls.iter()
            .filter_map(|u| u.to_file_path().ok())
            .map(|p| p.to_string_lossy().into_owned()),
    );
    if paths.is_empty() {
        return;
    }
    if let Ok(mut q) = PENDING.lock() {
        q.extend(paths);
    }
    let _ = app.emit("open-files", ());
}

/// 溜まっているパスを取り出す（取り出した分は消える）
#[tauri::command]
pub fn take_pending_files() -> Vec<String> {
    PENDING.lock().map(|mut q| std::mem::take(&mut *q)).unwrap_or_default()
}

/// ウィンドウへドロップされたパスから、通常のファイルだけを返す
#[tauri::command]
pub fn filter_files(paths: Vec<String>) -> Vec<String> {
    only_files(paths)
}

#[cfg(test)]
mod tests {
    #[test]
    fn keeps_only_regular_files() {
        let abs = std::env::current_dir().unwrap().join("src/openfiles.rs").to_string_lossy().into_owned();
        let r = super::filter_files(vec![abs.clone(), "/tmp".into(), "/no/such/file.txt".into()]);
        assert_eq!(r, vec![abs]);
    }
}
