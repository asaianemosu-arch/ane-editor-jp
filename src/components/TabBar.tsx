export interface TabView {
  id: number;
  name: string;
  path: string | null;
  dirty: boolean;
}

interface Props {
  tabs: TabView[];
  activeId: number;
  onActivate: (id: number) => void;
  onClose: (id: number) => void;
  onNew: () => void;
}

/** macOS のタブバー風の、開いているファイルの一覧（2つ以上開いているときだけ表示） */
export default function TabBar({ tabs, activeId, onActivate, onClose, onNew }: Props) {
  return (
    <div className="flex items-end h-[32px] px-2 gap-0.5 bg-[#e8e8eb] border-b border-black/10 select-none overflow-x-auto">
      {tabs.map((t) => {
        const on = t.id === activeId;
        return (
          <div
            key={t.id}
            title={t.path ?? "無題"}
            onMouseDown={(e) => e.button === 0 && onActivate(t.id)}
            onAuxClick={(e) => e.button === 1 && onClose(t.id)} // 中クリックで閉じる
            className={`group relative flex items-center gap-2 pl-3 pr-1.5 h-[27px] min-w-[96px] max-w-[220px] rounded-t-lg text-[12px] cursor-default ${
              on ? "bg-white text-[#1d1d1f] shadow-[0_-1px_2px_rgba(0,0,0,0.08)]" : "text-black/55 hover:bg-black/[0.05]"
            }`}
          >
            <span className="truncate flex-1">{t.name}</span>
            <button
              className="w-4 h-4 rounded-md flex items-center justify-center text-[10px] text-black/45 hover:bg-black/10 hover:text-black/80"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onClose(t.id);
              }}
              aria-label="閉じる"
            >
              {t.dirty ? (
                <>
                  <span className="group-hover:hidden w-1.5 h-1.5 rounded-full bg-black/45" />
                  <span className="hidden group-hover:inline">✕</span>
                </>
              ) : (
                <span className={on ? "" : "opacity-0 group-hover:opacity-100"}>✕</span>
              )}
            </button>
          </div>
        );
      })}
      <button className="mb-0.5 ml-1 w-6 h-6 rounded-md text-black/50 hover:bg-black/10 cursor-default flex items-center justify-center text-[15px]" onClick={onNew} title="新規作成 (⌘N)">
        +
      </button>
    </div>
  );
}
