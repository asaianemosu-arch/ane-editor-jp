import { useState } from "react";
import OpenFileDialog from "./OpenFileDialog";

interface Props {
  initialLeft: string;
  initialRight: string;
  currentPath: string | null; // いま開いているファイル（あれば「現在のファイル」ボタンで選べる）
  defaultDir: string;
  busy: boolean;
  error: string;
  onSubmit: (left: string, right: string) => void;
  onCancel: () => void;
}

const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dirname = (p: string) => p.slice(0, p.lastIndexOf("/"));
const small = "px-2 py-0.5 border border-gray-300 rounded hover:bg-gray-100 text-[12px] cursor-default disabled:opacity-40";

/**
 * 差分比較する2つのファイルを選ぶ。ダイアログを1つずつ、ボタンで開くので、連続して開く方式より確実。
 * 選んだ後に「比較する」を押すまで何も起きない。
 */
export default function DiffPickDialog({ initialLeft, initialRight, currentPath, defaultDir, busy, error, onSubmit, onCancel }: Props) {
  const [left, setLeft] = useState(initialLeft);
  const [right, setRight] = useState(initialRight);
  const [choosing, setChoosing] = useState<"left" | "right" | null>(null); // アプリ内のファイル選択を開いている側

  const row = (which: "left" | "right", label: string, tone: string, value: string) => (
    <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
      <span className={`px-2 py-0.5 rounded text-center ${tone}`}>{label}</span>
      <div className="min-w-0 px-2 py-1 rounded bg-gray-100 truncate select-text" title={value}>
        {value ? (
          <>
            <span className="font-medium">{basename(value)}</span>
            <span className="ml-2 text-gray-500">{dirname(value)}</span>
          </>
        ) : (
          <span className="text-gray-400">未選択</span>
        )}
      </div>
      <div className="flex gap-1">
        <button className={small} onClick={() => setChoosing(which)}>
          選択…
        </button>
        {currentPath && (
          <button className={small} onClick={() => (which === "left" ? setLeft : setRight)(currentPath)} title="いま開いているファイルを使う">
            現在のファイル
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/30 flex items-start justify-center pt-24 z-50" onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <div className="bg-white rounded-xl shadow-xl border border-gray-300 w-[640px] p-5 space-y-3 text-[12px]">
        <h2 className="font-semibold text-[14px]">ファイル差分比較</h2>
        <p className="text-gray-500">比較する2つのファイルを選んで「比較する」を押してください。</p>
        {row("left", "変更前", "bg-red-50 text-red-700", left)}
        {row("right", "変更後", "bg-green-50 text-green-700", right)}
        {error && <div className="text-red-600 select-text">{error}</div>}
        <div className="flex items-center gap-2 pt-1">
          <button className={small} disabled={!left && !right} onClick={() => (setLeft(right), setRight(left))} title="変更前と変更後を入れ替える">
            ⇄ 入れ替え
          </button>
          <span className="flex-1" />
          <button className="px-4 py-1 border border-gray-300 rounded hover:bg-gray-100 cursor-default" onClick={onCancel}>
            キャンセル
          </button>
          <button
            className="px-4 py-1 rounded bg-blue-600 text-white disabled:opacity-40 cursor-default"
            disabled={!left || !right || busy}
            onClick={() => onSubmit(left, right)}
          >
            {busy ? "読み込み中…" : "比較する"}
          </button>
        </div>
      </div>
      {choosing && (
        <OpenFileDialog
          title={choosing === "left" ? "変更前（初稿）のファイルを選択" : "変更後（校正稿）のファイルを選択"}
          initialDir={(choosing === "left" ? left : right) ? dirname(choosing === "left" ? left : right) : defaultDir}
          onSubmit={(p) => {
            (choosing === "left" ? setLeft : setRight)(p);
            setChoosing(null);
          }}
          onCancel={() => setChoosing(null)}
        />
      )}
    </div>
  );
}
