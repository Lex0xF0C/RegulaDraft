import { editorBridge } from '../editor/editorBridge';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Download,
  Edit3,
  Plus,
  Printer,
  Scale,
  ShieldAlert,
  SlidersHorizontal,
  Tag,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  ArticleDisplayFormat,
  ArticleNode,
  BranchJoinerStyle,
  ComputedNumberInfo,
  DefinedEntity,
  EntityKind,
  ItemNode,
  LegalDocument,
  NumberFormatStyle,
  ProvisionNode,
  StyleConfig,
} from '../types/legal';
import {
  STYLE_PRESETS,
  computeItemNumbers,
  formatItemPrefix,
  formatNumberByStyle,
} from '../utils/numbering';
import type { DocumentAudits } from '../utils/articleIssues';
import { Button, Field, Surface, inputClassName, selectClassName } from './ui';
import {
  applyPreventionFixToDocument,
  batchApplyPreventionFixes,
  type PreventionIssue,
} from '../utils/mistakePrevention';
import { MistakePreventionPanel } from './MistakePreventionPanel';
import { ReviewPanel } from './ReviewPanel';
import { countOpenAnnotations } from '../utils/annotations';

const setPanelHost = (el: HTMLElement | null) => editorBridge.setPanelHost(el);

type InspectorTab = 'article' | 'preview' | 'validation' | 'review' | 'entities';

interface RightInspectorProps {
  doc: LegalDocument;
  allDocs?: LegalDocument[];
  numbers: Map<string, ComputedNumberInfo>;
  /** 検査結果(App で1回だけ計算して共有する) */
  audits: DocumentAudits;
  onSelectNode: (id: string) => void;
  onChangeDoc: (updater: (prev: LegalDocument) => LegalDocument) => void;
  onStatus: (message: string) => void;
  onGoToReview?: () => void;
  /** 書式>番号と字下げ… のダイアログ(旧「体裁・インデント」タブ) */
  styleDialogOpen?: boolean;
  onCloseStyleDialog?: () => void;
  /** 左のアウトラインで選択中のノードID(レビューの対象条の既定値) */
  selectedNodeId?: string | null;
}

function downloadBlob(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const ENTITY_KIND_LABELS: Record<EntityKind, { label: string; aknTag: string; icon: typeof UserCheck }> = {
  role: { label: '役職・機関長', aknTag: 'TLCRole', icon: UserCheck },
  organization: { label: '組織・委員会', aknTag: 'TLCOrganization', icon: Building2 },
  term: { label: '専門定義語', aknTag: 'TLCTerm', icon: Tag },
  concept: { label: '法概念・原則', aknTag: 'TLCConcept', icon: Scale },
};

const NUMBER_FORMAT_OPTIONS: { value: NumberFormatStyle; label: string }[] = [
  { value: 'kanji', label: '漢数字（一、二、三）' },
  { value: 'arabic', label: '算用数字（1、2、3）' },
  { value: 'paren_arabic', label: '括弧数字（(1)、(2)）' },
  { value: 'circled', label: '丸数字（①、②、③）' },
  { value: 'katakana', label: 'カタカナ（ア、イ、ウ）' },
  { value: 'iroha', label: 'イロハ（イ、ロ、ハ）' },
  { value: 'hiragana', label: 'ひらがな（あ、い、う）' },
  { value: 'alpha_lower', label: '英小文字（a、b、c）' },
  { value: 'roman_upper', label: 'ローマ数字（I、II、III）' },
];



function buildPlainTextDocument(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>
): string {
  const lines: string[] = [];
  if (doc.meta.lawNum) lines.push(doc.meta.lawNum);
  lines.push(doc.meta.title);
  lines.push('');
  if (doc.meta.enactingFormula) lines.push(doc.meta.enactingFormula, '');
  if (doc.preamble) lines.push(doc.preamble, '');

  const walkItems = (items: ItemNode[], depth: number) => {
    const branches = computeItemNumbers(items, doc.style.branchStartFrom);
    items.forEach((it, idx) => {
      const prefix = formatItemPrefix(it, idx, depth, doc.style, branches.get(it.id));
      const pad = '　'.repeat(Math.max(0, Math.round(doc.style.itemLevels[Math.min(depth, 3)].indentEm)));
      lines.push(`${pad}${prefix}　${it.isDeleted ? '削除' : it.content}`);
      if (it.children.length > 0) walkItems(it.children, depth + 1);
    });
  };

  const walkArticle = (art: ArticleNode) => {
    const info = numbers.get(art.id);
    const label = info?.displayLabel ?? '条';
    if (art.caption && doc.style.captionPosition === 'above') {
      lines.push(`${'　'.repeat(Math.max(0, Math.round(doc.style.captionIndentEm)))}（${art.caption}）`);
    }
    if (art.isDeleted) {
      lines.push(`${label}　削除`);
      lines.push('');
      return;
    }
    art.paragraphs.forEach((p, pIdx) => {
      const numStr =
        pIdx === 0 && doc.style.omitFirstParagraphNum
          ? ''
          : `${formatNumberByStyle(pIdx + 1, doc.style.paragraphFormat)}　`;
      if (pIdx === 0) {
        const inlineCap =
          art.caption && doc.style.captionPosition === 'inline' ? `（${art.caption}）` : '';
        lines.push(`${label}${inlineCap}　${numStr}${p.content}`);
      } else {
        lines.push(`${numStr}${p.content}`);
      }
      if (p.items.length > 0) walkItems(p.items, 0);
    });
    lines.push('');
  };

  const walkProvisions = (nodes: ProvisionNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'container') {
        const info = numbers.get(node.id);
        lines.push(`${info?.displayLabel ?? ''}　${node.title}`);
        lines.push('');
        walkProvisions(node.children);
      } else {
        walkArticle(node);
      }
    }
  };

  walkProvisions(doc.provisions);

  for (const suppl of doc.supplProvisions) {
    lines.push(suppl.title);
    suppl.articles.forEach(walkArticle);
    suppl.paragraphs.forEach((p, idx) => {
      const n = idx === 0 && doc.style.omitFirstParagraphNum ? '' : `${idx + 1}　`;
      lines.push(`${n}${p.content}`);
    });
    lines.push('');
  }

  return lines.join('\n');
}

