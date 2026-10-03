import { KINSOKU_NO_LINE_END, KINSOKU_NO_LINE_START } from "./kinsoku";

// マス目表示用: 全角側の禁則文字だけを使う（ASCII の記号や空白は対象外）
const cjkOnly = (s: string) => new Set([...s].filter((c) => c.charCodeAt(0) > 0x7f));
const NO_START = cjkOnly(KINSOKU_NO_LINE_START); // 行頭に来てはいけない（、。」など）
const NO_END = cjkOnly(KINSOKU_NO_LINE_END); // 行末に来てはいけない（「（など）

/** マス目の1マス。off は元テキスト内の位置（UTF-16 オフセット）。空きマスは ch="" / off=-1 */
export interface Cell {
  ch: string;
  off: number;
}

export interface GridLayout {
  cols: Cell[][];
  starts: number[]; // 各列の先頭の元テキスト位置（空行の列は行頭の位置）。エディタとの位置合わせに使う
}

const BLANK: Cell = { ch: "", off: -1 };

/**
 * テキストを「1列 = perLine マス」の原稿用紙に割り付ける。
 * 論理行ごとに改行し、列が埋まったら次の列へ。行頭禁則は追い出し（直前の1字ごと次の列へ）、
 * 行末禁則は開き括弧を次の列の先頭へ送る。
 */
export function layoutGrid(text: string, perLine: number): GridLayout {
  const size = Math.max(3, perLine);
  const cols: Cell[][] = [];
  const starts: number[] = [];
  let base = 0; // 現在の論理行の先頭オフセット
  for (const line of text.split("\n")) {
    let col: Cell[] = [];
    const flush = () => {
      const first = col.find((c) => c.off >= 0);
      starts.push(first ? first.off : base);
      while (col.length < size) col.push(BLANK);
      cols.push(col);
      col = [];
    };
    let off = base;
    for (const ch of [...line.replace(/\t/g, "　")]) {
      const cell: Cell = { ch, off };
      off += ch.length;
      if (col.length === size) {
        if (NO_START.has(ch)) {
          const last = col.pop()!; // 追い出し
          flush();
          col = [last];
        } else flush();
      }
      if (col.length === size - 1 && NO_END.has(ch)) flush(); // 行末禁則: 空きマスを残して次の列へ
      col.push(cell);
    }
    flush(); // 段落の終わり（空行も1列の空白列になる）
    base += line.length + 1;
  }
  return { cols, starts };
}

/** starts（昇順）の中で offset 以下の最後の列の番号 */
export function columnOf(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}
