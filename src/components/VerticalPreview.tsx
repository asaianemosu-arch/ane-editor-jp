import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { columnOf, layoutGrid } from "../lib/vertical";

interface Props {
  text: string;
  grid: boolean;
  perLine: number; // マス目表示の1列あたりのマス数（0 以下なら既定値を使用）
  rows: number; // 1ページの列数（0 でページ区切りなし）
  fontSize: number;
  textColor: string;
  bgColor: string;
  anchor: { offset: number; cursor: number }; // エディタの表示位置とカーソル位置（文字オフセット）
  sync: boolean;
  onToggleSync: () => void;
  onToggleGrid: () => void;
  onClose: () => void;
}

const DEFAULT_PER_LINE = 20;
// これより大きい文書は、表示位置の前後だけを組む（全体を組むと、7万字で約6秒止まる）
const WINDOW_LIMIT = 30000;
const WINDOW_HALF = 10000;
const WINDOW_MARGIN = 3000;
const MINCHO = '"Hiragino Mincho ProN", "Yu Mincho", "BIZ UDMincho", serif';

/**
 * 縦書きの本文を整える。
 * - 1〜2桁の半角数字は縦中横（横並びで1マスに収める）にする。
 * - 記号・絵文字（× ÷ ± ° ※ ✖️ ★ ☆ など）は「縦に立てる」。そのままだと横向きの基準線に乗って、中心線からずれる。
 */
const SPECIAL =
  /((?<![0-9])[0-9]{1,2}(?![0-9]))|([\u2190-\u21ff])|([\u00d7\u00f7\u00b1\u00b0\u00a7\u00b6\u2020\u2021\u2022\u2030\u203b\u2200-\u22ff\u2600-\u27bf\u2b00-\u2bff\u{1f000}-\u{1faff}][\ufe0e\ufe0f]?)/gu;

/** 縦書きでは矢印も文字と一緒に回る（→ は下向き ↓）。描画エンジンの違いに左右されないよう、明示的に90度回す */
export const ARROW = /[\u2190-\u21ff]/u;
export const rotatedArrowStyle: React.CSSProperties = {
  display: "inline-block",
  width: "1em",
  height: "1em",
  lineHeight: 1,
  textAlign: "center",
  writingMode: "horizontal-tb",
  transform: "rotate(90deg)",
};
export function withTateChuYoko(text: string) {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(SPECIAL)) {
    const i = m.index ?? 0;
    if (i > last) out.push(<Fragment key={k++}>{text.slice(last, i)}</Fragment>);
    if (m[1] !== undefined) {
      out.push(
        <span key={k++} style={{ textCombineUpright: "all" }}>
          {m[1]}
        </span>,
      );
    } else if (m[2] !== undefined) {
      out.push(
        <span key={k++} style={rotatedArrowStyle}>
          {m[2]}
        </span>,
      );
    } else {
      out.push(
        <span key={k++} style={{ textOrientation: "upright" }}>
          {m[3]}
        </span>,
      );
    }
    last = i + m[0].length;
  }
  if (last < text.length) out.push(<Fragment key={k++}>{text.slice(last)}</Fragment>);
  return out;
}

