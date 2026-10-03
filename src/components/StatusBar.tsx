import type { Encoding, Eol } from "../lib/api";

interface Props {
  line: number;
  column: number;
  chars: number; // 改行を除く文字数
  visualLines: number; // 折り返し後の表示行数
  page: number;
  wrapCols: number; // 半角桁。<=0 は折り返しなし/ウィンドウ幅
  rows: number;
  notice: string;
  encoding: Encoding;
  eol: Eol;
  onEncoding: (e: Encoding) => void;
  onEol: (e: Eol) => void;
  onHardWrap: () => void;
  onJoin: () => void;
}

const sel = "h-[20px] pl-2 pr-[18px] rounded-md bg-black/[0.05] hover:bg-black/[0.09] text-black/70 text-[11.5px] appearance-none cursor-default outline-none focus:ring-2 focus:ring-[#0a64e8]/40 popup-arrow-sm";

const chip = "h-[20px] px-2 rounded-md bg-black/[0.05] hover:bg-black/[0.09] active:bg-black/[0.14] text-black/70 text-[11.5px] cursor-default";

export default function StatusBar(p: Props) {
  const perLine = Math.floor(p.wrapCols / 2); // 原稿用紙の「1行の文字数」（全角換算）
  const manuscript = perLine > 0 && p.rows > 0;
  const sheets = manuscript ? p.chars / (perLine * p.rows) : 0;
  const pages = manuscript ? Math.max(1, Math.ceil(p.visualLines / p.rows)) : 0;

  return (
    <div className="flex items-center gap-4 px-4 h-[26px] bg-[#f6f6f7] border-t border-black/[0.08] text-[11.5px] text-black/55 tabular-nums">
      <span>行 {p.line}, 桁 {p.column}</span>
      <span>
        {p.chars.toLocaleString()}文字
        {manuscript
          ? ` (${perLine}×${p.rows} 換算: ${sheets.toFixed(1)}枚 / ${p.visualLines}行)`
          : ` / ${p.visualLines}行`}
      </span>
      {manuscript && (
        <span>
          {p.page}/{pages} ページ
        </span>
      )}
      <span className="flex-1 truncate text-black/40">{p.notice}</span>
      <span className="flex items-center gap-1">
        <button className={chip} onClick={p.onHardWrap} title="指定した字数で実際の改行を入れる（⌥⌘7）">
          桁折り改行
        </button>
        <button className={chip} onClick={p.onJoin} title="段落の中の改行を取り除く（⌥⌘8）">
          連結
        </button>
      </span>
      <label className="flex items-center gap-1.5">
        文字コード
        <select className={sel} value={p.encoding} onChange={(e) => p.onEncoding(e.target.value as Encoding)}>
          <option value="UTF-8">UTF-8</option>
          <option value="UTF-8-BOM">UTF-8 (BOM付き)</option>
          <option value="Shift_JIS">Shift_JIS</option>
          <option value="EUC-JP">EUC-JP</option>
        </select>
      </label>
      <label className="flex items-center gap-1.5">
        改行
        <select className={sel} value={p.eol} onChange={(e) => p.onEol(e.target.value as Eol)}>
          <option value="LF">LF</option>
          <option value="CRLF">CRLF</option>
        </select>
      </label>
    </div>
  );
}
