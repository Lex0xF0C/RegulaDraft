import type { ArticleNode, ItemNode, LegalDocument } from '../types/legal';
import { flattenArticles } from '../utils/numbering';

/**
 * 本文上の変更マーク(表示専用)。基準にした版(節目・自動版)と現在の本文を、項・号のIDで突き合わせる。
 * データ形式・AKN出力は変えない(版間差分と同じ材料を、編集画面に重ねて見せるだけ)。
 * AKN の ins/del との対応: 取込時の ins/del は本文へ反映済みの警告扱いで、
 * ここでの印は「基準版との差」であり ins/del 要素としては書き出さない(設計: docs/07)。
 */
export interface ChangeInfo {
  kind: 'added' | 'modified';
  before?: string;
}

export interface ChangeMap {
  /** 項・号のID → 変更 */
  nodes: Map<string, ChangeInfo>;
  /** 新規の条ID */
  addedArticles: Set<string>;
  /** 条ID → 基準版にあって今は無い項・号の数 */
  removedCount: Map<string, number>;
  total: number;
}

const collect = (art: ArticleNode, into: Map<string, string>) => {
  const walkItems = (items: ItemNode[]) => {
    for (const it of items) {
      into.set(it.id, it.content);
      walkItems(it.children);
    }
  };
  for (const p of art.paragraphs) {
    into.set(p.id, p.content);
    walkItems(p.items);
  }
};

export function buildChangeMap(baseline: LegalDocument, current: LegalDocument): ChangeMap {
  const baseArts = new Map<string, Map<string, string>>();
  for (const a of flattenArticles(baseline.provisions)) {
    const m = new Map<string, string>();
    collect(a, m);
    baseArts.set(a.id, m);
  }
  const nodes = new Map<string, ChangeInfo>();
  const addedArticles = new Set<string>();
  const removedCount = new Map<string, number>();
  let total = 0;
  for (const a of flattenArticles(current.provisions)) {
    const cur = new Map<string, string>();
    collect(a, cur);
    const base = baseArts.get(a.id);
    if (!base) {
      addedArticles.add(a.id);
      total += 1;
      continue;
    }
    for (const [id, text] of cur) {
      const b = base.get(id);
      if (b === undefined) {
        nodes.set(id, { kind: 'added' });
        total += 1;
      } else if (b !== text) {
        nodes.set(id, { kind: 'modified', before: b });
        total += 1;
      }
    }
    let removed = 0;
    for (const id of base.keys()) if (!cur.has(id)) removed += 1;
    if (removed > 0) {
      removedCount.set(a.id, removed);
      total += removed;
    }
  }
  return { nodes, addedArticles, removedCount, total };
}
