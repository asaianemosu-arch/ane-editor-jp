import { useMemo, useState } from "react";
import { joinPath, useDirNav } from "../lib/useDirNav";
import FinderBrowser, { ACCENT } from "./FinderBrowser";

interface Props {
  title: string;
  initialDir: string;
  mode?: "file" | "folder"; // folder: フォルダを選ぶ（ファイルは表示しない）
  onSubmit: (path: string) => void;
  onCancel: () => void;
}

const TEXT_EXT = /\.(txt|text|md|markdown|html?|csv|tsv|json|xml|log|rtf|tex|ini|cfg|ya?ml)$/i;
const button = "h-[26px] px-4 rounded-md text-[13px] cursor-default";

/**
 * アプリ内のファイル選択（OS 標準の「開く」ダイアログを使わない。Finder に近い見た目）。
 * 他のダイアログの上に重ねて使えるよう最前面に出す。ファイルをダブルクリック（または選んで「選択」）で決定。
 */
export default function OpenFileDialog({ title, initialDir, mode = "file", onSubmit, onCancel }: Props) {
  const nav = useDirNav(initialDir);
  const [picked, setPicked] = useState("");
  const [onlyText, setOnlyText] = useState(true);

  // 文章ファイルだけに絞る（拡張子なしのファイルは出す。フォルダは常に表示）
  const showFile = useMemo(
    () => (e: { name: string }) => mode === "file" && (!onlyText || TEXT_EXT.test(e.name) || !/\.[^.]+$/.test(e.name)),
    [onlyText, mode],
  );
  const pickedEntry = nav.entries.find((e) => e.name === picked);

  return (
    <div className="fixed inset-0 z-[70] bg-black/25 flex items-start justify-center pt-12" onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}>
      <div className="w-[760px] rounded-xl bg-[#f6f6f7] shadow-[0_22px_70px_rgba(0,0,0,0.4)] ring-1 ring-black/15 overflow-hidden text-[13px] text-[#1d1d1f]">
        <div className="px-6 pt-5 pb-4 text-[14px] font-semibold text-center">{title}</div>

        <FinderBrowser nav={nav} showFile={showFile} picked={picked} onPick={setPicked} onActivateFile={(n) => onSubmit(joinPath(nav.dir, n))} />

        <div className="flex items-center gap-3 px-6 py-4">
          {mode === "file" ? (
            <label className="flex items-center gap-2 text-black/60">
              <input type="checkbox" className="accent-[#0a64e8]" checked={onlyText} onChange={(e) => setOnlyText(e.target.checked)} />
              文章ファイルだけ表示
            </label>
          ) : (
            <span className="text-black/50 truncate">選択中: {pickedEntry?.isDir ? joinPath(nav.dir, pickedEntry.name) : nav.dir}</span>
          )}
          <span className="flex-1" />
          <button onClick={onCancel} className={`${button} bg-white border border-black/15 shadow-sm hover:bg-black/[0.03] active:bg-black/[0.07]`}>
            キャンセル
          </button>
          <button
            onClick={() =>
              mode === "folder"
                ? onSubmit(pickedEntry?.isDir ? joinPath(nav.dir, pickedEntry.name) : nav.dir)
                : pickedEntry?.isDir
                  ? nav.go(joinPath(nav.dir, pickedEntry.name))
                  : picked && onSubmit(joinPath(nav.dir, picked))
            }
            disabled={mode === "file" && !picked}
            className={`${button} text-white font-medium shadow-sm disabled:opacity-40`}
            style={{ background: ACCENT }}
          >
            {mode === "folder" ? "選択" : pickedEntry?.isDir ? "開く" : "選択"}
          </button>
        </div>
      </div>
    </div>
  );
}
