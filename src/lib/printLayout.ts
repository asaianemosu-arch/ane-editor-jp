import { KINSOKU_NO_LINE_END, KINSOKU_NO_LINE_START } from "./kinsoku";

// ---------- 用紙 ----------
export interface Paper {
  id: string;
  label: string;
  w: number; // 縦向きの幅 (mm)
  h: number; // 縦向きの高さ (mm)
}
export const PAPERS: Paper[] = [
  { id: "A4", label: "A4 (210×297mm)", w: 210, h: 297 },
  { id: "A5", label: "A5 (148×210mm)", w: 148, h: 210 },
  { id: "A3", label: "A3 (297×420mm)", w: 297, h: 420 },
  { id: "B5", label: "B5 (182×257mm)", w: 182, h: 257 },
  { id: "B4", label: "B4 (257×364mm)", w: 257, h: 364 },
  { id: "Letter", label: "レター (216×279mm)", w: 215.9, h: 279.4 },
];

export interface PrintSettings {
  paper: string;
  landscape: boolean;
  marginTop: number; // mm
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
  mode: "horizontal" | "vertical"; // 横書き / 縦書き
  fontSizePt: number; // 0 = 自動（桁折りの文字数が用紙に収まる大きさ）
  lineHeight: number; // 行間（文字サイズの倍率）
  followWrap: boolean; // エディタの桁折り設定（1行の文字数）に合わせる
  lineNumbers: boolean; // 横書きの行番号
  header: "none" | "filename";
  footer: "none" | "page" | "pageTotal";
  scope: "all" | "selection";
}

export const DEFAULT_PRINT: PrintSettings = {
  paper: "A4",
  landscape: false,
  marginTop: 20,
  marginBottom: 20,
  marginLeft: 20,
  marginRight: 20,
  mode: "horizontal",
  fontSizePt: 0,
  lineHeight: 1.7,
  followWrap: true,
  lineNumbers: false,
  header: "filename",
  footer: "pageTotal",
  scope: "all",
};

const KEY = "ane.print";
export const loadPrint = (): PrintSettings => {
  try {
    return { ...DEFAULT_PRINT, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULT_PRINT;
  }
};
export const savePrint = (s: PrintSettings) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 保存できなくても動作は継続
  }
};

// ---------- 折り返し ----------
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹯＀-｠￠-￦\u{20000}-\u{3ffff}]/u;
/** 表示幅（半角=1、全角=2） */
export const charWidth = (ch: string) => (WIDE.test(ch) ? 2 : 1);

const cjk = (s: string) => new Set([...s].filter((c) => c.charCodeAt(0) > 0x7f));
const NO_START = cjk(KINSOKU_NO_LINE_START);
const NO_END = cjk(KINSOKU_NO_LINE_END);

const WORD = /[A-Za-z0-9]/; // 単語を構成する半角英数字

export interface Row {
  text: string;
  lineNo: number | null; // 論理行の最初の行にだけ番号を付ける
}

/**
 * テキストを cols（半角=1桁）で折り返して表示行にする。画面（エディタ）と同じく全角=2桁として数え、
 * 行頭禁則（、。」など）は直前の1字ごと次の行へ送り、行末禁則（「（など）は次の行の頭へ送る。
 * タブは tabSize の倍数の桁まで空白で展開する。
 */
