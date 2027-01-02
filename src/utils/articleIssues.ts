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
  /** 重大(error)と要注意(warning)の内訳(合計は total と同じ) */
  errors: number;
  warnings: number;
}

/**
 * 3系統の検査(ミス防止・条文作成アシスト・構造監査)の結果を条ごとに集計する純関数。
 * アウトラインの条横バッジと、ヘッダの精査件数の両方がこの結果を使う。
 */
export interface DocumentAudits {
  preventionAudit: ReturnType<typeof runMistakePreventionAudit>;
  clbItems: ReturnType<typeof runClbAudit>;
  auditItems: ReturnType<typeof runDocumentAudit>;
}

/** 3系統の検査を1回だけ実行する(画面の各所で共有するため) */
export function runAllAudits(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>,
  allDocs: LegalDocument[]
): DocumentAudits {
  return {
    preventionAudit: runMistakePreventionAudit(doc, numbers, allDocs),
    clbItems: runClbAudit(doc, numbers),
    auditItems: runDocumentAudit(doc, numbers),
  };
}

export function summarizeDocumentIssues(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>,
  allDocs: LegalDocument[],
  precomputed?: DocumentAudits
): DocumentIssueSummary {
  const { preventionAudit, clbItems, auditItems } = precomputed ?? runAllAudits(doc, numbers, allDocs);
  const byArticle = new Map<string, ArticleIssueCount>();
  let total = 0;
  let errors = 0;
  let warnings = 0;
  const add = (articleId: string | undefined, severity: 'error' | 'warning') => {
    total += 1;
    if (severity === 'error') errors += 1;
    else warnings += 1;
    if (!articleId) return;
    const cur = byArticle.get(articleId) ?? { error: 0, warning: 0 };
    cur[severity] += 1;
    byArticle.set(articleId, cur);
  };

  for (const i of preventionAudit.issues) {
    if (i.severity === 'error' || i.severity === 'warning') add(i.articleId, i.severity);
  }
  for (const i of clbItems) {
    if (i.severity === 'warning') add(i.articleId, 'warning');
  }
  for (const i of auditItems) {
    if (i.severity === 'error' || i.severity === 'warning') add(i.targetArticleId, i.severity);
  }
  return { byArticle, total, errors, warnings };
}