function renderPreviewItems(items: ItemNode[], depth: number, style: StyleConfig): ReactNode {
    const branches = computeItemNumbers(items, style.branchStartFrom);
    const levelCfg = style.itemLevels[Math.min(depth, 3)];
    return (
      <div className="space-y-1 mt-1">
        {items.map((item, idx) => {
          const prefix = formatItemPrefix(item, idx, depth, style, branches.get(item.id));
          return (
            <div key={item.id}>
              <div
                className="flex items-baseline gap-2 leading-relaxed"
                style={{
                  marginLeft: `${levelCfg.indentEm}em`,
                }}
              >
                <span className="font-medium shrink-0" style={{ minWidth: `${levelCfg.hangingEm}em` }}>{prefix}</span>
                <span className={`min-w-0 [overflow-wrap:anywhere] ${item.isDeleted ? 'text-muted' : ''}`}>
                  {item.isDeleted ? '削除' : item.content}
                </span>
              </div>
              {item.children.length > 0 && renderPreviewItems(item.children, depth + 1, style)}
            </div>
          );
        })}
      </div>
    );
}

// 公布プレビューの1条分。条と書式が変わらなければ描き直さない(300条規模での入力の重さ対策)
const PreviewArticle = memo(function PreviewArticle({ art, label, style }: { art: ArticleNode; label: string; style: StyleConfig }) {

    return (
      <div key={art.id} className="space-y-1">
        {art.caption && style.captionPosition === 'above' && (
          <div
            className="text-sm font-medium text-muted"
            style={{ marginLeft: `${style.captionIndentEm}em` }}
          >
            （{art.caption}）
          </div>
        )}
        {art.isDeleted ? (
          <div style={{ marginLeft: `${style.articleIndentEm}em` }}>
            <span className="font-semibold">{label}</span>　<span className="text-muted">削除</span>
          </div>
        ) : (
          art.paragraphs.map((para, pIdx) => {
            const pNum = pIdx + 1;
            const showPNum = !(pNum === 1 && style.omitFirstParagraphNum);
            const pNumLabel = showPNum
              ? formatNumberByStyle(pNum, style.paragraphFormat)
              : '';

            return (
              <div
                key={para.id}
                style={{
                  marginLeft: `${pIdx === 0 ? style.articleIndentEm : style.paragraphIndentEm}em`,
                }}
                className="leading-relaxed"
              >
                <p>
                  {pIdx === 0 && (
                    <>
                      <span className="font-semibold">{label}</span>
                      {art.caption && style.captionPosition === 'inline' && (
                        <span className="font-medium">（{art.caption}）</span>
                      )}
                      <span>　</span>
                    </>
                  )}
                  {pNumLabel && <span className="font-semibold mr-2 tabular-nums">{pNumLabel}</span>}
                  <span>{para.content}</span>
                </p>
                {para.items.length > 0 && renderPreviewItems(para.items, 0, style)}
              </div>
            );
          })
        )}
      </div>
    );
});

