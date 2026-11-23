import {
  ArrowRight,
  FileEdit,
  FilePlus2,
  FileText,
  GitCompare,
  Globe,
  Link2,
  PenLine,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { useMemo } from 'react';
import type { LegalDocument } from '../types/legal';
import { computeDocumentNumbers, countArticles, flattenArticles } from '../utils/numbering';
import { analyzeRegulationSuite, inferDocumentCategory, inferRegulationSystem } from '../utils/suiteGraph';
import { normalizeSemanticRole } from '../utils/xmlAudit';
import type { AddDocumentMode } from './DocumentAddDialog';
import { RegulationSuiteDashboard } from './RegulationSuiteDashboard';
import { Button, Surface } from './ui';

interface SuitePortalViewProps {
  activeDoc: LegalDocument;
  allDocs: LegalDocument[];
  onSelectDocument: (docId: string, articleId?: string) => void;
  onOpenAddDialog: (mode: AddDocumentMode) => void;
  onGoToEdit: () => void;
  onStartRevisionAndEdit: () => void;
  onGoToReview: () => void;
  onGoToPublish: () => void;
  onOpenCitationForDoc: (docId: string) => void;
}

export function SuitePortalView({
  activeDoc,
  allDocs,
  onSelectDocument,
  onOpenAddDialog,
  onGoToEdit,
  onStartRevisionAndEdit,
  onGoToReview,
  onGoToPublish,
  onOpenCitationForDoc,
}: SuitePortalViewProps) {
  const suiteAnalysis = useMemo(() => analyzeRegulationSuite(allDocs), [allDocs]);
  const activeNodeInfo = suiteAnalysis.nodeMap.get(activeDoc.id);
  const activeStats = useMemo(() => countArticles(activeDoc.provisions), [activeDoc.provisions]);

  // 他規程から選択中規程への参照
  const incomingToActiveDoc = useMemo(() => {
    const list: {
      sourceDoc: LegalDocument;
      sourceArticleId: string;
      sourceArticleLabel: string;
      phrase: string;
      targetArticleRef?: string;
    }[] = [];

    for (const d of allDocs) {
      if (d.id === activeDoc.id) continue;
      const dNums = computeDocumentNumbers(d);
      for (const cite of d.citations || []) {
        if (cite.targetDocId === activeDoc.id) {
          list.push({
            sourceDoc: d,
            sourceArticleId: cite.sourceArticleId,
            sourceArticleLabel: dNums.get(cite.sourceArticleId)?.displayLabel || '条',
            phrase: cite.phrase,
            targetArticleRef: cite.targetArticleRef,
          });
        }
      }
    }
    return list;
  }, [allDocs, activeDoc.id]);

  // 選択中規程内の委任・制裁条項のリンク状況
  const activeDocLinkedRoles = useMemo(() => {
    const nums = computeDocumentNumbers(activeDoc);
    return flattenArticles(activeDoc.provisions)
      .filter((a) => !a.isDeleted)
      .map((a) => ({
        art: a,
        role: normalizeSemanticRole(a.semanticRole),
        label: nums.get(a.id)?.displayLabel || '条',
      }))
      .filter((item) => item.role === 'delegation' || item.role === 'penalty')
      .map((item) => ({
        articleId: item.art.id,
        label: item.label,
        caption: item.art.caption,
        role: item.role,
        linkedCitations: (activeDoc.citations || []).filter(
          (c) => c.sourceArticleId === item.art.id
        ),
      }));
  }, [activeDoc]);

  const brokenCount = useMemo(
    () =>
      suiteAnalysis.docCitationEdges.filter(
        (e) =>
          e.status === 'deleted_target' ||
          e.status === 'missing_doc' ||
          e.status === 'missing_article'
      ).length,
    [suiteAnalysis.docCitationEdges]
  );

  return (
    <main className="flex-1 min-h-0 overflow-y-auto bg-background">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
        {/* 1. 目的別スタートガイド（タスクランチャー） */}
        <section aria-label="作業の開始方法" className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-base sm:text-lg font-semibold text-foreground tracking-tight">
                社内規程体系ポータル — どこから作業を始めますか？
              </h1>
              <p className="text-xs text-muted mt-0.5">
                既存規程のつながりと階層を俯瞰してから、新規基準の策定・既存規程の改定・Word取り込みへ進めます。
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-muted tabular-nums">
              <span>管理規程: <strong className="text-foreground">{allDocs.length}件</strong></span>
              <span>系統数: <strong className="text-foreground">{suiteAnalysis.systems.length}系統</strong></span>
              {brokenCount > 0 && (
                <span className="text-accent font-semibold">引用要確認: {brokenCount}件</span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => onOpenAddDialog('new_draft')}
              className="text-left p-3.5 rounded-card border border-border bg-surface hover:border-primary/60 hover:bg-primary/5 transition-colors cursor-pointer group flex items-start gap-3"
            >
              <div className="p-2 rounded-control bg-primary/10 text-primary shrink-0">
                <FilePlus2 className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-xs font-semibold text-foreground flex items-center justify-between gap-1">
                  <span>新規規程・下位基準を策定する</span>
                  <ArrowRight className="w-3.5 h-3.5 text-muted group-hover:text-primary shrink-0" />
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  上位規程から委任される基準・要領（例：インシデント対応基準）や独立規程を標準骨子から作成します。
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenAddDialog('text_import')}
              className="text-left p-3.5 rounded-card border border-border bg-surface hover:border-primary/60 hover:bg-primary/5 transition-colors cursor-pointer group flex items-start gap-3"
            >
              <div className="p-2 rounded-control bg-primary/10 text-primary shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-xs font-semibold text-foreground flex items-center justify-between gap-1">
                  <span>Word・PDFの既存原文をXML化する</span>
                  <ArrowRight className="w-3.5 h-3.5 text-muted group-hover:text-primary shrink-0" />
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  手元のテキストを貼り付けると、章・条・項・号・附則を自動解析して構造化規程へ変換します。
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenAddDialog('xml_egov')}
              className="text-left p-3.5 rounded-card border border-border bg-surface hover:border-primary/60 hover:bg-primary/5 transition-colors cursor-pointer group flex items-start gap-3"
            >
              <div className="p-2 rounded-control bg-primary/10 text-primary shrink-0">
                <Globe className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-xs font-semibold text-foreground flex items-center justify-between gap-1">
                  <span>参照法令(e-Gov)・JSONを読み込む</span>
                  <ArrowRight className="w-3.5 h-3.5 text-muted group-hover:text-primary shrink-0" />
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  個人情報保護法や労基法など外部根拠法令の取込、または保存済みJSONファイルの復元を行います。
                </p>
              </div>
            </button>
          </div>
        </section>

        {/* 2. 規程体系ダッシュボード ＋ 選択中規程のアクションパネル */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* 左側：広々とした体系ツリー・相互参照グラフ */}
          <div className="lg:col-span-8 min-w-0">
            <RegulationSuiteDashboard
              activeDoc={activeDoc}
              allDocs={allDocs}
              onSelectDocument={(docId, articleId) => {
                onSelectDocument(docId, articleId);
                if (articleId) {
                  onGoToEdit();
                }
              }}
              onOpenCitationForDoc={(targetDocId) => onOpenCitationForDoc(targetDocId)}
            />
          </div>

          {/* 右側：選択中規程の詳細・次ステップ遷移パネル */}
          <div className="lg:col-span-4 space-y-4">
            <Surface className="p-4 space-y-4 border-primary/30">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-primary">
                    {inferRegulationSystem(activeDoc)} · {inferDocumentCategory(activeDoc)}
                  </span>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-control font-medium border ${
                      activeDoc.status === 'under_revision'
                        ? 'bg-accent/10 text-accent border-accent/30'
                        : activeDoc.status === 'repealed'
                        ? 'bg-muted/10 text-muted border-border line-through'
                        : 'bg-valid/10 text-valid border-valid/30'
                    }`}
                  >
                    {activeDoc.status === 'under_revision'
                      ? '一部改正案 審議中'
                      : activeDoc.status === 'repealed'
                      ? '廃止（旧規程）'
                      : '現行規程'}
                  </span>
                </div>

                <h2 className="text-base font-semibold text-foreground leading-snug">
                  {activeDoc.meta.title}
                </h2>
                <p className="text-xs text-muted tabular-nums">
                  {activeNodeInfo?.hierarchyDepthLabel || '単体'} · {activeStats.total}条
                  {activeDoc.meta.department ? ` · 所管: ${activeDoc.meta.department}` : ''}
                </p>
                <p className="text-[11px] text-muted tabular-nums">
                  施行日 {activeDoc.meta.effectiveDate} · 版履歴 {activeDoc.revisions?.length ?? 0}件
                </p>
              </div>

              {/* メイン遷移CTA */}
              <div className="space-y-2 pt-1 border-t border-border/60">
                <Button
                  tone="primary"
                  className="w-full justify-between"
                  onClick={onGoToEdit}
                >
                  <span className="flex items-center gap-1.5">
                    <PenLine className="w-4 h-4" />
                    <span>この規程を執筆・編集画面で開く</span>
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </Button>

                {(activeDoc.status || 'active') === 'active' && (
                  <Button
                    tone="quiet"
                    className="w-full justify-between"
                    onClick={onStartRevisionAndEdit}
                  >
                    <span className="flex items-center gap-1.5">
                      <FileEdit className="w-4 h-4 text-primary" />
                      <span>現行版を保存して「改正」を開始する</span>
                    </span>
                    <ArrowRight className="w-4 h-4 text-muted" />
                  </Button>
                )}

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <Button size="sm" tone="quiet" onClick={onGoToReview} className="justify-center">
                    <ShieldAlert className="w-3.5 h-3.5 text-primary" />
                    <span>ミス防止・精査</span>
                  </Button>
                  <Button size="sm" tone="quiet" onClick={onGoToPublish} className="justify-center">
                    <GitCompare className="w-3.5 h-3.5 text-primary" />
                    <span>新旧対照・出力</span>
                  </Button>
                </div>
              </div>
            </Surface>

            {/* 他規程からの参照（改廃時の影響範囲） */}
            <Surface className="p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-valid" />
                  この規程を参照している他規程 ({incomingToActiveDoc.length}件)
                </span>
              </div>
              {incomingToActiveDoc.length === 0 ? (
                <p className="text-[11px] text-muted leading-relaxed">
                  他規程からの直接引用リンクは登録されていません。改定・条番号変更時の他規程への波及は軽微です。
                </p>
              ) : (
                <div className="space-y-1.5">
                  {incomingToActiveDoc.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-2 rounded-control bg-background border border-border flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">
                          {item.sourceDoc.meta.title} ({item.sourceArticleLabel})
                        </div>
                        <p className="text-[11px] text-muted truncate">
                          「{item.phrase}」
                          {item.targetArticleRef ? ` → ${item.targetArticleRef}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectDocument(item.sourceDoc.id, item.sourceArticleId);
                          onGoToEdit();
                        }}
                        className="text-[11px] text-primary hover:underline cursor-pointer shrink-0 font-medium"
                      >
                        開く
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Surface>

            {/* 委任・制裁条項の外部連携 */}
            {activeDocLinkedRoles.length > 0 && (
              <Surface className="p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
                    委任・制裁条項のリンク ({activeDocLinkedRoles.length}件)
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenCitationForDoc(activeDoc.id)}
                    className="text-[11px] text-primary hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <Link2 className="w-3 h-3" />
                    リンク管理
                  </button>
                </div>
                <div className="space-y-1.5">
                  {activeDocLinkedRoles.map((item) => {
                    const hasLink = item.linkedCitations.length > 0;
                    return (
                      <div
                        key={item.articleId}
                        className="p-2 rounded-control bg-background border border-border flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-foreground">
                            <span className="text-primary mr-1">
                              {item.role === 'delegation' ? '[委任]' : '[制裁]'}
                            </span>
                            {item.label}（{item.caption || '無題'}）
                          </div>
                          <div className={`text-[11px] truncate ${hasLink ? 'text-muted' : 'text-accent'}`}>
                            {hasLink
                              ? `連携先: ${item.linkedCitations.map((c) => c.targetDocTitle || c.phrase).join(' / ')}`
                              : 'リンク先未設定'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectDocument(activeDoc.id, item.articleId);
                            onGoToEdit();
                          }}
                          className="text-[11px] text-primary hover:underline cursor-pointer shrink-0"
                        >
                          編集
                        </button>
                      </div>
                    );
                  })}
                </div>
              </Surface>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
