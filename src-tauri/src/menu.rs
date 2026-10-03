//! macOS のメニューバー。内容（項目・チェック状態・最近使ったファイル）はフロント側が組み立てて送り、
//! ここでネイティブメニューに変換する。項目が選ばれたら id をフロントへ通知する。

use serde::Deserialize;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemSpec {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub label: String,
    /// 例: "CmdOrCtrl+Shift+S"
    pub accelerator: Option<String>,
    /// Some なら チェック付き項目
    pub checked: Option<bool>,
    #[serde(default)]
    pub disabled: bool,
    #[serde(default)]
    pub separator: bool,
    /// OS 標準の項目: cut / copy / paste / quit / minimize / maximize / fullscreen / about
    pub native: Option<String>,
    /// あればサブメニュー
    pub items: Option<Vec<ItemSpec>>,
}

#[derive(Deserialize)]
pub struct MenuSpec {
    pub label: String,
    pub items: Vec<ItemSpec>,
}

fn append_items<R: Runtime>(app: &AppHandle<R>, parent: &Submenu<R>, items: &[ItemSpec]) -> tauri::Result<()> {
    for it in items {
        if it.separator {
            parent.append(&PredefinedMenuItem::separator(app)?)?;
        } else if let Some(kind) = &it.native {
            let text = if it.label.is_empty() { None } else { Some(it.label.as_str()) };
            match kind.as_str() {
                "cut" => parent.append(&PredefinedMenuItem::cut(app, text)?)?,
                "copy" => parent.append(&PredefinedMenuItem::copy(app, text)?)?,
                "paste" => parent.append(&PredefinedMenuItem::paste(app, text)?)?,
                "quit" => parent.append(&PredefinedMenuItem::quit(app, text)?)?,
                "minimize" => parent.append(&PredefinedMenuItem::minimize(app, text)?)?,
                "maximize" => parent.append(&PredefinedMenuItem::maximize(app, text)?)?,
                "fullscreen" => parent.append(&PredefinedMenuItem::fullscreen(app, text)?)?,
                "about" => parent.append(&PredefinedMenuItem::about(app, text, None)?)?,
                _ => {}
            }
        } else if let Some(children) = &it.items {
            let sub = Submenu::new(app, &it.label, !it.disabled)?;
            append_items(app, &sub, children)?;
            parent.append(&sub)?;
        } else if let Some(checked) = it.checked {
            parent.append(&CheckMenuItem::with_id(app, &it.id, &it.label, !it.disabled, checked, it.accelerator.as_deref())?)?;
        } else {
            parent.append(&MenuItem::with_id(app, &it.id, &it.label, !it.disabled, it.accelerator.as_deref())?)?;
        }
    }
    Ok(())
}

pub fn build_menu<R: Runtime>(app: &AppHandle<R>, spec: &[MenuSpec]) -> tauri::Result<Menu<R>> {
    let menu = Menu::new(app)?;
    for m in spec {
        let sub = Submenu::new(app, &m.label, true)?;
        append_items(app, &sub, &m.items)?;
        menu.append(&sub)?;
    }
    Ok(menu)
}

/// フロントから届いた仕様でメニューバーを作り直す
#[tauri::command]
pub fn set_menu(app: AppHandle, spec: Vec<MenuSpec>) -> Result<(), String> {
    let menu = build_menu(&app, &spec).map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    Ok(())
}
