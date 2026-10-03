import { useEffect, useRef } from "react";
import type { History, SearchOpts } from "../lib/search";

interface Props {
  opts: SearchOpts;
  history: History;
  message: string;
  hasScope: boolean; // 選択範囲があるか（範囲内のみを有効にできるか）
  onChange: (p: Partial<SearchOpts>) => void;
  onNext: () => void;
  onPrev: () => void;
  onReplace: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

const input = "h-7 rounded-md bg-black/[0.055] px-2.5 w-full text-[12.5px] select-text outline-none placeholder:text-black/35 focus:bg-white focus:ring-[3px] focus:ring-[#0a64e8]/35";
const btn = "h-7 px-3 rounded-md bg-white ring-1 ring-black/15 shadow-sm hover:bg-black/[0.03] active:bg-black/[0.07] text-[12.5px] cursor-default";

/** エディタを操作しながら使える非モーダルの検索・置換パネル。閉じても入力値と履歴は App 側に残る。 */
export default function ReplacePanel(p: Props) {
  const findRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    findRef.current?.focus();
    findRef.current?.select();
  }, []);

  const toggle = (label: string, key: "regex" | "matchCase" | "word" | "selOnly", disabled = false) => (
    <label className={`flex items-center gap-1 ${disabled ? "opacity-40" : ""}`}>
      <input type="checkbox" disabled={disabled} checked={p.opts[key]} onChange={(e) => p.onChange({ [key]: e.target.checked })} />
      {label}
    </label>
  );

  return (
    <div
      className="absolute right-4 top-2 z-30 w-[460px] bg-white/95 backdrop-blur rounded-xl shadow-[0_10px_40px_rgba(0,0,0,0.25)] ring-1 ring-black/10 p-3.5 space-y-2.5 text-[12.5px]"
      onKeyDown={(e) => e.key === "Escape" && p.onClose()}
    >
      <div className="flex items-center">
        <span className="font-semibold text-[13px] flex-1">検索・置換</span>
        <button onClick={p.onClose} className="px-1.5 hover:bg-gray-200 rounded" aria-label="閉じる">
          ✕
        </button>
      </div>
      <div className="grid grid-cols-[56px_1fr] gap-x-2 gap-y-1.5 items-center">
        <span>検索</span>
        <input
          ref={findRef}
          className={input}
          list="search-history"
          value={p.opts.find}
          onChange={(e) => p.onChange({ find: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), e.shiftKey ? p.onPrev() : p.onNext())}
        />
        <span>置換後</span>
        <input
          className={input}
          list="replace-history"
          value={p.opts.replace}
          onChange={(e) => p.onChange({ replace: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), p.onReplace())}
        />
      </div>
      <datalist id="search-history">
        {p.history.find.map((h) => (
          <option key={h} value={h} />
        ))}
      </datalist>
      <datalist id="replace-history">
        {p.history.replace.map((h) => (
          <option key={h} value={h} />
        ))}
      </datalist>
      <div className="flex gap-4 flex-wrap">
        {toggle("正規表現", "regex")}
        {toggle("大文字・小文字を区別", "matchCase")}
        {toggle("単語単位", "word")}
        {toggle("選択範囲内のみ（一括置換）", "selOnly", !p.hasScope && !p.opts.selOnly)}
      </div>
      {p.opts.regex && <div className="text-[11px] text-gray-500">置換後: $1 $&amp; などの参照、\n \t が使えます</div>}
      <div className="flex gap-2">
        <button className={btn} onClick={p.onNext}>
          次を検索
        </button>
        <button className={btn} onClick={p.onPrev}>
          前を検索
        </button>
        <button className={btn} onClick={p.onReplace}>
          置換
        </button>
        <button className="h-7 px-3 rounded-md bg-[#0a64e8] text-white font-medium shadow-sm text-[12.5px] cursor-default hover:brightness-110" onClick={p.onReplaceAll}>
          一括置換
        </button>
      </div>
      <div className="min-h-4 text-[11px] text-gray-600 select-text">{p.message}</div>
    </div>
  );
}
