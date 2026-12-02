import { invoke } from "@tauri-apps/api/core";

export type Encoding = "UTF-8" | "UTF-8-BOM" | "Shift_JIS" | "EUC-JP";
export type Eol = "LF" | "CRLF";

export interface FileContent {
  text: string;
  encoding: Encoding;
  eol: Eol;
  hadErrors: boolean; // 変換できないバイトがあった（文字コードが違う可能性）
}

export interface GrepHit {
  path: string;
  line: number;
  text: string;
}

export interface GrepResult {
  hits: GrepHit[];
  truncated: boolean;
  filesScanned: number;
}

/** encoding を指定すればその文字コードで読む（開き直し）。省略時は自動判定 */
export const readFile = (path: string, encoding?: Encoding) => invoke<FileContent>("read_file", { path, encoding });

export type BackupMode = "off" | "sibling" | "folder";

export const writeFile = (path: string, text: string, encoding: Encoding, eol: Eol, backupMode: BackupMode, backupDir = "") =>
  invoke<void>("write_file", { path, text, encoding, eol, backupMode, backupDir });

/** backupDir が空ならアプリ既定のバックアップフォルダ */
export const getBackupDir = (backupDir = "") => invoke<string>("get_backup_dir", { backupDir });

export const grepFiles = (dir: string, pattern: string, isRegex: boolean, caseSensitive: boolean, include = "", exclude = "") =>
  invoke<GrepResult>("grep_files", { dir, pattern, isRegex, caseSensitive, include, exclude });

export const cancelGrep = () => invoke<void>("cancel_grep");

export const listFonts = () => invoke<string[]>("list_fonts");

export interface DirEntry {
  name: string;
  isDir: boolean;
  modified: number | null; // UNIX 秒
  size: number | null; // バイト。フォルダは null
}
export interface Place {
  label: string;
  path: string;
}
export const listDir = (path: string) => invoke<DirEntry[]>("list_dir", { path });
export const getPlaces = () => invoke<Place[]>("get_places");

/** macOS のメニューバーの内容を送って作り直す */
export interface MenuItemSpec {
  id?: string;
  label?: string;
  accelerator?: string;
  checked?: boolean;
  disabled?: boolean;
  separator?: boolean;
  native?: "cut" | "copy" | "paste" | "quit" | "minimize" | "maximize" | "fullscreen" | "about";
  items?: MenuItemSpec[];
}
export interface MenuSpec {
  label: string;
  items: MenuItemSpec[];
}
export const setMenu = (spec: MenuSpec[]) => invoke<void>("set_menu", { spec });

/** 未保存の確認が済んだ後に、アプリを終了する */
export const exitApp = () => invoke<void>("exit_app");

/** クラッシュ復旧: 未保存の内容の退避（保存・読み出し・消去） */
export const saveRecovery = (json: string) => invoke<void>("save_recovery", { json });
export const loadRecovery = () => invoke<string | null>("load_recovery");
export const clearRecovery = () => invoke<void>("clear_recovery");

/** 印刷ダイアログ（OS 標準）を、指定した用紙サイズ（縦向きの mm）・向きで開く */
export const printPage = (widthMm: number, heightMm: number, landscape: boolean) => invoke<void>("print_page", { widthMm, heightMm, landscape });


/** Finder（ダブルクリック・Dock へのドロップ）から届いて、まだ開いていないファイルのパスを取り出す */
export const takePendingFiles = () => invoke<string[]>("take_pending_files");
/** パスのうち、通常のファイルだけを返す（フォルダ・存在しないものを除く） */
export const filterFiles = (paths: string[]) => invoke<string[]>("filter_files", { paths });
