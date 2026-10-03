import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { message } from "@tauri-apps/plugin-dialog";
import { printPage } from "../lib/api";
import { buildFontStack } from "../lib/fonts";
import { DEFAULT_PRINT, PAPERS, layoutPrint, loadPrint, savePrint, type PrintSettings } from "../lib/printLayout";
import { ACCENT, Group, NumberField, Popup, Row, Segmented, Switch } from "./ui";
import { withTateChuYoko } from "./VerticalPreview";

interface Props {
  text: string; // 文書全体
  selection: string | null; // 選択範囲（あれば「選択範囲だけ」を選べる）
  fileName: string;
  fontName: string;
  wrapCols: number; // エディタの桁折り（半角=1の桁数。0以下は桁折りなし）
  tabSize: number;
  onClose: () => void;
}

const MM_PX = 96 / 25.4;

/** 文字（'0'）の幅が 1em の何倍か。BIZ UD ゴシックなど全角:半角=2:1 のフォントは 0.5 */
function measureHalfRatio(fontStack: string): number {
  const g = document.createElement("canvas").getContext("2d");
  if (!g) return 0.5;
  g.font = `100px ${fontStack}`;
  const w = g.measureText("0").width / 100;
  return w > 0.3 && w < 0.8 ? w : 0.5;
}

