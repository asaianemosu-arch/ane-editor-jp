import * as monaco from "monaco-editor";

type Editor = monaco.editor.IStandaloneCodeEditor;

export interface SearchOpts {
  find: string;
  replace: string;
  regex: boolean;
  matchCase: boolean;
  word: boolean;
  selOnly: boolean;
}

const separators = (ed: Editor, o: SearchOpts) =>
  o.word ? ed.getOption(monaco.editor.EditorOption.wordSeparators) : null;

/** 置換文字列の展開。正規表現時のみ $1 $& $$ と \n \t を解釈する */
function expand(m: monaco.editor.FindMatch, o: SearchOpts): string {
  if (!o.regex) return o.replace;
  return o.replace
    .replace(/\\([nt\\])/g, (_, c) => (c === "n" ? "\n" : c === "t" ? "\t" : "\\"))
    .replace(/\$(\$|&|\d{1,2})/g, (_, g: string) => {
      if (g === "$") return "$";
      const i = g === "&" ? 0 : Number(g);
      return m.matches?.[i] ?? "";
    });
}

/** 検索語句の検証。問題があればメッセージを返す */
export function validate(ed: Editor, o: SearchOpts): string | null {
  if (!o.find) return "検索文字列を入力してください";
  try {
    ed.getModel()?.findMatches(o.find, false, o.regex, o.matchCase, separators(ed, o), false, 1);
  } catch (e) {
    return `検索条件が不正です: ${e}`;
  }
  return null;
}

export function findStep(ed: Editor, o: SearchOpts, dir: 1 | -1): boolean {
  const model = ed.getModel();
  if (!model) return false;
  const sel = ed.getSelection()!;
  const sep = separators(ed, o);
  const m =
    dir > 0
      ? model.findNextMatch(o.find, sel.getEndPosition(), o.regex, o.matchCase, sep, false)
      : model.findPreviousMatch(o.find, sel.getStartPosition(), o.regex, o.matchCase, sep, false);
  if (!m) return false;
  ed.setSelection(m.range);
  ed.revealRangeInCenterIfOutsideViewport(m.range);
  return true;
}

/** 選択が一致箇所そのものなら置換して次へ。そうでなければ次を選択するだけ。戻り値: 置換したか */
export function replaceOne(ed: Editor, o: SearchOpts): boolean {
  const model = ed.getModel();
  const sel = ed.getSelection();
  if (!model || !sel) return false;
  if (!sel.isEmpty()) {
    const cur = model.findMatches(o.find, sel, o.regex, o.matchCase, separators(ed, o), o.regex, 1)[0];
    if (cur && cur.range.equalsRange(sel)) {
      const text = expand(cur, o);
      const end = model.getPositionAt(model.getOffsetAt(cur.range.getStartPosition()) + text.length);
      ed.executeEdits("replace", [{ range: cur.range, text }], [new monaco.Selection(end.lineNumber, end.column, end.lineNumber, end.column)]);
      findStep(ed, o, 1);
      return true;
    }
  }
  findStep(ed, o, 1);
  return false;
}

/** 一括置換。scope があればその範囲内のみ。戻り値: 置換件数 */
export function replaceAll(ed: Editor, o: SearchOpts, scope: monaco.IRange | null): number {
  const model = ed.getModel();
  if (!model) return 0;
  const sep = separators(ed, o);
  const limit = Number.MAX_SAFE_INTEGER;
  const matches = scope
    ? model.findMatches(o.find, scope, o.regex, o.matchCase, sep, o.regex, limit)
    : model.findMatches(o.find, false, o.regex, o.matchCase, sep, o.regex, limit);
  if (matches.length === 0) return 0;
  ed.pushUndoStop(); // まとめて1回の「元に戻す」にする
  ed.executeEdits(
    "replace-all",
    matches.map((m) => ({ range: m.range, text: expand(m, o) })),
  );
  ed.pushUndoStop();
  return matches.length;
}

/** 選択範囲すべてに変換を適用。戻り値: 変換した選択数（0=選択なし） */
export function convertSelections(ed: Editor, fn: (s: string) => string): number {
  const model = ed.getModel();
  const sels = ed.getSelections()?.filter((s) => !s.isEmpty()) ?? [];
  if (!model || sels.length === 0) return 0;
  const startOffset = model.getOffsetAt(sels[0].getStartPosition());
  const edits = sels.map((s) => ({ range: s, text: fn(model.getValueInRange(s)) }));
  ed.pushUndoStop();
  ed.executeEdits("convert", edits);
  ed.pushUndoStop();
  if (sels.length === 1) {
    // 変換後の範囲を選択したままにする（続けて別の変換を掛けられる）
    const len = edits[0].text.length;
    const a = model.getPositionAt(startOffset);
    const b = model.getPositionAt(startOffset + len);
    ed.setSelection(new monaco.Selection(a.lineNumber, a.column, b.lineNumber, b.column));
  }
  return sels.length;
}

const HISTORY_KEY = "ane-editor-jp.searchHistory";
const MAX_HISTORY = 20;

export interface History {
  find: string[];
  replace: string[];
}

export function loadHistory(): History {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "null");
    if (h) return { find: h.find ?? [], replace: h.replace ?? [] };
  } catch {
    // 破損時は空から
  }
  return { find: [], replace: [] };
}

export function pushHistory(h: History, o: SearchOpts): History {
  const add = (list: string[], v: string) => (v ? [v, ...list.filter((x) => x !== v)].slice(0, MAX_HISTORY) : list);
  const next = { find: add(h.find, o.find), replace: add(h.replace, o.replace) };
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // 保存できなくても動作は継続
  }
  return next;
}
