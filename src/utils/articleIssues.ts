import type { ComputedNumberInfo, LegalDocument } from '../types/legal';
import { runClbAudit } from './clbAdvisor';
import { runMistakePreventionAudit } from './mistakePrevention';
import { runDocumentAudit } from './xmlAudit';

/** 条ごとの確認件数。error=重大、warning=要注意(精査ゲートの件数と同じ基準)。 */
export interface ArticleIssueCount {
  error: number;
  warning: number;
}

export interface DocumentIssueSummary {
  byArticle: Map<string, ArticleIssueCount>;
  /** 精査・確定の件数バッジと同じ合計(error+warning) */
  total: number;
}

/**
 * 3系統の検査(ミス防止・条文作成アシスト・構造監査)の結果を条ごとに集計する純関数。
 * アウトラインの条横バッジと、ヘッダの精査件数の両方がこの結果を使う。
 */
export function summarizeDocumentIssues(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>,
  allDocs: LegalDocument[]
): DocumentIssueSummary {
  const byArticle = new Map<string, ArticleIssueCount>();
  let total = 0;
  const add = (articleId: string | undefined, severity: 'error' | 'warning') => {
    total += 1;
    if (!articleId) return;
    const cur = byArticle.get(articleId) ?? { error: 0, warning: 0 };
    cur[severity] += 1;
    byArticle.set(articleId, cur);
  };

  for (const i of runMistakePreventionAudit(doc, numbers, allDocs).issues) {
    if (i.severity === 'error' || i.severity === 'warning') add(i.articleId, i.severity);
  }
  for (const i of runClbAudit(doc, numbers)) {
    if (i.severity === 'warning') add(i.articleId, 'warning');
  }
  for (const i of runDocumentAudit(doc, numbers)) {
    if (i.severity === 'error' || i.severity === 'warning') add(i.targetArticleId, i.severity);
  }
  return { byArticle, total };
}
