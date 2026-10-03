import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { message } from "@tauri-apps/plugin-dialog";
import { DiffEditor } from "@monaco-editor/react";
import type * as Monaco from "monaco-editor";
import type { Encoding, Eol } from "../lib/api";
import { buildFontStack } from "../lib/fonts";
import { KINSOKU_NO_LINE_END, KINSOKU_NO_LINE_START } from "../lib/kinsoku";

export interface DiffSide {
  path: string;
  text: string;
  encoding: Encoding; // 保存時は元の文字コード・改行コードのまま書き戻す
  eol: Eol;
}

/** App から呼ぶ操作（⌘S・終了前の確認など） */
export interface DiffViewHandle {
  isDirty(): boolean;
  saveAll(): Promise<boolean>;
  /** 未保存なら 保存/保存しない/キャンセル を確認して閉じる。閉じたら true */
  requestClose(): Promise<boolean>;
}

interface Props {
  left: DiffSide; // 変更前（初稿）
  right: DiffSide; // 変更後（校正稿）
  fontName: string;
  fontSize: number;
  onSwap: () => void;
  onClose: () => void;
  onSaveFile: (side: DiffSide, text: string) => Promise<boolean>;
}

const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);

const btn = "px-2.5 py-1 rounded border text-[12px] cursor-default";
const off = "bg-white border-gray-300 hover:bg-gray-100 active:bg-gray-200";
const on = "bg-blue-100 border-blue-400";

