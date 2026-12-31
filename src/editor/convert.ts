import type { Node as PmNode, Schema } from 'prosemirror-model';
import type {
  ArticleNode,
  ContainerLevel,
  ContainerNode,
  InlineXmlNode,
  ItemNode,
  LegalDocument,
  ParagraphNode,
  ProvisionNode,
} from '../types/legal';
import { containerNodeName } from './schema';

/**
 * LegalDocument(正本)⇄ エディタ文書の変換層。
 * - 本則(provisions)だけを対象にし、附則・別表・メタ等は触らない。
 * - 変換は検査なし(Node.create)で行い、プロファイルに合わない既存データも失わない。
 * - 属性は「未設定」を null で持ち、戻すときに省く。false など明示値はそのまま往復する。
 */

const text = (schema: Schema, s: string) => (s ? [schema.text(s)] : []);

function itemToPm(schema: Schema, it: ItemNode): PmNode {
  return schema.nodes.item.create(
    {
      id: it.id,
      isBranch: it.isBranch ?? null,
      manualBranch: it.manualBranch ?? null,
      isDeleted: it.isDeleted ?? null,
      inlineNodes: it.inlineNodes ?? null,
      inlineSnapshotText: it.inlineSnapshotText ?? null,
    },
    [schema.nodes.item_text.create(null, text(schema, it.content)), ...it.children.map((c) => itemToPm(schema, c))]
  );
}

function paragraphToPm(schema: Schema, p: ParagraphNode): PmNode {
  return schema.nodes.paragraph.create(
    {
      id: p.id,
      isDeleted: p.isDeleted ?? null,
      inlineNodes: p.inlineNodes ?? null,
      inlineSnapshotText: p.inlineSnapshotText ?? null,
    },
    [schema.nodes.para_text.create(null, text(schema, p.content)), ...p.items.map((i) => itemToPm(schema, i))]
  );
}

export function articleToPm(schema: Schema, a: ArticleNode): PmNode {
  return schema.nodes.article.create(
    {
      id: a.id,
      isBranch: a.isBranch ?? null,
      manualBranch: a.manualBranch ?? null,
      isDeleted: a.isDeleted ?? null,
      semanticRole: a.semanticRole ?? null,
    },
    [schema.nodes.article_caption.create(null, text(schema, a.caption)), ...a.paragraphs.map((p) => paragraphToPm(schema, p))]
  );
}

function provisionToPm(schema: Schema, n: ProvisionNode): PmNode {
  if (n.kind === 'article') return articleToPm(schema, n);
  return schema.nodes[containerNodeName(n.level)].create(
    { id: n.id, level: n.level, isBranch: n.isBranch ?? null, manualBranch: n.manualBranch ?? null },
    [schema.nodes.container_title.create(null, text(schema, n.title)), ...n.children.map((c) => provisionToPm(schema, c))]
  );
}

export function provisionsToPmDoc(schema: Schema, provisions: ProvisionNode[]): PmNode {
  return schema.nodes.doc.create(null, provisions.map((p) => provisionToPm(schema, p)));
}

// ---- PM → LegalDocument ----

const omitNull = <T extends object>(o: T): T => {
  const out = {} as Record<string, unknown>;
  for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined) out[k] = v;
  return out as T;
};

function pmToItem(n: PmNode): ItemNode {
  const children: ItemNode[] = [];
  n.forEach((c, _o, i) => {
    if (i > 0) children.push(pmToItem(c));
  });
  const a = n.attrs;
  return {
    id: a.id,
    content: n.child(0).textContent,
    ...omitNull({
      inlineNodes: a.inlineNodes as InlineXmlNode[] | null,
      inlineSnapshotText: a.inlineSnapshotText as string | null,
      isBranch: a.isBranch as boolean | null,
      manualBranch: a.manualBranch as string | null,
      isDeleted: a.isDeleted as boolean | null,
    }),
    children,
  } as ItemNode;
}

function pmToParagraph(n: PmNode): ParagraphNode {
  const items: ItemNode[] = [];
  n.forEach((c, _o, i) => {
    if (i > 0) items.push(pmToItem(c));
  });
  const a = n.attrs;
  return {
    id: a.id,
    content: n.child(0).textContent,
    ...omitNull({
      inlineNodes: a.inlineNodes as InlineXmlNode[] | null,
      inlineSnapshotText: a.inlineSnapshotText as string | null,
      isDeleted: a.isDeleted as boolean | null,
    }),
    items,
  } as ParagraphNode;
}

export function pmToArticle(n: PmNode): ArticleNode {
  const paragraphs: ParagraphNode[] = [];
  n.forEach((c, _o, i) => {
    if (i > 0) paragraphs.push(pmToParagraph(c));
  });
  const a = n.attrs;
  return {
    kind: 'article',
    id: a.id,
    caption: n.child(0).textContent,
    ...omitNull({
      semanticRole: a.semanticRole as ArticleNode['semanticRole'] | null,
      isBranch: a.isBranch as boolean | null,
      manualBranch: a.manualBranch as string | null,
      isDeleted: a.isDeleted as boolean | null,
    }),
    paragraphs,
  } as ArticleNode;
}

function pmToProvision(n: PmNode): ProvisionNode {
  if (n.type.name === 'article') return pmToArticle(n);
  const children: ProvisionNode[] = [];
  n.forEach((c, _o, i) => {
    if (i > 0) children.push(pmToProvision(c));
  });
  const a = n.attrs;
  return {
    kind: 'container',
    id: a.id,
    level: a.level as ContainerLevel,
    title: n.child(0).textContent,
    ...omitNull({ isBranch: a.isBranch as boolean | null, manualBranch: a.manualBranch as string | null }),
    children,
  } as ContainerNode;
}

export function pmDocToProvisions(doc: PmNode): ProvisionNode[] {
  const out: ProvisionNode[] = [];
  doc.forEach((c) => out.push(pmToProvision(c)));
  return out;
}

/** 本則だけをエディタ文書の内容で置き換えた LegalDocument を返す(それ以外は元のまま)。 */
export function applyPmDocToLegalDocument(base: LegalDocument, pmDoc: PmNode): LegalDocument {
  return { ...base, provisions: pmDocToProvisions(pmDoc), updatedAt: new Date().toISOString() };
}
