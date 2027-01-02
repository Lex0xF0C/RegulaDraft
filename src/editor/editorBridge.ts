import { useSyncExternalStore } from 'react';
import type { MenuEntry } from '../components/MenuBar';
import type { ContainerLevel } from '../types/legal';

/**
 * 本文エディタ(ProseMirror)の操作を、メニュー・ツールバー・右パネルから使うための受け渡し口。
 * エディタ本体は状態を持ち続け、外側へは「いま使える命令」と「カーソル位置の状態」だけを公開する。
 * 公開する値は内容が変わったときだけ通知する(入力のたびに App を描き直さない)。
 */
export interface EditorCommands {
  undo: () => void;
  redo: () => void;
  split: () => void;
  merge: () => void;
  addArticle: () => void;
  addBranch: () => void;
  moveArticle: (dir: -1 | 1) => void;
  removeArticle: () => void;
  removeElement: () => void;
  addSection: () => void;
  moveSection: (dir: -1 | 1) => void;
  removeSection: () => void;
  appendIn: (kind: 'article' | 'container') => void;
  addRequired: () => void;
  changeLevel: (level: ContainerLevel) => void;
  focus: () => void;
}

export interface EditorCaps {
  /** 区分(章など)の操作を持つ本則のエディタか(附則は false) */
  sections: boolean;
  hasArticle: boolean;
  hasContainer: boolean;
  hasElement: boolean;
  canAppendArticle: boolean;
  canAppendContainer: boolean;
  missingRequired: number;
  profileLabel: string;
  level: ContainerLevel | null;
  levelChoices: { level: ContainerLevel; label: string }[];
  /** 例: 「第3条 第2項」 */
  positionLabel: string | null;
}

interface Snapshot {
  activeId: string | null;
  commands: EditorCommands | null;
  caps: EditorCaps | null;
  panelHost: HTMLElement | null;
  /** 表示メニューで選ぶ変更マークの基準の版(空なら表示しない) */
  baselineRevId: string;
}

let snap: Snapshot = { activeId: null, commands: null, caps: null, panelHost: null, baselineRevId: '' };
let capsKey = '';
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (patch: Partial<Snapshot>) => {
  snap = { ...snap, ...patch };
  emit();
};

export const editorBridge = {
  activate(id: string, commands: EditorCommands) {
    if (snap.activeId === id && snap.commands === commands) return;
    capsKey = '';
    set({ activeId: id, commands, caps: null });
  },
  /** 公開するカーソル位置の状態(内容が同じなら通知しない) */
  publishCaps(id: string, caps: EditorCaps) {
    if (snap.activeId !== id) return;
    const key = JSON.stringify(caps);
    if (key === capsKey) return;
    capsKey = key;
    set({ caps });
  },
  release(id: string) {
    if (snap.activeId !== id) return;
    capsKey = '';
    set({ activeId: null, commands: null, caps: null });
  },
  setPanelHost(el: HTMLElement | null) {
    if (snap.panelHost !== el) set({ panelHost: el });
  },
  setBaseline(id: string) {
    if (snap.baselineRevId !== id) set({ baselineRevId: id });
  },
  getActiveId: () => snap.activeId,
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export function useEditorBridge(): Snapshot {
  return useSyncExternalStore(subscribe, () => snap);
}

/** 編集・挿入メニューと右クリックメニューの項目(命令が無いときは無効の項目) */
export function editorMenuItems(commands: EditorCommands | null, caps: EditorCaps | null) {
  const on = !!commands && !!caps;
  const art = on && caps!.hasArticle;
  const sec = on && caps!.sections;
  const item = (label: string, enabled: boolean, run: () => void, shortcut?: string): MenuEntry => ({ label, shortcut, disabled: !enabled, onSelect: run });
  const sep: MenuEntry = { type: 'separator' };
  const c = commands;
  const edit: MenuEntry[] = [
    item('元に戻す', !!c, () => c!.undo(), 'Ctrl+Z'),
    item('やり直し', !!c, () => c!.redo(), 'Ctrl+Y'),
    sep,
    item('条を分割(カーソルの項から)', art, () => c!.split()),
    item('次の条と結合', art, () => c!.merge()),
    item('条を上へ', art, () => c!.moveArticle(-1), 'Alt+↑'),
    item('条を下へ', art, () => c!.moveArticle(1), 'Alt+↓'),
    sep,
    item('区分(章など)を上へ', sec && caps!.hasContainer, () => c!.moveSection(-1)),
    item('区分(章など)を下へ', sec && caps!.hasContainer, () => c!.moveSection(1)),
    sep,
    item('項・号を削除', on && caps!.hasElement, () => c!.removeElement()),
    item('条を削除…', art, () => c!.removeArticle()),
    item('区分を中の条ごと削除…', sec && caps!.hasContainer, () => c!.removeSection()),
  ];
  const insert: MenuEntry[] = [
    item('この条の後ろに条を追加', art, () => c!.addArticle()),
    item('この条の直後に枝番の条を挿入', art, () => c!.addBranch()),
    sep,
    item('区分(章など)を追加', sec, () => c!.addSection()),
    item('この区分の中に条を追加', sec && caps!.canAppendArticle, () => c!.appendIn('article')),
    item('この区分の中に下位の区分を追加', sec && caps!.canAppendContainer, () => c!.appendIn('container')),
    ...(on && caps!.missingRequired > 0
      ? [sep, item(`「${caps!.profileLabel}」の必須の条を追加(${caps!.missingRequired}件)`, true, () => c!.addRequired())]
      : []),
  ];
  const context: MenuEntry[] = [
    item('条を分割', art, () => c!.split()),
    item('次の条と結合', art, () => c!.merge()),
    item('条を上へ', art, () => c!.moveArticle(-1), 'Alt+↑'),
    item('条を下へ', art, () => c!.moveArticle(1), 'Alt+↓'),
    sep,
    item('この条の後ろに条を追加', art, () => c!.addArticle()),
    item('枝番の条を挿入', art, () => c!.addBranch()),
    item('区分を追加', sec, () => c!.addSection()),
    sep,
    item('項・号を削除', on && caps!.hasElement, () => c!.removeElement()),
    item('条を削除…', art, () => c!.removeArticle()),
  ];
  return { edit, insert, context };
}
