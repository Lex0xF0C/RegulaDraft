import {
  ArrowRight,
  ArrowRightLeft,
  Check,
  Clock,
  Copy,
  Download,
  MoveRight,
  Plus,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { DocumentRevision, LegalDocument } from '../types/legal';
import {
  type DiffTextChunk,
  type ManualPairOverride,
  type RenumberShiftRule,
  computeDocumentDiff,
} from '../utils/diffComparator';
import { computeDocumentNumbers, flattenArticles } from '../utils/numbering';
import { revisionMark } from '../utils/revisions';
import { Button, inputClassName } from './ui';

export interface RevisionDiffWorkspaceProps {
  currentDoc: LegalDocument;
  onRestoreRevision: (revision: DocumentRevision) => void;
  onCreateSnapshot: (name: string, note?: string) => void;
  onAfterRestore?: () => void;
}

type FilterMode = 'all' | 'changed_only' | 'shifted_only';

function renderTextChunks(chunks: DiffTextChunk[] | undefined, defaultText: string) {
  if (!chunks || chunks.length === 0) {
    return <span>{defaultText}</span>;
  }
  return (
    <>
      {chunks.map((chunk, idx) => {
        if (chunk.type === 'insert') {
          return (
            <ins
              key={idx}
              className="bg-primary/15 text-foreground font-semibold underline decoration-primary decoration-2 rounded-xs px-0.5 no-underline-print"
            >
              {chunk.text}
            </ins>
          );
        }
        if (chunk.type === 'delete') {
          return (
            <del
              key={idx}
              className="bg-accent/15 text-accent line-through rounded-xs px-0.5"
            >
              {chunk.text}
            </del>
          );
        }
        return <span key={idx}>{chunk.text}</span>;
      })}
    </>
  );
}

function escapeCsvCell(text: string): string {
  return `"${text.replace(/"/g, '""')}"`;
}

export function RevisionDiffWorkspace({
  currentDoc,
  onRestoreRevision,
  onCreateSnapshot,
  onAfterRestore,
}: RevisionDiffWorkspaceProps) {
  const revisions = currentDoc.revisions || [];

  const [selectedRevId, setSelectedRevId] = useState<string>(revisions[0]?.id || '');
  const [newRevName, setNewRevName] = useState('');
  const [newRevNote, setNewRevNote] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('changed_only');
  const [copied, setCopied] = useState(false);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  const [shiftRules, setShiftRules] = useState<RenumberShiftRule[]>([]);
  const [selectedStartArticleId, setSelectedStartArticleId] = useState<string>('');
  const [selectedOffset, setSelectedOffset] = useState<number>(1);
  const [showShiftConfig, setShowShiftConfig] = useState(false);

  const [showManualMapping, setShowManualMapping] = useState(false);
  const [manualPairs, setManualPairs] = useState<ManualPairOverride[]>([]);

  useEffect(() => {
    if (revisions.length > 0 && !revisions.some((r) => r.id === selectedRevId)) {
      setSelectedRevId(revisions[0].id);
    } else if (revisions.length === 0) {
      setSelectedRevId('');
    }
  }, [revisions, selectedRevId]);

  useEffect(() => {
    setShiftRules([]);
    setManualPairs([]);
    setConfirmRestoreId(null);
  }, [selectedRevId, currentDoc.id]);

  const selectedRevision = revisions.find((r) => r.id === selectedRevId);

  const { beforeArticles, beforeNumbers, afterArticles, afterNumbers } = useMemo(() => {
    if (!selectedRevision) {
      return {
        beforeArticles: [],
        beforeNumbers: new Map(),
        afterArticles: flattenArticles(currentDoc.provisions),
        afterNumbers: computeDocumentNumbers(currentDoc),
      };
    }
    return {
      beforeArticles: flattenArticles(selectedRevision.snapshot.provisions),
      beforeNumbers: computeDocumentNumbers(selectedRevision.snapshot),
      afterArticles: flattenArticles(currentDoc.provisions),
      afterNumbers: computeDocumentNumbers(currentDoc),
    };
  }, [selectedRevision, currentDoc]);

  const diffResult = useMemo(() => {
    if (!selectedRevision) return null;
    return computeDocumentDiff(selectedRevision.snapshot, currentDoc, {
      shiftRules,
      manualPairs,
    });
  }, [selectedRevision, currentDoc, shiftRules, manualPairs]);

  useEffect(() => {
    if (beforeArticles.length > 0 && !beforeArticles.some((a) => a.id === selectedStartArticleId)) {
      setSelectedStartArticleId(beforeArticles[0].id);
    }
  }, [beforeArticles, selectedStartArticleId]);

  const displayedArticleDiffs = useMemo(() => {
    if (!diffResult) return [];
    if (filterMode === 'all') return diffResult.articleDiffs;
    if (filterMode === 'shifted_only') {
      return diffResult.articleDiffs.filter(
        (d) => d.status === 'renumbered_only' || d.status === 'renumbered_and_modified'
      );
    }
    return diffResult.articleDiffs.filter((d) => d.status !== 'unchanged');
  }, [diffResult, filterMode]);

  const handleCreateSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRevName.trim()) return;
    onCreateSnapshot(newRevName.trim(), newRevNote.trim() || undefined);
    setNewRevName('');
    setNewRevNote('');
  };

  const handleAddShiftRule = () => {
    const targetArt = beforeArticles.find((a) => a.id === selectedStartArticleId);
    if (!targetArt) return;
    const targetIndex = beforeArticles.findIndex((a) => a.id === selectedStartArticleId);
    const targetInfo = beforeNumbers.get(targetArt.id);
    const targetLabel = targetInfo?.displayLabel ?? `第${targetIndex + 1}条`;

    const newRule: RenumberShiftRule = {
      id: `rule_${Date.now()}`,
      fromBeforeArticleId: targetArt.id,
      fromBeforeIndex: targetIndex,
      fromBeforeLabel: targetLabel,
      offset: selectedOffset,
      note: `${targetLabel}以降を ${selectedOffset > 0 ? `+${selectedOffset}条 繰下げ` : `${selectedOffset}条 繰上げ`}`,
    };

    setShiftRules((prev) => [...prev.filter((r) => r.fromBeforeIndex !== targetIndex), newRule]);
  };

  const handleApplyDetectedShift = (detected: RenumberShiftRule) => {
    setShiftRules((prev) => [...prev, detected]);
    setShowShiftConfig(true);
  };

  const handleRemoveShiftRule = (ruleId: string) => {
    setShiftRules((prev) => prev.filter((r) => r.id !== ruleId));
  };

  const handleSetManualPair = (beforeId: string, targetAfterId: string) => {
    setManualPairs((prev) => {
      const clean = prev.filter(
        (p) =>
          p.beforeArticleId !== beforeId &&
          (targetAfterId === 'deleted' || p.afterArticleId !== targetAfterId)
      );
      if (targetAfterId === 'deleted') {
        return [...clean, { beforeArticleId: beforeId, afterArticleId: null }];
      }
      return [...clean, { beforeArticleId: beforeId, afterArticleId: targetAfterId }];
    });
  };

  const handleCopyComparativeText = async () => {
    if (!diffResult) return;
    const lines: string[] = [
      `【新旧対照表】${diffResult.afterTitle}`,
      `改定前: ${selectedRevision?.revisionName || '旧版'} / 改定後: 現行編集中`,
      `出力日時: ${new Date().toLocaleString('ja-JP')}`,
      '='.repeat(70),
      '',
    ];

    displayedArticleDiffs.forEach((d) => {
      const statusText =
        d.status === 'added'
          ? '【新設】'
          : d.status === 'deleted'
          ? '【削除】'
          : d.status === 'renumbered_and_modified'
          ? `【繰下げ・改定（${d.beforeLabel} → ${d.afterLabel}）】`
          : d.status === 'renumbered_only'
          ? `【繰下げ（${d.beforeLabel} → ${d.afterLabel}）】`
          : d.status === 'modified'
          ? '【改定】'
          : '【同一】';

      lines.push(
        `${statusText} ${d.beforeLabel || ''} ${d.beforeCaption ? `（${d.beforeCaption}）` : ''} ⇄ ${d.afterLabel || ''} ${d.afterCaption ? `（${d.afterCaption}）` : ''}`
      );
      lines.push('-'.repeat(50));
      lines.push(`[改定前]`);
      lines.push(d.beforeContent || '（規定なし）');
      lines.push(`[改定後]`);
      lines.push(d.afterContent || '（削除）');
      lines.push('');
    });

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadCsv = () => {
    if (!diffResult) return;
    const header = ['状態', '改定前条番号', '改定前見出し', '改定前本文', '改定後条番号', '改定後見出し', '改定後本文'];
    const rows = displayedArticleDiffs.map((d) => [
      d.status,
      d.beforeLabel || '',
      d.beforeCaption || '',
      d.beforeContent || '',
      d.afterLabel || '',
      d.afterCaption || '',
      d.afterContent || '',
    ]);
    const csv = '\uFEFF' + [header, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentDoc.meta.title || 'regulation'}_新旧対照表.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* 新規スナップショット作成バー */}
      <form
        onSubmit={handleCreateSnapshot}
        className="p-3 rounded-control border border-border bg-background space-y-2"
      >
        <div className="text-xs font-semibold text-foreground flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            現行状態を改版スナップショット（版）として履歴保存
          </span>
          <span className="text-xs text-muted">改正前後の比較基準（Before）を記録できます</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="text"
            required
            value={newRevName}
            onChange={(e) => setNewRevName(e.target.value)}
            placeholder="例: 令和8年改定前 現行版"
            className={inputClassName}
          />
          <input
            type="text"
            value={newRevNote}
            onChange={(e) => setNewRevNote(e.target.value)}
            placeholder="改定趣旨・労使協定・施行日など（任意）"
            className={inputClassName}
          />
          <Button size="sm" type="submit" tone="primary">
            <Plus className="w-3.5 h-3.5" />
            版スナップショット保存
          </Button>
        </div>
      </form>

      {revisions.length === 0 ? (
        <div className="p-8 text-center text-xs text-muted border border-dashed border-border rounded-control space-y-2 bg-surface">
          <Clock className="w-6 h-6 text-muted mx-auto" />
          <p>
            保存された版履歴がまだありません。新規制定文書の場合は「公布プレビュー」または「Akoma Ntoso XML」から出力できます。改定履歴を比較したい場合は、上のフォームから現在の状態をスナップショット保存してください。
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {/* 上部比較コントロールバー */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-control border border-border bg-surface">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted">比較元の版 (Before):</span>
              <select
                value={selectedRevId}
                onChange={(e) => setSelectedRevId(e.target.value)}
                className="min-h-8 rounded-control border border-border bg-background px-2.5 py-1 text-xs font-semibold text-primary"
              >
                {revisions.map((rev) => (
                  <option key={rev.id} value={rev.id}>
                    {revisionMark(rev)}{rev.revisionName}（{new Date(rev.createdAt).toLocaleDateString('ja-JP')}）
                  </option>
                ))}
              </select>
              <span className="text-xs text-muted font-medium flex items-center gap-1">
                <MoveRight className="w-3.5 h-3.5 text-muted" />
                現行編集中 (After)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                tone={showShiftConfig ? 'primary' : 'quiet'}
                onClick={() => setShowShiftConfig((prev) => !prev)}
                title="条文挿入による繰下げ・繰上げのズレを解消"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                繰下げシフト設定
                {shiftRules.length > 0 && (
                  <span className="ml-1 text-xs px-1.5 py-0.2 rounded-control bg-surface text-primary font-mono tabular-nums">
                    {shiftRules.length}
                  </span>
                )}
              </Button>

              <Button
                size="sm"
                tone={showManualMapping ? 'primary' : 'quiet'}
                onClick={() => setShowManualMapping((prev) => !prev)}
                title="旧条文と新条文の結びつきを手動でカスタマイズ"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                手動結びつき整理
                {manualPairs.length > 0 && (
                  <span className="ml-1 text-xs px-1.5 py-0.2 rounded-control bg-surface text-primary font-mono tabular-nums">
                    {manualPairs.length}
                  </span>
                )}
              </Button>

              <Button size="sm" tone="quiet" onClick={handleCopyComparativeText}>
                {copied ? <Check className="w-3.5 h-3.5 text-valid" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'コピー完了' : 'テキストコピー'}
              </Button>

              <Button size="sm" tone="quiet" onClick={handleDownloadCsv}>
                <Download className="w-3.5 h-3.5" />
                CSV出力
              </Button>

              <Button size="sm" tone="quiet" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" />
                印刷 / PDF
              </Button>

              {selectedRevision &&
                (confirmRestoreId === selectedRevision.id ? (
                  <div className="inline-flex items-center gap-1 rounded-control border border-accent/40 bg-accent/5 px-2 py-1 text-xs">
                    <span className="text-accent font-medium">現行を上書き復元?</span>
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreRevision(selectedRevision);
                        setConfirmRestoreId(null);
                        onAfterRestore?.();
                      }}
                      className="px-1.5 py-0.5 rounded-control bg-accent text-primary-foreground font-semibold cursor-pointer"
                    >
                      実行
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRestoreId(null)}
                      className="px-1.5 py-0.5 rounded-control text-muted hover:text-foreground cursor-pointer"
                    >
                      中止
                    </button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    tone="quiet"
                    onClick={() => setConfirmRestoreId(selectedRevision.id)}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    この版に戻す
                  </Button>
                ))}
            </div>
          </div>

          {/* 自動繰下げ検出バナー */}
          {diffResult &&
            diffResult.detectedShifts.length > 0 &&
            !shiftRules.some((r) => diffResult.detectedShifts.some((d) => d.id === r.id)) && (
              <div className="p-3 rounded-control border border-primary/30 bg-primary/5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0" />
                  <div>
                    <span className="font-semibold text-foreground">
                      条文繰下げパターンが自動検出されました:
                    </span>
                    <span className="text-muted ml-1.5">
                      {diffResult.detectedShifts.map((s) => s.note).join('、')}
                    </span>
                  </div>
                </div>
                <Button
                  size="sm"
                  tone="primary"
                  onClick={() => handleApplyDetectedShift(diffResult.detectedShifts[0])}
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  ズレを自動解消する
                </Button>
              </div>
            )}

          {/* 繰下げ・繰上げシフト設定パネル */}
          {showShiftConfig && (
            <div className="p-3.5 rounded-control border border-primary/20 bg-surface space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <SlidersHorizontal className="w-4 h-4 text-primary" />
                  <span>繰下げ・繰上げシフト補正（条文追加による連鎖的ズレの解消）</span>
                </div>
                <span className="text-xs text-muted">
                  指定した条番号以降の全条文をオフセットして対照します
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted font-medium">開始条文:</span>
                <select
                  value={selectedStartArticleId}
                  onChange={(e) => setSelectedStartArticleId(e.target.value)}
                  className="min-h-8 rounded-control border border-border bg-background px-2.5 py-1 text-xs text-foreground max-w-64"
                >
                  {beforeArticles.map((art) => {
                    const info = beforeNumbers.get(art.id);
                    return (
                      <option key={art.id} value={art.id}>
                        {info?.displayLabel ?? '条'}
                        {art.caption ? `（${art.caption}）` : ''} 以降
                      </option>
                    );
                  })}
                </select>

                <span className="text-muted font-medium">シフト量:</span>
                <select
                  value={selectedOffset}
                  onChange={(e) => setSelectedOffset(Number(e.target.value))}
                  className="min-h-8 rounded-control border border-border bg-background px-2.5 py-1 text-xs text-foreground"
                >
                  <option value={1}>+1条 繰下げ（1条新設によるズレ）</option>
                  <option value={2}>+2条 繰下げ（2条新設によるズレ）</option>
                  <option value={3}>+3条 繰下げ（3条新設によるズレ）</option>
                  <option value={-1}>-1条 繰上げ（1条削除によるズレ）</option>
                  <option value={-2}>-2条 繰上げ（2条削除によるズレ）</option>
                </select>

                <Button size="sm" tone="primary" onClick={handleAddShiftRule}>
                  <Plus className="w-3.5 h-3.5" />
                  シフトルール適用
                </Button>
              </div>

              {shiftRules.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className="text-xs text-muted py-1 mr-1">適用中:</span>
                  {shiftRules.map((rule) => (
                    <span
                      key={rule.id}
                      className="inline-flex items-center gap-1.5 text-xs px-2 py-0.5 rounded-control bg-primary/10 border border-primary/20 text-primary font-medium"
                    >
                      <span>
                        {rule.note ||
                          `${rule.fromBeforeLabel}以降を ${rule.offset > 0 ? `+${rule.offset}` : rule.offset}条シフト`}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveShiftRule(rule.id)}
                        aria-label="ルール削除"
                        className="hover:text-accent cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShiftRules([])}
                    className="text-xs text-muted hover:text-accent underline cursor-pointer ml-2"
                  >
                    すべてクリア
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 手動結びつき整理パネル */}
          {showManualMapping && (
            <div className="p-3.5 rounded-control border border-border bg-background space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <ArrowRightLeft className="w-4 h-4 text-primary" />
                  <span>手動結びつき整理（旧条文と新条文の個別対応付け）</span>
                </div>
                {manualPairs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setManualPairs([])}
                    className="text-xs text-muted hover:text-accent underline cursor-pointer"
                  >
                    個別指定をリセット
                  </button>
                )}
              </div>

              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                {beforeArticles.map((bArt) => {
                  const bInfo = beforeNumbers.get(bArt.id);
                  const bLabel = bInfo?.displayLabel ?? '条';
                  const manualMatch = manualPairs.find((p) => p.beforeArticleId === bArt.id);
                  const matchedDiff = diffResult?.articleDiffs.find(
                    (d) => d.beforeArticleId === bArt.id
                  );
                  const currentAfterId = manualMatch
                    ? manualMatch.afterArticleId || 'deleted'
                    : matchedDiff?.afterArticleId || 'deleted';

                  return (
                    <div
                      key={bArt.id}
                      className="p-2 rounded-control bg-surface border border-border flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="font-medium text-foreground w-48 sm:w-60 truncate">
                        <span className="font-semibold text-primary mr-1.5">{bLabel}</span>
                        <span>{bArt.caption ? `（${bArt.caption}）` : '見出しなし'}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        <ArrowRight className="w-3.5 h-3.5 text-muted" />
                        <select
                          value={currentAfterId}
                          onChange={(e) => handleSetManualPair(bArt.id, e.target.value)}
                          className="min-h-7 rounded-control border border-border bg-background px-2 py-0.5 text-xs text-foreground max-w-64"
                        >
                          <option value="deleted">（削除・対応条文なし）</option>
                          {afterArticles.map((aArt) => {
                            const aInfo = afterNumbers.get(aArt.id);
                            return (
                              <option key={aArt.id} value={aArt.id}>
                                {aInfo?.displayLabel ?? '条'}
                                {aArt.caption ? `（${aArt.caption}）` : ''}
                              </option>
                            );
                          })}
                        </select>
                        {manualMatch && (
                          <span className="text-xs px-1.5 py-0.2 rounded-control bg-primary/10 text-primary font-medium">
                            手動指定
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 差分統計 & フィルタ */}
          {diffResult && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-1 text-xs">
              <div className="flex flex-wrap gap-2 text-center tabular-nums">
                <div className="px-2.5 py-1 rounded-control bg-valid/10 border border-valid/30 text-valid font-medium">
                  新設: {diffResult.stats.added}件
                </div>
                <div className="px-2.5 py-1 rounded-control bg-primary/10 border border-primary/30 text-primary font-medium">
                  改定: {diffResult.stats.modified}件
                </div>
                <div className="px-2.5 py-1 rounded-control bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 font-semibold">
                  繰下げ＋改定: {diffResult.stats.renumberedAndModified}件
                </div>
                <div className="px-2.5 py-1 rounded-control bg-purple-500/10 border border-purple-500/30 text-purple-600 dark:text-purple-400 font-medium">
                  繰下げのみ: {diffResult.stats.renumberedOnly}件
                </div>
                <div className="px-2.5 py-1 rounded-control bg-accent/10 border border-accent/30 text-accent font-medium">
                  削除: {diffResult.stats.deleted}件
                </div>
                <div className="px-2.5 py-1 rounded-control bg-background border border-border text-muted">
                  同一: {diffResult.stats.unchanged}件
                </div>
              </div>

              <div className="inline-flex items-center rounded-control border border-border bg-background p-0.5 text-xs tabular-nums">
                <button
                  type="button"
                  onClick={() => setFilterMode('changed_only')}
                  className={`px-2 py-0.5 rounded-control cursor-pointer transition-colors ${
                    filterMode === 'changed_only'
                      ? 'bg-selected text-foreground border-primary font-semibold'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  変更・繰下げのみ (
                  {diffResult.stats.added +
                    diffResult.stats.modified +
                    diffResult.stats.renumberedAndModified +
                    diffResult.stats.renumberedOnly +
                    diffResult.stats.deleted}
                  )
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('shifted_only')}
                  className={`px-2 py-0.5 rounded-control cursor-pointer transition-colors ${
                    filterMode === 'shifted_only'
                      ? 'bg-selected text-foreground border-primary font-semibold'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  繰下げのみ ({diffResult.stats.renumberedAndModified + diffResult.stats.renumberedOnly})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-2 py-0.5 rounded-control cursor-pointer transition-colors ${
                    filterMode === 'all'
                      ? 'bg-selected text-foreground border-primary font-semibold'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  全条文 ({diffResult.articleDiffs.length})
                </button>
              </div>
            </div>
          )}

          {/* 横並び2列 新旧対照表 */}
          <div className="space-y-3 pt-1">
            {displayedArticleDiffs.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted border border-border rounded-control bg-surface">
                表示対象となる条文差分はありません（「全条文」に切り替えると変更のない条文も確認できます）。
              </div>
            ) : (
              displayedArticleDiffs.map((d) => {
                const isAdded = d.status === 'added';
                const isDeleted = d.status === 'deleted';
                const isRenumberedAndModified = d.status === 'renumbered_and_modified';
                const isRenumberedOnly = d.status === 'renumbered_only';
                const isModified = d.status === 'modified';

                const badgeClass = isAdded
                  ? 'bg-valid text-primary-foreground'
                  : isDeleted
                  ? 'bg-accent text-primary-foreground'
                  : isRenumberedAndModified
                  ? 'bg-amber-600 text-primary-foreground'
                  : isRenumberedOnly
                  ? 'bg-purple-600 text-primary-foreground'
                  : isModified
                  ? 'bg-selected text-foreground border-primary'
                  : 'bg-muted text-surface';

                const badgeLabel = isAdded
                  ? '新設'
                  : isDeleted
                  ? '削除'
                  : isRenumberedAndModified
                  ? '繰下げ＋改定'
                  : isRenumberedOnly
                  ? '繰下げ'
                  : isModified
                  ? '改定'
                  : '同一';

                return (
                  <div
                    key={d.key}
                    className={`rounded-control border text-xs overflow-hidden shadow-xs ${
                      isRenumberedAndModified
                        ? 'border-amber-500/40 bg-surface'
                        : isRenumberedOnly
                        ? 'border-purple-500/30 bg-surface'
                        : isAdded
                        ? 'border-valid/40 bg-surface'
                        : isDeleted
                        ? 'border-accent/40 bg-surface'
                        : isModified
                        ? 'border-primary/40 bg-surface'
                        : 'border-border/70 bg-surface'
                    }`}
                  >
                    <div className="px-3 py-2 bg-background/70 border-b border-border/60 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-control text-xs font-bold ${badgeClass}`}>
                          {badgeLabel}
                        </span>
                        <span className="font-semibold text-foreground text-xs">
                          {d.beforeLabel || '（新設）'}
                          {d.beforeCaption ? `（${d.beforeCaption}）` : ''}
                          <span className="text-muted font-normal mx-1.5">⇄</span>
                          {d.afterLabel || '（削除）'}
                          {d.afterCaption ? `（${d.afterCaption}）` : ''}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-xs">
                        {d.renumberShift !== undefined && d.renumberShift !== 0 && (
                          <span className="px-1.5 py-0.2 rounded-control bg-purple-500/10 text-purple-700 dark:text-purple-300 font-mono font-medium">
                            {d.renumberShift > 0
                              ? `+${d.renumberShift}条 繰下げ`
                              : `${d.renumberShift}条 繰上げ`}
                          </span>
                        )}
                        {d.changeSummary && (
                          <span className="text-muted font-medium">{d.changeSummary}</span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border">
                      <div className={`p-3 min-w-0 space-y-1.5 ${isAdded ? 'bg-background/40 text-muted/60' : ''}`}>
                        <div className="flex items-center justify-between text-xs font-semibold text-muted border-b border-border/40 pb-1">
                          <span>改定前: {d.beforeLabel || '（規定なし）'}</span>
                          <span className="text-xs font-normal">{selectedRevision?.revisionName}</span>
                        </div>
                        {isAdded ? (
                          <div className="py-4 text-center text-muted">
                            （新設条文のため改定前の規定なし）
                          </div>
                        ) : (
                          <div className="font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground">
                            {renderTextChunks(d.beforeChunks, d.beforeContent)}
                          </div>
                        )}
                      </div>

                      <div className={`p-3 min-w-0 space-y-1.5 ${isDeleted ? 'bg-accent/5 text-muted/60' : ''}`}>
                        <div className="flex items-center justify-between text-xs font-semibold text-foreground border-b border-border/40 pb-1">
                          <span>改定後: {d.afterLabel || '（削除）'}</span>
                          <span className="text-xs text-primary font-normal">現行編集中</span>
                        </div>
                        {isDeleted ? (
                          <div className="py-4 text-center text-accent">
                            （本改定により削る・削除）
                          </div>
                        ) : (
                          <div className="font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground">
                            {renderTextChunks(d.afterChunks, d.afterContent)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
