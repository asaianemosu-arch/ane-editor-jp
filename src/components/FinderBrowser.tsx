import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DirEntry } from "../lib/api";
import { joinPath, parentOf, type useDirNav } from "../lib/useDirNav";

export const ACCENT = "#0a64e8"; // macOS のアクセントカラー(青)に近い色

// ---------- アイコン（Finder 風） ----------
export const FolderIcon = ({ size = 18, light }: { size?: number; light?: boolean }) => (
  <svg width={size} height={size * 0.85} viewBox="0 0 20 17" className="shrink-0">
    <defs>
      <linearGradient id="fb-back" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#3aa0ff" />
        <stop offset="1" stopColor="#1a7ff0" />
      </linearGradient>
      <linearGradient id="fb-front" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#7cc4ff" />
        <stop offset="1" stopColor="#4aa8ff" />
      </linearGradient>
    </defs>
    <path d="M1 3.2C1 2.4 1.6 1.8 2.4 1.8h4.4l1.6 1.8h9.2c.8 0 1.4.6 1.4 1.4V14c0 .8-.6 1.4-1.4 1.4H2.4C1.6 15.4 1 14.8 1 14z" fill={light ? "#ffffffcc" : "url(#fb-back)"} />
    <path d="M1 6c0-.7.6-1.2 1.3-1.2h15.4c.7 0 1.3.5 1.3 1.2V14c0 .8-.6 1.4-1.4 1.4H2.4C1.6 15.4 1 14.8 1 14z" fill={light ? "#fff" : "url(#fb-front)"} />
  </svg>
);

export const DocIcon = ({ ext }: { ext?: string }) => (
  <svg width="16" height="19" viewBox="0 0 16 19" className="shrink-0">
    <path d="M2.5 1h7.2L14 5.3v11.2a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 1 16.5v-14A1.5 1.5 0 0 1 2.5 1z" fill="#fff" stroke="#c7c9cf" />
    <path d="M9.5 1v3.8c0 .3.2.5.5.5H14" fill="#e9eaee" stroke="#c7c9cf" />
    {ext && (
      <text x="8" y="14.6" textAnchor="middle" fontSize="4.4" fontWeight="700" fill="#8a8d96" fontFamily="-apple-system, sans-serif">
        {ext.slice(0, 4).toUpperCase()}
      </text>
    )}
  </svg>
);

const stroke = { fill: "none", stroke: ACCENT, strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const SideIcon = ({ name }: { name: string }) => {
  const paths: Record<string, ReactNode> = {
    ホーム: <path {...stroke} d="M2.5 8L9 2.6 15.5 8M4 7v7.4h3.6v-4h2.8v4H14V7" />,
    デスクトップ: <path {...stroke} d="M2.5 3.5h13v8.5h-13zM6.5 15h5M9 12v3" />,
    書類: <path {...stroke} d="M4 2.5h6.2L14 6.3v9.2H4zM10 2.5v4h4" />,
    ダウンロード: <path {...stroke} d="M9 2.5v8.5M5.6 7.8L9 11.2l3.4-3.4M3 14.5h12" />,
  };
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" className="shrink-0">
      {paths[name] ?? <path {...stroke} d="M2 4.5h5l1.5 1.7H16v7.8H2z" />}
    </svg>
  );
};

