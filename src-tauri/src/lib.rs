use std::sync::atomic::{AtomicBool, Ordering};

mod backup;
mod encoding;
mod fonts;
mod fsutil;
mod grep;
#[cfg(target_os = "macos")]
mod lang;
mod menu;
mod openfiles;
mod print;
mod recovery;
#[cfg(target_os = "macos")]
mod termguard;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "macos")]
    lang::force_japanese();
    tauri::Builder::default()
        // 既定メニューの「隠す」が ⌘H を奪うため、⌘H/⌘R をアプリで使えるようメニューを最小構成にする
        .menu(|app| {
            use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
            let app_menu = Submenu::with_items(
                app,
                "Ane Editor JP",
                true,
                &[&PredefinedMenuItem::quit(app, None)?],
            )?;
            let edit_menu = Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?;
            Menu::with_items(app, &[&app_menu, &edit_menu])
        })
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                termguard::install(app.handle());
            }
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        // 項目が選ばれたら id をフロントへ送る（処理はフロント側）
        .on_menu_event(|app, event| {
            use tauri::Emitter;
            let _ = app.emit("menu-action", event.id().as_ref().to_string());
        })
        .invoke_handler(tauri::generate_handler![
            encoding::read_file,
            encoding::write_file,
            backup::get_backup_dir,
            exit_app,
            print::print_page,
            recovery::save_recovery,
            recovery::load_recovery,
            recovery::clear_recovery,
            menu::set_menu,
            fonts::list_fonts,
            fsutil::list_dir,
            fsutil::get_places,
            grep::grep_files,
            grep::cancel_grep,
            openfiles::take_pending_files,
            openfiles::filter_files
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // Finder でのダブルクリック（関連付け）・Dock アイコンへのドロップで届いたファイルを開く
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = &event {
                openfiles::queue_urls(app, urls);
            }
            // ⌘Q・Dock の「終了」などの終了要求は、いったん止めてフロントに未保存の確認をさせる。
            // 確認が済んだら exit_app が ALLOW_EXIT を立てて終了する
            if let tauri::RunEvent::ExitRequested { api, code, .. } = &event {
                if code.is_none() && !ALLOW_EXIT.load(Ordering::SeqCst) {
                    use tauri::Emitter;
                    api.prevent_exit();
                    let _ = app.emit("quit-requested", ());
                }
            }
        });
}

pub(crate) static ALLOW_EXIT: AtomicBool = AtomicBool::new(false);

/// 未保存の確認が済んだ後に、アプリを終了する
#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
    ALLOW_EXIT.store(true, Ordering::SeqCst);
    app.exit(0);
}
