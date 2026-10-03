// 文字種変換（純関数）

// 半角カナ U+FF61〜FF9F と、同じ並びの全角（濁点・半濁点は単独の ゛゜）
const HALF_KANA = "｡｢｣､･ｦｧｨｩｪｫｬｭｮｯｰｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝﾞﾟ";
const FULL_KANA = "。「」、・ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン゛゜";

const VOICED_BASE = "カキクケコサシスセソタチツテトハヒフヘホ"; // +1 で濁音
const SEMIVOICED_BASE = "ハヒフヘホ"; // +2 で半濁音
const VOICED = "ガギグゲゴザジズゼゾダヂヅデドバビブベボ";
const SEMIVOICED = "パピプペポ";

const halfToFullKana = new Map<string, string>([...HALF_KANA].map((c, i) => [c, FULL_KANA[i]]));
const fullToHalfKana = new Map<string, string>([...FULL_KANA].map((c, i) => [c, HALF_KANA[i]]));

const shift = (c: string, d: number) => String.fromCharCode(c.charCodeAt(0) + d);

/** 半角 → 全角（英数字・記号・スペース・カタカナ） */
export function toFullWidth(s: string): string {
  const src = [...s];
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const code = c.charCodeAt(0);
    if (code >= 0x21 && code <= 0x7e) out += shift(c, 0xfee0);
    else if (c === " ") out += "　";
    else if (halfToFullKana.has(c)) {
      const full = halfToFullKana.get(c)!;
      const next = src[i + 1];
      if (next === "ﾞ" && full === "ウ") (out += "ヴ"), i++;
      else if (next === "ﾞ" && VOICED_BASE.includes(full)) (out += shift(full, 1)), i++;
      else if (next === "ﾟ" && SEMIVOICED_BASE.includes(full)) (out += shift(full, 2)), i++;
      else out += full;
    } else out += c;
  }
  return out;
}

/** 全角 → 半角（英数字・記号・スペース・カタカナ） */
export function toHalfWidth(s: string): string {
  let out = "";
  for (const c of s) {
    const code = c.charCodeAt(0);
    if (code >= 0xff01 && code <= 0xff5e) out += shift(c, -0xfee0);
    else if (c === "　") out += " ";
    else if (c === "ヴ") out += "ｳﾞ";
    else if (VOICED.includes(c)) out += fullToHalfKana.get(shift(c, -1)) + "ﾞ";
    else if (SEMIVOICED.includes(c)) out += fullToHalfKana.get(shift(c, -2)) + "ﾟ";
    else out += fullToHalfKana.get(c) ?? c;
  }
  return out;
}

export const toLower = (s: string) => s.toLowerCase();
export const toUpper = (s: string) => s.toUpperCase();

/** ひらがな → カタカナ（ゝゞ → ヽヾ を含む） */
export const toKatakana = (s: string) =>
  s.replace(/[ぁ-ゖゝゞ]/g, (c) => shift(c, 0x60));

/** カタカナ → ひらがな（ヽヾ → ゝゞ を含む。ー・ は変えない） */
export const toHiragana = (s: string) =>
  s.replace(/[ァ-ヶヽヾ]/g, (c) => shift(c, -0x60));

export interface Conversion {
  id: string;
  label: string;
  fn: (s: string) => string;
}

export const CONVERSIONS: Conversion[] = [
  { id: "toFull", label: "半角 → 全角", fn: toFullWidth },
  { id: "toHalf", label: "全角 → 半角", fn: toHalfWidth },
  { id: "toLower", label: "大文字 → 小文字", fn: toLower },
  { id: "toUpper", label: "小文字 → 大文字", fn: toUpper },
  { id: "toKata", label: "ひらがな → カタカナ", fn: toKatakana },
  { id: "toHira", label: "カタカナ → ひらがな", fn: toHiragana },
];
