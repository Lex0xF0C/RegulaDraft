import type { ArticleNode, SupplProvisionBlock } from '../types/legal';

/** 附則ブロックと、全文エディタ用の条の並びとの相互変換(純関数)。附則の「条を持たない項」は先頭のリード条として扱う */
export const supplLeadId = (supplId: string) => `${supplId}::lead`;

/** 附則ブロック → エディタ用の条の並び(リード+条) */
export function supplToProvisions(suppl: SupplProvisionBlock, lead: ArticleNode | null): ArticleNode[] {
  return lead ? [lead, ...suppl.articles] : [...suppl.articles];
}

/** エディタ側の結果 → 附則ブロック(リードの項は paragraphs へ、それ以外は articles へ) */
export function provisionsToSuppl(suppl: SupplProvisionBlock, provisions: { kind: string; id: string; paragraphs?: ArticleNode['paragraphs'] }[]): SupplProvisionBlock {
  const leadId = supplLeadId(suppl.id);
  const lead = provisions.find((n) => n.id === leadId);
  const articles = provisions.filter((n) => n.kind === 'article' && n.id !== leadId) as unknown as ArticleNode[];
  return { ...suppl, paragraphs: lead?.paragraphs ?? [], articles };
}

