// 全角:半角=2:1 にそろえた書体を作る。
// 英数字(半角)は、選んだフォントを 0.5em 幅に縮尺し（@font-face の size-adjust）、日本語は 1em 幅の日本語フォントで受ける。
// こうすると、どの等幅フォントを選んでも、字数のルーラー・折り返し・禁則が、実際の文字位置とぴったり合う。

const JP_FALLBACKS = ["BIZ UDGothic", "Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic", "Osaka"];

// システム書体は local() で呼ぶ名前が違うものがある
const LOCAL_NAMES: Record<string, string[]> = {
  "ui-monospace": ["SFMono-Regular", "SF Mono"],
  Menlo: ["Menlo-Regular", "Menlo"],
  Monaco: ["Monaco"],
  "Osaka-Mono": ["Osaka-Mono", "Osaka−等幅"],
};

const ctx = () => document.createElement("canvas").getContext("2d");
const widthRatio = (family: string, text: string) => {
  const g = ctx();
  if (!g) return 0;
  g.font = `100px ${family}`;
  return g.measureText(text).width / 100 / [...text].length;
};

/** 英数字がすべて同じ幅（等幅）か */
const isLatinMono = (family: string) => {
  const w = ["i", "m", "W", "0", "l", "."].map((c) => widthRatio(family, c));
  return Math.max(...w) - Math.min(...w) < 0.005;
};

const localList = (names: string[]) => names.map((n) => `local("${n}")`).join(", ");

let styleEl: HTMLStyleElement | null = null;

export interface AlignedFont {
  stack: string; // font-family に指定する値
  latinScale: number; // 英数字に掛けた縮尺(%)
  note: string;
}

/**
 * name のフォントで、全角:半角=2:1 の書体を作って登録する。返した stack を Monaco の fontFamily に渡す。
 * 毎回違う別名にする（Monaco は同じ名前だと測り直さないため）。作れなければ null（元のフォントのまま使う）
 */
export async function alignFont(name: string, seq: number): Promise<AlignedFont | null> {
  try {
    const latinNames = LOCAL_NAMES[name] ?? [name];
    const latinRatio = widthRatio(`"${latinNames[0]}", monospace`, "0");
    if (!latinRatio || !isLatinMono(`"${latinNames[0]}", monospace`)) return null; // 英数字が等幅でないフォントは対象外
    const jpName = JP_FALLBACKS.find((f) => widthRatio(`"${f}", serif`, "あ") > 0 && Math.abs(widthRatio(`"${f}", serif`, "あ") - widthRatio("serif", "あ")) >= 0) ?? JP_FALLBACKS[0];
    const jpRatio = widthRatio(`"${jpName}", serif`, "あ") || 1; // 日本語の1字の幅(em)
    const latin = `ane-lat-${seq}`;
    const cjk = `ane-jp-${seq}`;
    const latinScale = (0.5 / latinRatio) * 100; // 英数字を 0.5em にする縮尺
    const jpScale = (1 / jpRatio) * 100; // 日本語を 1em にする縮尺（通常は 100%）
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "ane-aligned-fonts";
      document.head.appendChild(styleEl);
    }
    styleEl.textContent += `
@font-face { font-family: "${latin}"; src: ${localList(latinNames)}; size-adjust: ${latinScale.toFixed(3)}%; unicode-range: U+0020-007E, U+00A0-00FF; }
@font-face { font-family: "${cjk}"; src: ${localList(JP_FALLBACKS)}; size-adjust: ${jpScale.toFixed(3)}%; }
`;
    // 片方ずつ読み込んで、どちらが失敗したか分かるようにする（local() で見つからない書体は NetworkError になる）
    const loaded = async (fam: string, ch: string) => {
      try {
        return (await document.fonts.load(`16px "${fam}"`, ch)).length > 0;
      } catch {
        return false;
      }
    };
    const [latinOk, cjkOk] = [await loaded(latin, "0"), await loaded(cjk, "あ")];
    if (!latinOk) return null; // 英数字の書体を local() で呼び出せない（システム書体など）
    const stack = cjkOk ? `"${latin}", "${cjk}", monospace` : `"${latin}", "${jpName}", monospace`;
    // 実際に 2:1 になったか確かめる
    const half = widthRatio(stack, "0");
    const full = widthRatio(stack, "あ");
    if (Math.abs(full - 2 * half) > 0.01) return null;
    return { stack, latinScale, note: `英数字 ${latinScale.toFixed(1)}% / 日本語 ${jpScale.toFixed(1)}%（${jpName}）` };
  } catch {
    return null;
  }
}
