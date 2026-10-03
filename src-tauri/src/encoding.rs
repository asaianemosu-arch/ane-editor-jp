//! 文字コードの自動判定・変換、およびファイルの読み書きコマンド。
//!
//! 扱う文字コード名: "UTF-8" / "UTF-8-BOM"（BOM 付き） / "Shift_JIS" / "EUC-JP"

use encoding_rs::{Encoding, EUC_JP, SHIFT_JIS, UTF_8};
use serde::Serialize;
use std::fs;
use tauri::AppHandle;

use crate::backup;

const BOM: [u8; 3] = [0xEF, 0xBB, 0xBF];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    pub text: String,
    pub encoding: String,
    pub eol: String,
    /// 変換できないバイトがあり、置換文字(�)に置き換えた（文字コードが違う可能性が高い）
    pub had_errors: bool,
}

/// 文字コード名 → encoding_rs の Encoding（BOM の有無は別扱い）
pub fn encoding_by_name(name: &str) -> Result<&'static Encoding, String> {
    match name {
        "UTF-8" | "UTF-8-BOM" => Ok(UTF_8),
        "Shift_JIS" => Ok(SHIFT_JIS),
        "EUC-JP" => Ok(EUC_JP),
        other => Err(format!("未対応の文字コードです: {other}")),
    }
}

/// 日本語らしさのスコア（高いほど自然）
fn score(text: &str) -> i64 {
    text.chars()
        .map(|c| match c {
            '\u{3040}'..='\u{309F}' | '\u{30A0}'..='\u{30FF}' => 3, // ひらがな・カタカナ
            '\u{4E00}'..='\u{9FFF}' => 2,                           // 漢字
            '\u{FF61}'..='\u{FF9F}' => -2,                          // 半角カナ（誤判定で出やすい）
            '\u{FFFD}' => -20,
            '\u{0000}'..='\u{007F}' => 1,
            _ => -1,
        })
        .sum()
}

/// 文字コードを指定してデコードする。戻り値: (文字列, 文字コード名, 変換できないバイトがあったか)
/// BOM 付き UTF-8 は、UTF-8 を指定しても "UTF-8-BOM" として返す。
pub fn decode_with(bytes: &[u8], name: &str) -> Result<(String, &'static str, bool), String> {
    let enc = encoding_by_name(name)?;
    if enc == UTF_8 {
        let has_bom = bytes.starts_with(&BOM);
        let body = if has_bom { &bytes[3..] } else { bytes };
        let (text, had_errors) = UTF_8.decode_without_bom_handling(body);
        return Ok((text.into_owned(), if has_bom { "UTF-8-BOM" } else { "UTF-8" }, had_errors));
    }
    // BOM による自動切り替えは使わず、必ず指定された文字コードで読む
    let (text, had_errors) = enc.decode_without_bom_handling(bytes);
    Ok((text.into_owned(), if enc == SHIFT_JIS { "Shift_JIS" } else { "EUC-JP" }, had_errors))
}

/// バイト列から文字コードを判定してデコードする。戻り値: (文字列, 文字コード名, 変換できないバイトがあったか)
pub fn decode_auto(bytes: &[u8]) -> (String, &'static str, bool) {
    // 厳密な UTF-8 として妥当ならそれを採用（BOM の有無を区別。ASCII のみも UTF-8 扱い）
    let has_bom = bytes.starts_with(&BOM);
    let body = if has_bom { &bytes[3..] } else { bytes };
    if let Ok(s) = std::str::from_utf8(body) {
        return (s.to_owned(), if has_bom { "UTF-8-BOM" } else { "UTF-8" }, false);
    }

    let (sj, sj_err) = SHIFT_JIS.decode_without_bom_handling(bytes);
    let (eu, eu_err) = EUC_JP.decode_without_bom_handling(bytes);
    let pick_eu = match (sj_err, eu_err) {
        (false, true) => false,
        (true, false) => true,
        // どちらも妥当/どちらも不正: 日本語として自然な方
        _ => score(&eu) > score(&sj),
    };
    if pick_eu {
        (eu.into_owned(), "EUC-JP", eu_err)
    } else {
        (sj.into_owned(), "Shift_JIS", sj_err)
    }
}

/// 自動判定のみ（Grep 用）。戻り値: (文字列, 文字コード名)
pub fn detect_and_decode(bytes: &[u8]) -> (String, &'static str) {
    let (text, name, _) = decode_auto(bytes);
    (text, name)
}

/// 改行コード判定（CRLF が含まれれば CRLF）
fn detect_eol(text: &str) -> &'static str {
    if text.contains("\r\n") {
        "CRLF"
    } else {
        "LF"
    }
}

pub fn normalize_eol(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n")
}

/// 文字コード・改行コードを指定してバイト列にする。表せない文字があれば Err
pub fn encode_text(text: &str, encoding: &str, eol: &str) -> Result<Vec<u8>, String> {
    let enc = encoding_by_name(encoding)?;
    let normalized = normalize_eol(text);
    let out = if eol == "CRLF" { normalized.replace('\n', "\r\n") } else { normalized };

    let (bytes, _, had_unmappable) = enc.encode(&out);
    if had_unmappable {
        return Err(format!(
            "{encoding} で表現できない文字が含まれています。文字コードを UTF-8 に変更して保存してください。"
        ));
    }
    let mut v = Vec::with_capacity(bytes.len() + 3);
    if encoding == "UTF-8-BOM" {
        v.extend_from_slice(&BOM);
    }
    v.extend_from_slice(&bytes);
    Ok(v)
}

