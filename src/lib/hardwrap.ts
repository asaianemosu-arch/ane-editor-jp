import { wrapRows } from "./printLayout";

/**
 * 実際の改行を入れて、1行 chars 字（全角=2桁・半角=1桁）に整える。
 * 行頭禁則（、。」など）は直前の1字ごと次の行へ送り、行末禁則（「（など）は次の行の頭へ送る。
 * 空行は残す。chars は全角換算の字数。
 */
export function hardWrap(text: string, chars: number, tabSize = 4): string {
  return wrapRows(text, chars * 2, tabSize)
    .map((r) => r.text)
    .join("\n");
}

const WORDISH = /[A-Za-z0-9]/;

/**
 * 段落の中の改行を取り除いて1行にする（「連結」）。空行は段落の区切りとして残す。
 * 英数字どうしがつながる場合だけ、単語がくっつかないよう半角空白を1つ入れる。
 */
export function joinLines(text: string): string {
  const out: string[] = [];
  let cur: string | null = null;
  for (const line of text.split("\n")) {
    if (line.trim() === "") {
      if (cur !== null) out.push(cur);
      cur = null;
      out.push(line);
    } else if (cur === null) {
      cur = line;
    } else {
      const both = WORDISH.test(cur.slice(-1)) && WORDISH.test(line.trimStart().slice(0, 1));
      cur += both ? ` ${line.trimStart()}` : line;
    }
  }
  if (cur !== null) out.push(cur);
  return out.join("\n");
}

/** 字数×行数の表記（例: 18字×3行）。最後の行が短くてもその行を数える */
export const describe = (text: string, chars: number) => {
  const rows = text.split("\n").length;
  return `${chars}字×${rows}行`;
};
