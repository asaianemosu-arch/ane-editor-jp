//! 保存前バックアップ。
//! - "sibling": 同じフォルダに `<ファイル名>.bak`（1世代）
//! - "folder" : アプリのデータフォルダ内 backups/ に日時付きで最大 MAX_GENERATIONS 世代
//! - "off"    : バックアップしない

use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const MAX_GENERATIONS: usize = 10;

/// バックアップフォルダ。custom が空でなければそれを使い、無ければアプリのデータフォルダ内 backups/
fn backup_dir(app: &AppHandle, custom: Option<&str>) -> Result<PathBuf, String> {
    let dir = match custom.map(str::trim).filter(|c| !c.is_empty()) {
        Some(c) => PathBuf::from(c),
        None => app
            .path()
            .app_data_dir()
            .map_err(|e| format!("バックアップ先を取得できません: {e}"))?
            .join("backups"),
    };
    fs::create_dir_all(&dir).map_err(|e| format!("バックアップ先「{}」を使えません: {e}", dir.display()))?;
    Ok(dir)
}

pub fn make_backup(app: &AppHandle, path: &Path, mode: &str, custom_dir: Option<&str>) -> Result<(), String> {
    if mode == "off" || !path.is_file() {
        return Ok(());
    }
    let fname = path
        .file_name()
        .ok_or("ファイル名が不正です")?
        .to_string_lossy()
        .into_owned();
    match mode {
        "sibling" => {
            fs::copy(path, path.with_file_name(format!("{fname}.bak")))
                .map_err(|e| format!("バックアップに失敗しました: {e}"))?;
        }
        "folder" => backup_to_folder(&backup_dir(app, custom_dir)?, path, &fname)?,
        other => return Err(format!("不明なバックアップ方式です: {other}")),
    }
    Ok(())
}

/// dir に日時付きでコピーし、同じファイルの古い世代を MAX_GENERATIONS まで削除する
fn backup_to_folder(dir: &Path, path: &Path, fname: &str) -> Result<(), String> {
    let mut h = DefaultHasher::new();
    path.hash(&mut h);
    let prefix = format!("{fname}.{:08x}.", h.finish() as u32);
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S%9f"); // ナノ秒まで入れて、連続保存でも同名にならない（名前順 = 時系列順）
    fs::copy(path, dir.join(format!("{prefix}{stamp}.bak"))).map_err(|e| format!("バックアップに失敗しました: {e}"))?;

    // 古い世代を削除（日時が名前に入っているので名前順 = 時系列順）
    let mut gens: Vec<PathBuf> = fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.file_name().map_or(false, |n| n.to_string_lossy().starts_with(&prefix)))
        .collect();
    gens.sort();
    while gens.len() > MAX_GENERATIONS {
        let _ = fs::remove_file(gens.remove(0));
    }
    Ok(())
}

#[tauri::command]
pub fn get_backup_dir(app: AppHandle, backup_dir: Option<String>) -> Result<String, String> {
    Ok(self::backup_dir(&app, backup_dir.as_deref())?.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folder_backup_keeps_only_recent_generations_in_custom_dir() {
        let base = std::env::temp_dir().join(format!("ane-backup-test-{}", std::process::id()));
        let dest = base.join("バックアップ先"); // 日本語名の任意フォルダ
        fs::create_dir_all(&dest).unwrap();
        let src = base.join("原稿.txt");
        for i in 0..(MAX_GENERATIONS + 4) {
            fs::write(&src, format!("v{i}")).unwrap();
            backup_to_folder(&dest, &src, "原稿.txt").unwrap();
        }
        let mut names: Vec<_> = fs::read_dir(&dest).unwrap().map(|e| e.unwrap().path()).collect();
        names.sort();
        assert_eq!(names.len(), MAX_GENERATIONS, "世代数が上限に保たれる");
        // 残っているのは新しい方の世代（最後に保存した内容を含む）
        assert_eq!(fs::read_to_string(names.last().unwrap()).unwrap(), format!("v{}", MAX_GENERATIONS + 3));
        assert_eq!(fs::read_to_string(&names[0]).unwrap(), "v4");
        fs::remove_dir_all(&base).ok();
    }
}
