//! ディレクトリ内テキストファイルの高速 Grep（並列走査）。

use crate::encoding::detect_and_decode;
use ignore::{WalkBuilder, WalkState};
use regex::RegexBuilder;
use serde::Serialize;
use std::fs;
use std::io::Read;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

const MAX_HITS: usize = 5000;

/// 実行中の Grep を止めるための印（「キャンセル」で立てる）
static CANCEL: AtomicBool = AtomicBool::new(false);

/// 中身を読んでも意味のない拡張子（画像・動画・書類・アーカイブ・実行物など）
const SKIP_EXT: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "heic", "heif", "tif", "tiff", "bmp", "webp", "psd", "ai", "raw", "cr2", "nef", "arw", "dng",
    "mp3", "m4a", "wav", "aif", "aiff", "flac", "mp4", "mov", "m4v", "avi", "mkv", "wmv", "webm",
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "pages", "numbers", "key", "epub",
    "zip", "gz", "tgz", "bz2", "xz", "7z", "rar", "dmg", "iso", "pkg", "jar",
    "app", "exe", "dll", "so", "dylib", "o", "a", "class", "pyc", "wasm", "sqlite", "db", "ttf", "otf", "woff", "woff2",
    "dmgpart", "sparseimage", "sparsebundle", "vmdk", "vdi", "qcow2",
];

/// 中に入る意味のないフォルダ（開発物・アプリ/ライブラリ形式のパッケージ）
fn skip_dir(name: &str) -> bool {
    matches!(name, "node_modules" | "target" | ".git" | "Library")
        || [".app", ".photoslibrary", ".imovielibrary", ".fcpbundle", ".xcodeproj", ".framework", ".bundle", ".sparsebundle", ".vmwarevm", ".pvm", ".logicx"]
            .iter()
            .any(|e| name.ends_with(e))
}

/// 「*.txt, *.md」のような指定（カンマ・空白区切り）を、ファイル名にあてる正規表現にする
fn glob_set(spec: &str) -> Result<Vec<regex::Regex>, String> {
    spec.split(|c: char| c == ',' || c == '、' || c.is_whitespace())
        .filter(|g| !g.is_empty())
        .map(|g| {
            let mut re = String::from("(?i)^");
            for c in g.chars() {
                match c {
                    '*' => re.push_str(".*"),
                    '?' => re.push('.'),
                    c => re.push_str(&regex::escape(&c.to_string())),
                }
            }
            re.push('$');
            regex::Regex::new(&re).map_err(|e| format!("拡張子の指定が不正です: {e}"))
        })
        .collect()
}

#[tauri::command]
pub fn cancel_grep() {
    CANCEL.store(true, Ordering::SeqCst);
}
const MAX_FILE_SIZE: u64 = 20 * 1024 * 1024;

