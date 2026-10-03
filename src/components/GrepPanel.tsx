import type { GrepHit, GrepResult } from "../lib/api";

interface Props {
  root: string;
  pattern: string;
  result: GrepResult | null;
  busy: boolean;
  onSelect: (hit: GrepHit) => void;
  onSave: () => void;
  onClose: () => void;
}

export default function GrepPanel({ root, pattern, result, busy, onSelect, onSave, onClose }: Props) {
  const rel = (p: string) => (root && p.startsWith(root) ? p.slice(root.length).replace(/^\//, "") : p);

  return (
    <div className="h-56 flex flex-col border-t border-black/[0.08] bg-white">
      <div className="flex items-center gap-3 px-4 h-8 bg-[#f6f6f7] border-b border-black/[0.08] text-[12px]">
        <span className="font-semibold">Grep結果</span>
        <span className="text-gray-600 truncate">
          {busy
            ? "検索中…"
            : result
              ? `「${pattern}」 ${result.hits.length} 件 / ${result.filesScanned} ファイル${
                  result.truncated ? "（上限に達したため打ち切り）" : ""
                }`
              : "結果なし"}
        </span>
        <span className="flex-1" />
        <button
          onClick={onSave}
          disabled={!result || result.hits.length === 0}
          className="px-2 h-6 rounded bg-white ring-1 ring-black/15 hover:bg-black/[0.03] disabled:opacity-40"
        >
          テキストに保存…
        </button>
        <button onClick={onClose} className="px-1.5 hover:bg-gray-200 rounded" aria-label="閉じる">
          ✕
        </button>
      </div>
      <div className="flex-1 overflow-auto font-mono text-[12px]">
        {result?.hits.map((h, i) => (
          <div
            key={i}
            onClick={() => onSelect(h)}
            className="flex gap-3 px-2 py-0.5 hover:bg-blue-50 cursor-default whitespace-pre"
          >
            <span className="text-blue-700 shrink-0">
              {rel(h.path)}:{h.line}
            </span>
            <span className="truncate">{h.text.trim()}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
