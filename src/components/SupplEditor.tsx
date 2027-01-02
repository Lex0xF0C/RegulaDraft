import { lazy, Suspense, useMemo } from 'react';
import type { ArticleNode, ComputedNumberInfo, LegalDocument, SupplProvisionBlock } from '../types/legal';
import type { DocumentAudits } from '../utils/articleIssues';
import type { ResolvedTermDefinition } from '../utils/termDefinitions';
import type { IssueTarget } from '../editor/numberDecorations';

import { provisionsToSuppl, supplLeadId, supplToProvisions } from '../editor/supplMapping';

const ProseDocumentEditor = lazy(() => import('../editor/ProseDocumentEditor'));

/**
 * 附則1つ分を、本則と同じ全文エディタで編集する。
 * 附則の「条を持たない項」は、見出し・番号なしの先頭の条(リード)として扱い、書き戻すときに元の項に戻す。
 * 保存形式(SupplProvisionBlock)と番号の付け方(附則ごとの独立採番)は変えない。
 */
interface Props {
  doc: LegalDocument;
  suppl: SupplProvisionBlock;
  numbers: Map<string, ComputedNumberInfo>;
  onChangeDoc: (updater: (prev: LegalDocument) => LegalDocument) => void;
  selectedId?: string | null;
  jumpRequest?: { id: string; n: number } | null;
  allDocs: LegalDocument[];
  audits: Pick<DocumentAudits, 'clbItems' | 'preventionAudit'>;
  baseline?: LegalDocument | null;
  issues?: Map<string, string[]>;
  issueTargets?: Map<string, IssueTarget[]>;
  definitions?: ResolvedTermDefinition[];
  onSelectTerm?: (id: string) => void;
  onOpenCitationLink?: (articleId: string) => void;
  onSelectDocument?: (docId: string, articleId?: string) => void;
  onStatus?: (message: string) => void;
}

export function SupplEditor({ doc, suppl, numbers, onChangeDoc, allDocs, baseline, ...rest }: Props) {
  const leadId = supplLeadId(suppl.id);
  const lead = useMemo<ArticleNode | null>(
    () => (suppl.paragraphs.length > 0 ? { kind: 'article', id: leadId, caption: '', paragraphs: suppl.paragraphs } : null),
    [suppl.paragraphs, leadId]
  );
  const provisions = useMemo(() => supplToProvisions(suppl, lead), [suppl, lead]);
  // エディタが見る文書: この附則だけを本則として持つ(ほかの項目は本物の文書と同じ)
  const virtual = useMemo<LegalDocument>(() => ({ ...doc, provisions, supplProvisions: [] }), [doc, provisions]);
  // 基準版の同じ附則ブロック(無ければ全て新規扱い)
  const virtualBaseline = useMemo<LegalDocument | null>(() => {
    if (!baseline) return null;
    const bs = baseline.supplProvisions.find((x) => x.id === suppl.id);
    const bl: ArticleNode | null = bs && bs.paragraphs.length > 0 ? { kind: 'article', id: leadId, caption: '', paragraphs: bs.paragraphs } : null;
    return { ...baseline, provisions: bs ? supplToProvisions(bs, bl) : [], supplProvisions: [] };
  }, [baseline, suppl.id, leadId]);
  // 附則の条番号は本物の文書の採番を使い、リードは番号を出さない
  const vnumbers = useMemo(() => {
    const m = new Map(numbers);
    m.set(leadId, { baseNum: 0, branchChain: [], numericCode: '', aknEid: '', displayLabel: '', shortLabel: '' });
    return m;
  }, [numbers, leadId]);

  const onChange = (updater: (prev: LegalDocument) => LegalDocument) =>
    onChangeDoc((prev) => {
      const cur = prev.supplProvisions.find((s) => s.id === suppl.id);
      if (!cur) return prev;
      const curLead: ArticleNode | null = cur.paragraphs.length > 0 ? { kind: 'article', id: leadId, caption: '', paragraphs: cur.paragraphs } : null;
      const v = updater({ ...prev, provisions: supplToProvisions(cur, curLead), supplProvisions: [] });
      const nextSuppl = provisionsToSuppl(cur, v.provisions as never);
      // 本則・附則以外の項目(用語台帳・引用など)の変更はそのまま取り込む
      return { ...v, provisions: prev.provisions, supplProvisions: prev.supplProvisions.map((s) => (s.id === suppl.id ? nextSuppl : s)) };
    });

  if (provisions.length === 0) return <p className="text-xs text-muted">項がありません。上の「+ 項追加」から作成できます。</p>;
  return (
    <Suspense fallback={<p className="text-sm text-muted">エディタを読み込み中…</p>}>
      <ProseDocumentEditor doc={virtual} numbers={vnumbers} onChangeDoc={onChange} allDocs={allDocs} sections={false} baseline={virtualBaseline} {...rest} />
    </Suspense>
  );
}
