//! 自作の保存ダイアログ用: フォルダ一覧とよく使う場所の取得。

use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub is_dir: bool,
    pub modified: Option<u64>, // 更新日時（UNIX 秒）
    pub size: Option<u64>,     // ファイルサイズ（バイト）。フォルダは None
}

#[derive(Serialize)]
pub struct Place {
    pub label: String,
    pub path: String,
}

/// 指定フォルダの内容（隠しファイルを除く。フォルダが先、名前順）
#[tauri::command]
pub fn list_dir(path: String) -> Result<Vec<DirEntry>, String> {
    let rd = fs::read_dir(&path).map_err(|e| format!("フォルダを開けません: {e}"))?;
    let mut entries: Vec<DirEntry> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                return None;
            }
            let is_dir = e.path().is_dir(); // シンボリックリンク先も判定
            let meta = e.metadata().ok();
            let modified = meta
                .as_ref()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs());
            let size = if is_dir { None } else { meta.as_ref().map(|m| m.len()) };
            Some(DirEntry { name, is_dir, modified, size })
        })
        .collect();
    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(entries)
}

/// ホーム・デスクトップ・書類・ダウンロード（存在するものだけ）
#[tauri::command]
pub fn get_places() -> Vec<Place> {
    let Some(home) = std::env::var_os("HOME") else { return Vec::new() };
    let home = Path::new(&home).to_path_buf();
    [("ホーム", ""), ("デスクトップ", "Desktop"), ("書類", "Documents"), ("ダウンロード", "Downloads")]
        .iter()
        .map(|(label, sub)| Place {
            label: label.to_string(),
            path: if sub.is_empty() { home.clone() } else { home.join(sub) }.to_string_lossy().into_owned(),
        })
        .filter(|p| Path::new(&p.path).is_dir())
        .collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn lists_home_and_places() {
        let places = super::get_places();
        assert!(!places.is_empty());
        let home = &places[0].path;
        let list = super::list_dir(home.clone()).unwrap();
        println!("{} entries in {home}; first: {:?}", list.len(), list.iter().take(3).map(|e| (&e.name, e.is_dir)).collect::<Vec<_>>());
        assert!(list.iter().all(|e| !e.name.starts_with('.')));
        // フォルダが先に並ぶ
        let first_file = list.iter().position(|e| !e.is_dir).unwrap_or(list.len());
        assert!(list[first_file..].iter().all(|e| !e.is_dir));
        assert!(super::list_dir("/no/such/dir".into()).is_err());
    }
}
