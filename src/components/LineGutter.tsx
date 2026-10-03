import type { Metrics } from "./Ruler";

export const GUTTER_WIDTH = 52;

/** 表示行（折り返した1行ごと）に連番を振る行番号ガター。Monaco の行番号は論理行専用のため自前で描画する。 */
interface Style {
  fontSize: number;
  fontFamily: string;
  bg: string;
  color: string;
  activeColor: string;
  activeBg: string;
}

export default function LineGutter({ m, st }: { m: Metrics; st: Style }) {
  if (m.lineH <= 0) return null;
  const first = Math.floor(m.scrollTop / m.lineH);
  const last = Math.min(m.visualLines - 1, Math.ceil((m.scrollTop + m.height) / m.lineH));
  const rows: number[] = [];
  for (let i = first; i <= last; i++) rows.push(i);

  return (
    <div
      className="relative shrink-0 overflow-hidden border-r border-gray-200"
      style={{ width: GUTTER_WIDTH, background: st.bg, color: st.color, fontSize: st.fontSize, fontFamily: st.fontFamily }}
    >
      {rows.map((i) => (
        <div
          key={i}
          className="absolute left-0 right-0 pr-2 text-right"
          style={{
            top: i * m.lineH - m.scrollTop,
            height: m.lineH,
            lineHeight: `${m.lineH}px`,
            ...(i === m.cursorVisualLine ? { color: st.activeColor, background: st.activeBg } : {}),
          }}
        >
          {i + 1}
        </div>
      ))}
    </div>
  );
}
