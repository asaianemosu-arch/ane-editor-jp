import { useEffect, useRef, useState } from "react";
import { getPlaces, listDir, type DirEntry, type Place } from "./api";

export const parentOf = (p: string) => p.replace(/\/[^/]+\/?$/, "") || "/";
export const joinPath = (dir: string, name: string) => `${dir.replace(/\/$/, "")}/${name}`;

/** フォルダをたどるための状態（現在のフォルダ・内容・戻る/進む履歴・よく使う場所）。保存/開くダイアログで共有する */
export function useDirNav(initialDir: string) {
  const [dir, setDir] = useState(initialDir);
  const [entries, setEntries] = useState<DirEntry[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [error, setError] = useState("");
  const hist = useRef<{ stack: string[]; i: number }>({ stack: [], i: -1 });
  const [, rerender] = useState(0);

  const load = (target: string, push: boolean) =>
    listDir(target)
      .then((list) => {
        setEntries(list);
        setDir(target);
        setError("");
        if (push) {
          const h = hist.current;
          h.stack = h.stack.slice(0, h.i + 1);
          h.stack.push(target);
          h.i = h.stack.length - 1;
          rerender((n) => n + 1);
        }
      })
      .catch((e) => setError(String(e)));

  useEffect(() => {
    getPlaces()
      .then((p) => {
        setPlaces(p);
        if (!initialDir) load(p[0]?.path ?? "/", true); // 開始フォルダが無ければホームから
      })
      .catch(() => {
        if (!initialDir) load("/", true);
      });
    if (initialDir) load(initialDir, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const h = hist.current;
  return {
    dir,
    entries,
    places,
    error,
    setError,
    go: (target: string) => load(target, true),
    up: () => load(parentOf(dir), true),
    back: () => {
      if (h.i > 0) {
        h.i--;
        rerender((n) => n + 1);
        load(h.stack[h.i], false);
      }
    },
    forward: () => {
      if (h.i < h.stack.length - 1) {
        h.i++;
        rerender((n) => n + 1);
        load(h.stack[h.i], false);
      }
    },
    canBack: h.i > 0,
    canForward: h.i < h.stack.length - 1,
  };
}
