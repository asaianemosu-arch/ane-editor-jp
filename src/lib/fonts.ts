// 候補フォント。全角は常に2桁幅で描画されるため、半角が等幅であれば和文は何を後ろに付けても桁が揃う。
export const FONT_PRESETS: { name: string; label: string }[] = [
  { name: "BIZ UDGothic", label: "BIZ UDゴシック（読みやすい）" },
  { name: "Osaka-Mono", label: "Osaka－等幅" },
  { name: "ui-monospace", label: "SF Mono（字数の目盛りがずれます）" },
  { name: "Menlo", label: "Menlo" },
  { name: "Monaco", label: "Monaco" },
  { name: "Andale Mono", label: "Andale Mono" },
  { name: "PT Mono", label: "PT Mono" },
  { name: "Courier New", label: "Courier New" },
  { name: "HackGen", label: "HackGen" },
  { name: "UDEV Gothic", label: "UDEV Gothic" },
  { name: "PlemolJP", label: "PlemolJP" },
  { name: "Myrica M", label: "Myrica M" },
  { name: "JetBrains Mono", label: "JetBrains Mono" },
  { name: "Source Code Pro", label: "Source Code Pro" },
];

export const DEFAULT_FONT = "BIZ UDGothic";

// 選んだフォントに無い文字の代替
const FALLBACK = '"BIZ UDGothic", "Hiragino Kaku Gothic ProN", Menlo, monospace';

export const buildFontStack = (name: string) =>
  `${name === "ui-monospace" ? "ui-monospace, \"SF Mono\"" : `"${name.replace(/"/g, "")}"`}, ${FALLBACK}`;

/** フォントがインストール済みか: 実在しないフォント名は後続フォールバックと同じ幅になることを利用して判定 */
export function isFontInstalled(name: string): boolean {
  if (name === "ui-monospace") return true;
  const cv = document.createElement("canvas").getContext("2d");
  if (!cv) return true;
  const sample = "mmmmmmmmmmlli,あいう漢字WWW";
  const width = (family: string) => {
    cv.font = `72px ${family}`;
    return cv.measureText(sample).width;
  };
  const q = `"${name}"`;
  return width(`${q}, monospace`) !== width("monospace") || width(`${q}, serif`) !== width("serif");
}

/** 英数字が等幅か（i と m と W の幅が等しい）。未インストール名は後続フォールバックの幅になる */
export function isMonospaced(name: string): boolean {
  const cv = document.createElement("canvas").getContext("2d");
  if (!cv) return true;
  cv.font = `40px "${name.replace(/"/g, "")}", serif`;
  const w = (t: string) => cv.measureText(t).width;
  return Math.abs(w("iiiiiiii") - w("mmmmmmmm")) < 0.5 && Math.abs(w("WWWWWWWW") - w("iiiiiiii")) < 0.5;
}
