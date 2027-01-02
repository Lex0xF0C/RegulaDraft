import type { ArticleNode, ItemNode, ParagraphNode } from '../types/legal';
import { makeId } from '../utils/provisionOps';

/**
 * 条1つ分の構造編集(Enter / Backspace / Tab / Shift+Tab)。純関数。
 * エディタの文書ではなく ArticleNode を直接変形し、結果とカーソル位置(ID+文字位置)を返す。
 * 返り値が null のときは「何もしない」。
 */
export interface Focus { id: string; offset: number }
export interface OpResult { article: ArticleNode; focus: Focus }

type Loc =
  | { kind: 'para'; p: number }
  | { kind: 'item'; p: number; path: number[] };

function locateItem(items: ItemNode[], id: string, prefix: number[]): number[] | null {
  for (let i = 0; i < items.length; i++) {
    if (items[i].id === id) return [...prefix, i];
    const r = locateItem(items[i].children, id, [...prefix, i]);
    if (r) return r;
  }
  return null;
}

function locate(a: ArticleNode, id: string): Loc | null {
  for (let p = 0; p < a.paragraphs.length; p++) {
    if (a.paragraphs[p].id === id) return { kind: 'para', p };
    const path = locateItem(a.paragraphs[p].items, id, []);
    if (path) return { kind: 'item', p, path };
  }
  return null;
}

/** path の指す項目を含む配列と、その中の位置、親項目(あれば)を返す */
function listAt(para: ParagraphNode, path: number[]) {
  let list = para.items;
  let parent: ItemNode | null = null;
  const grand: { list: ItemNode[]; parent: ItemNode | null }[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    grand.push({ list, parent });
    parent = list[path[i]];
    list = parent.children;
  }
  return { list, parent, idx: path[path.length - 1], grand };
}

const clone = (a: ArticleNode): ArticleNode => structuredClone(a);

export function enterAt(src: ArticleNode, id: string, offset: number): OpResult | null {
  const article = clone(src);
  const loc = locate(article, id);
  if (!loc) return null;
  if (loc.kind === 'para') {
    const p = article.paragraphs[loc.p];
    const atEnd = offset >= p.content.length;
    const np: ParagraphNode = { id: makeId('para'), content: atEnd ? '' : p.content.slice(offset), items: [] };
    if (!atEnd) {
      np.items = p.items;
      p.items = [];
      p.content = p.content.slice(0, offset);
    }
    article.paragraphs.splice(loc.p + 1, 0, np);
    return { article, focus: { id: np.id, offset: 0 } };
  }
  const para = article.paragraphs[loc.p];
  const { list, idx } = listAt(para, loc.path);
  const it = list[idx];
  if (it.content === '') return shiftTabAt(src, id);
  const atEnd = offset >= it.content.length;
  const ni: ItemNode = { id: makeId('item'), content: atEnd ? '' : it.content.slice(offset), children: [] };
  if (!atEnd) {
    ni.children = it.children;
    it.children = [];
    it.content = it.content.slice(0, offset);
  }
  list.splice(idx + 1, 0, ni);
  return { article, focus: { id: ni.id, offset: 0 } };
}

/** 先頭での Backspace: 直前の要素と結合(先頭の号は一段戻す) */
export function backspaceAtStart(src: ArticleNode, id: string): OpResult | null {
  const article = clone(src);
  const loc = locate(article, id);
  if (!loc) return null;
  if (loc.kind === 'para') {
    if (loc.p === 0) return null;
    const prev = article.paragraphs[loc.p - 1];
    const cur = article.paragraphs[loc.p];
    const offset = prev.content.length;
    prev.content += cur.content;
    prev.items.push(...cur.items);
    article.paragraphs.splice(loc.p, 1);
    return { article, focus: { id: prev.id, offset } };
  }
  const para = article.paragraphs[loc.p];
  const { list, idx } = listAt(para, loc.path);
  if (idx === 0) return shiftTabAt(src, id);
  const prev = list[idx - 1];
  const cur = list[idx];
  const offset = prev.content.length;
  prev.content += cur.content;
  prev.children.push(...cur.children);
  list.splice(idx, 1);
  return { article, focus: { id: prev.id, offset } };
}

