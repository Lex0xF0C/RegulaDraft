import type { ArticleNode, ContainerNode, ProvisionNode } from '../types/legal';
import { makeId } from '../utils/provisionOps';

/**
 * 条の分割・結合・移動(本則の木に対する純関数)。入力は変更せず、できない操作は null を返す。
 * 構造(条・項・号の入れ子)を壊さないよう、項・号は丸ごと移す。
 */
export interface StructOpResult {
  provisions: ProvisionNode[];
  /** 操作後にカーソルを置く項・条のID */
  focusId: string;
}

/** list 内の id を探し、見つけた配列を fn で差し替える(木全体を再構築) */
function withList(
  nodes: ProvisionNode[],
  id: string,
  fn: (list: ProvisionNode[], idx: number) => ProvisionNode[] | null
): ProvisionNode[] | null {
  const idx = nodes.findIndex((n) => n.id === id);
  if (idx !== -1) return fn(nodes, idx);
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.kind !== 'container') continue;
    const r = withList(n.children, id, fn);
    if (r) {
      const copy = nodes.slice();
      copy[i] = { ...n, children: r };
      return copy;
    }
  }
  return null;
}

/** paraIndex 番目の項から後ろを、直後の新しい条に分ける(paraIndex は 1 以上、項数未満) */
export function splitArticleAt(nodes: ProvisionNode[], articleId: string, paraIndex: number): StructOpResult | null {
  let focusId = '';
  const out = withList(nodes, articleId, (list, idx) => {
    const a = list[idx];
    if (a.kind !== 'article' || paraIndex < 1 || paraIndex >= a.paragraphs.length) return null;
    const moved = a.paragraphs.slice(paraIndex);
    const created: ArticleNode = { kind: 'article', id: makeId('art'), caption: '', paragraphs: moved };
    focusId = moved[0].id;
    const copy = list.slice();
    copy[idx] = { ...a, paragraphs: a.paragraphs.slice(0, paraIndex) };
    copy.splice(idx + 1, 0, created);
    return copy;
  });
  return out ? { provisions: out, focusId } : null;
}

/** 直後の条(同じ区分内)の項を、この条の末尾へ取り込む。見出しは取り込む側を残す */
export function mergeWithNext(nodes: ProvisionNode[], articleId: string): StructOpResult | null {
  let focusId = '';
  const out = withList(nodes, articleId, (list, idx) => {
    const a = list[idx];
    const b = list[idx + 1];
    if (a?.kind !== 'article' || b?.kind !== 'article') return null;
    focusId = b.paragraphs[0]?.id ?? a.id;
    const copy = list.slice();
    copy[idx] = { ...a, paragraphs: [...a.paragraphs, ...b.paragraphs] };
    copy.splice(idx + 1, 1);
    return copy;
  });
  return out ? { provisions: out, focusId } : null;
}

const firstParaId = (a: ArticleNode) => a.paragraphs[0]?.id ?? a.id;

/**
 * 条を一つ上/下へ動かす。同じ区分内で入れ替え、端に来たら隣の区分(同階層)の末尾/先頭へ移る。
 */
