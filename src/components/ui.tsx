import { useEffect, useState, type ReactNode } from "react";

export const ACCENT = "#0a64e8";

// ---------- macOS「システム設定」風の部品 ----------

/** グループ（見出し＋白いカード）。行は薄い線で区切る */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      {title && <h3 className="px-1 pb-1.5 text-[12px] font-semibold text-black/45">{title}</h3>}
      <div className="rounded-xl bg-white ring-1 ring-black/[0.07] divide-y divide-black/[0.06]">{children}</div>
    </section>
  );
}

/** 行: 左に項目名と説明、右にコントロール */
export function Row({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 px-4 py-2.5 min-h-[44px]">
      <div className="min-w-0">
        <div className="text-[13px]">{label}</div>
        {hint && <div className="mt-0.5 text-[11.5px] leading-snug text-black/45">{hint}</div>}
      </div>
      <div className="flex items-center gap-2 shrink-0">{children}</div>
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className="relative w-[38px] h-[22px] rounded-full transition-colors cursor-default shrink-0"
      style={{ background: on ? ACCENT : "rgba(0,0,0,0.18)" }}
    >
      <span className="absolute top-[2px] h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-all" style={{ left: on ? 18 : 2 }} />
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex p-0.5 rounded-lg bg-black/[0.06]">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`px-3 h-6 rounded-md text-[12px] cursor-default transition-colors ${value === o.value ? "bg-white shadow-[0_1px_2px_rgba(0,0,0,0.15)] font-medium" : "text-black/60 hover:text-black/80"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const popupBg = "popup-arrow";

export function Popup(p: { value: string; onChange: (v: string) => void; children: ReactNode; disabled?: boolean; width?: string }) {
  return (
    <select
      value={p.value}
      disabled={p.disabled}
      onChange={(e) => p.onChange(e.target.value)}
      className={`h-7 rounded-md bg-white ring-1 ring-black/15 shadow-sm pl-2.5 pr-7 text-[12.5px] appearance-none cursor-default outline-none focus:ring-2 focus:ring-[#0a64e8]/50 disabled:opacity-40 ${popupBg} ${p.width ?? ""}`}
    >
      {p.children}
    </select>
  );
}

export const btn = "h-7 px-3 rounded-md bg-white ring-1 ring-black/15 shadow-sm text-[12.5px] cursor-default hover:bg-black/[0.03] active:bg-black/[0.07] disabled:opacity-40 disabled:hover:bg-white";

/** 入力途中の文字列を保持し、範囲内の整数になったら確定する数値欄 */
export function NumberField(p: { value: number; min: number; max: number; onCommit: (n: number) => void; disabled?: boolean; unit?: string }) {
  const [text, setText] = useState(String(p.value));
  useEffect(() => setText(String(p.value)), [p.value]);
  return (
    <span className="flex items-center gap-1.5">
      <input
        type="number"
        min={p.min}
        max={p.max}
        value={text}
        disabled={p.disabled}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== "" && Number.isInteger(n) && n >= p.min && n <= p.max) p.onCommit(n);
        }}
        className="h-7 w-[64px] rounded-md bg-white ring-1 ring-black/15 shadow-sm px-2 text-right text-[12.5px] outline-none focus:ring-2 focus:ring-[#0a64e8]/50 disabled:opacity-40"
      />
      {p.unit && <span className="text-[12.5px] text-black/55">{p.unit}</span>}
    </span>
  );
}

/** 丸い色見本。クリックでカラーピッカー */
export function Swatch({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-[12px] text-black/60 cursor-default" title={label}>
      <span className="relative w-[22px] h-[22px] rounded-full ring-1 ring-black/20 shadow-sm overflow-hidden" style={{ background: value }}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 opacity-0 cursor-default" />
      </span>
      {label}
    </label>
  );
}