/// encoding を指定すればその文字コードで読む（開き直し）。省略すれば自動判定
#[tauri::command]
pub fn read_file(path: String, encoding: Option<String>) -> Result<FileContent, String> {
    let bytes = fs::read(&path).map_err(|e| format!("読み込みに失敗しました: {e}"))?;
    let (text, name, had_errors) = match encoding.as_deref().filter(|e| !e.is_empty()) {
        Some(forced) => decode_with(&bytes, forced)?,
        None => decode_auto(&bytes),
    };
    let eol = detect_eol(&text);
    Ok(FileContent {
        text: normalize_eol(&text),
        encoding: name.to_string(),
        eol: eol.to_string(),
        had_errors,
    })
}

#[tauri::command]
pub fn write_file(
    app: AppHandle,
    path: String,
    text: String,
    encoding: String,
    eol: String,
    backup_mode: String,
    backup_dir: Option<String>,
) -> Result<(), String> {
    let bytes = encode_text(&text, &encoding, &eol)?;
    // 上書き前に既存ファイルをバックアップ（変換エラーのときはここまで来ないので、元のファイルには触れない）
    backup::make_backup(&app, std::path::Path::new(&path), &backup_mode, backup_dir.as_deref())?;
    fs::write(&path, &bytes).map_err(|e| format!("保存に失敗しました: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "こんにちは、世界。これはテストです。\nカタカナもあります。";

    fn bytes_in(enc: &'static Encoding, s: &str) -> Vec<u8> {
        enc.encode(s).0.into_owned()
    }

    #[test]
    fn detects_each_encoding() {
        for (name, enc) in [("UTF-8", UTF_8), ("Shift_JIS", SHIFT_JIS), ("EUC-JP", EUC_JP)] {
            let (text, detected, errs) = decode_auto(&bytes_in(enc, SAMPLE));
            assert_eq!(detected, name);
            assert_eq!(text, SAMPLE);
            assert!(!errs);
        }
    }

    #[test]
    fn converts_between_encodings_on_save() {
        // Shift_JIS のファイル → 読み込み → UTF-8 で保存 → 読み直すと同じ文字列
        let sjis = bytes_in(SHIFT_JIS, SAMPLE);
        let (text, name, _) = decode_auto(&sjis);
        assert_eq!(name, "Shift_JIS");
        let utf8 = encode_text(&text, "UTF-8", "LF").unwrap();
        assert_eq!(std::str::from_utf8(&utf8).unwrap(), SAMPLE);
        assert!(!utf8.starts_with(&BOM));

        // UTF-8 → EUC-JP → Shift_JIS と順に変換しても内容が保たれる
        let euc = encode_text(SAMPLE, "EUC-JP", "LF").unwrap();
        assert_eq!(euc, bytes_in(EUC_JP, SAMPLE));
        let (t2, n2, _) = decode_auto(&euc);
        assert_eq!((n2, t2.as_str()), ("EUC-JP", SAMPLE));
        let sj2 = encode_text(&t2, "Shift_JIS", "LF").unwrap();
        assert_eq!(sj2, sjis);
    }

    #[test]
    fn eol_is_converted_on_save() {
        let crlf = encode_text("a\nb\n", "UTF-8", "CRLF").unwrap();
        assert_eq!(crlf, b"a\r\nb\r\n");
        assert_eq!(encode_text("a\r\nb\rc\n", "UTF-8", "LF").unwrap(), b"a\nb\nc\n"); // 混在も正規化
    }

    #[test]
    fn bom_is_kept_added_and_removed() {
        let with_bom = encode_text(SAMPLE, "UTF-8-BOM", "LF").unwrap();
        assert!(with_bom.starts_with(&BOM));
        let (text, name, _) = decode_auto(&with_bom);
        assert_eq!((name, text.as_str()), ("UTF-8-BOM", SAMPLE)); // BOM は本文に混ざらない
        let (_, name2, _) = decode_with(&with_bom, "UTF-8").unwrap();
        assert_eq!(name2, "UTF-8-BOM");
        // BOM なしに変換して保存すると BOM が消える
        assert!(!encode_text(&text, "UTF-8", "LF").unwrap().starts_with(&BOM));
    }

    #[test]
    fn unmappable_characters_are_rejected_not_corrupted() {
        let err = encode_text("絵文字😀あり", "Shift_JIS", "LF").unwrap_err();
        assert!(err.contains("表現できない"));
        assert!(encode_text("絵文字😀あり", "UTF-8", "LF").is_ok());
    }

    #[test]
    fn forced_reopen_overrides_detection() {
        // EUC-JP のファイルを Shift_JIS として開き直すと、指定どおりに読む（文字化けする）
        let euc = bytes_in(EUC_JP, SAMPLE);
        let (wrong, name, _) = decode_with(&euc, "Shift_JIS").unwrap();
        assert_eq!(name, "Shift_JIS");
        assert_ne!(wrong, SAMPLE);
        // 正しい文字コードを指定すれば元に戻る
        let (right, name, errs) = decode_with(&euc, "EUC-JP").unwrap();
        assert_eq!((name, right.as_str(), errs), ("EUC-JP", SAMPLE, false));
        // UTF-8 でないバイト列を UTF-8 と指定すると、変換できないバイトがあると知らせる
        let (_, _, errs) = decode_with(&bytes_in(SHIFT_JIS, SAMPLE), "UTF-8").unwrap();
        assert!(errs);
        assert!(decode_with(b"x", "Latin-1").is_err());
    }
}