export function moveArticle(nodes: ProvisionNode[], articleId: string, dir: -1 | 1): StructOpResult | null {
  // まず同じ一覧の中での入れ替え
  let focusId = '';
  const swapped = withList(nodes, articleId, (list, idx) => {
    const t = idx + dir;
    const a = list[idx];
    if (a.kind !== 'article' || t < 0 || t >= list.length) return null;
    focusId = firstParaId(a);
    const copy = list.slice();
    copy.splice(idx, 1);
    copy.splice(t, 0, a);
    return copy;
  });
  if (swapped) return { provisions: swapped, focusId };

  // 端: 親の区分の隣の区分へ移す
  const moveAcross = (list: ProvisionNode[]): ProvisionNode[] | null => {
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.kind !== 'container') continue;
      const idx = c.children.findIndex((n) => n.id === articleId);
      if (idx !== -1) {
        const a = c.children[idx];
        const edge = dir === -1 ? idx === 0 : idx === c.children.length - 1;
        const neighbor = list[i + dir];
        if (a.kind !== 'article' || !edge || neighbor?.kind !== 'container') return null;
        focusId = firstParaId(a);
        const copy = list.slice();
        copy[i] = { ...c, children: c.children.filter((n) => n.id !== articleId) };
        const nb = neighbor as ContainerNode;
        copy[i + dir] = { ...nb, children: dir === -1 ? [...nb.children, a] : [a, ...nb.children] };
        return copy;
      }
      const inner = moveAcross(c.children);
      if (inner) {
        const copy = list.slice();
        copy[i] = { ...c, children: inner };
        return copy;
      }
    }
    return null;
  };
  const across = moveAcross(nodes);
  return across ? { provisions: across, focusId } : null;
}

/** 指定の条の直後に、空の新しい条を入れる */
export function insertArticleAfter(nodes: ProvisionNode[], articleId: string, branchStart?: string): StructOpResult | null {
  let focusId = '';
  const out = withList(nodes, articleId, (list, idx) => {
    if (list[idx].kind !== 'article') return null;
    const para = { id: makeId('para'), content: '', items: [] };
    focusId = para.id;
    // branchStart を渡すと、直後に枝番の条(第N条の2など。見出しは「特則」)を入れる
    const created: ArticleNode = branchStart
      ? { kind: 'article', id: makeId('art'), caption: '特則', isBranch: true, manualBranch: branchStart, paragraphs: [para] }
      : { kind: 'article', id: makeId('art'), caption: '', paragraphs: [para] };
    const copy = list.slice();
    copy.splice(idx + 1, 0, created);
    return copy;
  });
  return out ? { provisions: out, focusId } : null;
}

/** 条を削除する。本則に条が1つしか残らないときは何もしない。カーソルは隣の条へ移る */
export function deleteArticle(nodes: ProvisionNode[], articleId: string): StructOpResult | null {
  let count = 0;
  const walk = (ns: ProvisionNode[]) => ns.forEach((n) => (n.kind === 'article' ? count++ : walk(n.children)));
  walk(nodes);
  if (count <= 1) return null;
  let focusId = '';
  const out = withList(nodes, articleId, (list, idx) => {
    if (list[idx].kind !== 'article') return null;
    const near = list[idx + 1] ?? list[idx - 1];
    focusId = near ? (near.kind === 'article' ? firstParaId(near) : near.id) : '';
    const copy = list.slice();
    copy.splice(idx, 1);
    return copy;
  });
  return out ? { provisions: out, focusId } : null;
}

/** 区分(章・節など)を同じ階層の中で一つ上/下へ動かす(中の条ごと) */
export function moveContainer(nodes: ProvisionNode[], containerId: string, dir: -1 | 1): StructOpResult | null {
  let focusId = '';
  const out = withList(nodes, containerId, (list, idx) => {
    const c = list[idx];
    const t = idx + dir;
    if (c.kind !== 'container' || t < 0 || t >= list.length) return null;
    focusId = c.id;
    const copy = list.slice();
    copy.splice(idx, 1);
    copy.splice(t, 0, c);
    return copy;
  });
  return out ? { provisions: out, focusId } : null;
}

/** カーソルのある区分(なければ本則の末尾)の直後に、同じ種類の新しい区分(空の条つき)を入れる */
export function insertContainerAfter(
  nodes: ProvisionNode[],
  afterContainerId: string | null,
  level: ContainerNode['level']
): StructOpResult {
  const para = { id: makeId('para'), content: '', items: [] };
  const article: ArticleNode = { kind: 'article', id: makeId('art'), caption: '', paragraphs: [para] };
  const created: ContainerNode = { kind: 'container', id: makeId('ch'), level, title: '', children: [article] };
  if (afterContainerId) {
    const out = withList(nodes, afterContainerId, (list, idx) => {
      const copy = list.slice();
      copy.splice(idx + 1, 0, created);
      return copy;
    });
    if (out) return { provisions: out, focusId: para.id };
  }
  return { provisions: [...nodes, created], focusId: para.id };
}

