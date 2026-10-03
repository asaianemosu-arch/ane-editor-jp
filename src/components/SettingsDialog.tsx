import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FONT_PRESETS, isFontInstalled, isMonospaced } from "../lib/fonts";
import { getBackupDir, listFonts } from "../lib/api";
import { APPEARANCE_DEFAULTS, type Settings } from "../lib/settings";
import OpenFileDialog from "./OpenFileDialog";
import { ACCENT, Group, NumberField, Popup, Row, Segmented, Swatch, Switch, btn } from "./ui";

interface Props {
  fontAligned: boolean | null; // 選んだフォントを、全角:半角=2:1 にそろえられたか（null は確認中）
  settings: Settings;
  recentCount: number;
  onClearRecent: () => void;
  onExport: () => void;
  onImport: () => void;
  onResetAll: () => void;
  onChange: (p: Partial<Settings>) => void;
  onClose: () => void;
}

export default function SettingsDialog({ fontAligned, settings: s, recentCount, onClearRecent, onExport, onImport, onResetAll, onChange, onClose }: Props) {
  const wrapMode = s.wrap === 0 ? "off" : s.wrap === -1 ? "window" : "fixed";
  const installed = useMemo(() => FONT_PRESETS.filter((f) => isFontInstalled(f.name)), []);
  const [allFonts, setAllFonts] = useState<string[] | null>(null);
  const [monoOnly, setMonoOnly] = useState(true);
  useEffect(() => {
    listFonts()
      .then(setAllFonts)
      .catch(() => setAllFonts([])); // Tauri 外などで取得できない場合は候補のみ
  }, []);
  const monoCache = useMemo(() => new Map<string, boolean>(), []);
  const families = useMemo(
    () =>
      (allFonts ?? []).filter((n) => {
        if (!monoOnly) return true;
        if (!monoCache.has(n)) monoCache.set(n, isMonospaced(n));
        return monoCache.get(n);
      }),
    [allFonts, monoOnly, monoCache],
  );
  const recommendedNames = new Set(installed.map((f) => f.name));
  const others = families.filter((n) => !recommendedNames.has(n));
  const known = recommendedNames.has(s.fontName) || others.includes(s.fontName);

  // バックアップ先（未設定ならアプリ既定の場所を表示する）
  const [defaultBackupDir, setDefaultBackupDir] = useState("");
  const [backupErr, setBackupErr] = useState("");
  const [pickingBackup, setPickingBackup] = useState(false);
  useEffect(() => {
    getBackupDir(s.backupDir)
      .then((d) => (setDefaultBackupDir(d), setBackupErr("")))
      .catch((e) => setBackupErr(String(e)));
  }, [s.backupDir]);

  return (
    <div className="fixed inset-0 z-50 bg-black/25 flex items-start justify-center pt-10" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="w-[640px] max-h-[86vh] flex flex-col rounded-xl bg-[#f2f2f4] shadow-[0_22px_70px_rgba(0,0,0,0.4)] ring-1 ring-black/15 overflow-hidden text-[#1d1d1f]">
        <div className="relative h-11 flex items-center justify-center border-b border-black/[0.08] bg-[#f6f6f7] shrink-0">
          <span className="text-[14px] font-semibold">設定</span>
          <button onClick={onClose} className="absolute right-3 w-6 h-6 rounded-full bg-black/[0.07] hover:bg-black/[0.13] text-black/55 text-[11px] cursor-default" aria-label="閉じる">
            ✕
          </button>
        </div>

        <div className="overflow-auto px-5 pt-5">
          <Group title="文章">
            <Row label="折り返し" hint="全角は2桁・半角は1桁。行頭禁則（、。」など）も適用します。">
              <Segmented
                value={wrapMode}
                onChange={(v) => onChange({ wrap: v === "off" ? 0 : v === "window" ? -1 : s.wrap > 0 ? s.wrap : s.unit === "char" ? 40 : 80 })}
                options={[
                  { value: "off", label: "なし" },
                  { value: "fixed", label: "文字数" },
                  { value: "window", label: "ウィンドウ幅" },
                ]}
              />
            </Row>
            {wrapMode === "fixed" && (
              <Row label="1行の文字数">
                <NumberField value={s.wrap} min={1} max={1000} onCommit={(wrap) => onChange({ wrap })} />
                <Popup value={s.unit} onChange={(v) => onChange({ unit: v as Settings["unit"] })}>
                  <option value="char">文字（全角=1）</option>
                  <option value="col">桁（半角=1）</option>
                </Popup>
              </Row>
            )}
            <Row label="1ページの行数" hint="0 でページ区切りなし。原稿用紙換算に使います。">
              <NumberField value={s.rows} min={0} max={1000} onCommit={(rows) => onChange({ rows })} unit="行" />
            </Row>
            <Row label="行番号" hint="表示行: 折り返した1行ごとに連番を振ります。">
              <Segmented
                value={s.lineNumbers}
                onChange={(lineNumbers) => onChange({ lineNumbers })}
                options={[
                  { value: "logical", label: "論理行" },
                  { value: "visual", label: "表示行" },
                ]}
              />
            </Row>
            <Row label="タブ幅" hint="Tab キーは空白ではなくタブ文字を入力します。">
              <NumberField value={s.tabSize} min={1} max={16} onCommit={(tabSize) => onChange({ tabSize })} unit="桁" />
            </Row>
          </Group>

          <Group title="フォント">
            <Row label="フォント" hint="Mac にインストール済みのフォントから選べます。">
              <Popup value={s.fontName} onChange={(fontName) => onChange({ fontName })} width="max-w-[230px]">
                <optgroup label="おすすめ">
                  {installed.map((f) => (
                    <option key={f.name} value={f.name}>
                      {f.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={allFonts === null ? "すべて（読み込み中…）" : `すべて（${others.length}）`}>
                  {!known && <option value={s.fontName}>{s.fontName}</option>}
                  {others.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </optgroup>
              </Popup>
            </Row>
            {fontAligned === false && (
              <div className="px-4 py-2.5 text-[12px] leading-snug bg-amber-50 text-amber-800 rounded-b-xl">
                このフォントは、全角と半角の幅を2:1にそろえられません（システム書体のため）。字数のルーラーや桁折りが、実際の文字位置とずれます。
                BIZ UD ゴシック、Menlo、Monaco などをおすすめします。
              </div>
            )}
            <Row label="等幅のフォントだけ表示" hint="英数字が等幅でないと、ルーラーや折り返し桁がずれます。">
              <Switch on={monoOnly} onChange={setMonoOnly} label="等幅のフォントだけ表示" />
            </Row>
            <Row label="文字サイズ">
              <NumberField value={s.fontSize} min={8} max={72} onCommit={(fontSize) => onChange({ fontSize })} unit="px" />
            </Row>
          </Group>

          <Group title="画面">
            <Row label="ツールバー">
              <Switch on={s.toolbar} onChange={(toolbar) => onChange({ toolbar })} label="ツールバー" />
            </Row>
            <Row label="ルーラー">
              <Switch on={s.ruler} onChange={(ruler) => onChange({ ruler })} label="ルーラー" />
            </Row>
            <Row label="縦書きプレビュー" hint="エディタの右に縦書きで表示します（読み取り専用）。">
              <Switch on={s.preview} onChange={(preview) => onChange({ preview })} label="縦書きプレビュー" />
            </Row>
            {s.preview && (
              <Row label="マス目（原稿用紙）" hint="1行の文字数・1ページの行数の設定に連動します。">
                <Switch on={s.previewGrid} onChange={(previewGrid) => onChange({ previewGrid })} label="マス目" />
              </Row>
            )}
            <Row label="空白を記号で表示">
              <label className="flex items-center gap-1.5 text-[12.5px]">
                <Switch on={s.showFullSpace} onChange={(showFullSpace) => onChange({ showFullSpace })} label="全角空白" />
                全角 □
              </label>
              <label className="flex items-center gap-1.5 text-[12.5px]">
                <Switch on={s.showHalfSpace} onChange={(showHalfSpace) => onChange({ showHalfSpace })} label="半角空白" />
                半角 _
              </label>
              <label className="flex items-center gap-1.5 text-[12.5px]">
                <Switch on={s.showTab} onChange={(showTab) => onChange({ showTab })} label="タブ" />
                タブ &gt;
              </label>
              <label className="flex items-center gap-1.5 text-[12.5px]">
                <Switch on={s.showNewline} onChange={(showNewline) => onChange({ showNewline })} label="改行" />
                改行 ↵
              </label>
            </Row>
          </Group>

          <Group title="色">
            <Row label="文字と背景">
              <Swatch label="文字" value={s.textColor} onChange={(textColor) => onChange({ textColor })} />
              <Swatch label="背景" value={s.bgColor} onChange={(bgColor) => onChange({ bgColor })} />
            </Row>
            <Row label="カーソル行">
              <Swatch label="背景" value={s.cursorLineColor} onChange={(cursorLineColor) => onChange({ cursorLineColor })} />
            </Row>
            <Row label="行番号">
              <Swatch label="通常" value={s.lineNumberColor} onChange={(lineNumberColor) => onChange({ lineNumberColor })} />
              <Swatch label="カーソル行" value={s.activeLineNumberColor} onChange={(activeLineNumberColor) => onChange({ activeLineNumberColor })} />
            </Row>
            <Row label="ルーラー">
              <Swatch label="目盛り" value={s.rulerColor} onChange={(rulerColor) => onChange({ rulerColor })} />
              <Swatch label="背景" value={s.rulerBgColor} onChange={(rulerBgColor) => onChange({ rulerBgColor })} />
            </Row>
            <Row label="空白記号">
              <Swatch label="色" value={s.whitespaceColor} onChange={(whitespaceColor) => onChange({ whitespaceColor })} />
            </Row>
            <Row label="ファイルへ飛ぶ行" hint="「/パス:行番号:」で始まる行（保存したGrep結果など）。ダブルクリックか ⌘クリックで開きます。">
              <Swatch label="色" value={s.linkColor} onChange={(linkColor) => onChange({ linkColor })} />
              <Switch on={s.linkUnderline} onChange={(linkUnderline) => onChange({ linkUnderline })} label="下線" />
            </Row>
            <Row label="色を初期状態に戻す">
              <button className={btn} onClick={() => onChange(APPEARANCE_DEFAULTS)}>
                戻す
              </button>
            </Row>
          </Group>

          <Group title="保存">
            <Row label="自動保存" hint="保存先のあるファイルが対象です。">
              {s.autoSave && (
                <Popup value={String(s.autoSaveSec)} onChange={(v) => onChange({ autoSaveSec: Number(v) })}>
                  {[10, 30, 60, 300].map((sec) => (
                    <option key={sec} value={sec}>
                      {sec >= 60 ? `${sec / 60}分` : `${sec}秒`}ごと
                    </option>
                  ))}
                </Popup>
              )}
              <Switch on={s.autoSave} onChange={(autoSave) => onChange({ autoSave })} label="自動保存" />
            </Row>
            <Row label="バックアップ" hint="保存のたびに、上書き前のファイルを退避します。">
              <Popup value={s.backup} onChange={(v) => onChange({ backup: v as Settings["backup"] })}>
                <option value="off">しない</option>
                <option value="sibling">同じフォルダに .bak（1世代）</option>
                <option value="folder">バックアップフォルダ（10世代）</option>
              </Popup>
            </Row>
            <Row label="バックアップ先" hint={s.backup === "folder" ? undefined : "「バックアップフォルダ」を選ぶと使われます。"}>
              <span className={`max-w-[200px] truncate px-2 py-1 rounded-md bg-black/[0.05] text-[12px] select-text ${s.backup === "folder" ? "" : "opacity-50"}`} title={s.backupDir || defaultBackupDir}>
                {s.backupDir || defaultBackupDir || "（既定の場所）"}
              </span>
              <button className={btn} onClick={() => setPickingBackup(true)}>
                選択…
              </button>
              <button className={btn} disabled={!s.backupDir} onClick={() => onChange({ backupDir: "" })}>
                既定
              </button>
            </Row>
            {backupErr && <div className="px-4 py-2 text-[12px] text-red-600 select-text">{backupErr}</div>}
            <Row label="最近使ったファイル" hint="0 にすると履歴を使いません。">
              <NumberField value={s.recentMax} min={0} max={30} onCommit={(recentMax) => onChange({ recentMax })} unit="件" />
              <button className={btn} onClick={onClearRecent} disabled={recentCount === 0}>
                消去（{recentCount}）
              </button>
            </Row>
          </Group>

          <Group title="設定ファイル">
            <Row label="書き出し・読み込み" hint="設定を JSON ファイルに保存して、バックアップや別の Mac への引き継ぎに使えます。">
              <button className={btn} onClick={onExport}>
                保存…
              </button>
              <button className={btn} onClick={onImport}>
                読み込む…
              </button>
            </Row>
            <Row label="すべての設定を初期化">
              <button className={`${btn} text-red-600`} onClick={onResetAll}>
                初期化…
              </button>
            </Row>
          </Group>
        </div>

        <div className="flex justify-end px-5 py-3 border-t border-black/[0.08] bg-[#f6f6f7] shrink-0">
          <button onClick={onClose} className="h-[26px] px-5 rounded-md text-[13px] text-white font-medium shadow-sm cursor-default" style={{ background: ACCENT }}>
            完了
          </button>
        </div>
      </div>

      {pickingBackup && (
        <OpenFileDialog
          title="バックアップを保存するフォルダを選択"
          mode="folder"
          initialDir={s.backupDir || defaultBackupDir}
          onSubmit={(dir) => {
            onChange({ backupDir: dir });
            setPickingBackup(false);
          }}
          onCancel={() => setPickingBackup(false)}
        />
      )}
    </div>
  );
}
