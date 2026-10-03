//! クラッシュ復旧: 未保存の編集内容を退避しておき、次の起動時に復元できるようにする。
//! 退避は1つの JSON ファイル（app_data/recovery/session.json）。書き込み中に落ちても壊れないよう、
//! 一時ファイルに書いてから置き換える。

use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

fn recovery_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("退避先を取得できません: {e}"))?
        .join("recovery");
    fs::create_dir_all(&dir).map_err(|e| format!("退避先を作成できません: {e}"))?;
    Ok(dir.join("session.json"))
}

/// 一時ファイルに書いてから置き換える（途中で落ちても、古い退避か新しい退避のどちらかが完全な形で残る）
fn write_atomic(path: &Path, content: &str) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, content).map_err(|e| format!("退避の書き込みに失敗しました: {e}"))?;
    fs::rename(&tmp, path).map_err(|e| format!("退避の確定に失敗しました: {e}"))
}

fn read_if_exists(path: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(s) if !s.trim().is_empty() => Ok(Some(s)),
        Ok(_) => Ok(None),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("退避の読み込みに失敗しました: {e}")),
    }
}

fn remove_if_exists(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("退避の削除に失敗しました: {e}")),
    }
}

#[tauri::command]
pub fn save_recovery(app: AppHandle, json: String) -> Result<(), String> {
    write_atomic(&recovery_file(&app)?, &json)
}

#[tauri::command]
pub fn load_recovery(app: AppHandle) -> Result<Option<String>, String> {
    read_if_exists(&recovery_file(&app)?)
}

#[tauri::command]
pub fn clear_recovery(app: AppHandle) -> Result<(), String> {
    remove_if_exists(&recovery_file(&app)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_read_clear_roundtrip_is_atomic_and_keeps_japanese() {
        let dir = std::env::temp_dir().join(format!("ane-recovery-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("session.json");

        assert_eq!(read_if_exists(&f).unwrap(), None, "無ければ None");
        write_atomic(&f, r#"{"tabs":[{"text":"吾輩は猫である。"}]}"#).unwrap();
        assert!(read_if_exists(&f).unwrap().unwrap().contains("吾輩は猫である。"));
        // 上書き: 新しい内容に完全に置き換わり、一時ファイルは残らない
        write_atomic(&f, r#"{"tabs":[]}"#).unwrap();
        assert_eq!(read_if_exists(&f).unwrap().unwrap(), r#"{"tabs":[]}"#);
        assert!(!dir.join("session.json.tmp").exists());
        remove_if_exists(&f).unwrap();
        assert_eq!(read_if_exists(&f).unwrap(), None);
        remove_if_exists(&f).unwrap(); // 無くてもエラーにならない
        fs::remove_dir_all(&dir).ok();
    }
}
