import { useMemo, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { joinPath, useDirNav } from "../lib/useDirNav";
import FinderBrowser, { ACCENT } from "./FinderBrowser";

export const FILE_TYPES: { ext: string; label: string }[] = [
  { ext: "txt", label: "テキスト (*.txt)" },
  { ext: "md", label: "Markdown (*.md)" },
  { ext: "html", label: "HTML (*.html)" },
  { ext: "csv", label: "CSV (*.csv)" },
  { ext: "tsv", label: "TSV (*.tsv)" },
  { ext: "json", label: "JSON (*.json)" },
  { ext: "xml", label: "XML (*.xml)" },
  { ext: "log", label: "ログ (*.log)" },
  { ext: "*", label: "すべてのファイル (*.*)" },
];

interface Props {
  initialDir: string;
  initialName: string; // 拡張子なし
  initialExt: string;
  onSubmit: (path: string, ext: string, dir: string) => void;
  onCancel: () => void;
}

const hasExt = (n: string) => /\.[^./]+$/.test(n);

const field =
  "h-7 rounded-md border border-black/15 bg-white px-2.5 text-[13px] select-text outline-none shadow-[inset_0_1px_1px_rgba(0,0,0,0.04)] focus:border-[#0a64e8] focus:ring-[3px] focus:ring-[#0a64e8]/35";
const button = "h-[26px] px-4 rounded-md text-[13px] cursor-default";

/** 名前を付けて保存（Finder の保存パネルに近い見た目）: 名前 → フォルダ一覧 → 下にファイルタイプ */
export default function SaveDialog({ initialDir, initialName, initialExt, onSubmit, onCancel }: Props) {
  const nav = useDirNav(initialDir);
  const [ext, setExt] = useState(FILE_TYPES.some((t) => t.ext === initialExt) ? initialExt : "txt");
  const [name, setName] = useState(initialExt && initialExt !== "*" ? `${initialName}.${initialExt}` : initialName);
  const [picked, setPicked] = useState("");

  const showFile = useMemo(() => (e: { name: string }) => ext === "*" || e.name.toLowerCase().endsWith(`.${ext}`), [ext]);

  const changeType = (next: string) => {
    setExt(next);
    if (next !== "*") setName((n) => (hasExt(n) ? n.replace(/\.[^./]+$/, `.${next}`) : n));
  };

  const submit = async () => {
    let n = name.trim();
    if (!n) return;
    if (n.includes("/")) return nav.setError("ファイル名に「/」は使えません");
    if (ext !== "*" && !hasExt(n)) n += `.${ext}`;
    if (nav.entries.some((e) => !e.isDir && e.name === n)) {
      const ok = await ask(`「${n}」は既に存在します。置き換えますか？`, { title: "上書きの確認", kind: "warning" });
      if (!ok) return;
    }
    onSubmit(joinPath(nav.dir, n), ext, nav.dir);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/25 flex items-start justify-center pt-12" onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <div className="w-[760px] rounded-xl bg-[#f6f6f7] shadow-[0_22px_70px_rgba(0,0,0,0.4)] ring-1 ring-black/15 overflow-hidden text-[13px] text-[#1d1d1f]">
        <div className="px-6 pt-5 pb-4 flex items-center gap-3">
          <span className="w-12 text-right text-black/60">名前:</span>
          <input className={`${field} flex-1`} value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
        </div>

        <FinderBrowser
          nav={nav}
          showFile={showFile}
          picked={picked}
          onPick={(n) => {
            setPicked(n);
            const e = nav.entries.find((x) => x.name === n);
            if (e && !e.isDir) setName(e.name); // ファイルを選ぶと、その名前が名前欄に入る
          }}
          onActivateFile={() => submit()}
        />

        <div className="flex items-center gap-3 px-6 py-4">
          <span className="text-black/60">ファイルタイプ:</span>
          <select
            className={`${field} w-60 pr-7 appearance-none cursor-default popup-arrow`}
            value={ext}
            onChange={(e) => changeType(e.target.value)}
          >
            {FILE_TYPES.map((t) => (
              <option key={t.ext} value={t.ext}>
                {t.label}
              </option>
            ))}
          </select>
          <span className="flex-1" />
          <button onClick={onCancel} className={`${button} bg-white border border-black/15 shadow-sm hover:bg-black/[0.03] active:bg-black/[0.07]`}>
            キャンセル
          </button>
          <button onClick={submit} disabled={!name.trim()} className={`${button} text-white font-medium shadow-sm disabled:opacity-40`} style={{ background: ACCENT }}>
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