#[derive(Serialize, Clone)]
pub struct GrepHit {
    pub path: String,
    pub line: usize,
    pub text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GrepResult {
    pub hits: Vec<GrepHit>,
    pub truncated: bool,
    pub files_scanned: usize,
}

/// 先頭 8KB に NUL を含むファイルはバイナリとみなす
fn is_binary(path: &std::path::Path) -> bool {
    let mut buf = [0u8; 8192];
    match fs::File::open(path).and_then(|mut f| f.read(&mut buf)) {
        Ok(n) => buf[..n].contains(&0),
        Err(_) => true,
    }
}

fn search(
    dir: String,
    pattern: String,
    is_regex: bool,
    case_sensitive: bool,
    include: String,
    exclude: String,
) -> Result<GrepResult, String> {
    let only_binary = !include.trim().is_empty()
        && include
            .split(|c: char| c == ',' || c == '、' || c.is_whitespace())
            .filter(|g| !g.is_empty())
            .all(|g| {
                g.rsplit('.').next().map_or(false, |e| g.contains('.') && SKIP_EXT.contains(&e.to_ascii_lowercase().as_str()))
            });
    if only_binary {
        return Err("PDF・画像・動画・Office書類などは中身が文字ではないため、Grepの対象外です".into());
    }
    let include = Arc::new(glob_set(&include)?);
    let exclude = Arc::new(glob_set(&exclude)?);
    let pat = if is_regex { pattern } else { regex::escape(&pattern) };
    let re = RegexBuilder::new(&pat)
        .case_insensitive(!case_sensitive)
        .build()
        .map_err(|e| format!("正規表現が不正です: {e}"))?;

    let hits: Arc<Mutex<Vec<GrepHit>>> = Arc::new(Mutex::new(Vec::new()));
    let count = Arc::new(AtomicUsize::new(0));
    let scanned = Arc::new(AtomicUsize::new(0));
    let truncated = Arc::new(AtomicBool::new(false));

    CANCEL.store(false, Ordering::SeqCst);
    WalkBuilder::new(&dir)
        .filter_entry(|e| {
            !(e.file_type().map_or(false, |t| t.is_dir()) && skip_dir(&e.file_name().to_string_lossy()))
        })
        .build_parallel()
        .run(|| {
        let re = re.clone();
        let hits = Arc::clone(&hits);
        let count = Arc::clone(&count);
        let scanned = Arc::clone(&scanned);
        let truncated = Arc::clone(&truncated);
        let include = Arc::clone(&include);
        let exclude = Arc::clone(&exclude);
        Box::new(move |entry| {
            if CANCEL.load(Ordering::Relaxed) {
                return WalkState::Quit;
            }
            if count.load(Ordering::Relaxed) >= MAX_HITS {
                truncated.store(true, Ordering::Relaxed);
                return WalkState::Quit;
            }
            let Ok(entry) = entry else { return WalkState::Continue };
            if !entry.file_type().map_or(false, |t| t.is_file()) {
                return WalkState::Continue;
            }
            let path = entry.path();
            let fname = entry.file_name().to_string_lossy();
            if exclude.iter().any(|g| g.is_match(&fname)) {
                return WalkState::Continue;
            }
            // 画像・動画・PDFなど、中身が文字ではない種類は、指定があっても読まない
            if path
                .extension()
                .and_then(|e| e.to_str())
                .map_or(false, |e| SKIP_EXT.contains(&e.to_ascii_lowercase().as_str()))
            {
                return WalkState::Continue;
            }
            if include.is_empty() {
                // 全部対象
            } else if !include.iter().any(|g| g.is_match(&fname)) {
                return WalkState::Continue;
            }
            if entry.metadata().map_or(true, |m| m.len() > MAX_FILE_SIZE) || is_binary(path) {
                return WalkState::Continue;
            }
            let Ok(bytes) = fs::read(path) else { return WalkState::Continue };
            scanned.fetch_add(1, Ordering::Relaxed);
            let (text, _) = detect_and_decode(&bytes);

            let mut local = Vec::new();
            for (i, line) in text.lines().enumerate() {
                if re.is_match(line) {
                    local.push(GrepHit {
                        path: path.to_string_lossy().into_owned(),
                        line: i + 1,
                        text: line.chars().take(500).collect(),
                    });
                }
            }
            if !local.is_empty() {
                count.fetch_add(local.len(), Ordering::Relaxed);
                hits.lock().unwrap().extend(local);
            }
            WalkState::Continue
        })
    });

    if CANCEL.load(Ordering::SeqCst) {
        return Err("検索をキャンセルしました".into());
    }
    let mut hits = std::mem::take(&mut *hits.lock().unwrap());
    hits.sort_by(|a, b| a.path.cmp(&b.path).then(a.line.cmp(&b.line)));
    if hits.len() > MAX_HITS {
        hits.truncate(MAX_HITS);
        truncated.store(true, Ordering::Relaxed);
    }
    Ok(GrepResult {
        hits,
        truncated: truncated.load(Ordering::Relaxed),
        files_scanned: scanned.load(Ordering::Relaxed),
    })
}

#[tauri::command]
pub async fn grep_files(
    dir: String,
    pattern: String,
    is_regex: bool,
    case_sensitive: bool,
    include: String,
    exclude: String,
) -> Result<GrepResult, String> {
    if pattern.is_empty() {
        return Err("検索語句を入力してください".into());
    }
    if !std::path::Path::new(&dir).is_dir() {
        return Err(format!("フォルダが見つかりません: {dir}"));
    }
    tauri::async_runtime::spawn_blocking(move || search(dir, pattern, is_regex, case_sensitive, include, exclude))
        .await
        .map_err(|e| e.to_string())?
}
