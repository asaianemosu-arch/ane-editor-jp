import type { BackupMode } from "./api";
import { DEFAULT_FONT } from "./fonts";

export type WrapUnit = "char" | "col"; // char=全角1文字が1単位 / col=半角1桁が1単位

export interface Settings {
  wrap: number; // 0=折り返しなし, -1=ウィンドウ幅, N=N単位
  unit: WrapUnit;
  hardWrapChars: number; // 「桁折りで改行を入れる」で最後に使った1行の字数
  rows: number; // 1ページの行数 (0=ページ区切りなし)
  lineNumbers: "logical" | "visual"; // logical=エディタ式(折り返しても1行は1番号) / visual=折り返した表示行ごとに番号
  ruler: boolean;
  preview: boolean; // 縦書きプレビューを表示
  previewSync: boolean; // プレビューをエディタのスクロール・カーソルに連動させる
  previewGrid: boolean; // プレビューをマス目（原稿用紙）表示にする
  showFullSpace: boolean; // 全角空白 □
  showHalfSpace: boolean; // 半角空白 _
  showTab: boolean; // タブ >
  showNewline: boolean; // 改行 ↵（最後の行は [EOF]）
  tabSize: number; // タブ幅（桁）
  toolbar: boolean;
  // 外観
  fontName: string;
  fontSize: number;
  textColor: string;
  bgColor: string;
  cursorLineColor: string; // カーソル行の背景
  lineNumberColor: string;
  activeLineNumberColor: string; // カーソル行の行番号
  rulerColor: string; // 目盛り・数字
  rulerBgColor: string;
  whitespaceColor: string; // 空白記号の色
  linkColor: string; // 「/パス:行番号:」の行（Grep結果など）の色
  linkUnderline: boolean; // 同、下線
  grepPresets: string; // Grepの「よく使う拡張子指定」（JSON: [{name, globs}]）
  recentMax: number; // 「最近使ったファイル」の表示件数（0=履歴を使わない）
  saveDir: string; // 前回保存したフォルダ
  saveExt: string; // 前回選んだ保存ファイルタイプ（拡張子。空=なし）
  autoSave: boolean;
  autoSaveSec: number;
  backup: BackupMode;
  backupDir: string; // バックアップフォルダ（空=アプリ既定の場所）
}

export const APPEARANCE_DEFAULTS = {
  fontName: DEFAULT_FONT,
  fontSize: 14,
  textColor: "#000000",
  bgColor: "#ffffff",
  cursorLineColor: "#fff8dc",
  lineNumberColor: "#9ca3af",
  activeLineNumberColor: "#111827",
  rulerColor: "#6b7280",
  rulerBgColor: "#f9fafb",
  whitespaceColor: "#c4c8d0",
  linkColor: "#0a64e8",
  linkUnderline: true,
};

export interface GrepPreset {
  name: string;
  globs: string; // 例: "*.txt, *.md"
}

export const DEFAULT_GREP_PRESETS: GrepPreset[] = [
  { name: "テキスト", globs: "*.txt" },
  { name: "Markdown", globs: "*.md, *.markdown" },
  { name: "Web", globs: "*.html, *.css, *.js, *.ts" },
];

export function parseGrepPresets(json: string): GrepPreset[] {
  try {
    const v = JSON.parse(json);
    if (Array.isArray(v) && v.every((x) => x && typeof x.name === "string" && typeof x.globs === "string")) return v;
  } catch {
    /* 既定に戻す */
  }
  return DEFAULT_GREP_PRESETS;
}

