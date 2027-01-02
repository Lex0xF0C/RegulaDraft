import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Info,
  Link2,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Wand2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ComputedNumberInfo, LegalDocument } from '../types/legal';
import {
  type ClbAdvisoryItem,
  applyClbFixToDocument,
  batchApplyClbFixes,
  runClbAudit,
} from '../utils/clbAdvisor';
import {
  type PreventionIssue,
  RELEASE_CHECKLIST_ITEMS,
  applyPreventionFixToDocument,
  batchApplyPreventionFixes,
  runMistakePreventionAudit,
} from '../utils/mistakePrevention';
import {
  analyzeInternalReferences,
  extractDefinedTerms,
  runDocumentAudit,
} from '../utils/xmlAudit';
import {
  HumanReleaseChecklist,
  MistakePreventionPanel,
  loadChecklistState,
} from './MistakePreventionPanel';
import { countOpenAnnotations } from '../utils/annotations';
import { Button, Surface } from './ui';

interface ReviewGateViewProps {
  doc: LegalDocument;
  allDocs: LegalDocument[];
  numbers: Map<string, ComputedNumberInfo>;
  onChangeDoc: (updater: (prev: LegalDocument) => LegalDocument) => void;
  onJumpToArticleInEdit: (articleId: string) => void;
  onSelectOtherDocumentAndEdit: (docId: string, articleId?: string) => void;
  onBackToEdit: () => void;
  onProceedToPublish: () => void;
  onOpenClbKnowledge: () => void;
  onOpenCitationDialog: () => void;
  onStatus: (msg: string) => void;
}

