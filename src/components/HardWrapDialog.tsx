import { useEffect, useMemo, useRef, useState } from "react";
import { hardWrap, joinLines } from "../lib/hardwrap";
import { ACCENT, NumberField } from "./ui";

interface Props {
  source: string; // 対象のテキスト（選択範囲、または現在の段落）
  scopeLabel: string; // 例:「選択範囲（3行）」
  initialChars: number;
  tabSize: number;
  onSubmit: (chars: number, reflow: boolean) => void;
  onCancel: () => void;
}

/** 桁折りで改行を入れる: 1行の字数を決めると、結果の行数をその場で確認して実行できる */
export default function HardWrapDialog({ source, scopeLabel, initialChars, tabSize, onSubmit, onCancel }: Props) {
  const [chars, setChars] = useState(initialChars);
  const [reflow, setReflow] = useState(true); // いまある改行をいったんつなげてから折る（字数を変えて折り直すとき用）
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => okRef.current?.focus(), []);

  const result = useMemo(() => hardWrap(reflow ? joinLines(source) : source, chars, tabSize), [source, chars, tabSize, reflow]);
  const rows = result.split("\n");
  const before = source.split("\n").length;

  return (
    <div className="fixed inset-0 z-50 bg-black/25 flex items-start justify-center pt-24" onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <div className="w-[480px] rounded-xl bg-[#f2f2f4] shadow-[0_22px_70px_rgba(0,0,0,0.4)] ring-1 ring-black/15 overflow-hidden text-[#1d1d1f]">
        <div className="px-6 pt-5 pb-3">
          <h2 className="text-[14px] font-semibold">桁折りで改行を入れる</h2>
          <p className="mt-1 text-[12px] text-black/50">指定した字数で、実際の改行を入れます。あとから別の字数で設定しても、この部分は動きません。</p>
        </div>
        <div className="mx-5 rounded-xl bg-white ring-1 ring-black/[0.07] divide-y divide-black/[0.06]">
          <div className="flex items-center justify-between px-4 py-2.5 min-h-[44px]">
            <span className="text-[13px]">対象</span>
            <span className="text-[12.5px] text-black/60">{scopeLabel}</span>
          </div>
          <div className="flex items-center justify-between px-4 py-2.5 min-h-[44px]">
            <span className="text-[13px]">1行の文字数</span>
            <NumberField value={chars} min={2} max={200} onCommit={setChars} unit="字（全角）" />
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-2.5 min-h-[44px]">
            <div>
              <div className="text-[13px]">いまある改行をつなげてから折る</div>
              <div className="text-[11.5px] text-black/45">すでに別の字数で折ってある段落を、折り直すときにオンにします。</div>
            </div>
            <input type="checkbox" className="accent-[#0a64e8] w-4 h-4" checked={reflow} onChange={(e) => setReflow(e.target.checked)} />
          </div>
          <div className="flex items-center justify-between px-4 py-2.5 min-h-[44px]">
            <span className="text-[13px]">結果</span>
            <span className="text-[13px] font-medium tabular-nums">
              {chars}字 × {rows.length}行 <span className="font-normal text-black/45">（いまは{before}行）</span>
            </span>
          </div>
        </div>
        <pre className="mx-5 mt-3 max-h-40 overflow-auto rounded-lg bg-white ring-1 ring-black/[0.07] p-3 text-[12.5px] leading-relaxed select-text whitespace-pre">
          {rows.slice(0, 8).join("\n")}
          {rows.length > 8 ? "\n…" : ""}
        </pre>
        <div className="flex justify-end gap-2 px-5 py-4">
          <button onClick={onCancel} className="h-[26px] px-4 rounded-md bg-white ring-1 ring-black/15 shadow-sm text-[13px] cursor-default hover:bg-black/[0.03]">
            キャンセル
          </button>
          <button
            ref={okRef}
            onClick={() => onSubmit(chars, reflow)}
            className="h-[26px] px-4 rounded-md text-[13px] text-white font-medium shadow-sm cursor-default"
            style={{ background: ACCENT }}
          >
            改行を入れる
          </button>
        </div>
      </div>
    </div>
  );
}
