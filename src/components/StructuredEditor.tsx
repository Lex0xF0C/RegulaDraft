import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  MapPin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';

const ProseDocumentEditor = lazy(() => import('../editor/ProseDocumentEditor'));
import type {
  AppendixTable,
  ArticleNode,
  ComputedNumberInfo,
  ContainerLevel,
  ContainerNode,
  DefinedEntity,
  EntityKind,
  LegalDocument,
  ProvisionNode,
  SupplProvisionBlock,
} from '../types/legal';
import {
  CONTAINER_LEVEL_LABELS,
} from '../utils/numbering';
import { useSettledValue } from '../utils/useSettledValue';
import type { DocumentAudits } from '../utils/articleIssues';
import {
  extractResolvedTermDefinitions,
  type ResolvedTermDefinition,
} from '../utils/termDefinitions';
import {
  appendInsideContainerInDoc,
  deleteProvisionInDoc,
  insertArticleAfterInDoc,
  makeId,
  moveProvisionInDoc,
  updateArticleInDoc,
  updateContainerInDoc,
} from '../utils/provisionOps';
import { ArticleCard, type ArticleCardContext } from './ArticleCard';
import { DocumentMetaPanel } from './DocumentMetaPanel';
import { TermHighlightedInput } from './TermHighlightedInput';
import { Button, Surface, } from './ui';

interface StructuredEditorProps {
  doc: LegalDocument;
  allDocs?: LegalDocument[];
  numbers: Map<string, ComputedNumberInfo>;
  /** 検査結果(App で1回だけ計算して共有する) */
  audits: DocumentAudits;
  selectedId: string | null;
  onChangeDoc: (updater: (prev: LegalDocument) => LegalDocument) => void;
  onOpenCitationLink?: (articleId: string) => void;
  onSelectDocument?: (docId: string, articleId?: string) => void;
  onStartRevision?: () => void;
  onFinalizeRevision?: () => void;
  onOpenRevisionDiff?: () => void;
}