const countArticlesIn = (ns: ProvisionNode[]): number => ns.reduce((s, n) => s + (n.kind === 'article' ? 1 : countArticlesIn(n.children)), 0);

/** 区分を、中の条ごと削除する。本則に条が1つも残らなくなる削除はしない */
export function deleteContainer(nodes: ProvisionNode[], containerId: string): StructOpResult | null {
  let focusId = '';
  const out = withList(nodes, containerId, (list, idx) => {
    const c = list[idx];
    if (c.kind !== 'container') return null;
    const rest = list.slice();
    rest.splice(idx, 1);
    const near = rest[idx] ?? rest[idx - 1];
    focusId = near ? (near.kind === 'article' ? firstParaId(near) : near.id) : '';
    return rest;
  });
  if (!out || countArticlesIn(out) === 0) return null;
  return { provisions: out, focusId };
}

/** 区分の種類(編・章・節・款・目)を変える。中身はそのまま */
export function setContainerLevel(nodes: ProvisionNode[], containerId: string, level: ContainerNode['level']): StructOpResult | null {
  let changed = false;
  const out = withList(nodes, containerId, (list, idx) => {
    const c = list[idx];
    if (c.kind !== 'container' || c.level === level) return null;
    changed = true;
    const copy = list.slice();
    copy[idx] = { ...c, level };
    return copy;
  });
  return out && changed ? { provisions: out, focusId: containerId } : null;
}

const CHILD_LEVEL: Partial<Record<ContainerNode['level'], ContainerNode['level']>> = {
  part: 'chapter',
  chapter: 'section',
  section: 'subsection',
  subsection: 'division',
};

/** 区分の中の末尾に、空の条(kind='article')または一段下の区分(kind='container')を加える */
export function appendInsideContainer(nodes: ProvisionNode[], containerId: string, kind: 'article' | 'container', childLevel?: ContainerNode['level']): StructOpResult | null {
  let focusId = '';
  const out = withList(nodes, containerId, (list, idx) => {
    const c = list[idx];
    if (c.kind !== 'container') return null;
    const para = { id: makeId('para'), content: '', items: [] };
    const article: ArticleNode = { kind: 'article', id: makeId('art'), caption: '', paragraphs: [para] };
    let child: ProvisionNode = article;
    if (kind === 'container') {
      const level = childLevel ?? CHILD_LEVEL[c.level];
      if (!level) return null;
      child = { kind: 'container', id: makeId('ch'), level, title: '', children: [article] };
    }
    focusId = para.id;
    const copy = list.slice();
    copy[idx] = { ...c, children: [...c.children, child] };
    return copy;
  });
  return out ? { provisions: out, focusId } : null;
}

/** 必須の条(見出し+標準文案の先頭)を、最後の区分の末尾(区分が無ければ本則の末尾)へまとめて加える */
export function addRequiredArticles(nodes: ProvisionNode[], sections: { label: string; alternatives?: string[] }[]): StructOpResult | null {
  if (sections.length === 0) return null;
  const made: ArticleNode[] = sections.map((s) => ({
    kind: 'article',
    id: makeId('art'),
    caption: s.label,
    paragraphs: [{ id: makeId('para'), content: s.alternatives?.[0] ?? '', items: [] }],
  }));
  const focusId = made[0].paragraphs[0].id;
  const last = nodes[nodes.length - 1];
  if (last && last.kind === 'container') {
    const copy = nodes.slice();
    copy[copy.length - 1] = { ...last, children: [...last.children, ...made] };
    return { provisions: copy, focusId };
  }
  return { provisions: [...nodes, ...made], focusId };
}