export function wrapRows(text: string, cols: number, tabSize = 4): Row[] {
  const max = Math.max(4, Math.floor(cols));
  const rows: Row[] = [];
  text.split("\n").forEach((line, i) => {
    let cur: string[] = [];
    let w = 0;
    // 行番号は「この論理行の最初の行」にだけ付ける
    let first = true;
    const push = () => {
      rows.push({ text: cur.join(""), lineNo: first ? i + 1 : null });
      first = false;
      cur = [];
      w = 0;
    };
    for (const raw of [...line]) {
      const parts = raw === "\t" ? " ".repeat(tabSize - (w % tabSize)) : raw;
      for (const ch of parts) {
        const cw = charWidth(ch);
        if (w + cw > max) {
          if (NO_START.has(ch) && cur.length > 0) {
            const last = cur.pop()!; // 追い出し
            push();
            cur = [last];
            w = charWidth(last);
          } else if (WORD.test(ch) && cur.length > 0 && WORD.test(cur[cur.length - 1])) {
            // 英単語の途中では折らない（単語の先頭で折る）。あとで「連結」しても単語が壊れない。
            // 1行に収まらないほど長い単語だけは、やむを得ず途中で折る
            let start = cur.length;
            while (start > 0 && WORD.test(cur[start - 1])) start--;
            if (start > 0) {
              const word = cur.splice(start);
              push();
              cur = word;
              w = word.reduce((a, c) => a + charWidth(c), 0);
            } else push();
          } else push();
        }
        if (w + cw === max && NO_END.has(ch)) push(); // 行末に開き括弧を残さない
        cur.push(ch);
        w += cw;
      }
    }
    push(); // 論理行の終わり（空行も1行になる）
  });
  return rows;
}

// ---------- レイアウト ----------
const PT_MM = 25.4 / 72;

export interface Layout {
  pageW: number; // mm（向きを反映）
  pageH: number;
  contentW: number;
  contentH: number;
  fontPt: number;
  lineMm: number; // 1行（縦書きでは1列）の幅 mm
  cols: number; // 1行の桁数（半角=1）
  rowsPerPage: number; // 横書き: 1ページの行数 / 縦書き: 1ページの列数
  gutterMm: number; // 行番号欄の幅（横書き）
  pages: Row[][];
  totalRows: number;
}

/** 文字サイズ(pt)を 1em あたりの半角の幅の比 halfRatio（BIZ UD ゴシック等は 0.5）で扱う */
export function layoutPrint(text: string, st: PrintSettings, opts: { wrapCols: number; tabSize: number; halfRatio: number }): Layout {
  const paper = PAPERS.find((p) => p.id === st.paper) ?? PAPERS[0];
  const pageW = st.landscape ? paper.h : paper.w;
  const pageH = st.landscape ? paper.w : paper.h;
  const contentW = Math.max(20, pageW - st.marginLeft - st.marginRight);
  const contentH = Math.max(20, pageH - st.marginTop - st.marginBottom);
  const vertical = st.mode === "vertical";
  const wrapChars = st.followWrap && opts.wrapCols > 0 ? opts.wrapCols : 0; // 半角の桁数
  const r = opts.halfRatio;
  const ln = !vertical && st.lineNumbers ? 5 : 0; // 行番号欄（半角5桁ぶん）
  // 1行（縦書きは1列）の長さ: 横書きは幅、縦書きは高さ
  const along = vertical ? contentH : contentW;

  let fontPt = st.fontSizePt;
  let cols: number;
  if (fontPt <= 0) {
    // 自動: 桁折りが設定されていれば、その桁数が用紙にちょうど収まる大きさ。無ければ 10.5pt
    if (wrapChars > 0) fontPt = Math.min(36, Math.max(6, along / PT_MM / (vertical ? wrapChars / 2 : r * (wrapChars + ln))));
    else fontPt = 10.5;
  }
  const emMm = fontPt * PT_MM;
  if (vertical) {
    const fit = Math.floor((along / emMm) * 2); // 半角換算の桁数（全角=2）
    cols = wrapChars > 0 ? Math.min(wrapChars, fit) : fit;
  } else {
    const fit = Math.floor((along - ln * r * emMm) / (r * emMm));
    cols = wrapChars > 0 ? Math.min(wrapChars, fit) : fit;
  }
  const lineMm = emMm * st.lineHeight;
  const across = vertical ? contentW : contentH; // 行が積み重なる方向の長さ
  const rowsPerPage = Math.max(1, Math.floor(across / lineMm));

  const rows = wrapRows(text, cols, opts.tabSize);
  const pages: Row[][] = [];
  for (let i = 0; i < rows.length; i += rowsPerPage) pages.push(rows.slice(i, i + rowsPerPage));
  if (pages.length === 0) pages.push([]);
  return { pageW, pageH, contentW, contentH, fontPt, lineMm, cols, rowsPerPage, gutterMm: ln * r * emMm, pages, totalRows: rows.length };
}