export function ReviewGateView({
  doc,
  allDocs,
  numbers,
  onChangeDoc,
  onJumpToArticleInEdit,
  onSelectOtherDocumentAndEdit,
  onBackToEdit,
  onProceedToPublish,
  onOpenClbKnowledge,
  onOpenCitationDialog,
  onStatus,
}: ReviewGateViewProps) {
  const [clbCategoryFilter, setClbCategoryFilter] = useState<string>('all');
  const [checkedCount, setCheckedCount] = useState<number>(() => {
    const loaded = loadChecklistState(doc.id);
    return RELEASE_CHECKLIST_ITEMS.filter((item) => Boolean(loaded[item.id])).length;
  });

  const preventionAudit = useMemo(
    () => runMistakePreventionAudit(doc, numbers, allDocs),
    [doc, numbers, allDocs]
  );
  const clbItems = useMemo(() => runClbAudit(doc, numbers), [doc, numbers]);
  const auditItems = useMemo(() => runDocumentAudit(doc, numbers), [doc, numbers]);
  const refLinks = useMemo(() => analyzeInternalReferences(doc, numbers), [doc, numbers]);
  const definedTerms = useMemo(() => extractDefinedTerms(doc, numbers), [doc, numbers]);

  const errorCount = preventionAudit.issues.filter((i) => i.severity === 'error').length +
    auditItems.filter((a) => a.severity === 'error').length;
  const warningCount = preventionAudit.issues.filter((i) => i.severity === 'warning').length +
    clbItems.filter((c) => c.severity === 'warning').length +
    auditItems.filter((a) => a.severity === 'warning').length;
  const fixableClbCount = clbItems.filter((c) => c.canQuickFix).length;

  const handleApplyPreventionFix = (issue: PreventionIssue) => {
    onChangeDoc((prev) => applyPreventionFixToDocument(prev, issue));
    onStatus(`ミス防止修正を適用しました: ${issue.title}`);
  };

  const handleBatchApplyPrevention = (fixable: PreventionIssue[]) => {
    onChangeDoc((prev) => batchApplyPreventionFixes(prev, fixable));
    onStatus(`${fixable.length}件のミス防止候補を一括修正しました。`);
  };

  const handleApplyClbFix = (item: ClbAdvisoryItem) => {
    onChangeDoc((prev) => applyClbFixToDocument(prev, item));
    onStatus(`表記修正を適用しました: ${item.title}`);
  };

  const handleBatchApplyClb = () => {
    onChangeDoc((prev) => batchApplyClbFixes(prev, clbItems));
    onStatus(`${fixableClbCount}件の表現・句点ルールを一括修正しました。`);
  };

  const incomingReferences = useMemo(() => {
    const list: { sourceDoc: LegalDocument; sourceArticleId: string; phrase: string; targetRef?: string }[] = [];
    for (const other of allDocs) {
      if (other.id === doc.id) continue;
      for (const cite of other.citations || []) {
        if (cite.targetDocId === doc.id) {
          list.push({
            sourceDoc: other,
            sourceArticleId: cite.sourceArticleId,
            phrase: cite.phrase,
            targetRef: cite.targetArticleRef,
          });
        }
      }
    }
    return list;
  }, [allDocs, doc.id]);

  return (
    <main className="flex-1 min-h-0 overflow-y-auto bg-background">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
        {/* 上部ステップヘッダー */}
        <Surface className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-primary" />
                <h1 className="text-base sm:text-lg font-semibold text-foreground">
                  ミス防止・精査ゲート: {doc.meta.title}
                </h1>
              </div>
              <p className="text-xs text-muted">
                「ツールが機械的に検知する構造・参照・表記ミス（左）」と「人間が業務・法令観点から精査すべき判断領域（右）」を分けて点検します。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" tone="quiet" onClick={onBackToEdit}>
                <ArrowLeft className="w-3.5 h-3.5" />
                執筆に戻って修正
              </Button>
              <Button size="sm" tone="primary" onClick={onProceedToPublish}>
                <span>出力へ進む</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>

          {/* サマリー指標 */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-border/60 text-xs tabular-nums">
            <div className="p-2.5 rounded-control border border-border bg-background">
              <div className="text-xs text-muted">重大エラー（リンク切れ等）</div>
              <div className={`text-base font-semibold mt-0.5 ${errorCount > 0 ? 'text-accent' : 'text-valid'}`}>
                {errorCount} 件
              </div>
            </div>
            <div className="p-2.5 rounded-control border border-border bg-background">
              <div className="text-xs text-muted">要注意・表現改善候補</div>
              <div className="text-base font-semibold text-foreground mt-0.5">
                {warningCount} 件
              </div>
            </div>
            <div className="p-2.5 rounded-control border border-border bg-background">
              <div className="text-xs text-muted">相対参照の追跡・照合</div>
              <div className="text-base font-semibold text-foreground mt-0.5">
                {preventionAudit.relativeRefs.length} 箇所
              </div>
            </div>
            <div className="p-2.5 rounded-control border border-border bg-background">
              <div className="text-xs text-muted">人間による公開前チェック</div>
              <div
                className={`text-base font-semibold mt-0.5 ${
                  checkedCount === RELEASE_CHECKLIST_ITEMS.length ? 'text-valid' : 'text-primary'
                }`}
              >
                {checkedCount} / {RELEASE_CHECKLIST_ITEMS.length} 完了
              </div>
            </div>
          </div>
          {/* レビュー(コメント・提案・承認)の確定ゲート表示 */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs rounded-control border border-border bg-background px-3 py-2">
            <span className={countOpenAnnotations(doc) > 0 ? 'text-accent font-medium' : 'text-valid font-medium'}>
              {countOpenAnnotations(doc) > 0
                ? `未解決のコメント・提案が ${countOpenAnnotations(doc)}件あります(執筆画面の右ペイン「レビュー」で処理できます)`
                : '未解決のコメント・提案はありません'}
            </span>
            <span className="text-muted">
              承認記録: {(doc.approvals ?? []).length}件
              {(doc.approvals ?? [])[0] ? `(最新: ${(doc.approvals ?? [])[0].approverName} ${(doc.approvals ?? [])[0].at.slice(0, 10)})` : ''}
            </span>
          </div>
        </Surface>

        {/* メイン 2カラム：左＝ツール自動検証 / 右＝人間の精査ライン */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* 左カラム（7列）：機械検査・ワンクリック修正 */}
          <div className="lg:col-span-7 space-y-5 min-w-0">
            <MistakePreventionPanel
              doc={doc}
              issues={preventionAudit.issues}
              relativeRefs={preventionAudit.relativeRefs}
              xmlProtections={preventionAudit.xmlProtections}
              onSelectNode={onJumpToArticleInEdit}
              onApplyFix={handleApplyPreventionFix}
              onBatchApply={handleBatchApplyPrevention}
              hideChecklist
              defaultExpandProtections={false}
              defaultExpandRelativeMap={preventionAudit.relativeRefs.length > 0}
            />

            {/* 条文作成アシスト（表現・表記チェック） */}
            <Surface className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Scale className="w-4 h-4 text-primary" />
                  <h2 className="text-xs font-semibold text-foreground">
                    条文作成アシスト（接続詞・句点・用字・送り仮名: {clbItems.length}件）
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  {fixableClbCount > 0 && (
                    <Button size="sm" tone="primary" onClick={handleBatchApplyClb}>
                      <Wand2 className="w-3 h-3" />
                      一括修正 ({fixableClbCount}件)
                    </Button>
                  )}
                  <Button size="sm" tone="quiet" onClick={onOpenClbKnowledge}>
                    <BookOpen className="w-3.5 h-3.5" />
                    条文作成ガイド
                  </Button>
                </div>
              </div>

              {clbItems.length > 0 && (
                <div className="flex flex-wrap gap-1 text-xs">
                  {[
                    { id: 'all', label: 'すべて', count: clbItems.length },
                    {
                      id: 'item_punctuation',
                      label: '号末尾句点',
                      count: clbItems.filter((i) => i.category === 'item_punctuation').length,
                    },
                    {
                      id: 'word_tsuku',
                      label: '用字(付/附)',
                      count: clbItems.filter((i) => i.category === 'word_tsuku').length,
                    },
                    {
                      id: 'conjunction_and',
                      label: '及び・並びに',
                      count: clbItems.filter((i) => i.category === 'conjunction_and').length,
                    },
                    {
                      id: 'conjunction_or',
                      label: '又は・若しくは',
                      count: clbItems.filter((i) => i.category === 'conjunction_or').length,
                    },
                    {
                      id: 'okurigana_standard',
                      label: '送り仮名通則',
                      count: clbItems.filter((i) => i.category === 'okurigana_standard').length,
                    },
                    {
                      id: 'time_condition',
                      label: 'とき・時',
                      count: clbItems.filter((i) => i.category === 'time_condition').length,
                    },
                  ]
                    .filter((p) => p.id === 'all' || p.count > 0)
                    .map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setClbCategoryFilter(pill.id)}
                        className={`px-2 py-0.5 rounded-control cursor-pointer transition-colors ${
                          clbCategoryFilter === pill.id
                            ? 'bg-selected text-foreground border-primary font-medium'
                            : 'bg-background text-muted hover:text-foreground border border-border'
                        }`}
                      >
                        {pill.label} ({pill.count})
                      </button>
                    ))}
                </div>
              )}

              {clbItems.length === 0 ? (
                <div className="p-3 rounded-control border border-border bg-background text-xs text-valid flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>号末尾の句点・用字・接続詞階層・送り仮名のチェック項目をすべてクリアしています。</span>
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {clbItems
                    .filter((i) => clbCategoryFilter === 'all' || i.category === clbCategoryFilter)
                    .map((item) => {
                      const isWarn = item.severity === 'warning';
                      return (
                        <div
                          key={item.id}
                          className="p-2.5 rounded-control border border-border bg-background text-xs space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 font-semibold">
                              {isWarn ? (
                                <AlertCircle className="w-3.5 h-3.5 text-accent shrink-0" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                              )}
                              <span className={isWarn ? 'text-accent' : 'text-foreground'}>
                                {item.title}
                              </span>
                              <span className="text-xs text-muted font-normal">
                                ({item.articleLabel})
                              </span>
                            </div>
                            {item.articleId && (
                              <button
                                type="button"
                                onClick={() => onJumpToArticleInEdit(item.articleId!)}
                                className="text-xs text-primary hover:underline cursor-pointer flex items-center gap-0.5 shrink-0"
                              >
                                <span>編集画面で開く</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>

                          <div className="p-2 rounded-control bg-surface border border-border font-mono text-xs space-y-1">
                            <div className="text-muted line-through truncate">原文: {item.originalText}</div>
                            <div className="text-foreground font-medium truncate">
                              <span className="text-valid font-semibold mr-1">推:</span>
                              {item.suggestedText}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-xs text-muted">
                            <span>{item.clbCitation}</span>
                            {item.canQuickFix && (
                              <Button size="sm" tone="quiet" onClick={() => handleApplyClbFix(item)}>
                                <Wand2 className="w-3 h-3" />
                                修正を適用
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </Surface>

            {/* 規程品質監査レポート & 相互参照テーブル */}
            <Surface className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-primary" />
                  条項存在・法定要件監査 ({auditItems.length}件) · 定義語索引 ({definedTerms.length}件)
                </h2>
              </div>

              {auditItems.length === 0 ? (
                <div className="p-3 rounded-control border border-border bg-background text-xs text-valid flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>「第○条」参照の実在整合性および構造要件をクリアしています。</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {auditItems.map((item) => (
                    <div
                      key={item.id}
                      className={`p-2.5 rounded-control border text-xs space-y-1 ${
                        item.severity === 'error'
                          ? 'border-accent/40 bg-accent/5'
                          : 'border-border bg-background'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold">
                          {item.severity === 'error' ? (
                            <AlertCircle className="w-3.5 h-3.5 text-accent shrink-0" />
                          ) : item.severity === 'warning' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-primary shrink-0" />
                          ) : (
                            <Info className="w-3.5 h-3.5 text-muted shrink-0" />
                          )}
                          <span>{item.title}</span>
                        </div>
                        {item.targetArticleId && (
                          <button
                            type="button"
                            onClick={() => onJumpToArticleInEdit(item.targetArticleId!)}
                            className="text-xs text-primary hover:underline cursor-pointer shrink-0 flex items-center gap-0.5"
                          >
                            <span>編集へ</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-muted">{item.description}</p>
                    </div>
                  ))}
                </div>
              )}

              {refLinks.length > 0 && (
                <div className="pt-2 border-t border-border/60">
                  <div className="text-xs font-medium text-muted mb-1.5">
                    検出された条文間参照 ({refLinks.length}件)
                  </div>
                  <div className="rounded-control border border-border overflow-x-auto bg-background">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-border bg-surface text-left text-muted">
                          <th className="px-2.5 py-1.5 font-medium">引用元</th>
                          <th className="px-2.5 py-1.5 font-medium">参照先</th>
                          <th className="px-2.5 py-1.5 font-medium">状態</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {refLinks.map((link, idx) => (
                          <tr key={idx}>
                            <td className="px-2.5 py-1.5 tabular-nums">
                              <button
                                type="button"
                                onClick={() => onJumpToArticleInEdit(link.sourceArticleId)}
                                className="text-primary hover:underline cursor-pointer font-medium"
                              >
                                {link.sourceLabel}
                              </button>
                            </td>
                            <td className="px-2.5 py-1.5 font-medium tabular-nums">
                              {link.targetNumText}
                            </td>
                            <td className="px-2.5 py-1.5">
                              {!link.isResolved ? (
                                <span className="text-accent font-semibold">リンク切れ</span>
                              ) : link.isDeletedTarget ? (
                                <span className="text-muted">削除条項を参照中</span>
                              ) : (
                                <span className="text-valid">正常解決</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Surface>
          </div>

          {/* 右カラム（5列）：ツールの限界を超える「人間の精査ゲート」 */}
          <div className="lg:col-span-5 space-y-4">
            <Surface className="p-4 border-primary/30 space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-border/60">
                <UserCheck className="w-4 h-4 text-primary shrink-0" />
                <div>
                  <h2 className="text-xs font-semibold text-foreground">
                    人間側で精査すべき判断ライン
                  </h2>
                  <p className="text-xs text-muted">
                    構文チェックだけでは防げない業務要件・数値閾値・法解釈をここで確認します。
                  </p>
                </div>
              </div>

              <HumanReleaseChecklist docId={doc.id} onChangeCount={setCheckedCount} />
            </Surface>

            {/* 他規程との連携・波及チェック */}
            <Surface className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-primary" />
                  他規程への波及・引用リンク確認
                </span>
                <Button size="sm" tone="quiet" onClick={onOpenCitationDialog}>
                  引用リンク管理
                </Button>
              </div>
              <p className="text-xs text-muted leading-relaxed">
                本規程を引用している他規程や外部法令（個人情報保護法等）側で、今回の制定・改定に伴う同時修正が不要かを確認してください。
              </p>

              {incomingReferences.length === 0 ? (
                <div className="p-2.5 rounded-control bg-background border border-border text-xs text-muted">
                  この規程を引用している他規程リンクは現在ありません。
                </div>
              ) : (
                <div className="space-y-1.5">
                  {incomingReferences.map((ref, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-control bg-background border border-border flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">
                          {ref.sourceDoc.meta.title}
                        </div>
                        <div className="text-xs text-muted truncate">
                          引用: 「{ref.phrase}」{ref.targetRef ? ` → ${ref.targetRef}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onSelectOtherDocumentAndEdit(ref.sourceDoc.id, ref.sourceArticleId)
                        }
                        className="text-xs text-primary hover:underline cursor-pointer shrink-0 font-medium"
                      >
                        相手規程を編集
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Surface>
          </div>
        </div>
      </div>
    </main>
  );
}
