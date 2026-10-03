//! インストール済みフォント（Font Book に表示されるもの）のファミリ名一覧。

#[cfg(target_os = "macos")]
fn family_names() -> Vec<String> {
    core_text::font_collection::get_family_names()
        .iter()
        .map(|s| s.to_string())
        .collect()
}

#[cfg(not(target_os = "macos"))]
fn family_names() -> Vec<String> {
    Vec::new()
}

#[tauri::command]
pub fn list_fonts() -> Vec<String> {
    let mut names: Vec<String> = family_names()
        .into_iter()
        .filter(|n| !n.starts_with('.')) // システム内部用フォントは除外
        .collect();
    names.sort_by_key(|n| n.to_lowercase());
    names.dedup();
    names
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    #[test]
    fn lists_installed_families() {
        let fonts = super::list_fonts();
        println!("{} families; sample: {:?}", fonts.len(), fonts.iter().filter(|n| n.contains("BIZ") || n.contains("Osaka") || n.contains("Menlo")).collect::<Vec<_>>());
        assert!(fonts.iter().any(|n| n == "Menlo"));
    }
}
