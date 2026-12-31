import type { DocumentRevision, LegalDocument } from '../types/legal';

/** 自動スナップショットの間隔(分)と保持数。localStorage 容量を考慮した保守的な値。 */
export const AUTO_SNAPSHOT_INTERVAL_MIN = 30;
export const AUTO_SNAPSHOT_MAX = 8;

/** 版の種別の表示印。自動=なし、明示=★、節目(milestone)=◆。 */
export function revisionMark(rev: Pick<DocumentRevision, 'kind'>): string {
  if (rev.kind === 'auto') return '';
  if (rev.kind === 'milestone') return '◆ ';
  return '★ ';
}

function snapshotOf(source: LegalDocument): LegalDocument {
  const cloned = JSON.parse(JSON.stringify(source)) as LegalDocument;
  delete cloned.revisions;
  // レビューの注釈・承認は本文の版とは別の層なので、版に複製しない
  delete cloned.annotations;
  delete cloned.approvals;
  return cloned;
}

/**
 * 編集のたびに呼ぶ純関数。前回の自動スナップショットから一定時間が経っていれば、
 * 「この編集の直前の状態」を自動版として履歴に追加する(復元・新旧対照の基点になる)。
 * 呼び出し側が revisions 自体を書き換えた場合(復元・明示保存など)は何もしない。
 */
export function applyAutoSnapshot(
  prev: LegalDocument,
  next: LegalDocument,
  now: Date = new Date()
): LegalDocument {
  if (next === prev || next.revisions !== prev.revisions) return next;
  if (next.updatedAt === prev.updatedAt) return next;

  const revisions = prev.revisions ?? [];
  const lastAuto = revisions.find((r) => r.kind === 'auto');
  if (lastAuto) {
    const elapsedMin = (now.getTime() - new Date(lastAuto.createdAt).getTime()) / 60000;
    if (elapsedMin >= 0 && elapsedMin < AUTO_SNAPSHOT_INTERVAL_MIN) return next;
  }

  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const auto: DocumentRevision = {
    id: `rev_auto_${now.getTime()}`,
    revisionName: `自動保存 (${hh}:${mm})`,
    createdAt: now.toISOString(),
    note: '編集開始時点の状態を自動保存',
    kind: 'auto',
    snapshot: snapshotOf(prev),
  };
  let autoCount = 0;
  const pruned = [auto, ...revisions].filter((r) => {
    if (r.kind !== 'auto') return true;
    autoCount += 1;
    return autoCount <= AUTO_SNAPSHOT_MAX;
  });
  return { ...next, revisions: pruned };
}