// ---------- 表示用の整形 ----------
export const fmtDate = (sec: number | null) => {
  if (sec === null) return "";
  const d = new Date(sec * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fmtSize = (n: number | null) => {
  if (n === null) return "—";
  if (n < 1024) return `${n} バイト`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
};
const extOf = (name: string) => (/\.([^./]+)$/.exec(name)?.[1] ?? "").toLowerCase();
const KINDS: Record<string, string> = {
  txt: "テキスト書類", text: "テキスト書類", md: "Markdown 書類", markdown: "Markdown 書類", html: "HTML 書類", htm: "HTML 書類",
  csv: "CSV 書類", tsv: "TSV 書類", json: "JSON ファイル", xml: "XML ファイル", log: "ログファイル", pdf: "PDF 書類",
  png: "PNG 画像", jpg: "JPEG 画像", jpeg: "JPEG 画像", gif: "GIF 画像", rtf: "リッチテキスト書類", docx: "Word 書類", xlsx: "Excel 書類",
};
const kindOf = (e: DirEntry) => (e.isDir ? "フォルダ" : KINDS[extOf(e.name)] ?? (extOf(e.name) ? `${extOf(e.name).toUpperCase()} ファイル` : "書類"));

type SortKey = "name" | "modified" | "size" | "kind";
const collator = new Intl.Collator("ja", { numeric: true, sensitivity: "base" });

interface Props {
  nav: ReturnType<typeof useDirNav>;
  showFile: (e: DirEntry) => boolean; // フォルダは常に表示。ファイルを出すか
  picked: string;
  onPick: (name: string) => void;
  onActivateFile: (name: string) => void; // ファイルのダブルクリック / Return
  height?: number;
}

/** Finder のリスト表示に近いファイル一覧（サイドバー・戻る/進む・パス・検索・列見出しで並べ替え） */
export default function FinderBrowser({ nav, showFile, picked, onPick, onActivateFile, height = 340 }: Props) {
  const { dir, entries, places } = nav;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "name", asc: true });
  const [pathMenu, setPathMenu] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onPick("");
    setQuery("");
  }, [dir]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pathMenu) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setPathMenu(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [pathMenu]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = entries.filter((e) => (e.isDir || showFile(e)) && (!q || e.name.toLowerCase().includes(q)));
    const dirSign = sort.asc ? 1 : -1;
    const cmp = (a: DirEntry, b: DirEntry) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1; // フォルダを先に
      let r = 0;
      if (sort.key === "name") r = collator.compare(a.name, b.name);
      else if (sort.key === "modified") r = (a.modified ?? 0) - (b.modified ?? 0);
      else if (sort.key === "size") r = (a.size ?? -1) - (b.size ?? -1);
      else r = collator.compare(kindOf(a), kindOf(b)) || collator.compare(a.name, b.name);
      return r * dirSign;
    };
    return [...list].sort(cmp);
  }, [entries, query, sort, showFile]);

  const activate = (e: DirEntry) => (e.isDir ? nav.go(joinPath(dir, e.name)) : onActivateFile(e.name));

  const onKeyDown = (ev: React.KeyboardEvent) => {
    const i = rows.findIndex((r) => r.name === picked);
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      const next = rows[Math.min(rows.length - 1, Math.max(0, i + (ev.key === "ArrowDown" ? 1 : -1)))];
      if (next) {
        onPick(next.name);
        listRef.current?.querySelector(`[data-name="${CSS.escape(next.name)}"]`)?.scrollIntoView({ block: "nearest" });
      }
    } else if (ev.key === "Enter" && i >= 0) {
      ev.preventDefault();
      activate(rows[i]);
    } else if (ev.key === "Backspace" || (ev.metaKey && ev.key === "ArrowUp")) {
      ev.preventDefault();
      nav.up();
    }
  };

  const folderName = dir === "/" ? "/" : dir.split("/").pop();
  // 現在のフォルダからルートまで（ポップアップ用）
  const ancestors = useMemo(() => {
    const out: { label: string; path: string }[] = [];
    for (let p = dir; ; p = parentOf(p)) {
      out.push({ label: p === "/" ? "/" : p.split("/").pop()!, path: p });
      if (p === "/") break;
    }
    return out;
  }, [dir]);

  const header = (key: SortKey, label: string, cls: string) => (
    <button className={`flex items-center gap-1 text-left hover:text-black/80 cursor-default ${cls}`} onClick={() => setSort((s) => ({ key, asc: s.key === key ? !s.asc : true }))}>
      {label}
      {sort.key === key && <span className="text-[9px] opacity-70">{sort.asc ? "▲" : "▼"}</span>}
    </button>
  );

  const navBtn = "h-7 w-7 flex items-center justify-center rounded-md text-black/55 hover:bg-black/5 disabled:opacity-30 disabled:hover:bg-transparent cursor-default";

  return (
    <div className="text-[13px] text-[#1d1d1f]">
      {/* ツールバー: 戻る/進む・現在のフォルダ（クリックで上の階層）・検索 */}
      <div className="flex items-center gap-2 px-3 h-11 bg-[#f6f6f7] border-b border-black/10">
        <div className="flex">
          <button className={navBtn} disabled={!nav.canBack} onClick={nav.back} title="戻る">
            <svg width="8" height="13" viewBox="0 0 8 13"><path d="M6.5 1.5L2 6.5l4.5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <button className={navBtn} disabled={!nav.canForward} onClick={nav.forward} title="進む">
            <svg width="8" height="13" viewBox="0 0 8 13"><path d="M1.5 1.5L6 6.5l-4.5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>
        <div className="relative" ref={menuRef}>
          <button className="h-7 pl-2 pr-2 flex items-center gap-2 rounded-md hover:bg-black/5 cursor-default font-semibold max-w-[320px]" onClick={() => setPathMenu((v) => !v)} title="上の階層へ移動">
            <FolderIcon size={17} />
            <span className="truncate">{folderName}</span>
            <svg width="9" height="9" viewBox="0 0 10 10" className="opacity-50 shrink-0"><path d="M2 3.5L5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
          {pathMenu && (
            <div className="absolute left-0 top-8 z-20 min-w-[240px] max-h-72 overflow-auto rounded-lg bg-white/95 backdrop-blur shadow-[0_8px_30px_rgba(0,0,0,0.25)] ring-1 ring-black/10 py-1">
              {ancestors.map((c) => (
                <button
                  key={c.path}
                  className="w-full flex items-center gap-2 px-3 h-7 text-left hover:bg-[#0a64e8] hover:text-white cursor-default"
                  onClick={() => {
                    setPathMenu(false);
                    nav.go(c.path);
                  }}
                >
                  <FolderIcon size={16} />
                  <span className="truncate">{c.path === "/" ? "ルート (/)" : c.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <span className="flex-1" />
        <div className="relative">
          <svg width="13" height="13" viewBox="0 0 14 14" className="absolute left-2 top-1/2 -translate-y-1/2 text-black/40"><circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M9.3 9.3L12.5 12.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          <input
            className="h-7 w-44 rounded-md bg-black/[0.055] pl-7 pr-2 text-[12.5px] outline-none placeholder:text-black/35 focus:bg-white focus:ring-[3px] focus:ring-[#0a64e8]/35 select-text"
            placeholder="検索"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="flex bg-white" style={{ height }}>
        {/* サイドバー */}
        <div className="w-44 shrink-0 bg-[#ececef] border-r border-black/10 px-2.5 pt-3 overflow-auto">
          <div className="px-2 pb-1 text-[11px] font-semibold text-black/40">よく使う項目</div>
          {places.map((p) => (
            <button
              key={p.path}
              onClick={() => nav.go(p.path)}
              className={`w-full flex items-center gap-2.5 px-2 h-7 rounded-md text-left cursor-default ${dir === p.path ? "bg-black/[0.09]" : "hover:bg-black/[0.05]"}`}
            >
              <SideIcon name={p.label} />
              <span className="truncate">{p.label}</span>
            </button>
          ))}
        </div>

        {/* リスト */}
        <div className="flex-1 min-w-0 flex flex-col outline-none" tabIndex={0} onKeyDown={onKeyDown}>
          <div className="flex items-center h-[26px] pl-8 pr-4 text-[11.5px] text-black/45 border-b border-black/10 select-none shrink-0">
            {header("name", "名前", "flex-1 min-w-0")}
            {header("modified", "更新日", "w-36 shrink-0")}
            {header("size", "サイズ", "w-24 shrink-0")}
            {header("kind", "種類", "w-28 shrink-0")}
          </div>
          <div className="flex-1 overflow-auto" ref={listRef}>
            {nav.error && <div className="m-3 p-2 rounded-md bg-red-50 text-red-600 select-text text-[12px]">{nav.error}</div>}
            {!nav.error && rows.length === 0 && <div className="p-6 text-center text-black/35">{query ? "該当する項目がありません" : "項目がありません"}</div>}
            {rows.map((e, i) => {
              const sel = picked === e.name;
              const dim = !e.isDir && !sel ? "text-black/55" : "";
              return (
                <div
                  key={e.name}
                  data-name={e.name}
                  onClick={() => onPick(e.name)}
                  onDoubleClick={() => activate(e)}
                  className={`flex items-center h-[26px] pl-3 pr-4 cursor-default ${dim}`}
                  style={sel ? { background: ACCENT, color: "#fff" } : i % 2 === 1 ? { background: "rgba(0,0,0,0.028)" } : undefined}
                >
                  <span className="flex items-center gap-2.5 flex-1 min-w-0">
                    <span className="w-5 flex justify-center">{e.isDir ? <FolderIcon light={sel} /> : <DocIcon ext={extOf(e.name)} />}</span>
                    <span className="truncate">{e.name}</span>
                  </span>
                  <span className={`w-36 shrink-0 text-[12px] tabular-nums ${sel ? "text-white/85" : "text-black/45"}`}>{fmtDate(e.modified)}</span>
                  <span className={`w-24 shrink-0 text-[12px] tabular-nums ${sel ? "text-white/85" : "text-black/45"}`}>{fmtSize(e.size)}</span>
                  <span className={`w-28 shrink-0 text-[12px] truncate ${sel ? "text-white/85" : "text-black/45"}`}>{kindOf(e)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export { parentOf };
