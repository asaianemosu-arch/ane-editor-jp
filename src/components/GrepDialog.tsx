import { useEffect, useRef, useState } from "react";
import OpenFileDialog from "./OpenFileDialog";
import type { GrepPreset } from "../lib/settings";

export interface GrepQuery {
  dir: string;
  pattern: string;
  isRegex: boolean;
  caseSensitive: boolean;
  include: string; // 対象にするファイル名（例: *.txt, *.md）。空=すべて
  exclude: string; // 除外するファイル名（例: *.log）
}

interface Props {
  initial: GrepQuery;
  busy: boolean;
  error: string | null;
  presets: GrepPreset[];
  onPresetsChange: (p: GrepPreset[]) => void;
  onSubmit: (q: GrepQuery) => void;
  onClose: () => void;
}

export default function GrepDialog({ initial, busy, error, presets, onPresetsChange, onSubmit, onClose }: Props) {
  const [q, setQ] = useState(initial);
  const patternRef = useRef<HTMLInputElement>(null);

  useEffect(() => patternRef.current?.focus(), []);

  const [browsing, setBrowsing] = useState(false);
  const [naming, setNaming] = useState<string | null>(null); // 登録する名前の入力中

  const tokens = (g: string) => g.split(/[,、\s]+/).filter(Boolean);
  const isOn = (p: GrepPreset) => {
    const have = tokens(q.include).map((t) => t.toLowerCase());
    return tokens(p.globs).every((t) => have.includes(t.toLowerCase()));
  };
  const toggle = (p: GrepPreset) => {
    const mine = tokens(p.globs).map((t) => t.toLowerCase());
    const cur = tokens(q.include);
    const next = isOn(p)
      ? cur.filter((t) => !mine.includes(t.toLowerCase()))
      : [...cur, ...tokens(p.globs).filter((t) => !cur.some((c) => c.toLowerCase() === t.toLowerCase()))];
    setQ({ ...q, include: next.join(", ") });
  };
  const register = () => {
    const name = (naming ?? "").trim();
    if (name && q.include.trim()) onPresetsChange([...presets, { name, globs: q.include.trim() }]);
    setNaming(null);
  };

  const canRun = !busy && q.pattern !== "" && q.dir !== "";
  const input =
    "h-7 rounded-md bg-black/[0.055] px-2.5 w-full text-[12.5px] select-text outline-none placeholder:text-black/35 focus:bg-white focus:ring-[3px] focus:ring-[#0a64e8]/35";

  return (
    <div
      className="fixed inset-0 bg-black/30 flex items-start justify-center pt-24 z-50"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <form
        className="bg-white rounded-xl shadow-[0_22px_70px_rgba(0,0,0,0.4)] ring-1 ring-black/10 w-[520px] p-5 space-y-3 text-[12.5px]"
        onSubmit={(e) => {
          e.preventDefault();
          if (canRun) onSubmit(q);
        }}
      >
        <h2 className="font-semibold text-[13px]">Grep検索</h2>
        <label className="block">
          <div className="mb-1">検索語句</div>
          <input
            ref={patternRef}
            className={input}
            value={q.pattern}
            onChange={(e) => setQ({ ...q, pattern: e.target.value })}
          />
        </label>
        <label className="block">
          <div className="mb-1">対象フォルダ</div>
          <div className="flex gap-2">
            <input className={input} value={q.dir} onChange={(e) => setQ({ ...q, dir: e.target.value })} />
            <button type="button" onClick={() => setBrowsing(true)} className="h-7 px-3 rounded-md bg-white ring-1 ring-black/15 shadow-sm hover:bg-black/[0.03] shrink-0 cursor-default">
              参照…
            </button>
          </div>
        </label>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {presets.map((p, i) => (
            <span key={i} className="group inline-flex items-center gap-1" title={p.globs}>
              <label className="inline-flex items-center gap-1">
                <input type="checkbox" checked={isOn(p)} onChange={() => toggle(p)} />
                {p.name}
              </label>
              <button
                type="button"
                aria-label={`${p.name}を削除`}
                onClick={() => onPresetsChange(presets.filter((_, j) => j !== i))}
                className="text-black/30 hover:text-red-600 opacity-0 group-hover:opacity-100 cursor-default"
              >
                ✕
              </button>
            </span>
          ))}
          {naming === null ? (
            <button
              type="button"
              disabled={!q.include.trim()}
              onClick={() => setNaming("")}
              className="text-[#0a64e8] disabled:text-black/30 cursor-default"
              title="下の「対象にする」の内容を、名前を付けて登録します"
            >
              ＋ 登録…
            </button>
          ) : (
            <span className="inline-flex items-center gap-1">
              <input
                autoFocus
                className={input + " !w-28"}
                value={naming}
                placeholder="名前"
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    register();
                  } else if (e.key === "Escape") {
                    e.stopPropagation();
                    setNaming(null);
                  }
                }}
              />
              <button type="button" onClick={register} className="text-[#0a64e8] cursor-default">
                登録
              </button>
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <div className="mb-1">対象にする（例: *.txt, *.md）</div>
            <input className={input} value={q.include} placeholder="空欄 = すべて" onChange={(e) => setQ({ ...q, include: e.target.value })} />
          </label>
          <label className="block">
            <div className="mb-1">除外する（例: *.log）</div>
            <input className={input} value={q.exclude} onChange={(e) => setQ({ ...q, exclude: e.target.value })} />
          </label>
        </div>
        <div className="flex gap-4">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={q.isRegex} onChange={(e) => setQ({ ...q, isRegex: e.target.checked })} />
            正規表現
          </label>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={q.caseSensitive}
              onChange={(e) => setQ({ ...q, caseSensitive: e.target.checked })}
            />
            大文字小文字を区別
          </label>
        </div>
        {error && <div className="text-red-600 select-text">{error}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-7 px-4 rounded-md bg-white ring-1 ring-black/15 shadow-sm hover:bg-black/[0.03] cursor-default">
            キャンセル
          </button>
          <button
            type="submit"
            disabled={!canRun}
            className="h-7 px-4 rounded-md bg-[#0a64e8] text-white font-medium shadow-sm disabled:opacity-40 cursor-default"
          >
            {busy ? "検索中…" : "検索"}
          </button>
        </div>
      </form>
      {browsing && (
        <OpenFileDialog
          title="検索するフォルダを選択"
          mode="folder"
          initialDir={q.dir}
          onSubmit={(dir) => {
            setQ((v) => ({ ...v, dir }));
            setBrowsing(false);
          }}
          onCancel={() => setBrowsing(false)}
        />
      )}
    </div>
  );
}