/** 印刷: 設定を選び、ページ分けをプレビューで確認してから、OS 標準の印刷ダイアログ（PDF 保存も可）へ進む */
export default function PrintDialog({ text, selection, fileName, fontName, wrapCols, tabSize, onClose }: Props) {
  const [st, setSt] = useState<PrintSettings>(() => {
    const s = loadPrint();
    return { ...s, scope: s.scope === "selection" && !selection ? "all" : s.scope };
  });
  const patch = (p: Partial<PrintSettings>) => setSt((s) => ({ ...s, ...p }));
  useEffect(() => savePrint(st), [st]);

  const fontStack = buildFontStack(fontName);
  const halfRatio = useMemo(() => measureHalfRatio(fontStack), [fontStack]);
  const body = st.scope === "selection" && selection ? selection : text;
  const L = useMemo(() => layoutPrint(body, st, { wrapCols, tabSize, halfRatio }), [body, st, wrapCols, tabSize, halfRatio]);
  const paper = PAPERS.find((p) => p.id === st.paper) ?? PAPERS[0];

  // プレビューの拡大率（幅に合わせる / 固定）
  const paneRef = useRef<HTMLDivElement>(null);
  const [paneW, setPaneW] = useState(600);
  const [zoomMode, setZoomMode] = useState<"fit" | "0.5" | "0.75" | "1">("fit");
  useEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setPaneW(el.clientWidth));
    ro.observe(el);
    setPaneW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const zoom = zoomMode === "fit" ? Math.min(1, Math.max(0.2, (paneW - 56) / (L.pageW * MM_PX))) : Number(zoomMode);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const print = async () => {
    try {
      await printPage(paper.w, paper.h, st.landscape);
    } catch (e) {
      message(`印刷を開始できませんでした: ${e}`, { title: "エラー", kind: "error" });
    }
  };

  const marginField = (label: string, key: "marginTop" | "marginBottom" | "marginLeft" | "marginRight") => (
    <Row label={label}>
      <NumberField value={st[key]} min={0} max={100} onCommit={(v) => patch({ [key]: v })} unit="mm" />
    </Row>
  );

  const vertical = st.mode === "vertical";
  const total = L.pages.length;
  const label = (n: number) => (st.footer === "pageTotal" ? `${n} / ${total}` : st.footer === "page" ? `${n}` : "");

  const sheet = (rows: (typeof L.pages)[number], n: number) => (
    <div
      key={n}
      className="sheet"
      style={
        {
          position: "relative",
          width: `${L.pageW}mm`,
          height: `${L.pageH}mm`,
          ["--sheet-h" as string]: `${L.pageH}mm`,
          background: "#fff",
          color: "#000",
          overflow: "hidden",
          fontFamily: fontStack,
          boxShadow: "0 2px 12px rgba(0,0,0,0.25)",
          flex: "none",
        } as React.CSSProperties
      }
    >
      {st.header === "filename" && (
        <div style={{ position: "absolute", left: `${st.marginLeft}mm`, right: `${st.marginRight}mm`, top: `${Math.max(3, st.marginTop / 2 - 2)}mm`, fontSize: "8pt", color: "#666", whiteSpace: "nowrap", overflow: "hidden" }}>
          {fileName}
        </div>
      )}
      <div
        style={{
          position: "absolute",
          left: `${st.marginLeft}mm`,
          top: `${st.marginTop}mm`,
          width: `${L.contentW}mm`,
          height: `${L.contentH}mm`,
          fontSize: `${L.fontPt}pt`,
          lineHeight: `${L.lineMm}mm`,
          whiteSpace: "pre",
          overflow: "hidden",
          fontKerning: "none",
          fontFeatureSettings: '"kern" 0, "palt" 0, "halt" 0',
          ...(vertical ? { writingMode: "vertical-rl", textOrientation: "mixed", lineBreak: "strict" } : {}),
        }}
      >
        {rows.map((r, i) =>
          vertical ? (
            <div key={i} style={{ width: `${L.lineMm}mm`, height: `${L.contentH}mm` }}>
              {r.text ? withTateChuYoko(r.text) : " "}
            </div>
          ) : (
            <div key={i} style={{ height: `${L.lineMm}mm`, display: "flex" }}>
              {st.lineNumbers && (
                <span style={{ width: `${L.gutterMm}mm`, flex: "none", textAlign: "right", paddingRight: "1.5mm", color: "#888", fontSize: "0.8em" }}>{r.lineNo ?? ""}</span>
              )}
              <span>{r.text || " "}</span>
            </div>
          ),
        )}
      </div>
      {st.footer !== "none" && (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: `${Math.max(3, st.marginBottom / 2 - 2)}mm`, textAlign: "center", fontSize: "8pt", color: "#666" }}>{label(n)}</div>
      )}
    </div>
  );

  return createPortal(
    <div className="print-portal fixed inset-0 z-[60] flex bg-[#e6e6e9] text-[#1d1d1f]">
      {/* 設定（印刷時は出ない） */}
      <div className="no-print w-[340px] shrink-0 flex flex-col border-r border-black/10 bg-[#f2f2f4]">
        <div className="h-11 flex items-center justify-center border-b border-black/[0.08] bg-[#f6f6f7] text-[14px] font-semibold shrink-0">プリント</div>
        <div className="flex-1 overflow-auto px-4 pt-4">
          <Group title="用紙">
            <Row label="用紙サイズ">
              <Popup value={st.paper} onChange={(paperId) => patch({ paper: paperId })}>
                {PAPERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Popup>
            </Row>
            <Row label="向き">
              <Segmented
                value={st.landscape ? "l" : "p"}
                onChange={(v) => patch({ landscape: v === "l" })}
                options={[
                  { value: "p", label: "縦" },
                  { value: "l", label: "横" },
                ]}
              />
            </Row>
          </Group>

          <Group title="余白">
            {marginField("上", "marginTop")}
            {marginField("下", "marginBottom")}
            {marginField("左", "marginLeft")}
            {marginField("右", "marginRight")}
          </Group>

          <Group title="文字の組み方">
            <Row label="書き方">
              <Segmented
                value={st.mode}
                onChange={(mode) => patch({ mode })}
                options={[
                  { value: "horizontal", label: "横書き" },
                  { value: "vertical", label: "縦書き" },
                ]}
              />
            </Row>
            <Row label="桁折りを反映" hint={wrapCols > 0 ? `エディタの設定（半角${wrapCols}桁＝全角${wrapCols / 2}字）で折り返します。` : "エディタで桁折りが設定されていないので、用紙の幅で折り返します。"}>
              <Switch on={st.followWrap} onChange={(followWrap) => patch({ followWrap })} label="桁折りを反映" />
            </Row>
            <Row label="文字サイズ" hint={st.fontSizePt <= 0 ? `自動（${L.fontPt.toFixed(1)}pt）。1行の文字数が用紙に収まる大きさにします。` : undefined}>
              <Switch on={st.fontSizePt <= 0} onChange={(auto) => patch({ fontSizePt: auto ? 0 : Math.round(L.fontPt * 2) / 2 })} label="文字サイズを自動" />
              {st.fontSizePt > 0 && <NumberField value={st.fontSizePt} min={5} max={72} onCommit={(fontSizePt) => patch({ fontSizePt })} unit="pt" />}
            </Row>
            <Row label="行間" hint="文字サイズに対する倍率です。">
              <Popup value={String(st.lineHeight)} onChange={(v) => patch({ lineHeight: Number(v) })}>
                {[1.2, 1.4, 1.5, 1.7, 1.8, 2, 2.4].map((v) => (
                  <option key={v} value={v}>
                    {v} 倍
                  </option>
                ))}
              </Popup>
            </Row>
            {!vertical && (
              <Row label="行番号">
                <Switch on={st.lineNumbers} onChange={(lineNumbers) => patch({ lineNumbers })} label="行番号" />
              </Row>
            )}
          </Group>

          <Group title="ヘッダ・フッタ">
            <Row label="ヘッダ">
              <Popup value={st.header} onChange={(v) => patch({ header: v as PrintSettings["header"] })}>
                <option value="none">なし</option>
                <option value="filename">ファイル名</option>
              </Popup>
            </Row>
            <Row label="フッタ">
              <Popup value={st.footer} onChange={(v) => patch({ footer: v as PrintSettings["footer"] })}>
                <option value="none">なし</option>
                <option value="page">ページ番号</option>
                <option value="pageTotal">ページ番号 / 全ページ数</option>
              </Popup>
            </Row>
          </Group>

          <Group title="印刷する範囲">
            <Row label="範囲" hint={selection ? undefined : "選択範囲がないので、全文を印刷します。"}>
              <Segmented
                value={st.scope}
                onChange={(scope) => patch({ scope })}
                options={[
                  { value: "all", label: "全文" },
                  { value: "selection", label: "選択範囲" },
                ]}
              />
            </Row>
          </Group>

          <button className="mb-5 text-[12px] text-black/50 hover:text-black/80 cursor-default" onClick={() => setSt({ ...DEFAULT_PRINT })}>
            印刷設定を初期状態に戻す
          </button>
        </div>
        <div className="flex items-center gap-2 px-4 py-3 border-t border-black/[0.08] bg-[#f6f6f7] shrink-0">
          <span className="text-[12px] text-black/50 flex-1">{total} ページ・全 {L.totalRows} 行</span>
          <button onClick={onClose} className="h-[26px] px-4 rounded-md bg-white ring-1 ring-black/15 shadow-sm text-[13px] cursor-default hover:bg-black/[0.03]" title="Esc キーでも閉じられます">
            閉じる
          </button>
          <button onClick={print} className="h-[26px] px-4 rounded-md text-[13px] text-white font-medium shadow-sm cursor-default" style={{ background: ACCENT }}>
            プリント…
          </button>
        </div>
      </div>

      {/* プレビュー */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="no-print h-11 flex items-center gap-3 px-4 border-b border-black/10 bg-[#f6f6f7] text-[12px] text-black/55 shrink-0">
          <span>
            用紙 {paper.id}（{st.landscape ? "横" : "縦"}）／ {L.fontPt.toFixed(1)}pt ／ 1行 {Math.floor(L.cols / 2)} 字 ／ 1ページ {L.rowsPerPage} {vertical ? "列" : "行"}
          </span>
          <span className="flex-1" />
          <span>表示</span>
          <Popup value={zoomMode} onChange={(v) => setZoomMode(v as typeof zoomMode)}>
            <option value="fit">幅に合わせる</option>
            <option value="0.5">50%</option>
            <option value="0.75">75%</option>
            <option value="1">100%</option>
          </Popup>
        </div>
        <div ref={paneRef} className="print-pane flex-1 overflow-auto">
          <div className="sheets flex flex-col items-center gap-5 py-6" style={{ zoom }}>
            {L.pages.map((rows, i) => sheet(rows, i + 1))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
