import type { ReactNode } from "react";

interface Props {
  wrapOn: boolean;
  grepOpen: boolean;
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onGrep: () => void;
  onToggleGrepPanel: () => void;
  onToggleWrap: () => void;
  onHardWrap: () => void;
  onJoin: () => void;
}

function Btn({ children, onClick, active }: { children: ReactNode; onClick: () => void; active?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`h-7 px-3 rounded-md text-[12.5px] cursor-default transition-colors ${
        active ? "bg-[#0a64e8]/12 text-[#0a64e8] font-medium" : "bg-black/[0.05] hover:bg-black/[0.09] active:bg-black/[0.14] text-black/75"
      }`}
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="w-px h-4 bg-black/15 mx-1.5" />;

/** 操作ボタンのみ。各種設定は設定ダイアログ（⌘,）にある。 */
export default function Toolbar(p: Props) {
  return (
    <div className="flex items-center gap-1.5 px-3 h-10 bg-[#f6f6f7] border-b border-black/[0.08]">
      <Btn onClick={p.onNew}>新規</Btn>
      <Btn onClick={p.onOpen}>開く</Btn>
      <Btn onClick={p.onSave}>保存</Btn>
      <Btn onClick={p.onSaveAs}>名前を付けて保存</Btn>
      <Sep />
      <Btn onClick={p.onGrep}>Grep検索</Btn>
      <Btn onClick={p.onToggleGrepPanel} active={p.grepOpen}>
        結果パネル
      </Btn>
      <Sep />
      <Btn onClick={p.onToggleWrap} active={p.wrapOn}>
        桁折り
      </Btn>
      <Sep />
      <Btn onClick={p.onHardWrap}>桁折り改行</Btn>
      <Btn onClick={p.onJoin}>連結</Btn>
    </div>
  );
}