/** Tab: 項→直前の項の号へ / 号→直前の号の下位の号へ */
export function tabAt(src: ArticleNode, id: string, offset: number): OpResult | null {
  const article = clone(src);
  const loc = locate(article, id);
  if (!loc) return null;
  if (loc.kind === 'para') {
    if (loc.p === 0) return null;
    const prev = article.paragraphs[loc.p - 1];
    const cur = article.paragraphs[loc.p];
    const item: ItemNode = { id: makeId('item'), content: cur.content, children: cur.items };
    prev.items.push(item);
    article.paragraphs.splice(loc.p, 1);
    return { article, focus: { id: item.id, offset } };
  }
  const para = article.paragraphs[loc.p];
  const { list, idx } = listAt(para, loc.path);
  if (idx === 0) return null;
  const [cur] = list.splice(idx, 1);
  list[idx - 1].children.push(cur);
  return { article, focus: { id: cur.id, offset } };
}

/** Shift+Tab: 号→一段上(最上位の号は新しい項になる) */
export function shiftTabAt(src: ArticleNode, id: string, offset = 0): OpResult | null {
  const article = clone(src);
  const loc = locate(article, id);
  if (!loc || loc.kind === 'para') return null;
  const para = article.paragraphs[loc.p];
  const { list, idx, grand } = listAt(para, loc.path);
  const cur = list[idx];
  const following = list.splice(idx + 1);
  list.splice(idx, 1);
  if (loc.path.length === 1) {
    const np: ParagraphNode = { id: makeId('para'), content: cur.content, items: [...cur.children, ...following] };
    article.paragraphs.splice(loc.p + 1, 0, np);
    return { article, focus: { id: np.id, offset } };
  }
  cur.children.push(...following);
  const up = grand[grand.length - 1];
  // list の親が listAt の parent。その親を含む配列(up.list)で parent の直後へ挿入
  const parentIdx = loc.path[loc.path.length - 2];
  up.list.splice(parentIdx + 1, 0, cur);
  return { article, focus: { id: cur.id, offset } };
}

/**
 * 複数行の貼り付け。1行目はカーソル位置に挿入し、2行目以降は同じ種類(項なら項、号なら同じ階層の号)の
 * 新しい要素として後ろへ並べる。カーソル以降の本文と、元の要素の号(下位)は最後の要素へ移る。
 */
export function pasteLinesAt(src: ArticleNode, id: string, offset: number, lines: string[]): OpResult | null {
  const ls = lines.map((l) => l.trim()).filter((l) => l !== '');
  if (ls.length === 0) return null;
  const article = clone(src);
  const loc = locate(article, id);
  if (!loc) return null;
  if (loc.kind === 'para') {
    const p = article.paragraphs[loc.p];
    const before = p.content.slice(0, offset);
    const after = p.content.slice(offset);
    if (ls.length === 1) {
      p.content = before + ls[0] + after;
      return { article, focus: { id: p.id, offset: before.length + ls[0].length } };
    }
    const created: ParagraphNode[] = ls.slice(1).map((t) => ({ id: makeId('para'), content: t, items: [] }));
    const last = created[created.length - 1];
    last.content += after;
    last.items = p.items;
    p.items = [];
    p.content = before + ls[0];
    article.paragraphs.splice(loc.p + 1, 0, ...created);
    return { article, focus: { id: last.id, offset: ls[ls.length - 1].length } };
  }
  const para = article.paragraphs[loc.p];
  const { list, idx } = listAt(para, loc.path);
  const it = list[idx];
  const before = it.content.slice(0, offset);
  const after = it.content.slice(offset);
  if (ls.length === 1) {
    it.content = before + ls[0] + after;
    return { article, focus: { id: it.id, offset: before.length + ls[0].length } };
  }
  const created: ItemNode[] = ls.slice(1).map((t) => ({ id: makeId('item'), content: t, children: [] }));
  const last = created[created.length - 1];
  last.content += after;
  last.children = it.children;
  it.children = [];
  it.content = before + ls[0];
  list.splice(idx + 1, 0, ...created);
  return { article, focus: { id: last.id, offset: ls[ls.length - 1].length } };
}

/** 項または号を削除する(号は下位の号ごと)。条に項が1つしか無いときは消せない */
export function deleteElementAt(src: ArticleNode, id: string): OpResult | null {
  const article = clone(src);
  const loc = locate(article, id);
  if (!loc) return null;
  if (loc.kind === 'para') {
    if (article.paragraphs.length <= 1) return null;
    article.paragraphs.splice(loc.p, 1);
    const near = article.paragraphs[Math.min(loc.p, article.paragraphs.length - 1)];
    return { article, focus: { id: near.id, offset: 0 } };
  }
  const para = article.paragraphs[loc.p];
  const { list, idx, parent } = listAt(para, loc.path);
  list.splice(idx, 1);
  const near = list[Math.min(idx, list.length - 1)] ?? parent ?? para;
  return { article, focus: { id: near.id, offset: 0 } };
}
