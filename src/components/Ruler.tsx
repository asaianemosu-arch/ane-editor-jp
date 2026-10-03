import { useEffect, useRef } from "react";
import type { WrapUnit } from "../lib/settings";

export interface Metrics {
  contentLeft: number; // エディタ左端から本文開始位置まで(px)
  halfW: number; // 半角1桁の幅(px)
  lineH: number;
  scrollTop: number;
  scrollLeft: number;
  width: number;
  height: number;
  cursorX: number | null; // エディタ左端基準のカーソルX(px)
  visualLines: number; // 折り返し後の総表示行数
  cursorVisualLine: number; // 0始まり
}

export const RULER_HEIGHT = 22;

interface Props {
  m: Metrics;
  unit: WrapUnit;
  wrapCols: number; // 半角桁。0以下は折り返しガイドなし
  color: string;
  bgColor: string;
  offset: number; // エディタ左側に別ガターがある場合の幅(px)
}

/** Monaco のフォント実測値(halfW)と本文開始位置(contentLeft)から目盛りを描く。 */
export default function Ruler({ m, unit, wrapCols, offset, color, bgColor }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv || m.width <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round((m.width + offset) * dpr);
    cv.height = RULER_HEIGHT * dpr;
    const g = cv.getContext("2d")!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, m.width + offset, RULER_HEIGHT);

    const step = m.halfW * (unit === "char" ? 2 : 1); // 1目盛り = 全角1文字 or 半角1桁
    const x0 = offset + m.contentLeft - m.scrollLeft;

    g.strokeStyle = color;
    g.fillStyle = color;
    g.font = '10px -apple-system, "Hiragino Sans", sans-serif';
    g.textBaseline = "top";
    g.lineWidth = 1;
    g.beginPath();
    for (let k = 0; ; k++) {
      const x = Math.round(x0 + k * step) + 0.5;
      if (x > m.width + offset) break;
      if (x < 0) continue;
      const len = k % 10 === 0 ? 10 : k % 5 === 0 ? 7 : 3;
      g.moveTo(x, RULER_HEIGHT);
      g.lineTo(x, RULER_HEIGHT - len);
      if (k > 0 && k % 10 === 0) g.fillText(String(k), x + 2, 1);
    }
    g.stroke();

    // 折り返し位置
    if (wrapCols > 0) {
      const x = Math.round(x0 + wrapCols * m.halfW) + 0.5;
      g.strokeStyle = "#ef4444";
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, RULER_HEIGHT);
      g.stroke();
    }

    // カーソル位置
    if (m.cursorX !== null && m.cursorX >= 0 && m.cursorX <= m.width) {
      const x = Math.round(offset + m.cursorX) + 0.5;
      g.fillStyle = "#2563eb";
      g.strokeStyle = "#2563eb";
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, RULER_HEIGHT);
      g.stroke();
      g.beginPath();
      g.moveTo(x - 4, RULER_HEIGHT - 6);
      g.lineTo(x + 4, RULER_HEIGHT - 6);
      g.lineTo(x, RULER_HEIGHT);
      g.fill();
    }
  }, [m, unit, wrapCols, offset, color]);

  return (
    <canvas
      ref={ref}
      style={{ width: m.width + offset, height: RULER_HEIGHT, background: bgColor }}
      className="block border-b border-gray-300"
    />
  );
}