/** 横書きエディタの内容を縦書きで表示する読み取り専用パネル */
function VerticalPreviewImpl({ text: fullText, grid, perLine, rows, fontSize, textColor, bgColor, anchor, sync, onToggleSync, onToggleGrid, onClose }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // 大きな文書は、全体を縦書きに組むと数秒〜止まるので、表示位置（カーソルまたは見ている位置）の前後だけを組む。
  // 範囲は行の区切りでそろえ、位置が範囲の端に近づいたら、その位置を中心に取り直す
  const winRef = useRef<{ start: number; end: number } | null>(null);
  const windowed = fullText.length > WINDOW_LIMIT;
  const win = (() => {
    const len = fullText.length;
    if (len <= WINDOW_LIMIT) {
      winRef.current = null;
      return { start: 0, end: len };
    }
    const a = Math.min(Math.max(0, anchor.offset), len);
    const w = winRef.current;
    const keep = w && w.end <= len && a >= w.start && a <= w.end && (w.start === 0 || a >= w.start + WINDOW_MARGIN) && (w.end === len || a <= w.end - WINDOW_MARGIN);
    if (keep) return w;
    const from = Math.max(0, a - WINDOW_HALF);
    const to = Math.min(len, a + WINDOW_HALF);
    const start = from === 0 ? 0 : fullText.lastIndexOf("\n", from - 1) + 1;
    const nl = fullText.indexOf("\n", to);
    const next = { start, end: nl < 0 ? len : nl };
    winRef.current = next;
    return next;
  })();
  const text = useMemo(() => fullText.slice(win.start, win.end), [fullText, win.start, win.end]);

  // マウスホイール（縦方向）を、縦書きの進行方向（右→左）へのスクロールに変換する
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; // 横スクロールはそのまま
      if (el.scrollHeight > el.clientHeight + 1 && !grid) return; // 縦にもあふれる場合は通常のスクロール
      e.preventDefault();
      el.scrollLeft -= e.deltaY; // 縦書きでは scrollLeft は 0（右端）から負の方向へ進む
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [grid]);

  const S = Math.round(fontSize * 1.7); // マスの一辺(px)
  const lineColor = "rgba(190, 80, 80, 0.45)";
  const layout = useMemo(() => (grid ? layoutGrid(text, perLine > 0 ? perLine : DEFAULT_PER_LINE) : { cols: [], starts: [] }), [grid, text, perLine]);
  const { cols, starts } = layout;

  const flowRef = useRef<HTMLDivElement>(null);
  const textNodes = useRef<{ node: Text; start: number }[]>([]);
  const markedCell = useRef<HTMLElement | null>(null);
  // 通常表示のカーソル位置の強調。ブラウザ標準の強調表示(CSS Highlight API)は、縦書きに回転/縦向きの指定が混ざると
  // WebKit で位置を誤って描くことがあるため、文字の位置から計算した四角を重ねる
  const [mark, setMark] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  // 本文は text が変わったときだけ組み直す（強調の四角を動かしても、全文を作り直さない）
  const body = useMemo(() => withTateChuYoko(text.replace(/\t/g, "　")), [text]);

  // 通常表示: テキストノードの一覧（元テキスト位置つき）を作る。縦中横の span もテキストの並びは元と同じ
  useEffect(() => {
    textNodes.current = [];
    if (grid || !flowRef.current) return;
    const walker = document.createTreeWalker(flowRef.current, NodeFilter.SHOW_TEXT);
    let pos = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      textNodes.current.push({ node: n as Text, start: pos });
      pos += (n as Text).length;
    }
  }, [text, grid]);

  // エディタの位置に合わせてスクロールし、カーソル位置の文字を強調する
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    /** 元テキスト位置 offset の文字の画面上の矩形と、強調用の要素/範囲を返す */
    const locate = (docOffset: number): { rect: DOMRect; mark?: HTMLElement; range?: Range } | null => {
      const offset = docOffset - win.start; // 全体の位置 → 表示している範囲の中の位置
      if (offset < 0 || offset > text.length) return null;
      if (grid) {
        const col = el.querySelector<HTMLElement>(`[data-col="${columnOf(starts, offset)}"]`);
        if (!col) return null;
        // 列の中で offset 以下の最後のマス（列に文字がなければ列そのもの）
        let best: HTMLElement | null = null;
        for (const c of col.querySelectorAll<HTMLElement>("[data-off]")) {
          if (Number(c.dataset.off) <= offset && Number(c.dataset.off) >= 0) best = c;
        }
        const target = best ?? col;
        return { rect: target.getBoundingClientRect(), mark: best ?? undefined };
      }
      const nodes = textNodes.current;
      if (nodes.length === 0) return null;
      let lo = 0;
      let hi = nodes.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (nodes[mid].start <= offset) lo = mid;
        else hi = mid - 1;
      }
      const { node, start } = nodes[lo];
      let k = Math.min(offset - start, node.length);
      for (const i of [k, k - 1]) {
        if (i < 0 || i >= node.length) continue;
        const r = document.createRange();
        r.setStart(node, i);
        r.setEnd(node, i + 1);
        const rect = r.getClientRects()[0];
        if (rect && rect.width + rect.height > 0) return { rect, range: r };
      }
      return { rect: node.parentElement!.getBoundingClientRect() };
    };

    // カーソル位置の文字を強調
    if (markedCell.current) markedCell.current.style.background = "";
    markedCell.current = null;
    const cur = locate(anchor.cursor);
    if (cur?.mark) {
      cur.mark.style.background = "rgba(250, 204, 21, 0.6)";
      markedCell.current = cur.mark;
    }
    if (!grid && cur && flowRef.current) {
      const fr = flowRef.current.getBoundingClientRect();
      const r = cur.rect;
      setMark(r.width > 0 && r.height > 0 ? { left: r.left - fr.left, top: r.top - fr.top, width: r.width, height: r.height } : null);
    } else setMark(null);

    if (!sync) return;
    const target = anchor.offset === anchor.cursor ? cur : locate(anchor.offset);
    if (!target) return;
    const box = el.getBoundingClientRect();
    // 縦書きは右から左へ進む。基準位置を右寄り(約75%)に置き、これから読む部分が左側に見えるようにする
    el.scrollLeft += target.rect.left + target.rect.width / 2 - (box.left + box.width * 0.75);
    if (target.rect.top < box.top + 16 || target.rect.bottom > box.bottom - 16) {
      el.scrollTop += target.rect.top + target.rect.height / 2 - (box.top + box.height / 2);
    }
  }, [anchor.offset, anchor.cursor, sync, grid, text, starts, win.start]);

  return (
    <div className="w-[42%] min-w-[300px] shrink-0 flex flex-col border-l border-gray-300" style={{ background: bgColor }}>
      <div className="flex items-center gap-3 px-3 py-1 bg-gray-100 border-b border-gray-300 text-[11px] text-gray-700">
        <span className="font-semibold">縦書きプレビュー</span>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={grid} onChange={onToggleGrid} />
          マス目
        </label>
        <label className="flex items-center gap-1" title="エディタのスクロール・カーソルに合わせて表示位置を動かす">
          <input type="checkbox" checked={sync} onChange={onToggleSync} />
          連動
        </label>
        {windowed && <span className="text-gray-500">大きな文書のため、表示位置の前後だけを表示しています</span>}
        {grid && perLine <= 0 && <span className="text-gray-500">折り返し桁数を設定すると、1行の文字数に合わせます（今は{DEFAULT_PER_LINE}字）</span>}
        <span className="flex-1" />
        <button onClick={onClose} className="px-1.5 hover:bg-gray-200 rounded" aria-label="閉じる">
          ✕
        </button>
      </div>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-auto select-text" style={{ direction: "rtl" }}>
        {grid ? (
          <div className="flex" style={{ width: "max-content", padding: 16, direction: "rtl" }}>
            {cols.map((col, i) => {
              const pageStart = rows > 0 && i > 0 && i % rows === 0;
              return (
                <div key={i} data-col={i} className="flex flex-col" style={{ marginLeft: pageStart ? 22 : -1 }}>
                  {col.map((cell, j) => (
                    <div
                      key={j}
                      data-off={cell.off}
                      className="flex items-center justify-center"
                      style={{ width: S, height: S, border: `1px solid ${lineColor}`, marginTop: j === 0 ? 0 : -1, boxSizing: "border-box" }}
                    >
                      {cell.ch && ARROW.test(cell.ch) ? (
                        <span style={{ ...rotatedArrowStyle, fontFamily: MINCHO, fontSize: Math.round(S * 0.76), color: textColor }}>{cell.ch}</span>
                      ) : (
                        cell.ch && (
                        <span
                          style={{
                            writingMode: "vertical-rl",
                            // 列を右から左へ並べるための direction:rtl がセルに引き継がれると、括弧が鏡像に反転する（Unicode の仕様）。
                            // セルの中は左から右に戻す
                            direction: "ltr",
                            // 英数字は縦に立てる。かな・漢字・句読点・長音は縦書き用の字形に任せる
                            textOrientation: /[!-~\u00d7\u00f7\u00b1\u00b0\u00a7\u00b6\u2020\u2021\u2022\u2030\u203b\u2200-\u22ff\u2600-\u27bf\u2b00-\u2bff\u{1f000}-\u{1faff}]/u.test(cell.ch) ? "upright" : "mixed",
                            fontFamily: MINCHO,
                            fontSize: Math.round(S * 0.76),
                            lineHeight: 1,
                            color: textColor,
                          }}
                        >
                          {cell.ch}
                        </span>
                        )
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        ) : (
          <div
            ref={flowRef}
            style={{
              direction: "ltr",
              writingMode: "vertical-rl",
              textOrientation: "mixed",
              lineBreak: "strict",
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              fontFamily: MINCHO,
              fontSize: fontSize + 2,
              lineHeight: 1.9,
              color: textColor,
              height: "100%",
              boxSizing: "border-box",
              padding: "20px 24px",
              width: "max-content",
              marginLeft: "auto",
              position: "relative",
            }}
          >
            {body}
            {mark && (
              <div
                aria-hidden
                style={{ position: "absolute", left: mark.left, top: mark.top, width: mark.width, height: mark.height, background: "rgba(250, 204, 21, 0.55)", mixBlendMode: "multiply", pointerEvents: "none" }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// 親（App）が再描画されるたびに全文を縦書きで組み直さないよう、関係する値が変わった時だけ描画する
const VerticalPreview = memo(
  VerticalPreviewImpl,
  (a, b) =>
    a.text === b.text &&
    a.grid === b.grid &&
    a.perLine === b.perLine &&
    a.rows === b.rows &&
    a.fontSize === b.fontSize &&
    a.textColor === b.textColor &&
    a.bgColor === b.bgColor &&
    a.sync === b.sync &&
    a.anchor.offset === b.anchor.offset &&
    a.anchor.cursor === b.anchor.cursor,
);
export default VerticalPreview;
