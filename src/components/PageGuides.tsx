import type { Metrics } from "./Ruler";

/** ページ境界（rows 表示行ごと）に薄い破線とページ番号を重ねる。クリックは素通し。 */
export default function PageGuides({ m, rows }: { m: Metrics; rows: number }) {
  if (rows <= 0 || m.lineH <= 0) return null;
  const pageH = rows * m.lineH;
  const first = Math.max(1, Math.floor(m.scrollTop / pageH));
  const guides: number[] = [];
  for (let k = first; k * pageH - m.scrollTop < m.height; k++) guides.push(k);

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {guides.map((k) => (
        <div
          key={k}
          className="absolute left-0 right-0 border-t border-dashed border-amber-500/60"
          style={{ top: k * pageH - m.scrollTop }}
        >
          <span className="absolute right-3 -top-px text-[10px] leading-none px-1 bg-amber-100/80 text-amber-700 rounded-b">
            {k + 1}ページ
          </span>
        </div>
      ))}
    </div>
  );
}