export function StructuredEditor({
  doc,
  allDocs = [],
  numbers,
  audits,
  selectedId,
  onChangeDoc,
  onOpenCitationLink,
  onSelectDocument,
  onStartRevision,
  onFinalizeRevision,
  onOpenRevisionDiff,
}: StructuredEditorProps) {
  const [activePopupTermId, setActivePopupTermId] = useState<string | null>(null);
  const [highlightedArticleId, setHighlightedArticleId] = useState<string | null>(null);
  const [quickDefineArticleId, setQuickDefineArticleId] = useState<string | null>(null);
  const [quickName, setQuickName] = useState('');
  const [quickKind, setQuickKind] = useState<EntityKind>('role');
  const [quickDesc, setQuickDesc] = useState('');
  const [rolePanelArticleId, setRolePanelArticleId] = useState<string | null>(null);
  /** 編集フォームを開いている条(それ以外は整形表示)。 */
  const [editingArticleId, setEditingArticleId] = useState<string | null>(null);

  const [wholeEditor, setWholeEditor] = useState(() => {
    try {
      // 既定は全文エディタ。従来のカードを自分で選んだ端末('0')だけカード表示
      return localStorage.getItem('reguladraft.wholeEditor') !== '0';
    } catch {
      return true;
    }
  });
  const chooseWhole = (v: boolean) => {
    setWholeEditor(v);
    try {
      localStorage.setItem('reguladraft.wholeEditor', v ? '1' : '0');
    } catch {
      /* 記憶できなくても動作には影響しない */
    }
  };

  const nodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const { clbItems, preventionAudit } = audits;

  // 用語定義の解決は重いので、入力が止まってから更新する(ポップアップ表示用)
  const liveDefs = useMemo(() => ({ doc, numbers }), [doc, numbers]);
  const settledDefsRaw = useSettledValue(liveDefs, 350);
  const settledDefs = settledDefsRaw.doc.id === doc.id ? settledDefsRaw : liveDefs;
  const resolvedDefinitions = useMemo(
    () => extractResolvedTermDefinitions(settledDefs.doc, settledDefs.numbers),
    [settledDefs]
  );
  // 本文内の検証マーク用: 条ごとの確認事項(重大・要注意のみ。ヘッダの件数・条のバッジと同じ基準)
  const issueTargets = useMemo(() => {
    const m = new Map<string, { title: string; text?: string }[]>();
    const add = (type: string | undefined, id: string | undefined, title: string, text?: string) => {
      if (id && (type === 'paragraph' || type === 'item')) m.set(id, [...(m.get(id) ?? []), { title, text }]);
    };
    for (const i of clbItems) if (i.severity === 'warning') add(i.targetType, i.targetId, i.title, i.originalText);
    for (const i of preventionAudit.issues) {
      if (i.severity === 'error' || i.severity === 'warning') add(i.targetType, i.targetId, `[${i.categoryLabel}] ${i.title}`, i.originalText);
    }
    return m;
  }, [clbItems, preventionAudit]);
  const issuesByArticle = useMemo(() => {
    const m = new Map<string, string[]>();
    const add = (id: string | undefined, title: string) => {
      if (id) m.set(id, [...(m.get(id) ?? []), title]);
    };
    for (const i of clbItems) if (i.severity === 'warning') add(i.articleId, i.title);
    for (const i of preventionAudit.issues) {
      if (i.severity === 'error' || i.severity === 'warning') add(i.articleId, `[${i.categoryLabel}] ${i.title}`);
    }
    return m;
  }, [clbItems, preventionAudit]);
  const activePopupTerm = useMemo<ResolvedTermDefinition | null>(
    () => resolvedDefinitions.find((d) => d.id === activePopupTermId) ?? null,
    [resolvedDefinitions, activePopupTermId]
  );

  const jumpToArticle = (targetId: string | undefined) => {
    if (!targetId) return;
    setActivePopupTermId(null);
    const el = nodeRefs.current[targetId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setHighlightedArticleId(targetId);
    window.setTimeout(() => {
      setHighlightedArticleId((prev) => (prev === targetId ? null : prev));
    }, 2200);
  };

  // アウトライン等から条が選ばれたら、その条を編集状態にする
  useEffect(() => {
    if (selectedId) setEditingArticleId(selectedId);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const el = nodeRefs.current[selectedId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedId]);


  const updateArticleById = (articleId: string, updater: (a: ArticleNode) => ArticleNode) =>
    onChangeDoc((prev) => updateArticleInDoc(prev, articleId, updater));
  const updateContainerById = (
    containerId: string,
    updater: (c: ContainerNode) => ContainerNode
  ) => onChangeDoc((prev) => updateContainerInDoc(prev, containerId, updater));
  const insertArticleAfter = (targetId: string, asBranch: boolean) =>
    onChangeDoc((prev) => insertArticleAfterInDoc(prev, targetId, asBranch));
  const moveProvisionNode = (nodeId: string, direction: -1 | 1) =>
    onChangeDoc((prev) => moveProvisionInDoc(prev, nodeId, direction));
  const deleteProvisionNode = (nodeId: string) =>
    onChangeDoc((prev) => deleteProvisionInDoc(prev, nodeId));
  const appendInsideContainer = (containerId: string, kind: 'article' | ContainerLevel) =>
    onChangeDoc((prev) => appendInsideContainerInDoc(prev, containerId, kind));

  const articleCardCtx: ArticleCardContext = {
    doc, allDocs, numbers, selectedId, highlightedArticleId, clbItems, preventionAudit,
    resolvedDefinitions, nodeRefs, onChangeDoc, onOpenCitationLink, onSelectDocument,
    updateArticleById, insertArticleAfter, moveProvisionNode, deleteProvisionNode,
    setActivePopupTermId, quickDefineArticleId, setQuickDefineArticleId, quickName, setQuickName,
    quickKind, setQuickKind, quickDesc, setQuickDesc, rolePanelArticleId, setRolePanelArticleId,
    editingArticleId, setEditingArticleId,
  };
  const renderArticleCard = (article: ArticleNode, allowSiblingOps = true) => (
    <ArticleCard key={article.id} article={article} allowSiblingOps={allowSiblingOps} ctx={articleCardCtx} />
  );


  const renderProvisionTree = (nodes: ProvisionNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.kind === 'article') {
        return renderArticleCard(node, true);
      }

      const info = numbers.get(node.id);
      const isSelected = selectedId === node.id;

      return (
        <div
          key={node.id}
          ref={(el) => {
            nodeRefs.current[node.id] = el;
          }}
          className="space-y-3"
        >
          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-card border ${
              isSelected
                ? 'border-primary bg-primary/5'
                : 'border-border bg-surface'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <select
                aria-label="見出し区分"
                value={node.level}
                onChange={(e) =>
                  updateContainerById(node.id, (c) => ({
                    ...c,
                    level: e.target.value as ContainerLevel,
                  }))
                }
                className="min-h-8 rounded-control border border-border bg-surface px-2 py-1 text-xs font-medium text-foreground"
              >
                {Object.entries(CONTAINER_LEVEL_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.ja}
                  </option>
                ))}
              </select>
              <span className="text-sm font-semibold text-primary tabular-nums">
                {info?.displayLabel ?? ''}
              </span>
              <input
                type="text"
                aria-label="区分タイトル"
                value={node.title}
                onChange={(e) =>
                  updateContainerById(node.id, (c) => ({ ...c, title: e.target.value }))
                }
                placeholder="章・節の名称（例: 総則）"
                className="min-h-8 w-48 sm:w-64 rounded-control border border-border bg-surface px-2.5 py-1 text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              />
              <label className="inline-flex items-center gap-1 text-xs text-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(node.isBranch)}
                  onChange={(e) =>
                    updateContainerById(node.id, (c) => ({
                      ...c,
                      isBranch: e.target.checked,
                    }))
                  }
                />
                <span>枝番</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                tone="quiet"
                onClick={() => appendInsideContainer(node.id, 'article')}
              >
                <Plus className="w-3.5 h-3.5" />
                この中に条を追加
              </Button>
              {node.level === 'chapter' && (
                <Button
                  size="sm"
                  tone="quiet"
                  onClick={() => appendInsideContainer(node.id, 'section')}
                >
                  + 節
                </Button>
              )}
              <Button
                size="sm"
                tone="ghost"
                aria-label="区分を上へ移動"
                onClick={() => moveProvisionNode(node.id, -1)}
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </Button>
              <Button
                size="sm"
                tone="ghost"
                aria-label="区分を下へ移動"
                onClick={() => moveProvisionNode(node.id, 1)}
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </Button>
              <Button
                size="sm"
                tone="ghost"
                aria-label="区分を削除"
                onClick={() => deleteProvisionNode(node.id)}
              >
                <Trash2 className="w-3.5 h-3.5 text-accent" />
              </Button>
            </div>
          </div>

          <div className="pl-3 sm:pl-5 border-l border-border space-y-3">
            {node.children.length === 0 ? (
              <p className="text-xs text-muted py-2">
                この区分には条文がありません。「この中に条を追加」から作成できます。
              </p>
            ) : (
              renderProvisionTree(node.children, depth + 1)
            )}
          </div>
        </div>
      );
    });

  return (
    <main className="flex-1 min-w-0 overflow-y-auto bg-background p-4 sm:p-5 space-y-5">
      <DocumentMetaPanel
        doc={doc}
        allDocs={allDocs}
        onChangeDoc={onChangeDoc}
        onStartRevision={onStartRevision}
        onFinalizeRevision={onFinalizeRevision}
        onOpenRevisionDiff={onOpenRevisionDiff}
        registerRef={(el) => {
          nodeRefs.current['doc-meta'] = el;
        }}
      />

      {/* Main Provisions */}
      <section aria-label="本則エディタ" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">本則</h2>
          <div role="group" aria-label="本則の表示方式" className="inline-flex rounded-control border border-border overflow-hidden text-xs">
            <button type="button" aria-pressed={!wholeEditor} onClick={() => chooseWhole(false)} className={`px-2 py-1 cursor-pointer ${!wholeEditor ? 'bg-primary text-white' : 'bg-surface text-foreground'}`}>
              条ごとのカード(従来)
            </button>
            <button type="button" aria-pressed={wholeEditor} onClick={() => chooseWhole(true)} className={`px-2 py-1 cursor-pointer ${wholeEditor ? 'bg-primary text-white' : 'bg-surface text-foreground'}`}>
              全文エディタ(試験)
            </button>
          </div>
        </div>
        {wholeEditor ? (
          <Suspense fallback={<p className="text-sm text-muted">エディタを読み込み中…</p>}>
            <ProseDocumentEditor doc={doc} numbers={numbers} onChangeDoc={onChangeDoc} selectedId={selectedId} issues={issuesByArticle} issueTargets={issueTargets} allDocs={allDocs} audits={audits} definitions={resolvedDefinitions} onSelectTerm={setActivePopupTermId} onOpenCitationLink={onOpenCitationLink} onSelectDocument={onSelectDocument} />
          </Suspense>
        ) : (
          renderProvisionTree(doc.provisions)
        )}
      </section>

      {/* Supplementary Provisions */}
      <section aria-label="附則エディタ" className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">附則</h2>
          <Button
            size="sm"
            tone="quiet"
            onClick={() =>
              onChangeDoc((prev) => ({
                ...prev,
                supplProvisions: [
                  ...prev.supplProvisions,
                  {
                    id: makeId('suppl'),
                    title: '附則',
                    articles: [],
                    paragraphs: [
                      {
                        id: makeId('sp_p'),
                        content: 'この規程は、令和8年4月1日から施行する。',
                        items: [],
                      },
                    ],
                  },
                ],
                updatedAt: new Date().toISOString(),
              }))
            }
          >
            <Plus className="w-3.5 h-3.5" />
            附則を追加
          </Button>
        </div>

        {doc.supplProvisions.map((suppl: SupplProvisionBlock) => (
          <Surface
            key={suppl.id}
            ref={(el) => {
              nodeRefs.current[suppl.id] = el;
            }}
            className="p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/60">
              <input
                type="text"
                aria-label="附則タイトル"
                value={suppl.title}
                onChange={(e) =>
                  onChangeDoc((prev) => ({
                    ...prev,
                    supplProvisions: prev.supplProvisions.map((s) =>
                      s.id === suppl.id ? { ...s, title: e.target.value } : s
                    ),
                  }))
                }
                className="min-h-8 w-64 rounded-control border border-border bg-surface px-2.5 py-1 text-sm font-semibold"
              />
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  tone="quiet"
                  onClick={() =>
                    onChangeDoc((prev) => ({
                      ...prev,
                      supplProvisions: prev.supplProvisions.map((s) =>
                        s.id === suppl.id
                          ? {
                              ...s,
                              paragraphs: [
                                ...s.paragraphs,
                                { id: makeId('sp_p'), content: '', items: [] },
                              ],
                            }
                          : s
                      ),
                    }))
                  }
                >
                  + 項追加
                </Button>
                <Button
                  size="sm"
                  tone="ghost"
                  aria-label="附則を削除"
                  onClick={() =>
                    onChangeDoc((prev) => ({
                      ...prev,
                      supplProvisions: prev.supplProvisions.filter(
                        (s) => s.id !== suppl.id
                      ),
                    }))
                  }
                >
                  <Trash2 className="w-3.5 h-3.5 text-accent" />
                </Button>
              </div>
            </div>

            {suppl.articles.map((art) => renderArticleCard(art, false))}

            {suppl.paragraphs.map((p, idx) => (
              <div key={p.id} className="flex items-start gap-2">
                <span className="mt-1.5 text-xs text-muted tabular-nums min-w-6">
                  {idx === 0 && doc.style.omitFirstParagraphNum ? '—' : idx + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <TermHighlightedInput
                    rows={2}
                    ariaLabel={`附則 第${idx + 1}項`}
                    value={p.content}
                    onChange={(val) =>
                      onChangeDoc((prev) => ({
                        ...prev,
                        supplProvisions: prev.supplProvisions.map((s) =>
                          s.id === suppl.id
                            ? {
                                ...s,
                                paragraphs: s.paragraphs.map((sp) =>
                                  sp.id === p.id ? { ...sp, content: val } : sp
                                ),
                              }
                            : s
                        ),
                      }))
                    }
                    placeholder="附則の本文を入力..."
                    articleId={suppl.id}
                    paragraphId={p.id}
                    definitions={resolvedDefinitions}
                    onSelectTerm={(def) => setActivePopupTermId(def.id)}
                  />
                </div>
              </div>
            ))}
          </Surface>
        ))}
      </section>

      {/* Appendices */}
      {doc.appendices.length > 0 && (
        <section aria-label="別表エディタ" className="space-y-3 pt-2">
          <h2 className="text-sm font-semibold text-foreground">別表</h2>
          {doc.appendices.map((appdx: AppendixTable) => (
            <Surface
              key={appdx.id}
              ref={(el) => {
                nodeRefs.current[appdx.id] = el;
              }}
              className="p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  aria-label="別表タイトル"
                  value={appdx.title}
                  onChange={(e) =>
                    onChangeDoc((prev) => ({
                      ...prev,
                      appendices: prev.appendices.map((a) =>
                        a.id === appdx.id ? { ...a, title: e.target.value } : a
                      ),
                    }))
                  }
                  className="min-h-8 flex-1 rounded-control border border-border bg-surface px-2.5 py-1 text-sm font-semibold"
                />
                <Button
                  size="sm"
                  tone="quiet"
                  onClick={() =>
                    onChangeDoc((prev) => ({
                      ...prev,
                      appendices: prev.appendices.map((a) =>
                        a.id === appdx.id
                          ? {
                              ...a,
                              rows: [...a.rows, a.headers.map(() => '')],
                            }
                          : a
                      ),
                    }))
                  }
                >
                  + 行追加
                </Button>
                <Button
                  size="sm"
                  tone="ghost"
                  aria-label="別表を削除"
                  onClick={() =>
                    onChangeDoc((prev) => ({
                      ...prev,
                      appendices: prev.appendices.filter((a) => a.id !== appdx.id),
                    }))
                  }
                >
                  <Trash2 className="w-3.5 h-3.5 text-accent" />
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr>
                      {appdx.headers.map((h, hIdx) => (
                        <th key={hIdx} className="border border-border p-1 bg-background">
                          <input
                            type="text"
                            aria-label={`列見出し ${hIdx + 1}`}
                            value={h}
                            onChange={(e) =>
                              onChangeDoc((prev) => ({
                                ...prev,
                                appendices: prev.appendices.map((a) =>
                                  a.id === appdx.id
                                    ? {
                                        ...a,
                                        headers: a.headers.map((col, ci) =>
                                          ci === hIdx ? e.target.value : col
                                        ),
                                      }
                                    : a
                                ),
                              }))
                            }
                            className="w-full bg-transparent px-1.5 py-1 font-semibold focus:outline-none"
                          />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {appdx.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="border border-border p-1">
                            <input
                              type="text"
                              aria-label={`行 ${rIdx + 1} 列 ${cIdx + 1}`}
                              value={cell}
                              onChange={(e) =>
                                onChangeDoc((prev) => ({
                                  ...prev,
                                  appendices: prev.appendices.map((a) =>
                                    a.id === appdx.id
                                      ? {
                                          ...a,
                                          rows: a.rows.map((r, ri) =>
                                            ri === rIdx
                                              ? r.map((c, ci) =>
                                                  ci === cIdx ? e.target.value : c
                                                )
                                              : r
                                          ),
                                        }
                                      : a
                                  ),
                                }))
                              }
                              className="w-full bg-transparent px-1.5 py-1 focus:outline-none"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Surface>
          ))}
        </section>
      )}

      {/* 用語・役職の定義確認ポップアップ */}
      {activePopupTerm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="用語・役職の定義詳細"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setActivePopupTermId(null)}
        >
          <div
            className="w-full max-w-lg rounded-card border border-border bg-surface p-5 shadow-xl space-y-3.5 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-border/80">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs text-muted">
                  <span className="font-medium text-primary">
                    {activePopupTerm.kind === 'role'
                      ? '役職 (TLCRole)'
                      : activePopupTerm.kind === 'organization'
                      ? '組織・委員会 (TLCOrganization)'
                      : activePopupTerm.kind === 'term'
                      ? '専門定義語 (TLCTerm)'
                      : '法概念 (TLCConcept)'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {activePopupTerm.isRegistered
                      ? '用語台帳登録済み'
                      : activePopupTerm.sourceType === 'auto_abbreviation'
                      ? '条文内の略称規定から自動検出'
                      : '定義文から自動検出'}
                  </span>
                </div>
                <h3 className="text-base font-semibold text-foreground break-words">
                  {activePopupTerm.name}
                </h3>
                {activePopupTerm.aliases.length > 0 && (
                  <p className="text-xs text-muted">
                    別名・略称: {activePopupTerm.aliases.join(' / ')}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActivePopupTermId(null)}
                className="p-1.5 rounded-control text-muted hover:text-foreground hover:bg-background cursor-pointer shrink-0"
                aria-label="閉じる"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="space-y-1">
                <span className="text-xs text-muted font-medium">定義箇所</span>
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-control bg-background border border-border">
                  <span className="font-semibold text-foreground tabular-nums flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-valid shrink-0" />
                    {activePopupTerm.definedArticleLabel || '本文総則または外部規程で定義'}
                  </span>
                  {activePopupTerm.definedArticleId && (
                    <Button
                      size="sm"
                      tone="quiet"
                      onClick={() => jumpToArticle(activePopupTerm.definedArticleId)}
                    >
                      定義箇所へジャンプ
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-xs text-muted font-medium">定義内容・意義</span>
                <p className="p-2.5 rounded-control bg-background border border-border text-sm text-foreground leading-relaxed">
                  {activePopupTerm.definitionText || '定義文が入力されていません。'}
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted font-medium">
                    本規程内の出現箇所
                  </span>
                  <span className="text-xs text-muted tabular-nums">
                    {activePopupTerm.occurrences.length}条文
                  </span>
                </div>
                {activePopupTerm.occurrences.length === 0 ? (
                  <p className="p-2 rounded-control bg-background border border-border text-muted">
                    現在この規程内の本文では出現していません。
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {activePopupTerm.occurrences.map((occ) => (
                      <button
                        key={occ.articleId}
                        type="button"
                        onClick={() => jumpToArticle(occ.articleId)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-control border text-xs cursor-pointer transition-colors whitespace-nowrap ${
                          occ.isDefinitionSite
                            ? 'bg-valid/10 border-valid/40 text-valid font-semibold hover:bg-valid/20'
                            : 'bg-background border-border text-foreground hover:border-primary hover:text-primary'
                        }`}
                      >
                        <BookOpen className="w-3 h-3 shrink-0" />
                        <span className="tabular-nums">{occ.articleLabel}</span>
                        {occ.caption && (
                          <span className="text-muted font-normal">（{occ.caption}）</span>
                        )}
                        {occ.isDefinitionSite && (
                          <span className="text-xs">[定義元]</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {activePopupTerm.mandateArticleIds &&
                activePopupTerm.mandateArticleIds.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-xs text-muted font-medium">主な権限・責務条文</span>
                    <div className="flex flex-wrap gap-1.5">
                      {activePopupTerm.mandateArticleIds.map((mid) => {
                        const mInfo = numbers.get(mid);
                        return (
                          <button
                            key={mid}
                            type="button"
                            onClick={() => jumpToArticle(mid)}
                            className="px-2 py-1 rounded-control bg-background border border-border text-primary font-medium hover:border-primary cursor-pointer whitespace-nowrap tabular-nums"
                          >
                            {mInfo?.displayLabel || '条文'}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-border/80">
              {!activePopupTerm.isRegistered ? (
                <Button
                  size="sm"
                  tone="primary"
                  onClick={() => {
                    const newEnt: DefinedEntity = {
                      id: `ent_${Date.now()}`,
                      name: activePopupTerm.name,
                      kind: activePopupTerm.kind,
                      definedArticleId: activePopupTerm.definedArticleId,
                      definedArticleLabel: activePopupTerm.definedArticleLabel,
                      definitionText: activePopupTerm.definitionText,
                      aliases:
                        activePopupTerm.aliases.length > 0
                          ? activePopupTerm.aliases
                          : undefined,
                    };
                    onChangeDoc((prev) => ({
                      ...prev,
                      entities: [...(prev.entities || []), newEnt],
                      updatedAt: new Date().toISOString(),
                    }));
                    setActivePopupTermId(newEnt.id);
                  }}
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  用語台帳に登録 (AKN 3.1連携)
                </Button>
              ) : (
                <span className="text-xs text-valid flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Akoma Ntoso 用語台帳に登録済み
                </span>
              )}
              <Button size="sm" tone="quiet" onClick={() => setActivePopupTermId(null)}>
                閉じる
              </Button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
