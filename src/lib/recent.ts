const KEY = "ane-editor-jp.recentFiles";
export const MAX_RECENT_LIMIT = 30;

export function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveRecent(list: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // 保存できなくても動作は継続
  }
}

/** 先頭に追加（重複は除去）して上限で切る。max<=0 なら履歴なし */
export const pushRecent = (list: string[], path: string, max: number) =>
  max > 0 ? [path, ...list.filter((p) => p !== path)].slice(0, max) : [];
