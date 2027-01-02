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
  /** 区分ID → 名称の変更(新規は before 無し) */
  containers: Map<string, ChangeInfo>;
  /** 条ID → 見出しの変更前 */
  captions: Map<string, string>;
  /** 順序が入れ替わった区分・条・項・号のID */
  moved: Set<string>;
  /** 条ID → 基準版にあって今は無い項・号の数 */
  removedCount: Map<string, number>;
  total: number;
}

/** 基準版と現在の共通IDについて、相対順序が保たれていないもの(最長増加部分列に入らないもの)を返す */
function outOfOrder(baseIds: string[], curIds: string[]): string[] {
  const basePos = new Map(baseIds.map((id, i) => [id, i]));
  const common = curIds.filter((id) => basePos.has(id));
  const seq = common.map((id) => basePos.get(id) as number);
  const tails: number[] = [];
  const tailIdx: number[] = [];
  const prev: number[] = new Array(seq.length).fill(-1);
  seq.forEach((v, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = v;
    tailIdx[lo] = i;
    prev[i] = lo > 0 ? tailIdx[lo - 1] : -1;
  });
  const keep = new Set<number>();
  for (let k = tailIdx.length ? tailIdx[tailIdx.length - 1] : -1; k >= 0; k = prev[k]) keep.add(k);
  return common.filter((_, i) => !keep.has(i));
}

const provisionIds = (doc: LegalDocument): string[] => {
  const out: string[] = [];
  const walk = (ns: LegalDocument['provisions']) => {
    for (const n of ns) {
      out.push(n.id);
      if (n.kind === 'container') walk(n.children);
    }
  };
  walk(doc.provisions);
  return out;
};

const nodeIds = (art: ArticleNode): string[] => {
  const out: string[] = [];
  const walkItems = (items: ItemNode[]) => {
    for (const it of items) {
      out.push(it.id);
      walkItems(it.children);
    }
  };
  for (const p of art.paragraphs) {
    out.push(p.id);
    walkItems(p.items);
  }
  return out;
};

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
  const baseContainers = new Map<string, string>();
  const baseCaptions = new Map<string, string>();
  const walkBase = (ns: LegalDocument['provisions']) => {
    for (const n of ns) {
      if (n.kind === 'container') {
        baseContainers.set(n.id, n.title);
        walkBase(n.children);
      } else baseCaptions.set(n.id, n.caption);
    }
  };
  walkBase(baseline.provisions);
  const containers = new Map<string, ChangeInfo>();
  const captions = new Map<string, string>();
  const moved = new Set<string>();
  let total0 = 0;
  const walkCur = (ns: LegalDocument['provisions']) => {
    for (const n of ns) {
      if (n.kind === 'container') {
        const b = baseContainers.get(n.id);
        if (b === undefined) containers.set(n.id, { kind: 'added' });
        else if (b !== n.title) containers.set(n.id, { kind: 'modified', before: b });
        if (b === undefined || b !== n.title) total0 += 1;
        walkCur(n.children);
      } else {
        const b = baseCaptions.get(n.id);
        if (b !== undefined && b !== n.caption) {
          captions.set(n.id, b);
          total0 += 1;
        }
      }
    }
  };
  walkCur(current.provisions);
  for (const id of outOfOrder(provisionIds(baseline), provisionIds(current))) {
    moved.add(id);
    total0 += 1;
  }
  const nodes = new Map<string, ChangeInfo>();
  const addedArticles = new Set<string>();
  const removedCount = new Map<string, number>();
  let total = total0;
  const baseArtById = new Map(flattenArticles(baseline.provisions).map((a) => [a.id, a]));
  for (const a of flattenArticles(current.provisions)) {
    const cur = new Map<string, string>();
    collect(a, cur);
    const base = baseArts.get(a.id);
    if (!base) {
      addedArticles.add(a.id);
      total += 1;
      continue;
    }
    const baseArt = baseArtById.get(a.id);
    if (baseArt) {
      for (const id of outOfOrder(nodeIds(baseArt), nodeIds(a))) {
        moved.add(id);
        total += 1;
      }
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
  return { nodes, containers, captions, moved, addedArticles, removedCount, total };
}
