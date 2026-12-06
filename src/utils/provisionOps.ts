import type {
  ArticleNode,
  ContainerLevel,
  ContainerNode,
  ItemNode,
  LegalDocument,
  ProvisionNode,
} from '../types/legal';

/**
 * 条文ツリーの純関数操作(UI非依存)。
 * StructuredEditor から切り出したもの(挙動不変)。Node 標準テストで検証できる。
 */

export function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function detectSentenceCues(text: string): string[] {
  const cues: string[] = [];
  if (/しなければならない|ものとする|義務/.test(text)) cues.push('義務');
  if (/してはならない|禁止/.test(text)) cues.push('禁止');
  if (/することができる/.test(text)) cues.push('許容');
  const refs = text.match(/第[一二三四五六七八九十百千0-9]+条(?:の[一二三四五六七八九十0-9]+)?/g);
  if (refs && refs.length > 0) {
    cues.push(`参照: ${Array.from(new Set(refs)).join(', ')}`);
  }
  return cues;
}

export function mapProvisionList(
  list: ProvisionNode[],
  fn: (nodes: ProvisionNode[]) => ProvisionNode[]
): ProvisionNode[] {
  const next = fn(list);
  return next.map((node) => {
    if (node.kind === 'container') {
      return { ...node, children: mapProvisionList(node.children, fn) };
    }
    return node;
  });
}

export function mutateItemsTree(
  items: ItemNode[],
  fn: (list: ItemNode[]) => ItemNode[]
): ItemNode[] {
  const next = fn(items);
  return next.map((item) => ({
    ...item,
    children: mutateItemsTree(item.children, fn),
  }));
}

export function updateArticleInDoc(
  doc: LegalDocument,
  articleId: string,
  updater: (a: ArticleNode) => ArticleNode
): LegalDocument {
  return {
    ...doc,
    provisions: mapProvisionList(doc.provisions, (list) =>
      list.map((n) => (n.kind === 'article' && n.id === articleId ? updater(n) : n))
    ),
    supplProvisions: doc.supplProvisions.map((s) => ({
      ...s,
      articles: s.articles.map((a) => (a.id === articleId ? updater(a) : a)),
    })),
    updatedAt: new Date().toISOString(),
  };
}

export function updateContainerInDoc(
  doc: LegalDocument,
  containerId: string,
  updater: (c: ContainerNode) => ContainerNode
): LegalDocument {
  return {
    ...doc,
    provisions: mapProvisionList(doc.provisions, (list) =>
      list.map((n) => (n.kind === 'container' && n.id === containerId ? updater(n) : n))
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function insertArticleAfterInDoc(
  doc: LegalDocument,
  targetId: string,
  asBranch: boolean
): LegalDocument {
  const newArticle: ArticleNode = {
    kind: 'article',
    id: makeId('art'),
    caption: asBranch ? '特則' : '新規条項',
    isBranch: asBranch,
    manualBranch: asBranch ? String(doc.style.branchStartFrom) : undefined,
    paragraphs: [{ id: makeId('para'), content: '', items: [] }],
  };
  return {
    ...doc,
    provisions: mapProvisionList(doc.provisions, (list) => {
      const idx = list.findIndex((n) => n.id === targetId);
      if (idx === -1) return list;
      const copy = [...list];
      copy.splice(idx + 1, 0, newArticle);
      return copy;
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function moveProvisionInDoc(
  doc: LegalDocument,
  nodeId: string,
  direction: -1 | 1
): LegalDocument {
  return {
    ...doc,
    provisions: mapProvisionList(doc.provisions, (list) => {
      const idx = list.findIndex((n) => n.id === nodeId);
      if (idx === -1) return list;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= list.length) return list;
      const copy = [...list];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      return copy;
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function deleteProvisionInDoc(doc: LegalDocument, nodeId: string): LegalDocument {
  return {
    ...doc,
    provisions: mapProvisionList(doc.provisions, (list) => list.filter((n) => n.id !== nodeId)),
    updatedAt: new Date().toISOString(),
  };
}

export function appendInsideContainerInDoc(
  doc: LegalDocument,
  containerId: string,
  kind: 'article' | ContainerLevel
): LegalDocument {
  const child: ProvisionNode =
    kind === 'article'
      ? {
          kind: 'article',
          id: makeId('art'),
          caption: '',
          paragraphs: [{ id: makeId('para'), content: '', items: [] }],
        }
      : {
          kind: 'container',
          id: makeId(kind),
          level: kind,
          title: '新規区分',
          children: [],
        };
  return updateContainerInDoc(doc, containerId, (c) => ({
    ...c,
    children: [...c.children, child],
  }));
}