export const DEFAULT_SETTINGS: Settings = {
  ...APPEARANCE_DEFAULTS,
  grepPresets: JSON.stringify(DEFAULT_GREP_PRESETS),
  wrap: 0,
  unit: "char",
  hardWrapChars: 18,
  rows: 0,
  lineNumbers: "logical",
  ruler: true,
  preview: false,
  previewSync: true,
  previewGrid: false,
  showFullSpace: true,
  showHalfSpace: false,
  showTab: true,
  showNewline: true,
  tabSize: 4,
  toolbar: false, // 既定は非表示（気が散らないように）
  recentMax: 10,
  saveDir: "",
  saveExt: "txt",
  autoSave: false,
  autoSaveSec: 30,
  backup: "folder",
  backupDir: "",
};

const KEY = "ane-editor-jp.settings";

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // 破損・利用不可の場合は既定値
  }
  return DEFAULT_SETTINGS;
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 保存できなくても動作は継続
  }
}

/** 折り返し桁数（半角=1 の桁単位）。0/-1 はそのまま */
export const toColumns = (wrap: number, unit: WrapUnit) => (wrap > 0 && unit === "char" ? wrap * 2 : wrap);

// ---- 設定ファイル（書き出し / 読み込み） ----

const FILE_KIND = "ane-editor-jp-settings";
// 環境依存の項目は書き出さない
const MACHINE_SPECIFIC: (keyof Settings)[] = ["saveDir", "backupDir"];

const RANGES: Partial<Record<keyof Settings, [number, number]>> = {
  wrap: [-1, 1000],
  rows: [0, 1000],
  hardWrapChars: [2, 200],
  fontSize: [8, 72],
  tabSize: [1, 16],
  recentMax: [0, 30],
  autoSaveSec: [5, 3600],
};
const ENUMS: Partial<Record<keyof Settings, string[]>> = {
  unit: ["char", "col"],
  lineNumbers: ["logical", "visual"],
  backup: ["off", "sibling", "folder"],
};

/** 設定を JSON 文字列にする（人が読める整形付き） */
export function serializeSettings(s: Settings): string {
  const body: Record<string, unknown> = {};
  for (const k of Object.keys(s) as (keyof Settings)[]) if (!MACHINE_SPECIFIC.includes(k)) body[k] = s[k];
  return JSON.stringify({ kind: FILE_KIND, version: 1, settings: body }, null, 2) + "\n";
}

/**
 * 設定ファイルの内容を検証して取り込む。未知のキーや不正な値は無視し、採用した項目だけ返す。
 * 設定ファイルとして読めない場合は Error を投げる。
 */
export function parseSettings(text: string): { settings: Partial<Settings>; applied: number; skipped: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("JSON として読み込めません。設定ファイルではないようです。");
  }
  const obj = data as { kind?: unknown; settings?: Record<string, unknown> };
  if (!obj || typeof obj !== "object" || obj.kind !== FILE_KIND || typeof obj.settings !== "object" || !obj.settings) {
    throw new Error("Ane Editor JP の設定ファイルではありません。");
  }
  const out: Record<string, unknown> = {};
  let skipped = 0;
  for (const [k, v] of Object.entries(obj.settings)) {
    const key = k as keyof Settings;
    if (!(key in DEFAULT_SETTINGS) || MACHINE_SPECIFIC.includes(key)) {
      skipped++;
      continue;
    }
    const def = DEFAULT_SETTINGS[key];
    let ok = typeof v === typeof def;
    if (ok && typeof v === "number") {
      const r = RANGES[key];
      ok = Number.isFinite(v) && Number.isInteger(v) && (!r || (v >= r[0] && v <= r[1]));
    }
    if (ok && typeof v === "string") {
      if (key.endsWith("Color")) ok = /^#[0-9a-f]{6}$/i.test(v);
      else if (ENUMS[key]) ok = ENUMS[key]!.includes(v);
      else if (key === "fontName") ok = v.trim() !== "" && v.length < 100;
      else if (key === "saveExt") ok = /^[A-Za-z0-9*]*$/.test(v);
    }
    if (ok) out[key] = v;
    else skipped++;
  }
  return { settings: out as Partial<Settings>, applied: Object.keys(out).length, skipped };
}
