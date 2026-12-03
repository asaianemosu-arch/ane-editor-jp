import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import { ask, message, open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen } from "@tauri-apps/api/event";
import HardWrapDialog from "./components/HardWrapDialog";
import PrintDialog from "./components/PrintDialog";
import TabBar from "./components/TabBar";
import Toolbar from "./components/Toolbar";
import ReplacePanel from "./components/ReplacePanel";
import DiffPickDialog from "./components/DiffPickDialog";
import DiffView, { type DiffSide, type DiffViewHandle } from "./components/DiffView";
import VerticalPreview from "./components/VerticalPreview";
import SaveDialog from "./components/SaveDialog";
import SettingsDialog from "./components/SettingsDialog";
import LineGutter, { GUTTER_WIDTH } from "./components/LineGutter";
import StatusBar from "./components/StatusBar";
import Ruler, { type Metrics } from "./components/Ruler";
import PageGuides from "./components/PageGuides";
import GrepDialog, { type GrepQuery } from "./components/GrepDialog";
import GrepPanel from "./components/GrepPanel";
import { alignFont } from "./lib/alignedFont";
import { buildFontStack } from "./lib/fonts";
import { CONVERSIONS } from "./lib/convert";
import { hardWrap, joinLines } from "./lib/hardwrap";
import {
  convertSelections,
  findStep,
  loadHistory,
  pushHistory,
  replaceAll,
  replaceOne,
  validate,
  type SearchOpts,
} from "./lib/search";
import { KINSOKU_NO_LINE_END, KINSOKU_NO_LINE_START } from "./lib/kinsoku";
import { DEFAULT_SETTINGS, loadSettings, parseGrepPresets, parseSettings, saveSettings, serializeSettings, toColumns, type Settings } from "./lib/settings";
import { loadRecent, pushRecent, saveRecent } from "./lib/recent";
import {
  getBackupDir,
  clearRecovery,
  exitApp,
  getPlaces,
  loadRecovery,
  saveRecovery,
  setMenu,
  type MenuItemSpec,
  type MenuSpec,
  grepFiles,
  cancelGrep,
  readFile,
  writeFile,
  takePendingFiles,
  filterFiles,
  type Encoding,
  type Eol,
  type GrepHit,
  type GrepResult,
} from "./lib/api";

type MonacoEditor = Parameters<OnMount>[0];

const hasExtension = (n: string) => /\.[^./]+$/.test(n);
const ENCODING_WARNING = "文字化けの可能性があります。ファイルメニューの「文字コードを指定して開き直す」を試してください";
const dirname = (p: string) => p.slice(0, p.lastIndexOf("/"));
const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const clock = () => new Date().toLocaleTimeString("ja-JP", { hour12: false });

const EMPTY_METRICS: Metrics = {
  contentLeft: 0,
  halfW: 8,
  lineH: 21,
  scrollTop: 0,
  scrollLeft: 0,
  width: 0,
  height: 0,
  cursorX: null,
  visualLines: 1,
  cursorVisualLine: 0,
};

const sameMetrics = (a: Metrics, b: Metrics) => (Object.keys(a) as (keyof Metrics)[]).every((k) => a[k] === b[k]);

/** 開いているファイル（タブ）の情報。テキストの中身は Monaco のモデルが持つ */
interface TabInfo {
  id: number;
  path: string | null;
  encoding: Encoding;
  eol: Eol;
  dirty: boolean;
}