export function RightInspector({
  doc,
  allDocs = [],
  numbers,
  audits,
  onSelectNode,
  onChangeDoc,
  onStatus,
  selectedNodeId,
  styleDialogOpen,
  onCloseStyleDialog,
}: RightInspectorProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('article');
  const handleApplyPreventionFix = (issue: PreventionIssue) => {
    onChangeDoc((prev) => applyPreventionFixToDocument(prev, issue));
    onStatus(`ミス防止修正を適用しました: ${issue.title}`);
  };
  const handleBatchApplyPrevention = (fixable: PreventionIssue[]) => {
    onChangeDoc((prev) => batchApplyPreventionFixes(prev, fixable));
    onStatus(`${fixable.length}件のミス防止候補を一括修正しました。`);
  };
  const [entityFilter, setEntityFilter] = useState<'all' | EntityKind>('all');
  const [isAddingEntity, setIsAddingEntity] = useState(false);
  const [editingEntityId, setEditingEntityId] = useState<string | null>(null);

  const [entityForm, setEntityForm] = useState<{
    id: string;
    name: string;
    kind: EntityKind;
    definedArticleId: string;
    definitionText: string;
    aliases: string;
  }>({
    id: '',
    name: '',
    kind: 'role',
    definedArticleId: '',
    definitionText: '',
    aliases: '',
  });

  // 全条文のマップ（テキスト走査・ジャンプ用）
  const allArticles = useMemo(() => {
    const list: { id: string; label: string; text: string }[] = [];
    const walk = (nodes: ProvisionNode[]) => {
      for (const n of nodes) {
        if (n.kind === 'article') {
          const info = numbers.get(n.id);
          const fullText = n.paragraphs
            .map((p) => p.content + ' ' + p.items.map((it) => it.content).join(' '))
            .join(' ');
          list.push({ id: n.id, label: info?.displayLabel || '条', text: fullText });
        } else {
          walk(n.children);
        }
      }
    };
    walk(doc.provisions);
    for (const suppl of doc.supplProvisions) {
      suppl.articles.forEach((a) => {
        const info = numbers.get(a.id);
        const fullText = a.paragraphs.map((p) => p.content).join(' ');
        list.push({ id: a.id, label: info?.displayLabel || '条', text: fullText });
      });
    }
    return list;
  }, [doc, numbers]);

  // 各エンティティの規程内出現・権限条文マッピング
  const entityOccurrences = useMemo(() => {
    const map = new Map<string, { articleId: string; articleLabel: string }[]>();
    const entities = doc.entities || [];
    for (const ent of entities) {
      const names = [ent.name, ...(ent.aliases || [])].filter(Boolean);
      const matches: { articleId: string; articleLabel: string }[] = [];
      for (const art of allArticles) {
        if (names.some((nm) => art.text.includes(nm))) {
          matches.push({ articleId: art.id, articleLabel: art.label });
        }
      }
      map.set(ent.id, matches);
    }
    return map;
  }, [doc.entities, allArticles]);

  // 他の社内規程での参照走査（クロスリファレンス）
  const crossRegulationOccurrences = useMemo(() => {
    const map = new Map<string, { docTitle: string; docId: string }[]>();
    const entities = doc.entities || [];
    for (const ent of entities) {
      const names = [ent.name, ...(ent.aliases || [])].filter(Boolean);
      const crossMatches: { docTitle: string; docId: string }[] = [];
      for (const otherDoc of allDocs) {
        if (otherDoc.id === doc.id) continue;
        const walkOther = (nodes: ProvisionNode[]): boolean => {
          for (const n of nodes) {
            if (n.kind === 'article') {
              const text = n.paragraphs
                .map((p) => p.content + ' ' + p.items.map((it) => it.content).join(' '))
                .join(' ');
              if (names.some((nm) => text.includes(nm))) return true;
            } else if (walkOther(n.children)) {
              return true;
            }
          }
          return false;
        };
        if (walkOther(otherDoc.provisions)) {
          crossMatches.push({ docTitle: otherDoc.meta.title, docId: otherDoc.id });
        }
      }
      map.set(ent.id, crossMatches);
    }
    return map;
  }, [doc, allDocs]);

  const { auditItems, clbItems, preventionAudit } = audits;

  const totalAlertCount = useMemo(() => {
    const prevErrWarn = preventionAudit.issues.filter(
      (i) => i.severity === 'error' || i.severity === 'warning'
    ).length;
    const clbWarn = clbItems.filter((i) => i.severity === 'warning').length;
    const auditErrWarn = auditItems.filter(
      (i) => i.severity === 'error' || i.severity === 'warning'
    ).length;
    return prevErrWarn + clbWarn + auditErrWarn;
  }, [preventionAudit.issues, clbItems, auditItems]);

  const updateStyle = (patch: Partial<StyleConfig>) => {
    onChangeDoc((prev) => ({
      ...prev,
      style: { ...prev.style, ...patch, presetId: patch.presetId ?? 'custom' },
      updatedAt: new Date().toISOString(),
    }));
  };

  const renderPreviewProvisions = (nodes: ProvisionNode[]) =>
    nodes.map((node) => {
      if (node.kind === 'article') return <PreviewArticle key={node.id} art={node} label={numbers.get(node.id)?.displayLabel ?? '第1条'} style={doc.style} />;
      const info = numbers.get(node.id);
      return (
        <div key={node.id} className="space-y-3">
          <div className="pt-2 font-semibold text-base text-foreground border-b border-border/40 pb-1">
            <span className="mr-3">{info?.displayLabel ?? ''}</span>
            <span>{node.title}</span>
          </div>
          <div className="space-y-3">{renderPreviewProvisions(node.children)}</div>
        </div>
      );
    });

  const tabs: { id: InspectorTab; label: string; badge?: number }[] = [
    { id: 'article', label: 'この条' },
    { id: 'preview', label: 'プレビュー' },
    {
      id: 'validation',
      label: '検証',
      badge: preventionAudit.issues.length > 0 ? preventionAudit.issues.length : undefined,
    },
    {
      id: 'review',
      label: 'レビュー',
      badge: countOpenAnnotations(doc) > 0 ? countOpenAnnotations(doc) : undefined,
    },
    {
      id: 'entities',
      label: '用語',
      badge: doc.entities && doc.entities.length > 0 ? doc.entities.length : undefined,
    },
  ];

  return (
    <section
      aria-label="執筆補助・プレビューパネル"
      className="flex flex-col h-full bg-surface border-l border-border min-w-0"
    >
      <div role="tablist" aria-label="右パネル" className="px-1.5 pt-1.5 border-b border-border flex gap-0.5 bg-background">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`px-2.5 py-1.5 text-sm whitespace-nowrap cursor-pointer flex items-center gap-1 border border-b-0 focus-visible:outline-2 focus-visible:outline-primary ${
                isActive
                  ? 'bg-surface text-foreground border-border -mb-px font-medium'
                  : 'text-muted border-transparent hover:text-foreground hover:bg-surface/60'
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className="text-xs tabular-nums text-muted">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* この条: 本文エディタが、カーソルのある条の設定・記入ガイド・確認事項・用語・引用をここへ描く */}
      {activeTab === 'article' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3">
          <div ref={setPanelHost} />
        </div>
      )}

      {/* Validation Tab: 編集しながら機械検証を確認・ワンクリック修正 */}
      {activeTab === 'validation' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3">
          <MistakePreventionPanel
            doc={doc}
            issues={preventionAudit.issues}
            relativeRefs={preventionAudit.relativeRefs}
            xmlProtections={preventionAudit.xmlProtections}
            onSelectNode={onSelectNode}
            onApplyFix={handleApplyPreventionFix}
            onBatchApply={handleBatchApplyPrevention}
            hideChecklist
            defaultExpandProtections={false}
            defaultExpandRelativeMap={false}
          />
        </div>
      )}

      {activeTab === 'review' && (
        <ReviewPanel
          doc={doc}
          numbers={numbers}
          selectedNodeId={selectedNodeId ?? null}
          onChangeDoc={onChangeDoc}
          onSelectNode={onSelectNode}
          onStatus={onStatus}
        />
      )}

      {/* Preview Tab */}
      {activeTab === 'preview' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="px-3 py-2 border-b border-border/60 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted">
              {STYLE_PRESETS[doc.style.presetId]?.label ?? 'カスタム設定'}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                tone="quiet"
                onClick={() =>
                  downloadBlob(
                    `${doc.meta.title || 'regulation'}.txt`,
                    buildPlainTextDocument(doc, numbers),
                    'text/plain;charset=utf-8'
                  )
                }
              >
                <Download className="w-3.5 h-3.5" />
                TXT保存
              </Button>
              <Button size="sm" tone="quiet" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" />
                印刷
              </Button>
            </div>
          </div>

          <div
            className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden [overflow-wrap:anywhere] p-5 sm:p-6 bg-surface text-sm text-foreground space-y-5 ${
              doc.style.fontFamily === 'serif' ? 'font-serif' : 'font-sans'
            }`}
          >
            <header className="space-y-1 pb-3 border-b border-border">
              {doc.meta.lawNum && (
                <p className="text-xs text-muted">{doc.meta.lawNum}</p>
              )}
              <h2 className="text-xl font-semibold tracking-tight">{doc.meta.title}</h2>
              <p className="text-xs text-muted">
                {doc.meta.department} · 施行 {doc.meta.effectiveDate}
              </p>
            </header>

            {doc.meta.enactingFormula && (
              <p className="leading-relaxed indent-4">{doc.meta.enactingFormula}</p>
            )}
            {doc.preamble && (
              <p className="leading-relaxed indent-4 whitespace-pre-wrap">{doc.preamble}</p>
            )}

            <div className="space-y-4">{renderPreviewProvisions(doc.provisions)}</div>

            {doc.supplProvisions.map((suppl) => (
              <div key={suppl.id} className="pt-4 border-t border-border space-y-3">
                <h3 className="font-semibold text-base">{suppl.title}</h3>
                {suppl.articles.map((a) => (
                  <PreviewArticle key={a.id} art={a} label={numbers.get(a.id)?.displayLabel ?? '第1条'} style={doc.style} />
                ))}
                {suppl.paragraphs.map((p, idx) => (
                  <p key={p.id} className="leading-relaxed">
                    {!(idx === 0 && doc.style.omitFirstParagraphNum) && (
                      <span className="font-semibold mr-2">{idx + 1}</span>
                    )}
                    {p.content}
                  </p>
                ))}
              </div>
            ))}

            {doc.appendices.map((appdx) => (
              <div key={appdx.id} className="pt-4 border-t border-border space-y-2">
                <h3 className="font-semibold text-sm">{appdx.title}</h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr>
                        {appdx.headers.map((h, i) => (
                          <th key={i} className="border border-border bg-background px-2 py-1.5 text-left font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {appdx.rows.map((r, ri) => (
                        <tr key={ri}>
                          {r.map((c, ci) => (
                            <td key={ci} className="border border-border px-2 py-1.5">
                              {c}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}



      {/* 役職・用語定義オントロジー タブ (AKN 3.1 TLCRole / TLCOrganization / TLCTerm) */}
      {activeTab === 'entities' && (
        <div className="flex-1 min-h-0 flex flex-col p-3 gap-3 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-border/60">
            <div>
              <div className="flex items-center gap-1.5">
                <Users className="w-4 h-4 text-primary" />
                <h3 className="text-xs font-semibold text-foreground">
                  役職・社内機関・用語の定義台帳
                </h3>
              </div>
              <p className="text-xs text-muted mt-0.5">
                「情報セキュリティ責任者」等の主体を条文と紐づけ、AKN 3.1の&lt;references&gt;及び権限条項と連動させます。
              </p>
            </div>
            <Button
              size="sm"
              tone="primary"
              onClick={() => {
                setEntityForm({
                  id: `ent_${Date.now()}`,
                  name: '',
                  kind: 'role',
                  definedArticleId: allArticles[0]?.id || '',
                  definitionText: '',
                  aliases: '',
                });
                setEditingEntityId(null);
                setIsAddingEntity(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              役職・用語を追加
            </Button>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap gap-1 text-xs">
            {(
              [
                { id: 'all', label: 'すべて', count: doc.entities?.length || 0 },
                {
                  id: 'role',
                  label: '役職 (TLCRole)',
                  count: (doc.entities || []).filter((e) => e.kind === 'role').length,
                },
                {
                  id: 'organization',
                  label: '組織・委員会 (TLCOrganization)',
                  count: (doc.entities || []).filter((e) => e.kind === 'organization').length,
                },
                {
                  id: 'term',
                  label: '定義語 (TLCTerm)',
                  count: (doc.entities || []).filter((e) => e.kind === 'term').length,
                },
              ] as const
            ).map((filter) => {
              const isActive = entityFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setEntityFilter(filter.id)}
                  className={`px-2 py-0.5 rounded-control cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-selected text-foreground border-primary font-medium'
                      : 'bg-background text-muted hover:text-foreground border border-border'
                  }`}
                >
                  {filter.label} ({filter.count})
                </button>
              );
            })}
          </div>

          {/* Add / Edit Form Modal or Inline Card */}
          {isAddingEntity && (
            <Surface className="p-3 border-primary/40 bg-primary/5 space-y-3">
              <div className="flex items-center justify-between pb-1 border-b border-primary/20">
                <span className="text-xs font-semibold text-primary">
                  {editingEntityId ? '定義情報の編集' : '新しい役職・用語の登録'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsAddingEntity(false)}
                  className="text-muted hover:text-foreground cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <Field label="名称（例: 情報セキュリティ責任者）">
                  <input
                    type="text"
                    value={entityForm.name}
                    onChange={(e) => setEntityForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="例: 情報セキュリティ責任者"
                    className={inputClassName}
                  />
                </Field>

                <Field label="分類種別（AKN 3.1）">
                  <select
                    value={entityForm.kind}
                    onChange={(e) =>
                      setEntityForm((prev) => ({ ...prev, kind: e.target.value as EntityKind }))
                    }
                    className={selectClassName}
                  >
                    <option value="role">役職・機関長 (TLCRole)</option>
                    <option value="organization">組織・委員会 (TLCOrganization)</option>
                    <option value="term">専門用語 (TLCTerm)</option>
                    <option value="concept">法概念・原則 (TLCConcept)</option>
                  </select>
                </Field>

                <Field label="定義条項（定義されている条）">
                  <select
                    value={entityForm.definedArticleId}
                    onChange={(e) =>
                      setEntityForm((prev) => ({ ...prev, definedArticleId: e.target.value }))
                    }
                    className={selectClassName}
                  >
                    <option value="">（未指定・外部規程で定義）</option>
                    {allArticles.map((art) => (
                      <option key={art.id} value={art.id}>
                        {art.label}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="別名・略称（カンマ区切り）">
                  <input
                    type="text"
                    value={entityForm.aliases}
                    onChange={(e) => setEntityForm((prev) => ({ ...prev, aliases: e.target.value }))}
                    placeholder="例: CISO, 情報統括責任者"
                    className={inputClassName}
                  />
                </Field>

                <Field label="定義内容（意義・役割）" className="sm:col-span-2">
                  <textarea
                    rows={2}
                    value={entityForm.definitionText}
                    onChange={(e) =>
                      setEntityForm((prev) => ({ ...prev, definitionText: e.target.value }))
                    }
                    placeholder="この役職又は用語の法制上の定義を入力..."
                    className={`${inputClassName} resize-y`}
                  />
                </Field>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button size="sm" tone="ghost" onClick={() => setIsAddingEntity(false)}>
                  キャンセル
                </Button>
                <Button
                  size="sm"
                  tone="primary"
                  onClick={() => {
                    if (!entityForm.name.trim()) {
                      onStatus('名称を入力してください。');
                      return;
                    }
                    const cleanId = entityForm.id.trim() || `ent_${Date.now()}`;
                    const targetArt = allArticles.find((a) => a.id === entityForm.definedArticleId);
                    const entityObj: DefinedEntity = {
                      id: cleanId,
                      name: entityForm.name.trim(),
                      kind: entityForm.kind,
                      definedArticleId: entityForm.definedArticleId || undefined,
                      definedArticleLabel: targetArt?.label,
                      definitionText: entityForm.definitionText.trim(),
                      aliases: entityForm.aliases
                        .split(/[,、]/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    };

                    onChangeDoc((prev) => {
                      const current = prev.entities || [];
                      const idx = current.findIndex((e) => e.id === cleanId);
                      const next =
                        idx >= 0
                          ? current.map((e, i) => (i === idx ? entityObj : e))
                          : [...current, entityObj];
                      return {
                        ...prev,
                        entities: next,
                        updatedAt: new Date().toISOString(),
                      };
                    });

                    setIsAddingEntity(false);
                    setEditingEntityId(null);
                    onStatus(`定義「${entityObj.name}」を登録しました。`);
                  }}
                >
                  保存する
                </Button>
              </div>
            </Surface>
          )}

          {/* Entities List */}
          <div className="space-y-2.5">
            {(!doc.entities || doc.entities.length === 0) ? (
              <div className="p-4 rounded-control border border-border bg-surface text-center space-y-2">
                <Users className="w-6 h-6 text-muted mx-auto" />
                <p className="text-xs text-muted">
                  役職や定義用語がまだ登録されていません。「役職・用語を追加」から登録するか、第3条等の定義文から自動抽出されます。
                </p>
              </div>
            ) : (
              doc.entities
                .filter((ent) => entityFilter === 'all' || ent.kind === entityFilter)
                .map((ent) => {
                  const meta = ENTITY_KIND_LABELS[ent.kind];
                  const Icon = meta.icon;
                  const occurrences = entityOccurrences.get(ent.id) || [];
                  const crossDocs = crossRegulationOccurrences.get(ent.id) || [];

                  return (
                    <div
                      key={ent.id}
                      className="p-3 rounded-control border border-border bg-background space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-control bg-primary/10 text-primary font-medium text-xs">
                              <Icon className="w-3 h-3" />
                              {meta.label}
                            </span>
                            <span className="font-semibold text-foreground text-sm">
                              {ent.name}
                            </span>
                            {ent.aliases && ent.aliases.length > 0 && (
                              <span className="text-xs text-muted">
                                ({ent.aliases.join(', ')})
                              </span>
                            )}
                          </div>
                          {ent.definedArticleLabel && (
                            <div className="text-xs text-muted flex items-center gap-1">
                              <span>定義元:</span>
                              <button
                                type="button"
                                onClick={() => ent.definedArticleId && onSelectNode(ent.definedArticleId)}
                                className="text-primary hover:underline font-medium cursor-pointer"
                              >
                                {ent.definedArticleLabel}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            title="編集"
                            onClick={() => {
                              setEntityForm({
                                id: ent.id,
                                name: ent.name,
                                kind: ent.kind,
                                definedArticleId: ent.definedArticleId || '',
                                definitionText: ent.definitionText,
                                aliases: (ent.aliases || []).join(', '),
                              });
                              setEditingEntityId(ent.id);
                              setIsAddingEntity(true);
                            }}
                            className="p-1 rounded-control text-muted hover:text-foreground cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="削除"
                            onClick={() => {
                              onChangeDoc((prev) => ({
                                ...prev,
                                entities: (prev.entities || []).filter((e) => e.id !== ent.id),
                                updatedAt: new Date().toISOString(),
                              }));
                              onStatus(`「${ent.name}」を削除しました。`);
                            }}
                            className="p-1 rounded-control text-muted hover:text-accent cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {ent.definitionText && (
                        <p className="text-muted leading-relaxed pl-2 border-l border-border/80">
                          {ent.definitionText}
                        </p>
                      )}

                      {/* Occurrences within current document */}
                      <div className="pt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-muted">本規程内の権限・出現 ({occurrences.length}箇所):</span>
                        {occurrences.length === 0 ? (
                          <span className="text-muted italic">（本文中での直接言及なし）</span>
                        ) : (
                          occurrences.map((occ, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => onSelectNode(occ.articleId)}
                              className="px-1.5 py-0.5 rounded-control bg-surface border border-border hover:border-primary text-primary cursor-pointer font-medium"
                            >
                              {occ.articleLabel}
                            </button>
                          ))
                        )}
                      </div>

                      {/* Cross-regulation occurrences */}
                      {crossDocs.length > 0 && (
                        <div className="pt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="text-muted">他規程での参照:</span>
                          {crossDocs.map((cd, idx) => (
                            <span
                              key={idx}
                              className="px-1.5 py-0.2 rounded-control bg-background border border-border text-foreground"
                            >
                              {cd.docTitle}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
            )}
          </div>
        </div>
      )}



      {/* Custom Indent & Numbering Settings Tab */}
      {styleDialogOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-foreground/30 p-4" onClick={onCloseStyleDialog}>
          <div role="dialog" aria-modal="true" aria-label="番号と字下げ" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onCloseStyleDialog?.(); }} className="flex flex-col w-full max-w-2xl max-h-[85vh] bg-surface border border-border shadow-xl">
            <div className="shrink-0 flex items-center justify-between px-4 py-2 border-b border-border bg-background">
              <h2 className="text-sm font-semibold">番号と字下げ(体裁)</h2>
              <Button size="sm" tone="quiet" onClick={onCloseStyleDialog}>閉じる</Button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-5">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-sm font-semibold">
              <SlidersHorizontal className="w-4 h-4 text-primary" />
              <span>体裁プリセット</span>
            </div>
            <div className="space-y-1.5">
              {(['corporate_workrules', 'corporate_standard', 'guideline_circular', 'corporate_hierarchical', 'egov_standard'] as const).map((pid) => {
                const preset = STYLE_PRESETS[pid];
                const isSelected = doc.style.presetId === pid;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() =>
                      onChangeDoc((prev) => ({
                        ...prev,
                        style: structuredClone(preset.config),
                        updatedAt: new Date().toISOString(),
                      }))
                    }
                    className={`w-full text-left p-2.5 rounded-control border cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-primary bg-primary/5'
                        : 'border-border bg-surface hover:bg-background'
                    }`}
                  >
                    <div className="text-xs font-semibold text-foreground">{preset.label}</div>
                    <div className="text-xs text-muted mt-0.5">{preset.description}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-border space-y-3">
            <h3 className="text-xs font-semibold text-foreground">条・項・枝番の体裁</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="プレビュー書体">
                <select
                  value={doc.style.fontFamily}
                  onChange={(e) =>
                    updateStyle({ fontFamily: e.target.value as 'serif' | 'sans' })
                  }
                  className={selectClassName}
                >
                  <option value="sans">ゴシック体（社内規程・ガイドライン向け）</option>
                  <option value="serif">明朝体（法令・条例標準）</option>
                </select>
              </Field>
              <Field label="条番号表記">
                <select
                  value={doc.style.articleFormat}
                  onChange={(e) =>
                    updateStyle({ articleFormat: e.target.value as ArticleDisplayFormat })
                  }
                  className={selectClassName}
                >
                  <option value="arabic_prefix">第1条・第5条の2（社内規程標準）</option>
                  <option value="kanji_prefix">第一条・第五条の二（法令・条例標準）</option>
                  <option value="dotted_arabic">1.・5-2.（ガイドライン・要綱型）</option>
                </select>
              </Field>
              <Field label="改正枝番の開始">
                <select
                  value={doc.style.branchStartFrom}
                  onChange={(e) =>
                    updateStyle({ branchStartFrom: Number(e.target.value) as 1 | 2 })
                  }
                  className={selectClassName}
                >
                  <option value={2}>「の2」から開始（法制執務標準・第N条の2）</option>
                  <option value={1}>「の1」から開始（社内規程慣行・第N条の1）</option>
                </select>
              </Field>
              <Field label="枝番の結合形式">
                <select
                  value={doc.style.branchJoiner}
                  onChange={(e) =>
                    updateStyle({ branchJoiner: e.target.value as BranchJoinerStyle })
                  }
                  className={selectClassName}
                >
                  <option value="no">第N条のM</option>
                  <option value="hyphen">第N-M条</option>
                  <option value="dot">N.M</option>
                </select>
              </Field>
              <Field label="見出し配置">
                <select
                  value={doc.style.captionPosition}
                  onChange={(e) =>
                    updateStyle({ captionPosition: e.target.value as 'above' | 'inline' })
                  }
                  className={selectClassName}
                >
                  <option value="above">条の前行（就業規則・公用文標準）</option>
                  <option value="inline">条番号の直後（第1条（目的））</option>
                </select>
              </Field>
              <Field label="第2項以降の項番号形式">
                <select
                  value={doc.style.paragraphFormat}
                  onChange={(e) =>
                    updateStyle({ paragraphFormat: e.target.value as NumberFormatStyle })
                  }
                  className={selectClassName}
                >
                  {NUMBER_FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={doc.style.omitFirstParagraphNum}
                  onChange={(e) =>
                    updateStyle({ omitFirstParagraphNum: e.target.checked })
                  }
                />
                <span>第1項の項番号を省略する（日本の法制執務・規程標準）</span>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <Field label="見出し字下げ (em)">
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  max={6}
                  value={doc.style.captionIndentEm}
                  onChange={(e) =>
                    updateStyle({ captionIndentEm: Number(e.target.value) || 0 })
                  }
                  className={inputClassName}
                />
              </Field>
              <Field label="条番号字下げ (em)">
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  max={6}
                  value={doc.style.articleIndentEm}
                  onChange={(e) =>
                    updateStyle({ articleIndentEm: Number(e.target.value) || 0 })
                  }
                  className={inputClassName}
                />
              </Field>
              <Field label="第2項以降字下げ">
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  max={6}
                  value={doc.style.paragraphIndentEm}
                  onChange={(e) =>
                    updateStyle({ paragraphIndentEm: Number(e.target.value) || 0 })
                  }
                  className={inputClassName}
                />
              </Field>
            </div>
          </div>

          <div className="pt-3 border-t border-border space-y-3">
            <h3 className="text-xs font-semibold text-foreground">
              号・細分の独自インデント設計（階層1〜4）
            </h3>
            <div className="space-y-3 divide-y divide-border/50">
              {doc.style.itemLevels.map((lvl, idx) => {
                const levelNames = ['第1階層（号）', '第2階層（細分1）', '第3階層（細分2）', '第4階層（細分3）'];
                const updateLevel = (patch: Partial<typeof lvl>) => {
                  const next = [...doc.style.itemLevels] as StyleConfig['itemLevels'];
                  next[idx] = { ...next[idx], ...patch };
                  updateStyle({ itemLevels: next });
                };

                return (
                  <div key={idx} className={idx > 0 ? 'pt-3 space-y-2' : 'space-y-2'}>
                    <div className="text-xs font-medium text-primary">{levelNames[idx]}</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <Field label="採番形式" className="col-span-2">
                        <select
                          value={lvl.format}
                          onChange={(e) =>
                            updateLevel({ format: e.target.value as NumberFormatStyle })
                          }
                          className={selectClassName}
                        >
                          {NUMBER_FORMAT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="左字下げ (em)">
                        <input
                          type="number"
                          step={0.5}
                          min={0}
                          max={12}
                          value={lvl.indentEm}
                          onChange={(e) =>
                            updateLevel({ indentEm: Number(e.target.value) || 0 })
                          }
                          className={inputClassName}
                        />
                      </Field>
                      <Field label="ぶら下げ (em)">
                        <input
                          type="number"
                          step={0.5}
                          min={0}
                          max={6}
                          value={lvl.hangingEm}
                          onChange={(e) =>
                            updateLevel({ hangingEm: Number(e.target.value) || 0 })
                          }
                          className={inputClassName}
                        />
                      </Field>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
            </div>
          </div>
        </div>
      )}

    </section>
  );
}