/** 2つのファイルの差分比較（校正用）。左=変更前、右=変更後。追加は緑、削除は赤の淡い背景で示す */
const DiffView = forwardRef<DiffViewHandle, Props>(function DiffView({ left, right, fontName, fontSize, onSwap, onClose, onSaveFile }, ref) {
  const [sideBySide, setSideBySide] = useState(true);
  const [ignoreSpace, setIgnoreSpace] = useState(false);
  const [wrap, setWrap] = useState(true);
  const [foldSame, setFoldSame] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [editable, setEditable] = useState(true);
  const [dirtyL, setDirtyL] = useState(false);
  const [dirtyR, setDirtyR] = useState(false);
  const saved = useRef({ left: left.text, right: right.text }); // 保存済み（読み込み時）の内容。これと違えば未保存
  const dirtyRef = useRef({ l: false, r: false });
  dirtyRef.current = { l: dirtyL, r: dirtyR };

  // 入れ替え・読み直しで中身が変わったら、基準を取り直す
  useEffect(() => {
    saved.current = { left: left.text, right: right.text };
    setDirtyL(false);
    setDirtyR(false);
  }, [left, right]);
  const diffRef = useRef<Monaco.editor.IStandaloneDiffEditor | null>(null);

  const saveSide = async (which: "left" | "right") => {
    const d = diffRef.current;
    if (!d) return true;
    const text = (which === "left" ? d.getOriginalEditor() : d.getModifiedEditor()).getValue();
    const ok = await onSaveFile(which === "left" ? left : right, text);
    if (ok) {
      saved.current[which] = text;
      (which === "left" ? setDirtyL : setDirtyR)(false);
    }
    return ok;
  };
  const saveAll = async () => {
    let ok = true;
    if (dirtyRef.current.l) ok = (await saveSide("left")) && ok;
    if (dirtyRef.current.r) ok = (await saveSide("right")) && ok;
    return ok;
  };
  const requestClose = async () => {
    if (!dirtyRef.current.l && !dirtyRef.current.r) {
      onClose();
      return true;
    }
    const r = await message("比較画面に未保存の変更があります。保存しますか？", {
      title: "確認",
      kind: "warning",
      buttons: { yes: "保存", no: "保存しない", cancel: "キャンセル" },
    });
    if (r === "保存" || r === "Yes") {
      if (!(await saveAll())) return false;
    } else if (!(r === "保存しない" || r === "No")) return false;
    onClose();
    return true;
  };
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;
  useImperativeHandle(ref, () => ({
    isDirty: () => dirtyRef.current.l || dirtyRef.current.r,
    saveAll: () => saveAll(),
    requestClose: () => requestCloseRef.current(),
  }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && requestCloseRef.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Monaco の差分エディタは、左（変更前）側だけ折り返しの内部設定(override2)が効かないことがあるので、両側に明示する
  const applyWrap = () => {
    const d = diffRef.current;
    if (!d) return;
    const v = wrap ? "on" : "off";
    for (const ed of [d.getOriginalEditor(), d.getModifiedEditor()]) {
      ed.updateOptions({ wordWrapOverride1: v, wordWrapOverride2: v } as Monaco.editor.IEditorOptions);
    }
  };
  useEffect(applyWrap, [wrap, sideBySide]); // eslint-disable-line react-hooks/exhaustive-deps
  /** 差分エディタが後から設定を戻すことがあるので、折り返しが外れていたら入れ直す（入れ直した後は条件を満たさず、ループしない） */
  const ensureWrap = () => {
    const d = diffRef.current;
    if (!d || !wrapRef.current || !sideRef.current) return;
    if (d.getOriginalEditor().getLayoutInfo().wrappingColumn === -1) applyWrap();
  };
  const wrapRef = useRef(wrap);
  wrapRef.current = wrap;
  const sideRef = useRef(sideBySide);
  sideRef.current = sideBySide;

  // 閉じるとき、先にモデルを外してから破棄させる。
  // これをしないと @monaco-editor/react がモデルを先に破棄して「TextModel got disposed before DiffEditorWidget model got reset」を投げ、
  // 後始末が途中で止まる（親の cleanup は子より先に走るので、ここで外せば間に合う）
  useEffect(
    () => () => {
      try {
        diffRef.current?.setModel(null);
      } catch {
        // 破棄中なので失敗しても無視
      }
      diffRef.current = null;
    },
    [],
  );

  const countChanges = () => setCount(diffRef.current?.getLineChanges()?.length ?? null);

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-white text-gray-900">
      <div className="flex items-center gap-1.5 px-3 py-2 bg-gray-100 border-b border-gray-300 flex-wrap">
        <span className="font-semibold text-[13px] mr-2">ファイル差分比較</span>
        <button className={`${btn} ${off}`} onClick={() => diffRef.current?.goToDiff("previous")}>
          ↑ 前の差分
        </button>
        <button className={`${btn} ${off}`} onClick={() => diffRef.current?.goToDiff("next")}>
          ↓ 次の差分
        </button>
        <span className="text-[12px] text-gray-600 mx-2">{count === null ? "" : count === 0 ? "差分はありません" : `${count} 箇所の差分`}</span>
        <span className="w-px h-5 bg-gray-300 mx-1" />
        <button className={`${btn} ${sideBySide ? on : off}`} onClick={() => setSideBySide(!sideBySide)}>
          {sideBySide ? "左右に並べる" : "上下（インライン）"}
        </button>
        <button className={`${btn} ${wrap ? on : off}`} onClick={() => setWrap(!wrap)}>
          折り返し
        </button>
        <button className={`${btn} ${ignoreSpace ? on : off}`} onClick={() => setIgnoreSpace(!ignoreSpace)} title="行頭・行末の空白の違いを差分にしない">
          空白の差を無視
        </button>
        <button className={`${btn} ${foldSame ? on : off}`} onClick={() => setFoldSame(!foldSame)} title="変更のない部分を畳んで、差分の周辺だけを表示">
          差分だけ表示
        </button>
        <button className={`${btn} ${off}`} onClick={onSwap} disabled={dirtyL || dirtyR} title={dirtyL || dirtyR ? "未保存の変更があるので入れ替えできません" : "変更前と変更後を入れ替える"}>
          ⇄ 入れ替え
        </button>
        <span className="w-px h-5 bg-gray-300 mx-1" />
        <button className={`${btn} ${editable ? on : off}`} onClick={() => setEditable(!editable)} title="差分の画面で左右のテキストを直接編集できるようにする">
          {editable ? "編集: オン" : "編集: オフ"}
        </button>
        <button className={`${btn} ${off} disabled:opacity-40`} disabled={!dirtyL} onClick={() => saveSide("left")}>
          変更前を保存
        </button>
        <button className={`${btn} ${off} disabled:opacity-40`} disabled={!dirtyR} onClick={() => saveSide("right")}>
          変更後を保存
        </button>
        <span className="flex-1" />
        <button className={`${btn} ${off}`} onClick={() => requestClose()}>
          閉じる（Esc）
        </button>
      </div>

      {/* ファイル名（左=変更前 / 右=変更後） */}
      <div className="flex text-[12px] border-b border-gray-200 bg-white">
        <div className="flex-1 min-w-0 px-4 py-1 truncate" title={left.path}>
          <span className="mr-2 px-1.5 rounded bg-red-50 text-red-700">変更前</span>
          {basename(left.path)}
          {dirtyL && <span className="ml-1 text-gray-500">● 未保存</span>}
        </div>
        <div className="flex-1 min-w-0 px-4 py-1 truncate border-l border-gray-200" title={right.path}>
          <span className="mr-2 px-1.5 rounded bg-green-50 text-green-700">変更後</span>
          {basename(right.path)}
          {dirtyR && <span className="ml-1 text-gray-500">● 未保存</span>}
        </div>
      </div>

      <div className="flex-1 min-h-0">
        <DiffEditor
          original={left.text}
          modified={right.text}
          language="plaintext"
          theme="ane-custom"
          onMount={(ed) => {
            diffRef.current = ed;
            if (import.meta.env.DEV) (window as unknown as { __aneDiffEd?: unknown }).__aneDiffEd = ed; // 開発時の確認用
            ed.onDidUpdateDiff(() => {
              countChanges();
              ensureWrap();
            });
            ed.getOriginalEditor().onDidLayoutChange(ensureWrap);
            // 編集内容が保存済みの内容と違えば「未保存」
            ed.getOriginalEditor().onDidChangeModelContent(() => setDirtyL(ed.getOriginalEditor().getValue() !== saved.current.left));
            ed.getModifiedEditor().onDidChangeModelContent(() => setDirtyR(ed.getModifiedEditor().getValue() !== saved.current.right));
            countChanges();
            applyWrap();
          }}
          options={{
            readOnly: !editable,
            originalEditable: editable,
            renderSideBySide: sideBySide,
            ignoreTrimWhitespace: ignoreSpace,
            hideUnchangedRegions: { enabled: foldSame, contextLineCount: 3, minimumLineCount: 4, revealLineCount: 20 },
            diffAlgorithm: "advanced",
            renderIndicators: true,
            enableSplitViewResizing: true,
            fontFamily: buildFontStack(fontName),
            fontSize,
            wordWrap: wrap ? "on" : "off",
            diffWordWrap: wrap ? "on" : "off", // 変更前（左）側も同じに折り返す
            renderLineHighlight: "none", // 編集用のカーソル行の色は、比較画面では出さない
            fullwidthCharacterWidth: "twoCells",
            wordWrapBreakAfterCharacters: KINSOKU_NO_LINE_START,
            wordWrapBreakBeforeCharacters: KINSOKU_NO_LINE_END,
            unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false, nonBasicASCII: false },
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            smoothScrolling: false,
            renderWhitespace: "none",
          }}
        />
      </div>
    </div>
  );
});

export default DiffView;