export default function App() {
  const editorRef = useRef<MonacoEditor | null>(null);
  const suppressChange = useRef(false);
  const backedUp = useRef(new Set<string>()); // 自動保存時のバックアップは、ファイルごとにセッション1回

  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const patch = (p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p }));

  // ---- 複数ファイル（タブ） ----
  // 最新値を同期的に読めるよう、一覧と「いま表示中のタブ」は ref を正とし、画面用に state へも写す
  const tabsRef = useRef<TabInfo[]>([{ id: 1, path: null, encoding: "UTF-8", eol: "LF", dirty: false }]);
  const [tabs, setTabsState] = useState<TabInfo[]>(tabsRef.current);
  const activeIdRef = useRef(1);
  const [activeId, setActiveIdState] = useState(1);
  const nextTabId = useRef(2);
  const modelsRef = useRef(new Map<number, monaco.editor.ITextModel>()); // タブごとのテキスト（元に戻す履歴も別々）
  const viewsRef = useRef(new Map<number, monaco.editor.ICodeEditorViewState | null>()); // タブごとのカーソル・スクロール位置
  const setTabs = (next: TabInfo[]) => {
    tabsRef.current = next;
    setTabsState(next);
  };
  const patchTab = (id: number, p: Partial<TabInfo>) => setTabs(tabsRef.current.map((t) => (t.id === id ? { ...t, ...p } : t)));
  const activeTab = () => tabsRef.current.find((t) => t.id === activeIdRef.current) ?? tabsRef.current[0];
  const active = tabs.find((t) => t.id === activeId) ?? tabs[0];
  // 以降のコードが読む「いまのファイル」の値
  const filePath = active.path;
  const dirty = active.dirty;
  const encoding = active.encoding;
  const eol = active.eol;
  const setFilePath = (p: string | null) => patchTab(activeIdRef.current, { path: p });
  const setDirty = (d: boolean) => patchTab(activeIdRef.current, { dirty: d });
  const setEncoding = (e: Encoding) => patchTab(activeIdRef.current, { encoding: e });
  const setEol = (e: Eol) => patchTab(activeIdRef.current, { eol: e });
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [chars, setChars] = useState(0);
  const [metrics, setMetrics] = useState<Metrics>(EMPTY_METRICS);
  const [notice, setNotice] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [searchOpts, setSearchOpts] = useState<SearchOpts>(() => {
    let o = { regex: false, matchCase: false, word: false };
    try {
      o = { ...o, ...JSON.parse(localStorage.getItem("ane-editor-jp.searchOpts") ?? "{}") };
    } catch {
      // 既定値
    }
    return { find: "", replace: "", selOnly: false, ...o };
  });
  const [history, setHistory] = useState(loadHistory);
  const [searchMsg, setSearchMsg] = useState("");
  const [hasSelection, setHasSelection] = useState(false);
  const replaceScope = useRef<monaco.IRange | null>(null); // 「選択範囲内のみ」の対象範囲
  const [previewText, setPreviewText] = useState("");
  const [diff, setDiff] = useState<{ left: DiffSide; right: DiffSide } | null>(null);
  const diffRef = useRef<DiffViewHandle>(null);
  const [hardWrapCtx, setHardWrapCtx] = useState<{ range: monaco.Range; source: string; label: string } | null>(null);
  const [printCtx, setPrintCtx] = useState<{ text: string; selection: string | null; name: string } | null>(null);
  const [diffPick, setDiffPick] = useState<{ left: string; right: string; busy: boolean; error: string } | null>(null);
  const lastDiffPaths = useRef({ left: "", right: "" });
  const [previewAnchor, setPreviewAnchor] = useState({ offset: 0, cursor: 0 });
  const anchorMode = useRef<"cursor" | "scroll">("cursor"); // 連動の基準: カーソル位置か、表示の先頭行か
  const lastCursorAt = useRef(0);
  const hasSelectionRef = useRef(false);
  const offerRecoveryRef = useRef<() => void>(() => {});
  const [aligned, setAligned] = useState<{ font: string; stack: string | null } | null>(null); // 2:1 にそろえた書体（選んだフォントごと。null の stack はそろえられなかった）
  const alignedStack = aligned && aligned.font === settings.fontName ? aligned.stack : null;
  const alignSeq = useRef(0);
  const wsUpdate = useRef<() => void>(() => {});
  const wsCanvas = useRef<HTMLCanvasElement>(null);
  const [savePrompt, setSavePrompt] = useState<{
    dir: string;
    stem: string;
    ext: string;
    resolve: (r: { path: string; ext: string; dir: string } | null) => void;
  } | null>(null);
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const lastWrap = useRef(0); // 「折り返す」トグルで戻す値

  const [grepDialog, setGrepDialog] = useState(false);
  const [grepPanel, setGrepPanel] = useState(false);
  const [grepBusy, setGrepBusy] = useState(false);
  const [grepError, setGrepError] = useState<string | null>(null);
  const [grepResult, setGrepResult] = useState<GrepResult | null>(null);
  const [lastQuery, setLastQuery] = useState<GrepQuery>({ dir: "", pattern: "", isRegex: false, caseSensitive: false, include: "", exclude: "" });

  // タイマーやダイアログ越しでも最新値を読むためのミラー
  const latest = useRef<{ filePath: string | null; dirty: boolean; encoding: Encoding; eol: Eol; settings: Settings; searchFind: string }>(
    null as never,
  );
  latest.current = {
    // タブの状態は ref から読む（タイマーやダイアログ越しでも、切り替え直後でも最新）
    get filePath() {
      return activeTab().path;
    },
    get dirty() {
      return activeTab().dirty;
    },
    get encoding() {
      return activeTab().encoding;
    },
    get eol() {
      return activeTab().eol;
    },
    settings,
    searchFind: searchOpts.find,
  };

  const wrapCols = toColumns(settings.wrap, settings.unit);
  const visualNumbers = settings.lineNumbers === "visual";
  if (settings.wrap !== 0) lastWrap.current = settings.wrap;
  const toggleWrap = () =>
    patch({ wrap: settings.wrap !== 0 ? 0 : lastWrap.current || (settings.unit === "char" ? 40 : 80) });

  const showError = (e: unknown) => message(String(e), { title: "エラー", kind: "error" });

  // ---- エディタ操作 ----
  const setText = (text: string) => {
    const ed = editorRef.current;
    if (!ed) return;
    suppressChange.current = true;
    ed.setValue(text);
    suppressChange.current = false;
    ed.setScrollPosition({ scrollTop: 0, scrollLeft: 0 });
    updateChars(ed);
  };

  const updateChars = (ed: MonacoEditor) => {
    const m = ed.getModel();
    setChars(m ? m.getValueLength() - (m.getLineCount() - 1) : 0); // 改行を除く
  };

  const jumpTo = (line: number) => {
    const ed = editorRef.current;
    if (!ed) return;
    ed.setPosition({ lineNumber: line, column: 1 });
    ed.revealLineInCenter(line);
    ed.focus();
  };

  /** ルーラー/ページガイド/行数換算に使う実測値を Monaco から取り込む */
  const syncMetrics = (ed: MonacoEditor) => {
    const pos = ed.getPosition();
    const lh = ed.getOption(monaco.editor.EditorOption.lineHeight);
    const li = ed.getLayoutInfo();
    const fi = ed.getOption(monaco.editor.EditorOption.fontInfo);
    const vp = pos ? ed.getScrolledVisiblePosition(pos) : null;
    const next: Metrics = {
      contentLeft: li.contentLeft,
      halfW: fi.typicalHalfwidthCharacterWidth,
      lineH: lh,
      scrollTop: ed.getScrollTop(),
      scrollLeft: ed.getScrollLeft(),
      width: li.width,
      height: li.height,
      cursorX: vp ? vp.left : null,
      visualLines: Math.max(1, Math.round(ed.getContentHeight() / lh)),
      cursorVisualLine: pos ? Math.max(0, Math.round(ed.getTopForPosition(pos.lineNumber, pos.column) / lh)) : 0,
    };
    setMetrics((prev) => (sameMetrics(prev, next) ? prev : next));

    // 縦書きプレビューの連動位置（文字オフセット）。スクロール操作中は表示の先頭行、カーソル操作中はカーソル位置
    const model = ed.getModel();
    if (model && latest.current.settings.preview) {
      const cursor = pos ? model.getOffsetAt(pos) : 0;
      let offset = cursor;
      if (anchorMode.current === "scroll") {
        const vr = ed.getVisibleRanges()[0];
        if (vr) offset = model.getOffsetAt({ lineNumber: vr.startLineNumber, column: 1 });
      }
      setPreviewAnchor((p) => (p.offset === offset && p.cursor === cursor ? p : { offset, cursor }));
    }
  };

  // ---- ファイル操作 ----
  /** 未保存の変更を 保存/破棄/キャンセル で解決する。続行してよければ true */
  const resolveDirty = async () => {
    if (!latest.current.dirty) return true;
    const r = await message("未保存の変更があります。保存しますか？", {
      title: "確認",
      kind: "warning",
      buttons: { yes: "保存", no: "保存しない", cancel: "キャンセル" },
    });
    if (r === "保存" || r === "Yes") return doSave();
    return r === "保存しない" || r === "No";
  };

  const addRecent = (path: string) =>
    setRecent((list) => {
      const next = pushRecent(list, path, latest.current.settings.recentMax);
      saveRecent(next);
      return next;
    });
  const removeRecent = (path: string) =>
    setRecent((list) => {
      const next = list.filter((p) => p !== path);
      saveRecent(next);
      return next;
    });
  const clearRecent = () => {
    setRecent([]);
    saveRecent([]);
  };

  /** タブを切り替える。編集位置（カーソル・スクロール）はタブごとに覚えておく */
  const activateTab = (id: number) => {
    const ed = editorRef.current;
    const model = modelsRef.current.get(id);
    if (!ed || !model || id === activeIdRef.current) return;
    viewsRef.current.set(activeIdRef.current, ed.saveViewState());
    ed.setModel(model);
    const view = viewsRef.current.get(id);
    if (view) ed.restoreViewState(view);
    activeIdRef.current = id;
    setActiveIdState(id);
    updateChars(ed);
    if (latest.current.settings.preview) setPreviewText(model.getValue());
    syncMetrics(ed);
    wsUpdate.current();
    setNotice("");
    ed.focus();
  };

  /** 新しいタブ（別のテキストモデル）を作って表示する */
  const createTab = (init: { path: string | null; text: string; encoding: Encoding; eol: Eol }) => {
    const id = nextTabId.current++;
    const model = monaco.editor.createModel(init.text, "plaintext");
    model.setEOL(monaco.editor.EndOfLineSequence.LF);
    modelsRef.current.set(id, model);
    setTabs([...tabsRef.current, { id, path: init.path, encoding: init.encoding, eol: init.eol, dirty: false }]);
    activateTab(id);
    return id;
  };

  /** 確認なしでタブを閉じる。最後の1つなら、空の「無題」に戻す */
  const closeTabNow = (id: number) => {
    const ts = tabsRef.current;
    const i = ts.findIndex((t) => t.id === id);
    if (i < 0) return;
    const remaining = ts.filter((t) => t.id !== id);
    if (remaining.length === 0) {
      setText("");
      patchTab(id, { path: null, encoding: "UTF-8", eol: "LF", dirty: false });
      setNotice("");
      return;
    }
    if (id === activeIdRef.current) activateTab(remaining[Math.min(i, remaining.length - 1)].id);
    setTabs(remaining);
    const model = modelsRef.current.get(id);
    modelsRef.current.delete(id);
    viewsRef.current.delete(id);
    model?.dispose();
  };

  /** タブを閉じる。未保存の変更があれば 保存/保存しない/キャンセル を確認する */
  const closeTab = async (id: number) => {
    if (id !== activeIdRef.current) activateTab(id); // どのファイルの確認か分かるよう、先に表示する
    if (!(await resolveDirty())) return;
    closeTabNow(id);
    editorRef.current?.focus();
  };

  /** すべてのタブの未保存を順に確認する（終了前）。続行してよければ true */
  const resolveAllDirty = async () => {
    for (const t of [...tabsRef.current]) {
      if (!t.dirty) continue;
      activateTab(t.id);
      if (!(await resolveDirty())) return false;
    }
    return true;
  };

  // ---- クラッシュ復旧（未保存の内容の退避と、次の起動時の復元）----
  const recoveryReady = useRef(false); // 起動時の復元の判断が済むまでは、退避を書かない・消さない
  const recoveryTimer = useRef(0);
  const recoveryFirstAt = useRef(0);
  const lastRecoveryJson = useRef("");

  /** 未保存のタブ（と、中身のある無題のタブ）を、まとめて1つの退避ファイルに書く。無ければ退避を消す */
  const snapshotRecovery = () => {
    recoveryTimer.current = 0;
    recoveryFirstAt.current = 0;
    if (!recoveryReady.current) return;
    const items: { path: string | null; text: string; encoding: Encoding; eol: Eol; dirty: boolean; active: boolean }[] = [];
    for (const t of tabsRef.current) {
      const text = modelsRef.current.get(t.id)?.getValue() ?? "";
      if (t.dirty || (!t.path && text.length > 0)) {
        items.push({ path: t.path, text, encoding: t.encoding, eol: t.eol, dirty: t.dirty, active: t.id === activeIdRef.current });
      }
    }
    const json = items.length ? JSON.stringify({ version: 1, savedAt: Date.now(), tabs: items }) : "";
    if (json === lastRecoveryJson.current) return;
    lastRecoveryJson.current = json;
    (json ? saveRecovery(json) : clearRecovery()).catch(() => {}); // 退避の失敗で編集を止めない
  };

  /** 編集が止まって数秒後に退避する（連続入力中は延期。最長でも10秒後には退避する） */
  const scheduleRecovery = () => {
    const now = performance.now();
    if (!recoveryFirstAt.current) recoveryFirstAt.current = now;
    window.clearTimeout(recoveryTimer.current);
    recoveryTimer.current = window.setTimeout(snapshotRecovery, Math.max(0, Math.min(2500, recoveryFirstAt.current + 10000 - now)));
  };
  const scheduleRecoveryRef = useRef(scheduleRecovery);
  scheduleRecoveryRef.current = scheduleRecovery;

  /** 起動時: 前回の退避が残っていれば、復元するか確認する */
  const offerRecovery = async () => {
    try {
      const raw = await loadRecovery();
      const data = raw ? (JSON.parse(raw) as { savedAt?: number; tabs?: { path: string | null; text: string; encoding: Encoding; eol: Eol; dirty: boolean; active: boolean }[] }) : null;
      const list = data?.tabs?.filter((t) => typeof t.text === "string") ?? [];
      if (list.length === 0) return;
      const when = data?.savedAt ? new Date(data.savedAt).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "";
      const r = await message(
        `前回の終了時に、保存されていない内容が ${list.length} 件残っています${when ? `（${when} 時点）` : ""}。\n復元しますか？`,
        { title: "未保存の内容を復元", kind: "warning", buttons: { ok: "復元", cancel: "破棄" } },
      );
      if (r === "破棄" || r === "Cancel") {
        await clearRecovery(); // 明示的に「破棄」を選んだときだけ消す（閉じただけなら復元する）
        return;
      }
      let activeNew: number | null = null;
      for (const t of list) {
        const cur = activeTab();
        const curEmpty = (modelsRef.current.get(cur.id)?.getValueLength() ?? 1) === 0;
        let id: number;
        if (!cur.path && !cur.dirty && curEmpty) {
          setText(t.text); // 空の「無題」はそのまま使う
          id = cur.id;
          patchTab(id, { path: t.path, encoding: t.encoding, eol: t.eol, dirty: t.dirty });
        } else {
          id = createTab({ path: t.path, text: t.text, encoding: t.encoding, eol: t.eol });
          patchTab(id, { dirty: t.dirty });
        }
        if (t.active) activeNew = id;
      }
      if (activeNew !== null) activateTab(activeNew);
      setNotice(`未保存の内容を ${list.length} 件復元しました（保存すると確定します）`);
    } catch {
      // 壊れた退避は無視する
    } finally {
      recoveryReady.current = true; // 判断が済んだので、以降は通常どおり退避する
    }
  };

  offerRecoveryRef.current = offerRecovery; // 起動時（エディタの準備ができた時点）に呼ばれる
  if (import.meta.env.DEV) (window as unknown as { __aneOffer?: () => Promise<void> }).__aneOffer = offerRecovery; // 開発時の確認用

  const openPathRef = useRef<(p: string, l?: number) => Promise<void>>(async () => {});
  const openPath = async (path: string, line?: number) => {
    const existing = tabsRef.current.find((t) => t.path === path);
    if (existing) {
      activateTab(existing.id); // 既に開いているファイルは、そのタブへ移動
    } else {
      try {
        const f = await readFile(path);
        const cur = activeTab();
        const curEmpty = (modelsRef.current.get(cur.id)?.getValueLength() ?? 1) === 0;
        if (!cur.path && !cur.dirty && curEmpty) {
          // 空の「無題」タブは、新しいタブを増やさずそこに開く
          setText(f.text);
          patchTab(cur.id, { path, encoding: f.encoding, eol: f.eol, dirty: false });
        } else {
          createTab({ path, text: f.text, encoding: f.encoding, eol: f.eol });
        }
        addRecent(path);
        if (f.hadErrors) setNotice(ENCODING_WARNING);
      } catch (e) {
        removeRecent(path); // 開けないファイルは履歴から外す
        showError(e);
        return;
      }
    }
    if (line) jumpTo(line);
  };

  const doOpen = async () => {
    const p = await open({ multiple: true, directory: false });
    const list = Array.isArray(p) ? p : typeof p === "string" ? [p] : [];
    for (const path of list) await openPath(path);
  };

  /** auto=true は自動保存（エラーはダイアログでなくステータス表示にする） */
  const saveTo = async (path: string, auto = false, tabId = activeIdRef.current) => {
    const tab = tabsRef.current.find((t) => t.id === tabId);
    const model = modelsRef.current.get(tabId);
    if (!tab || !model) return false;
    const { settings } = latest.current;
    const text = model.getValue();
    // 安全策: 空の内容でファイルを上書きして中身を失う事故を防ぐ
    if (text.length === 0 && tab.path === path) {
      if (auto) {
        setNotice("内容が空のため、自動保存を見合わせました");
        return false;
      }
      const ok = await ask(`内容が空です。「${basename(path)}」を空のファイルとして上書き保存しますか？`, { title: "上書きの確認", kind: "warning" });
      if (!ok) return false;
    }
    // 自動保存は同一ファイルにつき最初の1回だけバックアップ（世代が自動保存で埋まるのを防ぐ）
    const backup = auto && backedUp.current.has(path) ? "off" : settings.backup;
    try {
      await writeFile(path, text, tab.encoding, tab.eol, backup, settings.backupDir);
      backedUp.current.add(path);
      patchTab(tabId, { path, dirty: false });
      setNotice(`${auto ? "自動保存" : "保存"}: ${clock()}`);
      addRecent(path);
      return true;
    } catch (e) {
      if (auto) setNotice(`自動保存に失敗: ${e}`);
      else showError(e);
      return false;
    }
  };

  /** 名前を付けて保存: 自作の保存ダイアログ（フォルダ選択・名前・ファイルタイプ）→ 保存 */
  const doSaveAs = async (forceExt?: string) => {
    const cur = latest.current.filePath;
    const st = latest.current.settings;
    const curExt = cur && hasExtension(basename(cur)) ? basename(cur).split(".").pop()! : null;
    // 「すべてのファイル」はその回だけの選択。次回の初期値にはしない（拡張子なしで保存され続けるのを防ぐ）
    const lastExt = !st.saveExt || st.saveExt === "*" ? "txt" : st.saveExt;
    let dir = cur ? dirname(cur) : st.saveDir;
    if (!dir) dir = (await getPlaces().catch(() => []))[0]?.path ?? "/";
    const r = await new Promise<{ path: string; ext: string; dir: string } | null>((resolve) =>
      setSavePrompt({
        dir,
        stem: cur ? basename(cur).replace(/\.[^./]*$/, "") : "無題",
        // 開いているファイルの拡張子があればそれを、無ければ前回の選択を初期値にする
        ext: forceExt ?? curExt ?? lastExt,
        resolve,
      }),
    );
    if (!r) return false;
    patch({ saveDir: r.dir, saveExt: r.ext === "*" ? lastExt : r.ext });
    return saveTo(r.path);
  };

  const doSave = async () => {
    const p = latest.current.filePath;
    if (p && /\.bak$/i.test(p)) {
      // バックアップファイルは、そのまま上書きせず、.txt として別名保存するかを確認する
      const r = await message(`「${basename(p)}」はバックアップファイルです。どのように保存しますか？`, {
        title: "保存の確認",
        kind: "info",
        buttons: { yes: ".txt として別名保存…", no: "このまま保存", cancel: "キャンセル" },
      });
      if (r === ".txt として別名保存…" || r === "Yes") return doSaveAs("txt");
      if (r === "このまま保存" || r === "No") return saveTo(p);
      return false;
    }
    return p ? saveTo(p) : doSaveAs();
  };

  /** 差分画面で編集した片側を、元の文字コード・改行コードのまま上書き保存する（上書き前のバックアップも設定どおり） */
  const saveDiffSide = async (side: DiffSide, text: string) => {
    try {
      const st = latest.current.settings;
      await writeFile(side.path, text, side.encoding, side.eol, st.backup, st.backupDir);
      setNotice(`保存: ${basename(side.path)} ${clock()}`);
      return true;
    } catch (e) {
      showError(e);
      return false;
    }
  };

  /** 選択範囲（なければカーソルのある段落＝空行で区切られたまとまり）を、行単位の範囲として取り出す */
  const blockRange = (): { range: monaco.Range; label: string } | null => {
    const ed = editorRef.current;
    const model = ed?.getModel();
    const sel = ed?.getSelection();
    if (!ed || !model || !sel) return null;
    if (!sel.isEmpty()) {
      // 選択にかかっている行を、行頭から行末まで丸ごと対象にする
      const end = sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber ? sel.endLineNumber - 1 : sel.endLineNumber;
      const r = new monaco.Range(sel.startLineNumber, 1, end, model.getLineMaxColumn(end));
      return { range: r, label: `選択範囲（${end - sel.startLineNumber + 1}行）` };
    }
    const line = sel.startLineNumber;
    if (model.getLineContent(line).trim() === "") return null; // 空行の上では対象がない
    let a = line;
    let b = line;
    while (a > 1 && model.getLineContent(a - 1).trim() !== "") a--;
    while (b < model.getLineCount() && model.getLineContent(b + 1).trim() !== "") b++;
    return { range: new monaco.Range(a, 1, b, model.getLineMaxColumn(b)), label: `現在の段落（${b - a + 1}行）` };
  };

  /** 範囲のテキストを置き換える（1回の「元に戻す」で戻せる）。置換後は、その範囲を選択したままにする */
  const replaceBlock = (range: monaco.Range, text: string) => {
    const ed = editorRef.current;
    const model = ed?.getModel();
    if (!ed || !model) return;
    const startOffset = model.getOffsetAt(range.getStartPosition());
    ed.pushUndoStop();
    ed.executeEdits("block-format", [{ range, text }]);
    ed.pushUndoStop();
    const a = model.getPositionAt(startOffset);
    const b = model.getPositionAt(startOffset + text.length);
    ed.setSelection(new monaco.Selection(a.lineNumber, a.column, b.lineNumber, b.column));
    ed.focus();
  };

  /** 桁折りで改行を入れる: 字数を決めるダイアログを開く */
  const openHardWrap = () => {
    const b = blockRange();
    const model = editorRef.current?.getModel();
    if (!b || !model) return setNotice("改行を入れる範囲を選択するか、段落の中にカーソルを置いてください");
    setHardWrapCtx({ range: b.range, source: model.getValueInRange(b.range), label: b.label });
  };

  /** 改行を連結: 段落の中の改行を取り除く（空行は段落の区切りとして残す） */
  const joinBlock = () => {
    const b = blockRange();
    const model = editorRef.current?.getModel();
    if (!b || !model) return setNotice("連結する範囲を選択するか、段落の中にカーソルを置いてください");
    const before = model.getValueInRange(b.range);
    const after = joinLines(before);
    if (after === before) return setNotice("連結する改行はありません");
    replaceBlock(b.range, after);
    setNotice(`改行を連結しました（${before.split("\n").length}行 → ${after.split("\n").length}行）`);
  };

  /** プリント: 設定とプレビューの画面を開く（選択範囲があれば、範囲だけの印刷も選べる） */
  const openPrint = () => {
    const ed = editorRef.current;
    const model = ed?.getModel();
    if (!ed || !model) return;
    const sel = ed.getSelection();
    const selected = sel && !sel.isEmpty() ? model.getValueInRange(sel) : null;
    const path = latest.current.filePath;
    setPrintCtx({ text: model.getValue(), selection: selected, name: path ? basename(path) : "無題" });
  };

  /** ファイル差分比較: まず「2つのファイルを選ぶ」ダイアログを開く（選択後に「比較する」で実行） */
  const doDiff = () => {
    setDiffPick({ ...lastDiffPaths.current, busy: false, error: "" });
  };

  const runDiff = async (leftPath: string, rightPath: string) => {
    setDiffPick((d) => d && { ...d, busy: true, error: "" });
    try {
      const [fa, fb] = await Promise.all([readFile(leftPath), readFile(rightPath)]);
      lastDiffPaths.current = { left: leftPath, right: rightPath };
      setDiff({
        left: { path: leftPath, text: fa.text, encoding: fa.encoding, eol: fa.eol },
        right: { path: rightPath, text: fb.text, encoding: fb.encoding, eol: fb.eol },
      });
      setDiffPick(null);
    } catch (e) {
      setDiffPick((d) => d && { ...d, busy: false, error: String(e) });
    }
  };

  /** 文字コードを指定して開き直す（自動判定が外れたとき用）。編集中の内容は破棄される */
  const reopenWithEncoding = async (enc: Encoding) => {
    const path = latest.current.filePath;
    if (!path) return;
    if (
      latest.current.dirty &&
      !(await ask("未保存の変更は失われます。指定した文字コードで開き直しますか？", { title: "確認", kind: "warning" }))
    )
      return;
    try {
      const f = await readFile(path, enc);
      setText(f.text);
      setEncoding(f.encoding);
      setEol(f.eol);
      setDirty(false);
      setNotice(f.hadErrors ? ENCODING_WARNING : `${enc} で開き直しました`);
    } catch (e) {
      showError(e);
    }
  };

  /** 新規作成: 新しいタブで空の「無題」を開く（いま開いているファイルはそのまま残る） */
  const doNew = () => {
    createTab({ path: null, text: "", encoding: "UTF-8", eol: "LF" });
  };

  /** 閉じる: いまのタブを閉じる。最後の1つなら空の「無題」に戻る */
  const doClose = () => closeTab(activeIdRef.current);

  const doSaveAndClose = async () => {
    if (await doSave()) closeTabNow(activeIdRef.current);
  };

  const openFromBackup = async () => {
    try {
      const dir = await getBackupDir(latest.current.settings.backupDir);
      const p = await open({ multiple: false, directory: false, defaultPath: dir });
      if (typeof p === "string") openPath(p);
    } catch (e) {
      showError(e);
    }
  };

  // ---- 検索・置換 / 文字種変換 ----
  const openReplace = () => {
    const ed = editorRef.current;
    const sel = ed?.getSelection();
    const model = ed?.getModel();
    if (sel && model && !sel.isEmpty()) {
      if (sel.startLineNumber === sel.endLineNumber) {
        // 1行内の選択は検索語句として取り込む
        setSearchOpts((o) => ({ ...o, find: model.getValueInRange(sel), selOnly: false }));
        replaceScope.current = null;
      } else {
        // 複数行の選択は一括置換の対象範囲にする
        replaceScope.current = sel;
        setSearchOpts((o) => ({ ...o, selOnly: true }));
      }
    }
    setSearchMsg("");
    setReplaceOpen(true);
  };

  const changeSearchOpts = (p: Partial<SearchOpts>) => {
    if (p.selOnly) {
      const sel = editorRef.current?.getSelection();
      if (sel && !sel.isEmpty()) replaceScope.current = sel;
    }
    setSearchOpts((o) => ({ ...o, ...p }));
  };

  /** 検証 → 履歴に記録 → 実行 → 結果をパネルとステータスバーに通知 */
  const withSearch = (act: (ed: MonacoEditor, o: SearchOpts) => string) => {
    const ed = editorRef.current;
    if (!ed) return;
    const err = validate(ed, searchOpts);
    if (err) return setSearchMsg(err);
    setHistory((h) => pushHistory(h, searchOpts));
    const msg = act(ed, searchOpts);
    setSearchMsg(msg);
    if (msg) setNotice(msg);
  };
  const doFindNext = () => withSearch((ed, o) => (findStep(ed, o, 1) ? "" : "見つかりません"));
  const doFindPrev = () => withSearch((ed, o) => (findStep(ed, o, -1) ? "" : "見つかりません"));
  const doReplaceOne = () => withSearch((ed, o) => (replaceOne(ed, o) ? "1件置換しました" : ""));
  const doReplaceAll = () =>
    withSearch((ed, o) => {
      if (o.selOnly && !replaceScope.current) return "対象の選択範囲がありません";
      const n = replaceAll(ed, o, o.selOnly ? replaceScope.current : null);
      return n > 0 ? `${n}件置換しました` : "見つかりませんでした";
    });

  const convert = (fn: (s: string) => string) => {
    const ed = editorRef.current;
    if (ed && convertSelections(ed, fn) === 0) setNotice("文字種変換: 先に範囲を選択してください");
    ed?.focus();
  };

  // ---- 設定ファイル ----
  const exportSettings = async () => {
    const p = await save({
      defaultPath: "ane-editor-jp-settings.json",
      filters: [{ name: "設定ファイル", extensions: ["json"] }],
    });
    if (!p) return;
    try {
      await writeFile(p, serializeSettings(latest.current.settings), "UTF-8", "LF", "off");
      setNotice(`設定を保存しました: ${basename(p)}`);
    } catch (e) {
      showError(e);
    }
  };

  const importSettings = async () => {
    const p = await open({ multiple: false, directory: false, filters: [{ name: "設定ファイル", extensions: ["json"] }] });
    if (typeof p !== "string") return;
    try {
      const { settings: loaded, applied, skipped } = parseSettings((await readFile(p)).text);
      patch(loaded);
      setNotice(`設定を読み込みました（${applied}項目${skipped ? `、無視 ${skipped}項目` : ""}）`);
    } catch (e) {
      showError(e instanceof Error ? e.message : e);
    }
  };

  const resetAllSettings = async () => {
    if (!(await ask("すべての設定を初期状態に戻します。よろしいですか？", { title: "確認", kind: "warning" }))) return;
    const keep = { saveDir: latest.current.settings.saveDir, backupDir: latest.current.settings.backupDir };
    setSettings({ ...DEFAULT_SETTINGS, ...keep });
    setNotice("設定を初期化しました");
  };

  // ---- Grep ----
  const openGrepDialog = () => {
    setGrepError(null);
    setLastQuery((q) => ({ ...q, dir: q.dir || (filePath ? dirname(filePath) : "") }));
    setGrepDialog(true);
  };

  const runGrep = async (q: GrepQuery) => {
    setLastQuery(q);
    setGrepBusy(true);
    setGrepError(null);
    try {
      const r = await grepFiles(q.dir, q.pattern, q.isRegex, q.caseSensitive, q.include, q.exclude);
      setGrepResult(r);
      setGrepPanel(true);
      setGrepDialog(false);
    } catch (e) {
      if (!String(e).includes("キャンセル")) setGrepError(String(e));
    } finally {
      setGrepBusy(false);
    }
  };

  /** 結果パネルの一覧を、テキストファイルに保存する（1行 = パス:行番号: 内容） */
  const saveGrepResult = async () => {
    if (!grepResult) return;
    const st = latest.current.settings;
    let dir = st.saveDir;
    if (!dir) dir = (await getPlaces().catch(() => []))[0]?.path ?? "/";
    const r = await new Promise<{ path: string; ext: string; dir: string } | null>((resolve) =>
      setSavePrompt({ dir, stem: `Grep結果_${lastQuery.pattern.slice(0, 20).replace(/[\\/:*?"<>|]/g, "_")}`, ext: "txt", resolve }),
    );
    if (!r) return;
    const filt = [lastQuery.include && `対象: ${lastQuery.include}`, lastQuery.exclude && `除外: ${lastQuery.exclude}`].filter(Boolean).join(" / ");
    const head = [
      `検索語句: ${lastQuery.pattern}${lastQuery.isRegex ? "（正規表現）" : ""}`,
      `フォルダ: ${lastQuery.dir}${filt ? `　${filt}` : ""}`,
      `${grepResult.hits.length} 件 / ${grepResult.filesScanned} ファイル${grepResult.truncated ? "（上限に達したため打ち切り）" : ""}`,
      "",
    ];
    const body = grepResult.hits.map((h) => `${h.path}:${h.line}: ${h.text.trim()}`);
    try {
      await writeFile(r.path, head.concat(body).join("\n") + "\n", "UTF-8", "LF", "off");
      patch({ saveDir: r.dir });
      setNotice(`Grep結果を保存しました: ${basename(r.path)}`);
    } catch (e) {
      showError(e);
    }
  };

  openPathRef.current = openPath;
  const onSelectHit = (h: GrepHit) => openPath(h.path, h.line);

  // ---- 副作用 ----
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => {
    const r = document.documentElement.style;
    r.setProperty("--ane-link-color", settings.linkColor);
    r.setProperty("--ane-link-deco", settings.linkUnderline ? "underline" : "none");
  }, [settings.linkColor, settings.linkUnderline]);
  useEffect(() => {
    // 選んだフォントを、全角:半角=2:1 にそろえた書体にする（できなければ元のフォントのまま）
    let cancelled = false;
    alignFont(settings.fontName, ++alignSeq.current).then((r) => {
      if (cancelled) return;
      setAligned({ font: settings.fontName, stack: r ? r.stack : null });
    });
    return () => {
      cancelled = true;
    };
  }, [settings.fontName]);
  useEffect(() => scheduleRecoveryRef.current(), [tabs]); // 保存・閉じる等で未保存の状況が変わったら、退避を更新（無くなれば消す）
  useEffect(() => {
    if (settings.preview) setPreviewText(editorRef.current?.getValue() ?? "");
  }, [settings.preview]);
  useEffect(() => {
    // 表示件数を減らしたら履歴も切り詰める
    setRecent((list) => {
      if (list.length <= settings.recentMax) return list;
      const next = list.slice(0, Math.max(0, settings.recentMax));
      saveRecent(next);
      return next;
    });
  }, [settings.recentMax]);
  useEffect(() => wsUpdate.current(), [settings.showFullSpace, settings.showHalfSpace, settings.showTab, settings.showNewline, settings.whitespaceColor, settings.fontName, settings.fontSize, settings.tabSize, wrapCols]);
  useEffect(() => {
    try {
      const { regex, matchCase, word } = searchOpts;
      localStorage.setItem("ane-editor-jp.searchOpts", JSON.stringify({ regex, matchCase, word }));
    } catch {
      // 保存できなくても動作は継続
    }
  }, [searchOpts.regex, searchOpts.matchCase, searchOpts.word]);

  // 自動保存: 保存先のあるファイルが変更されていれば一定間隔で上書き
  useEffect(() => {
    if (!settings.autoSave) return;
    const id = setInterval(() => {
      for (const t of tabsRef.current) if (t.dirty && t.path) saveTo(t.path, true, t.id); // 開いているすべてのファイル
    }, settings.autoSaveSec * 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.autoSave, settings.autoSaveSec]);

  // 折り返し桁・フォント変更後にルーラー位置を再計算
  useEffect(() => {
    const id = requestAnimationFrame(() => editorRef.current && syncMetrics(editorRef.current));
    return () => cancelAnimationFrame(id);
  }, [wrapCols, settings.unit, settings.rows, settings.lineNumbers, settings.preview, settings.previewSync, previewText]);

  useEffect(() => {
    try {
      getCurrentWindow()
        .setTitle(`${dirty ? "● " : ""}${filePath ? basename(filePath) : "無題"} - Ane Editor JP`)
        .catch(() => {});
    } catch {
      // Tauri 外（ブラウザ単体）で開いた場合は無視
    }
  }, [filePath, dirty]);

  useEffect(() => {
    // ネイティブメニューのショートカットと二重に動かないよう、同じ操作は runAction 側で間引く
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey) return;
      const k = e.key.toLowerCase();
      const id =
        k === "n" ? "file.new"
        : k === "o" ? "file.open"
        : k === "s" ? (e.shiftKey ? "file.saveAs" : "file.save")
        : k === "h" || k === "r" ? "search.replace"
        : k === "g" ? (e.shiftKey ? "search.prev" : "search.next")
        : k === "," ? "app.settings"
        : k === "p" ? "file.print"
        : k === "q" ? "app.quit"
        : k === "w" ? "file.close"
        : k === "f" && e.shiftKey ? "search.grep"
        : null;
      if (id) (e.preventDefault(), runAction(id));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onMount: OnMount = (editor) => {
    editorRef.current = editor;
    if (import.meta.env.DEV) {
      // 開発ビルドのみ: 計測・動作確認用の入口
      const w = window as unknown as { __ane?: unknown; __aneDiff?: (a: string, b: string) => void };
      w.__ane = editor;
      w.__aneDiff = (a, b) =>
        setDiff({
          left: { path: "初稿.txt", text: a, encoding: "UTF-8", eol: "LF" },
          right: { path: "校正稿.txt", text: b, encoding: "UTF-8", eol: "LF" },
        });
    }
    editor.getModel()?.setEOL(0 /* LF */);
    const firstModel = editor.getModel();
    if (firstModel) modelsRef.current.set(activeIdRef.current, firstModel); // 最初のタブはエディタ既定のモデル
    offerRecoveryRef.current();
    // 入力・スクロールで多数のイベントが出るので、1フレームに1回へまとめる
    let pending = 0;
    const sync = () => {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        syncMetrics(editor);
      });
    };
    // 空白記号: Monaco が返す文字の座標をもとに canvas へ描く（CSS 疑似要素に頼らないので WebView の差が出ない）。
    // 表示範囲の行だけを走査するので、大きな文書でも軽い。
    let wsPending = 0;
    const updateWs = () => {
      wsPending = 0;
      const cv = wsCanvas.current;
      const model = editor.getModel();
      if (!cv || !model) return;
      const st = latest.current.settings;
      const { width: w, height: h } = editor.getLayoutInfo();
      const dpr = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
        cv.style.width = `${w}px`;
        cv.style.height = `${h}px`;
      }
      const g = cv.getContext("2d")!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      if (!(st.showFullSpace || st.showHalfSpace || st.showTab || st.showNewline)) return;
      g.fillStyle = st.whitespaceColor;
      g.font = `${st.fontSize}px ${buildFontStack(st.fontName)}`;
      g.textBaseline = "middle";
      const halfW = editor.getOption(monaco.editor.EditorOption.fontInfo).typicalHalfwidthCharacterWidth;
      let budget = 4000;
      for (const r of editor.getVisibleRanges()) {
        for (let line = r.startLineNumber; line <= r.endLineNumber; line++) {
          for (const m of model.getLineContent(line).matchAll(/[\u3000 \t]/g)) {
            const kind = m[0] === "\u3000" ? "full" : m[0] === " " ? "half" : "tab";
            if ((kind === "full" && !st.showFullSpace) || (kind === "half" && !st.showHalfSpace) || (kind === "tab" && !st.showTab))
              continue;
            const pos = editor.getScrolledVisiblePosition({ lineNumber: line, column: m.index! + 1 });
            if (!pos || pos.left < -100 || pos.left > w || pos.top < -100 || pos.top > h) continue;
            if (--budget < 0) return;
            // 文字の幅は次の桁との差から求める（タブは位置で幅が変わる）
            const next = editor.getScrolledVisiblePosition({ lineNumber: line, column: m.index! + 2 });
            const cw = next && Math.abs(next.top - pos.top) < 1 && next.left > pos.left ? next.left - pos.left : halfW * (kind === "full" ? 2 : 1);
            const y = pos.top + pos.height / 2;
            if (kind === "tab") {
              g.save();
              g.beginPath();
              g.rect(pos.left, pos.top, cw, pos.height);
              g.clip();
              g.fillText(">" + "·".repeat(40), pos.left, y); // 先頭に > 、残りは · で埋めてタブ幅で切る
              g.restore();
            } else {
              const glyph = kind === "full" ? "□" : "_";
              g.fillText(glyph, pos.left + (cw - g.measureText(glyph).width) / 2, y);
            }
          }
          // 改行記号: 各行の末尾に ↵、文書の最後の行には [EOF]（折り返された行は、最後の表示行の末尾）
          if (st.showNewline) {
            const end = editor.getScrolledVisiblePosition({ lineNumber: line, column: model.getLineMaxColumn(line) });
            if (end && end.left > -100 && end.left < w && end.top > -100 && end.top < h) {
              const isLast = line === model.getLineCount();
              const y = end.top + end.height / 2;
              if (isLast) {
                const prev = g.font;
                g.font = `${Math.round(st.fontSize * 0.78)}px ${buildFontStack(st.fontName)}`;
                g.fillText("[EOF]", end.left + 3, y);
                g.font = prev;
              } else g.fillText("↵", end.left + 3, y);
            }
          }
        }
      }
    };
    const scheduleWs = () => {
      if (!wsPending) wsPending = requestAnimationFrame(updateWs);
    };
    wsUpdate.current = scheduleWs;
    editor.onDidScrollChange(scheduleWs);
    editor.onDidLayoutChange(scheduleWs);
    editor.onDidContentSizeChange(scheduleWs);
    editor.onDidChangeConfiguration(scheduleWs);
    document.fonts?.ready.then(scheduleWs);
    scheduleWs();
    // ---- 打鍵を最優先にするための後回し処理 ----
    // 入力中は Monaco 本体の描画だけを走らせ、状態更新・ルーラー・空白記号・プレビューは
    // 打鍵が一息ついた時にまとめて1回だけ行う（連続入力中は延期し続ける。最大でも MAX_WAIT 後には実行）
    const IDLE_WAIT = 70;
    const MAX_WAIT = 300;
    let flushTimer = 0;
    let firstPendingAt = 0;
    const flush = () => {
      flushTimer = 0;
      firstPendingAt = 0;
      const pos = editor.getPosition();
      startTransition(() => {
        if (pos) setCursor({ line: pos.lineNumber, column: pos.column });
        updateChars(editor);
        syncMetrics(editor);
      });
      updateWs();
    };
    const scheduleFlush = () => {
      const now = performance.now();
      if (!firstPendingAt) firstPendingAt = now;
      window.clearTimeout(flushTimer);
      flushTimer = window.setTimeout(flush, Math.max(0, Math.min(IDLE_WAIT, firstPendingAt + MAX_WAIT - now)));
    };

    // Grep結果を保存したテキストなどの「/パス:行番号:」の行は、ダブルクリック／⌘クリックでそのファイルへ飛ぶ
    editor.onMouseDown((e) => {
      const isJump = e.event.detail === 2 || e.event.metaKey;
      const ln = e.target.position?.lineNumber;
      if (!isJump || !ln) return;
      const m = /^(\/.+?):(\d+):(?:\s|$)/.exec(editor.getModel()?.getLineContent(ln) ?? "");
      if (!m) return;
      e.event.preventDefault();
      void openPathRef.current(m[1], Number(m[2]));
    });
    // 「/パス:行番号:」の行の見た目（色・下線）。見えている行だけを調べるので、大きいファイルでも軽い
    const linkDecos = editor.createDecorationsCollection();
    let linkTimer = 0;
    const refreshLinks = () => {
      const model = editor.getModel();
      if (!model) return linkDecos.clear();
      const out: { range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number }; options: { inlineClassName: string } }[] = [];
      for (const r of editor.getVisibleRanges()) {
        const to = Math.min(model.getLineCount(), r.endLineNumber + 5);
        for (let ln = Math.max(1, r.startLineNumber - 5); ln <= to; ln++) {
          const m = /^\/.+?:\d+:(?=\s|$)/.exec(model.getLineContent(ln));
          if (m) out.push({ range: { startLineNumber: ln, startColumn: 1, endLineNumber: ln, endColumn: m[0].length + 1 }, options: { inlineClassName: "ane-path-link" } });
        }
      }
      linkDecos.set(out);
    };
    const scheduleLinks = () => {
      window.clearTimeout(linkTimer);
      linkTimer = window.setTimeout(refreshLinks, 80);
    };
    editor.onDidChangeModel(scheduleLinks);
    editor.onDidChangeModelContent(scheduleLinks);
    editor.onDidScrollChange(scheduleLinks);
    scheduleLinks();
    editor.onDidChangeCursorPosition(() => {
      anchorMode.current = "cursor";
      lastCursorAt.current = performance.now();
      scheduleFlush();
    });
    editor.onDidChangeCursorSelection((e) => {
      const has = !e.selection.isEmpty();
      if (has !== hasSelectionRef.current) {
        hasSelectionRef.current = has;
        setHasSelection(has);
      }
    });
    let previewTimer = 0;
    editor.onDidChangeModelContent(() => {
      if (latest.current.settings.preview) {
        // 縦書きプレビューは重いので、入力が止まってから更新する
        window.clearTimeout(previewTimer);
        // 文書が大きいほど組み直しが重いので、待ち時間を長くする（15万字で約1.2秒）
        const wait = Math.min(2000, 450 + (editor.getModel()?.getValueLength() ?? 0) / 200);
        previewTimer = window.setTimeout(() => startTransition(() => setPreviewText(editor.getValue())), wait);
      }
      if (!suppressChange.current && !activeTab().dirty) setDirty(true); // 最初の1回だけ状態を更新（毎打鍵の再描画を避ける）
      scheduleRecoveryRef.current();
      scheduleFlush();
    });
    editor.onDidScrollChange(() => {
      // カーソル移動に伴う自動スクロールは無視し、ホイール等による操作だけ「表示の先頭行」基準にする
      if (performance.now() - lastCursorAt.current > 150) anchorMode.current = "scroll";
      sync();
    });
    editor.onDidLayoutChange(sync);
    editor.onDidContentSizeChange(sync);
    editor.onDidChangeConfiguration(sync);
    document.fonts?.ready.then(sync);
    sync();


    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyF, () => runActionRef.current("search.replace"));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyG, () => runActionRef.current("search.next"));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyG, () => runActionRef.current("search.prev"));

    // 文字種変換: 右クリックメニューとショートカット（⌥⌘1〜6）
    CONVERSIONS.forEach((c, i) =>
      editor.addAction({
        id: `ane.convert.${c.id}`,
        label: c.label,
        contextMenuGroupId: "9_convert",
        contextMenuOrder: i,
        precondition: "editorHasSelection",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | (monaco.KeyCode.Digit1 + i)],
        run: (ed) => {
          convertSelections(ed as MonacoEditor, c.fn);
        },
      }),
    );

    // 行単位スクロール: ホイール/トラックパッドを1行ずつの段階的な動きにする
    const el = editor.getContainerDomNode();
    let acc = 0;
    el.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey) return; // ピンチ等は触らない
        e.preventDefault();
        e.stopPropagation();
        const lh = editor.getOption(monaco.editor.EditorOption.lineHeight);
        const unit = e.deltaMode === 1 ? lh : e.deltaMode === 2 ? editor.getLayoutInfo().height : 1;
        let dy = e.deltaY * unit;
        const dx = e.deltaX * unit;
        if (e.shiftKey && dx === 0) {
          editor.setScrollLeft(editor.getScrollLeft() + dy);
          return;
        }
        if (dx) editor.setScrollLeft(editor.getScrollLeft() + dx);
        if (e.deltaMode === 0 && Math.abs(dy) >= 50) dy = Math.sign(dy) * lh * 3; // マウスホイール1ノッチ=3行
        acc += dy;
        const lines = Math.trunc(acc / lh);
        if (lines !== 0) {
          acc -= lines * lh;
          const base = Math.round(editor.getScrollTop() / lh) * lh; // 行境界にそろえる
          editor.setScrollTop(Math.max(0, base + lines * lh));
        }
      },
      { capture: true, passive: false },
    );
    editor.focus();
  };

  // options は参照が変わるたびに再適用されるので、必ず memo 化して折り返し設定を一元管理する
  const options = useMemo<monaco.editor.IStandaloneEditorConstructionOptions>(
    () => ({
      fontFamily: alignedStack ?? buildFontStack(settings.fontName),
      fontSize: settings.fontSize,
      // 入力中のゆれ対策（カーニング等を切る）は CSS 側。fontLigatures に文字列を渡すと Monaco が「等幅ではない」と判定してしまう
      minimap: { enabled: false },
      lineNumbers: visualNumbers ? "off" : "on",
      renderWhitespace: "none", // 空白記号は自前のデコレーションで表示する
      scrollBeyondLastLine: false,
      // Tab キーは空白ではなく本物のタブ文字を入力する（既存ファイルの空白/タブ判定にも左右されない）
      insertSpaces: false,
      detectIndentation: false,
      tabSize: settings.tabSize,
      // 入力・スクロールを軽くするため、コード編集向けの機能はすべて切る
      smoothScrolling: false,
      overviewRulerLanes: 0, // 右端の概要ルーラー（変更のたびに再描画される）は使わない
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      scrollbar: { useShadows: false },
      cursorSmoothCaretAnimation: "off",
      mouseWheelScrollSensitivity: 1,
      quickSuggestions: false,
      suggestOnTriggerCharacters: false,
      acceptSuggestionOnEnter: "off",
      wordBasedSuggestions: "off",
      parameterHints: { enabled: false },
      hover: { enabled: "off" },
      occurrencesHighlight: "off",
      selectionHighlight: false,
      matchBrackets: "never",
      bracketPairColorization: { enabled: false },
      guides: { indentation: false, bracketPairs: false },
      folding: false,
      glyphMargin: false,
      links: false,
      colorDecorators: false,
      lightbulb: { enabled: monaco.editor.ShowLightbulbIconMode.Off },
      stickyScroll: { enabled: false },
      codeLens: false,
      inlayHints: { enabled: "off" },
      renderControlCharacters: false,
      accessibilitySupport: "off",
      automaticLayout: true,
      unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false, nonBasicASCII: false },
      // 全角=2桁・半角=1桁として桁数を計算し、日本語の禁則処理を適用する
      fullwidthCharacterWidth: "twoCells",
      wordBreak: "normal",
      wordWrapBreakAfterCharacters: KINSOKU_NO_LINE_START,
      wordWrapBreakBeforeCharacters: KINSOKU_NO_LINE_END,
      ...(wrapCols === 0
        ? { wordWrap: "off" as const }
        : wrapCols === -1
          ? { wordWrap: "on" as const }
          : { wordWrap: "wordWrapColumn" as const, wordWrapColumn: wrapCols }),
      // 折り返し位置の縦ガイド
      rulers: wrapCols > 0 ? [{ column: wrapCols, color: "#f5b5b5" }] : [],
    }),
    [wrapCols, visualNumbers, settings.fontSize, settings.fontName, settings.tabSize, alignedStack],
  );

  // 配色: Monaco のカスタムテーマに反映（自前描画のルーラー/ガターは props で別途反映）
  const applyTheme = (m: typeof monaco, c: Settings) => {
    m.editor.defineTheme("ane-custom", {
      base: "vs",
      inherit: true,
      rules: [],
      colors: {
        "editor.foreground": c.textColor,
        "editor.background": c.bgColor,
        "editor.lineHighlightBackground": c.cursorLineColor,
        "editor.lineHighlightBorder": c.cursorLineColor,
        "editorLineNumber.foreground": c.lineNumberColor,
        "editorLineNumber.activeForeground": c.activeLineNumberColor,
        "editorCursor.foreground": c.textColor,
        // 差分比較: 紙の校正のような淡い赤（削除）・緑（追加）。文字単位の差は少しだけ濃くする
        "diffEditor.insertedLineBackground": "#2e9e4a1c",
        "diffEditor.insertedTextBackground": "#2e9e4a3d",
        "diffEditor.removedLineBackground": "#d9363e1a",
        "diffEditor.removedTextBackground": "#d9363e3a",
        "diffEditorGutter.insertedLineBackground": "#2e9e4a40",
        "diffEditorGutter.removedLineBackground": "#d9363e40",
        "diffEditor.diagonalFill": "#00000012",
        "diffEditor.border": "#e5e7eb",
        "diffEditor.unchangedRegionBackground": "#f3f4f6",
        "diffEditor.unchangedRegionForeground": "#6b7280",
      },
    });
    m.editor.setTheme("ane-custom");
  };
  useEffect(() => {
    applyTheme(monaco, settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.textColor, settings.bgColor, settings.cursorLineColor, settings.lineNumberColor, settings.activeLineNumberColor]);

  const tabName = (t: TabInfo) => (t.path ? basename(t.path) : "無題");
  const stepTab = (d: 1 | -1) => {
    const ts = tabsRef.current;
    const i = ts.findIndex((t) => t.id === activeIdRef.current);
    if (ts.length > 1 && i >= 0) activateTab(ts[(i + d + ts.length) % ts.length].id);
  };

  // ---- macOS メニューバー ----
  // 操作は id で登録し、ネイティブメニューで選ばれたら id が届く。メニュー本体は仕様(JSON)として Rust へ送る。
  const actions: Record<string, () => void> = {};
  const item = (id: string, label: string, run: () => void, o: Partial<MenuItemSpec> = {}): MenuItemSpec => {
    actions[id] = run;
    return { id, label, ...o };
  };
  const SEP: MenuItemSpec = { separator: true };

  /** メニューからの 元に戻す/やり直し/すべて選択。入力欄にフォーカスがあるときは入力欄に対して行う */
  const textCommand = (cmd: "undo" | "redo" | "selectAll") => {
    const el = document.activeElement as HTMLElement | null;
    if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA") && !el.closest(".monaco-editor")) {
      document.execCommand(cmd);
    } else {
      editorRef.current?.focus();
      editorRef.current?.trigger("menu", cmd, null);
    }
  };

  const recentItems: MenuItemSpec[] =
    recent.length === 0
      ? [{ id: "file.recent.none", label: "（履歴なし）", disabled: true }]
      : recent.slice(0, settings.recentMax).map((p, i) =>
          item(`file.recent.${i}`, `${basename(p)} — ${dirname(p).replace(/^\/Users\/[^/]+/, "~")}`, () => openPath(p)),
        );

  const menuSpec: MenuSpec[] = [
    {
      label: "Ane Editor JP",
      items: [
        { native: "about", label: "Ane Editor JP について" },
        SEP,
        item("app.settings", "設定…", () => setSettingsOpen(true), { accelerator: "CmdOrCtrl+," }),
        SEP,
        // OS 標準の終了項目は未保存の確認を通らないので、アプリ側の処理に差し替える
        item("app.quit", "Ane Editor JP を終了", () => requestQuitRef.current(), { accelerator: "CmdOrCtrl+Q" }),
      ],
    },
    {
      label: "ファイル",
      items: [
        item("file.new", "新規作成", doNew, { accelerator: "CmdOrCtrl+N" }),
        item("file.open", "開く…", doOpen, { accelerator: "CmdOrCtrl+O" }),
        ...(settings.recentMax > 0
          ? [
              {
                label: "最近使ったファイル",
                items: [...recentItems, SEP, item("file.recent.clear", "履歴を消去", clearRecent, { disabled: recent.length === 0 })],
              } as MenuItemSpec,
            ]
          : []),
        SEP,
        item("file.save", "保存", () => (diff ? void diffRef.current?.saveAll() : void doSave()), { accelerator: "CmdOrCtrl+S" }),
        item("file.saveAs", "名前を付けて保存…", () => doSaveAs(), { accelerator: "CmdOrCtrl+Shift+S" }),
        SEP,
        item("file.saveClose", "保存して閉じる", doSaveAndClose),
        item("file.close", "閉じる", doClose, { accelerator: "CmdOrCtrl+W" }),
        SEP,
        {
          label: "文字コードを指定して開き直す",
          disabled: !filePath,
          items: (["UTF-8", "Shift_JIS", "EUC-JP"] as const).map((enc) =>
            item(`file.reopen.${enc}`, enc, () => reopenWithEncoding(enc), { checked: encoding.startsWith(enc) }),
          ),
        },
        item("file.openBackup", "バックアップから開く…", openFromBackup),
        SEP,
        item("file.diff", "ファイル差分比較（Diff）…", doDiff),
        SEP,
        item("file.print", "プリント…", openPrint, { accelerator: "CmdOrCtrl+P" }),
      ],
    },
    {
      label: "編集",
      items: [
        item("edit.undo", "取り消す", () => textCommand("undo"), { accelerator: "CmdOrCtrl+Z" }),
        item("edit.redo", "やり直す", () => textCommand("redo"), { accelerator: "CmdOrCtrl+Shift+Z" }),
        SEP,
        { native: "cut", label: "切り取り" },
        { native: "copy", label: "コピー" },
        { native: "paste", label: "貼り付け" },
        item("edit.selectAll", "すべてを選択", () => textCommand("selectAll"), { accelerator: "CmdOrCtrl+A" }),
        SEP,
        {
          label: "文字種変換（選択範囲）",
          items: CONVERSIONS.map((c, i) => item(`conv.${c.id}`, c.label, () => convert(c.fn), { accelerator: `CmdOrCtrl+Alt+${i + 1}` })),
        },
        SEP,
        item("edit.hardWrap", "桁折りで改行を入れる…", openHardWrap, { accelerator: "CmdOrCtrl+Alt+7" }),
        item("edit.joinLines", "改行を連結", joinBlock, { accelerator: "CmdOrCtrl+Alt+8" }),
      ],
    },
    {
      label: "検索",
      items: [
        item("search.replace", "検索・置換…", openReplace, { accelerator: "CmdOrCtrl+H" }),
        item("search.next", "次を検索", () => (searchOpts.find ? doFindNext() : openReplace()), { accelerator: "CmdOrCtrl+G" }),
        item("search.prev", "前を検索", () => (searchOpts.find ? doFindPrev() : openReplace()), { accelerator: "CmdOrCtrl+Shift+G" }),
        SEP,
        item("search.grep", "Grep 検索…", openGrepDialog, { accelerator: "CmdOrCtrl+Shift+F" }),
        item("search.grepPanel", "Grep 結果パネル", () => setGrepPanel((v) => !v), { checked: grepPanel }),
      ],
    },
    {
      label: "表示",
      items: [
        item("view.wrap", "折り返す", toggleWrap, { checked: settings.wrap !== 0 }),
        SEP,
        item("view.ruler", "ルーラー", () => patch({ ruler: !settings.ruler }), { checked: settings.ruler }),
        item("view.toolbar", "ツールバー", () => patch({ toolbar: !settings.toolbar }), { checked: settings.toolbar }),
        SEP,
        item("view.preview", "縦書きプレビュー", () => patch({ preview: !settings.preview }), { checked: settings.preview }),
        item("view.previewGrid", "マス目（原稿用紙）", () => patch({ previewGrid: !settings.previewGrid }), {
          checked: settings.previewGrid,
          disabled: !settings.preview,
        }),
        SEP,
        {
          label: "空白の表示",
          items: [
            item("view.ws.full", "全角空白 □", () => patch({ showFullSpace: !settings.showFullSpace }), { checked: settings.showFullSpace }),
            item("view.ws.half", "半角空白 _", () => patch({ showHalfSpace: !settings.showHalfSpace }), { checked: settings.showHalfSpace }),
            item("view.ws.tab", "タブ >", () => patch({ showTab: !settings.showTab }), { checked: settings.showTab }),
            item("view.ws.nl", "改行 ↵", () => patch({ showNewline: !settings.showNewline }), { checked: settings.showNewline }),
          ],
        },
        {
          label: "行番号",
          items: [
            item("view.ln.logical", "論理行（エディタ式）", () => patch({ lineNumbers: "logical" }), { checked: !visualNumbers }),
            item("view.ln.visual", "表示行（折り返し1行＝1番号）", () => patch({ lineNumbers: "visual" }), { checked: visualNumbers }),
          ],
        },
      ],
    },
    {
      label: "ウィンドウ",
      items: [
        { native: "minimize", label: "しまう" },
        { native: "maximize", label: "拡大/縮小" },
        { native: "fullscreen", label: "フルスクリーン" },
        ...(tabs.length > 1
          ? [
              SEP,
              item("tab.next", "次のタブ", () => stepTab(1), { accelerator: "Ctrl+Tab" }),
              item("tab.prev", "前のタブ", () => stepTab(-1), { accelerator: "Ctrl+Shift+Tab" }),
              SEP,
              ...tabs.map((t, i) => item(`tab.go.${i}`, `${t.dirty ? "● " : ""}${tabName(t)}`, () => activateTab(t.id), { checked: t.id === activeId })),
            ]
          : []),
      ],
    },
  ];

  // 最新の操作表を保持。ネイティブメニューとキー操作の両方から呼ばれても、同じ操作は250ms以内に1回だけ実行する
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const lastRun = useRef<Record<string, number>>({});
  const runAction = (id: string) => {
    const now = performance.now();
    if (now - (lastRun.current[id] ?? -1e9) < 250) return;
    lastRun.current[id] = now;
    actionsRef.current[id]?.();
  };
  const runActionRef = useRef(runAction);
  runActionRef.current = runAction;
  if (import.meta.env.DEV) (window as unknown as { __aneRun?: (id: string) => void }).__aneRun = (id) => runActionRef.current(id); // 開発時の確認用

  useEffect(() => {
    let off: (() => void) | undefined;
    listen<string>("menu-action", (e) => runActionRef.current(e.payload))
      .then((f) => (off = f))
      .catch(() => {}); // Tauri 外（ブラウザ単体）では何もしない
    return () => off?.();
  }, []);

  // 終了前の確認: ウィンドウを閉じる／⌘Q／Dock の「終了」。未保存の変更があれば 保存・破棄・キャンセル を選ばせる
  const quitting = useRef(false);
  const requestQuit = async () => {
    if (quitting.current) return; // 確認ダイアログの二重表示を防ぐ
    quitting.current = true;
    try {
      // 差分画面を開いているときは、まずそちらの未保存を確認する
      if (diff && !(await diffRef.current?.requestClose())) return;
      if (await resolveAllDirty()) {
        await clearRecovery().catch(() => {}); // 確認を済ませて終了するので、退避は不要
        await exitApp();
      }
    } finally {
      quitting.current = false;
    }
  };
  /** ✕ ボタン: ファイルを開いている（または入力がある）間は「ファイルを閉じる」。空の無題なら、アプリを終了する */
  const onWindowClose = async () => {
    if (diff) {
      await diffRef.current?.requestClose(); // 差分画面を開いている間の ✕ は、差分画面を閉じる
      return;
    }
    const only = tabsRef.current.length === 1 && !latest.current.filePath && !latest.current.dirty && (editorRef.current?.getValue().length ?? 0) === 0;
    if (only) await requestQuit();
    else await doClose();
  };
  const onWindowCloseRef = useRef(onWindowClose);
  onWindowCloseRef.current = onWindowClose;
  const requestQuitRef = useRef(requestQuit);
  requestQuitRef.current = requestQuit;
  useEffect(() => {
    const offs: (() => void)[] = [];
    let cancelled = false;
    const keep = (p: Promise<() => void>) =>
      p.then((f) => (cancelled ? f() : offs.push(f))).catch(() => {}); // Tauri 外（ブラウザ単体）では何もしない
    keep(listen("quit-requested", () => requestQuitRef.current()));
    try {
      keep(
        getCurrentWindow().onCloseRequested((e) => {
          e.preventDefault(); // ウィンドウは勝手に閉じず、下の onWindowClose で振る舞いを決める
          onWindowCloseRef.current();
        }),
      );
    } catch {
      // Tauri 外
    }
    return () => {
      cancelled = true;
      offs.forEach((f) => f());
    };
  }, []);

  // 外から開く: Finder でのダブルクリック（関連付け）・Dock アイコン／ウィンドウへのドロップ。
  // 起動時の復元確認が済んでから、届いた順に1つずつ既存の openPath で開く（開いた後は通常どおり上書き保存できる）
  useEffect(() => {
    const queue: string[] = [];
    let running = false;
    let again = false;
    let disposed = false;
    const drain = async () => {
      if (running) {
        again = true; // 開いている最中に届いた分は、今の処理の最後に拾う
        return;
      }
      running = true;
      try {
        while (!disposed && (!recoveryReady.current || !editorRef.current)) await new Promise((r) => setTimeout(r, 100));
        do {
          again = false;
          queue.push(...(await takePendingFiles().catch(() => [] as string[])));
          while (!disposed && queue.length) await openPathRef.current(queue.shift()!);
        } while (!disposed && again);
      } finally {
        running = false;
      }
    };
    const offs: (() => void)[] = [];
    const keep = (p: Promise<() => void>) =>
      p.then((f) => (disposed ? f() : offs.push(f))).catch(() => {}); // Tauri 外（ブラウザ単体）では何もしない
    keep(listen("open-files", () => void drain()));
    try {
      keep(
        getCurrentWebview().onDragDropEvent(async (e) => {
          if (e.payload.type !== "drop" || e.payload.paths.length === 0) return;
          queue.push(...(await filterFiles(e.payload.paths).catch(() => [] as string[])));
          void drain();
        }),
      );
    } catch {
      // Tauri 外
    }
    void drain(); // 起動前にダブルクリックされた分
    return () => {
      disposed = true;
      offs.forEach((f) => f());
    };
  }, []);

  // 状態（チェック・最近使ったファイル等）が変わったらメニューバーを作り直す
  const menuJson = JSON.stringify(menuSpec);
  useEffect(() => {
    const t = window.setTimeout(() => setMenu(menuSpec).catch(() => {}), 80);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuJson]);

  return (
    <div className="h-full flex flex-col bg-white text-gray-900">
      {settings.toolbar && (
        <Toolbar
          wrapOn={settings.wrap !== 0}
          grepOpen={grepPanel}
          onNew={doNew}
          onOpen={doOpen}
          onSave={doSave}
          onSaveAs={() => doSaveAs()}
          onGrep={openGrepDialog}
          onToggleGrepPanel={() => setGrepPanel((v) => !v)}
          onToggleWrap={toggleWrap}
          onHardWrap={openHardWrap}
          onJoin={joinBlock}
        />
      )}
      {tabs.length > 1 && (
        <TabBar
          tabs={tabs.map((t) => ({ id: t.id, name: tabName(t), path: t.path, dirty: t.dirty }))}
          activeId={activeId}
          onActivate={activateTab}
          onClose={closeTab}
          onNew={doNew}
        />
      )}
      <div className="px-4 h-[22px] flex items-center text-[11px] text-black/45 bg-white truncate">
        {dirty ? "● " : ""}
        {filePath ?? "無題"}
      </div>
      {settings.ruler && (
        <Ruler m={metrics} unit={settings.unit} wrapCols={wrapCols} color={settings.rulerColor} bgColor={settings.rulerBgColor} offset={visualNumbers ? GUTTER_WIDTH : 0} />
      )}
      <div className="flex-1 min-h-0 flex">
        {visualNumbers && (
          <LineGutter
            m={metrics}
            st={{
              fontSize: Math.max(9, settings.fontSize - 1),
              fontFamily: buildFontStack(settings.fontName),
              bg: settings.bgColor,
              color: settings.lineNumberColor,
              activeColor: settings.activeLineNumberColor,
              activeBg: settings.cursorLineColor,
            }}
          />
        )}
        <div className="flex-1 min-w-0 relative">
          <Editor
            defaultLanguage="plaintext"
            defaultValue=""
            theme="ane-custom"
            beforeMount={(m) => applyTheme(m as typeof monaco, settings)}
            onMount={onMount}
            options={options}
          />
          <PageGuides m={metrics} rows={settings.rows} />
          <canvas ref={wsCanvas} className="absolute left-0 top-0 pointer-events-none" />
          {replaceOpen && (
            <ReplacePanel
              opts={searchOpts}
              history={history}
              message={searchMsg}
              hasScope={hasSelection || replaceScope.current !== null}
              onChange={changeSearchOpts}
              onNext={doFindNext}
              onPrev={doFindPrev}
              onReplace={doReplaceOne}
              onReplaceAll={doReplaceAll}
              onClose={() => {
                setReplaceOpen(false);
                editorRef.current?.focus();
              }}
            />
          )}
        </div>
        {settings.preview && (
          <VerticalPreview
            text={previewText}
            grid={settings.previewGrid}
            perLine={Math.floor(wrapCols / 2)}
            rows={settings.rows}
            fontSize={settings.fontSize}
            textColor={settings.textColor}
            bgColor={settings.bgColor}
            anchor={previewAnchor}
            sync={settings.previewSync}
            onToggleSync={() => patch({ previewSync: !settings.previewSync })}
            onToggleGrid={() => patch({ previewGrid: !settings.previewGrid })}
            onClose={() => patch({ preview: false })}
          />
        )}
      </div>
      {grepPanel && (
        <GrepPanel
          root={lastQuery.dir}
          pattern={lastQuery.pattern}
          result={grepResult}
          busy={grepBusy}
          onSelect={onSelectHit}
          onSave={saveGrepResult}
          onClose={() => setGrepPanel(false)}
        />
      )}
      <StatusBar
        line={visualNumbers ? metrics.cursorVisualLine + 1 : cursor.line}
        column={
          visualNumbers && metrics.cursorX !== null
            ? Math.max(1, Math.round((metrics.cursorX - metrics.contentLeft + metrics.scrollLeft) / metrics.halfW) + 1)
            : cursor.column
        }
        chars={chars}
        visualLines={metrics.visualLines}
        page={settings.rows > 0 ? Math.floor(metrics.cursorVisualLine / settings.rows) + 1 : 1}
        wrapCols={wrapCols}
        rows={settings.rows}
        notice={notice}
        encoding={encoding}
        eol={eol}
        onHardWrap={openHardWrap}
        onJoin={joinBlock}
        onEncoding={(e) => patchTab(activeIdRef.current, { encoding: e, dirty: true })}
        onEol={(e) => patchTab(activeIdRef.current, { eol: e, dirty: true })}
      />
      {hardWrapCtx && (
        <HardWrapDialog
          source={hardWrapCtx.source}
          scopeLabel={hardWrapCtx.label}
          initialChars={settings.hardWrapChars > 1 ? settings.hardWrapChars : settings.wrap > 0 ? Math.floor(wrapCols / 2) : 18}
          tabSize={settings.tabSize}
          onSubmit={(chars, reflow) => {
            const text = hardWrap(reflow ? joinLines(hardWrapCtx.source) : hardWrapCtx.source, chars, settings.tabSize);
            replaceBlock(hardWrapCtx.range, text);
            patch({ hardWrapChars: chars }); // 次回の初期値として覚える
            setNotice(`${chars}字×${text.split("\n").length}行 に改行を入れました`);
            setHardWrapCtx(null);
          }}
          onCancel={() => {
            setHardWrapCtx(null);
            editorRef.current?.focus();
          }}
        />
      )}
      {printCtx && (
        <PrintDialog
          text={printCtx.text}
          selection={printCtx.selection}
          fileName={printCtx.name}
          fontName={settings.fontName}
          wrapCols={wrapCols}
          tabSize={settings.tabSize}
          onClose={() => {
            setPrintCtx(null);
            window.setTimeout(() => editorRef.current?.focus(), 0); // 閉じたら、すぐ文字を打てるようにエディタへ戻す
          }}
        />
      )}
      {diffPick && (
        <DiffPickDialog
          initialLeft={diffPick.left}
          initialRight={diffPick.right}
          currentPath={filePath}
          defaultDir={filePath ? dirname(filePath) : settings.saveDir}
          busy={diffPick.busy}
          error={diffPick.error}
          onSubmit={runDiff}
          onCancel={() => setDiffPick(null)}
        />
      )}
      {diff && (
        <DiffView
          ref={diffRef}
          onSaveFile={saveDiffSide}
          left={diff.left}
          right={diff.right}
          fontName={settings.fontName}
          fontSize={settings.fontSize}
          onSwap={() => setDiff({ left: diff.right, right: diff.left })}
          onClose={() => {
            setDiff(null);
            window.setTimeout(() => editorRef.current?.focus(), 0);
          }}
        />
      )}
      {savePrompt && (
        <SaveDialog
          initialDir={savePrompt.dir}
          initialName={savePrompt.stem}
          initialExt={savePrompt.ext}
          onSubmit={(path, ext, dir) => {
            savePrompt.resolve({ path, ext, dir });
            setSavePrompt(null);
          }}
          onCancel={() => {
            savePrompt.resolve(null);
            setSavePrompt(null);
          }}
        />
      )}
      {settingsOpen && <SettingsDialog fontAligned={aligned && aligned.font === settings.fontName ? aligned.stack !== null : null} settings={settings} recentCount={recent.length} onClearRecent={clearRecent} onExport={exportSettings} onImport={importSettings} onResetAll={resetAllSettings} onChange={patch} onClose={() => setSettingsOpen(false)} />}
      {grepDialog && (
        <GrepDialog
          initial={lastQuery}
          busy={grepBusy}
          error={grepError}
          presets={parseGrepPresets(settings.grepPresets)}
          onPresetsChange={(p) => patch({ grepPresets: JSON.stringify(p) })}
          onSubmit={runGrep}
          onClose={() => {
            if (grepBusy) cancelGrep();
            setGrepDialog(false);
          }}
        />
      )}
    </div>
  );
}
