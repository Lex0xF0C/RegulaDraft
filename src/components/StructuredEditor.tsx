import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  CornerDownRight,
  GitBranch,
  Link2,
  MapPin,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppendixTable,
  ArticleNode,
  ArticleSemanticRole,
  ComputedNumberInfo,
  ContainerLevel,
  ContainerNode,
  DefinedEntity,
  EntityKind,
  ItemNode,
  LegalDocument,
  ParagraphNode,
  ProvisionNode,
  SupplProvisionBlock,
} from '../types/legal';
import {
  CONTAINER_LEVEL_LABELS,
  computeItemNumbers,
  formatItemPrefix,
  formatNumberByStyle,
} from '../utils/numbering';
import { applyClbFixToDocument, runClbAudit } from '../utils/clbAdvisor';
import {
  applyPreventionFixToDocument,
  runMistakePreventionAudit,
} from '../utils/mistakePrevention';
import {
  extractResolvedTermDefinitions,
  type ResolvedTermDefinition,
} from '../utils/termDefinitions';
import { normalizeSemanticRole } from '../utils/xmlAudit';
import {
  appendInsideContainerInDoc,
  deleteProvisionInDoc,
  detectSentenceCues,
  insertArticleAfterInDoc,
  makeId,
  moveProvisionInDoc,
  mutateItemsTree,
  updateArticleInDoc,
  updateContainerInDoc,
} from '../utils/provisionOps';
import { DocumentMetaPanel } from './DocumentMetaPanel';
import { TermHighlightedInput } from './TermHighlightedInput';
import { Button, Field, Surface, inputClassName, selectClassName } from './ui';

interface StructuredEditorProps {
  doc: LegalDocument;
  allDocs?: LegalDocument[];
  numbers: Map<string, ComputedNumberInfo>;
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

  const nodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const clbItems = useMemo(() => runClbAudit(doc, numbers), [doc, numbers]);
  const preventionAudit = useMemo(
    () => runMistakePreventionAudit(doc, numbers, allDocs),
    [doc, numbers, allDocs]
  );

  const resolvedDefinitions = useMemo(
    () => extractResolvedTermDefinitions(doc, numbers),
    [doc, numbers]
  );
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

  const renderItemList = (
    items: ItemNode[],
    depth: number,
    articleId: string,
    paraId: string
  ) => {
    const branchMap = computeItemNumbers(items, doc.style.branchStartFrom);
    const levelCfg = doc.style.itemLevels[Math.min(depth, doc.style.itemLevels.length - 1)];

    return (
      <div className="space-y-2 mt-2">
        {items.map((item, idx) => {
          const bState = branchMap.get(item.id);
          const prefix = formatItemPrefix(item, idx, depth, doc.style, bState);

          const updateItem = (updater: (it: ItemNode) => ItemNode) => {
            updateArticleById(articleId, (art) => ({
              ...art,
              paragraphs: art.paragraphs.map((p) =>
                p.id === paraId
                  ? {
                      ...p,
                      items: mutateItemsTree(p.items, (list) =>
                        list.map((it) => (it.id === item.id ? updater(it) : it))
                      ),
                    }
                  : p
              ),
            }));
          };

          const removeItem = () => {
            updateArticleById(articleId, (art) => ({
              ...art,
              paragraphs: art.paragraphs.map((p) =>
                p.id === paraId
                  ? {
                      ...p,
                      items: mutateItemsTree(p.items, (list) =>
                        list.filter((it) => it.id !== item.id)
                      ),
                    }
                  : p
              ),
            }));
          };

          const addSubitem = () => {
            updateItem((it) => ({
              ...it,
              children: [
                ...it.children,
                { id: makeId('sub'), content: '', children: [] },
              ],
            }));
          };

          return (
            <div
              key={item.id}
              style={{ marginLeft: `${Math.max(0, levelCfg.indentEm) * 0.75}rem` }}
              className="border-l border-border pl-3 space-y-1.5"
            >
              <div className="flex items-start gap-2">
                <span className="mt-1.5 min-w-8 text-sm font-medium text-primary tabular-nums shrink-0">
                  {prefix}
                </span>
                <div className="flex-1 min-w-0 space-y-1">
                  {item.isDeleted ? (
                    <div className="min-h-9 flex items-center text-sm text-accent font-medium">
                      削除
                    </div>
                  ) : (
                    <TermHighlightedInput
                      rows={2}
                      ariaLabel={`号 ${prefix} 本文`}
                      value={item.content}
                      onChange={(val) =>
                        updateItem((it) => ({ ...it, content: val }))
                      }
                      placeholder="号の内容を入力..."
                      articleId={articleId}
                      paragraphId={paraId}
                      itemId={item.id}
                      definitions={resolvedDefinitions}
                      onSelectTerm={(def) => setActivePopupTermId(def.id)}
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(item.isBranch)}
                        onChange={(e) =>
                          updateItem((it) => ({
                            ...it,
                            isBranch: e.target.checked,
                            manualBranch: e.target.checked
                              ? it.manualBranch || String(doc.style.branchStartFrom)
                              : undefined,
                          }))
                        }
                      />
                      <span>号の枝番</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(item.isDeleted)}
                        onChange={(e) =>
                          updateItem((it) => ({ ...it, isDeleted: e.target.checked }))
                        }
                      />
                      <span>削除</span>
                    </label>
                    {depth < 3 && (
                      <button
                        type="button"
                        onClick={addSubitem}
                        className="inline-flex items-center gap-1 text-primary hover:underline cursor-pointer"
                      >
                        <CornerDownRight className="w-3 h-3" />
                        細分追加
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={removeItem}
                      className="text-accent hover:underline cursor-pointer ml-auto"
                    >
                      号を削除
                    </button>
                  </div>
                </div>
              </div>
              {item.children.length > 0 &&
                renderItemList(item.children, depth + 1, articleId, paraId)}
            </div>
          );
        })}
      </div>
    );
  };

  const renderArticleCard = (article: ArticleNode, allowSiblingOps = true) => {
    const info = numbers.get(article.id);
    const isSelected = selectedId === article.id;

    const addParagraph = () => {
      updateArticleById(article.id, (a) => ({
        ...a,
        paragraphs: [...a.paragraphs, { id: makeId('para'), content: '', items: [] }],
      }));
    };

    const removeParagraph = (paraId: string) => {
      updateArticleById(article.id, (a) => ({
        ...a,
        paragraphs:
          a.paragraphs.length <= 1
            ? a.paragraphs
            : a.paragraphs.filter((p) => p.id !== paraId),
      }));
    };

    const articleClb = clbItems.filter((i) => i.articleId === article.id);
    const articlePrevention = preventionAudit.issues.filter((i) => i.articleId === article.id);
    const activeRole = normalizeSemanticRole(article.semanticRole);
    const roleLabelMap: Record<Exclude<ArticleSemanticRole, 'general'>, string> = {
      definition: '定義条項',
      delegation: '委任条項',
      penalty: '制裁・罰則',
    };

    return (
      <Surface
        key={article.id}
        ref={(el) => {
          nodeRefs.current[article.id] = el;
        }}
        className={`relative group/card p-4 space-y-3 transition-colors ${
          highlightedArticleId === article.id
            ? 'border-primary ring-2 ring-primary/25'
            : isSelected
            ? 'border-primary'
            : 'border-border'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border/60">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`text-base font-semibold tabular-nums ${
                article.isDeleted ? 'line-through text-muted' : 'text-primary'
              }`}
            >
              {info?.displayLabel ?? '第1条'}
            </span>
            {article.isBranch && (
              <span className="text-xs font-medium text-primary">
                [枝番 {info?.numericCode}]
              </span>
            )}
            {article.isDeleted && (
              <span className="text-xs font-semibold text-accent">[削除条文]</span>
            )}
            <div className="flex items-center gap-1">
              <span className="text-muted text-sm">（</span>
              <input
                type="text"
                aria-label="条の見出し"
                value={article.caption}
                onChange={(e) =>
                  updateArticleById(article.id, (a) => ({
                    ...a,
                    caption: e.target.value,
                  }))
                }
                placeholder="見出し（例: 目的）"
                className="min-h-8 w-44 sm:w-56 rounded-control border border-border bg-surface px-2 py-1 text-sm font-medium text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              />
              <span className="text-muted text-sm">）</span>
            </div>

            {activeRole !== 'general' && (
              <button
                type="button"
                onClick={() =>
                  setRolePanelArticleId((prev) => (prev === article.id ? null : article.id))
                }
                className="text-xs font-medium px-1.5 py-0.5 rounded border border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 cursor-pointer"
                title="クリックして条文の機能役割を変更・確認"
              >
                {roleLabelMap[activeRole]}
              </button>
            )}
          </div>

          <div
            className={`absolute right-3 -top-5 z-10 flex-wrap items-center justify-end gap-1 max-w-[calc(100%-1.5rem)] rounded-control border border-border bg-surface/95 p-1 shadow-sm group-hover/card:flex group-focus-within/card:flex ${
              isSelected ? 'flex' : 'hidden'
            }`}
            role="toolbar"
            aria-label={`${info?.displayLabel ?? '条'}の操作`}
          >
            <label className="inline-flex items-center gap-1 text-xs text-muted cursor-pointer px-1.5">
              <input
                type="checkbox"
                checked={Boolean(article.isBranch)}
                onChange={(e) =>
                  updateArticleById(article.id, (a) => ({
                    ...a,
                    isBranch: e.target.checked,
                    manualBranch: e.target.checked
                      ? a.manualBranch || String(doc.style.branchStartFrom)
                      : undefined,
                  }))
                }
              />
              <span>枝番</span>
            </label>
            {article.isBranch && (
              <input
                type="text"
                aria-label="枝番指定"
                value={article.manualBranch ?? ''}
                onChange={(e) =>
                  updateArticleById(article.id, (a) => ({
                    ...a,
                    manualBranch: e.target.value,
                  }))
                }
                placeholder="2 または 2の2"
                title="枝番の番号（例: 1, 2, 2の2）"
                className="min-h-8 w-20 rounded-control border border-border bg-surface px-2 py-0.5 text-xs tabular-nums"
              />
            )}
            <label className="inline-flex items-center gap-1 text-xs text-accent cursor-pointer px-1.5">
              <input
                type="checkbox"
                checked={Boolean(article.isDeleted)}
                onChange={(e) =>
                  updateArticleById(article.id, (a) => ({
                    ...a,
                    isDeleted: e.target.checked,
                  }))
                }
              />
              <span>削除扱い</span>
            </label>

            {allowSiblingOps && (
              <>
                <Button
                  size="sm"
                  tone="quiet"
                  aria-label="役職・用語定義"
                  title="この条文で定義する役職・用語（TLCRole/TLCTerm）を登録"
                  onClick={() => {
                    setQuickDefineArticleId(article.id);
                    setQuickName('');
                    setQuickKind('role');
                    setQuickDesc('');
                  }}
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="sm"
                  tone="quiet"
                  aria-label="引用リンク"
                  title="他条項や外部法令・規程への引用リンクを手動設定"
                  onClick={() => onOpenCitationLink?.(article.id)}
                >
                  <Link2 className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="sm"
                  tone="quiet"
                  aria-label="枝番挿入"
                  title="直後に枝番（第N条の2等）を挿入"
                  onClick={() => insertArticleAfter(article.id, true)}
                >
                  <GitBranch className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="sm"
                  tone="quiet"
                  aria-label="条挿入"
                  title="直後に通常の条を挿入"
                  onClick={() => insertArticleAfter(article.id, false)}
                >
                  <Plus className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="sm"
                  tone="ghost"
                  aria-label="役割"
                  title="条文の機能役割（定義条項・委任条項・罰則制裁条項）を設定"
                  onClick={() =>
                    setRolePanelArticleId((prev) => (prev === article.id ? null : article.id))
                  }
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="sm"
                  tone="ghost"
                  aria-label="上へ移動"
                  onClick={() => moveProvisionNode(article.id, -1)}
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="sm"
                  tone="ghost"
                  aria-label="下へ移動"
                  onClick={() => moveProvisionNode(article.id, 1)}
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="sm"
                  tone="ghost"
                  aria-label="この条を削除"
                  onClick={() => deleteProvisionNode(article.id)}
                >
                  <Trash2 className="w-3.5 h-3.5 text-accent" />
                </Button>
              </>
            )}
          </div>
        </div>

        {/* 詳細・機能役割設定パネル（必要なときのみ展開・案A+案C） */}
        {rolePanelArticleId === article.id && (
          <div className="p-3 rounded-control border border-border bg-background/80 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
                条文の機能役割設定（監査・台帳・AKN 3.1連携）
              </span>
              <button
                type="button"
                onClick={() => setRolePanelArticleId(null)}
                className="text-muted hover:text-foreground cursor-pointer"
                aria-label="閉じる"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs text-muted leading-relaxed">
              通常の条文は「通常条文」のままで問題ありません。定義・委任・制裁の役割を指定した場合のみ、監査チェック・台帳抽出・AKN 3.1 属性出力が連動します。
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {(
                [
                  {
                    value: 'general',
                    title: '通常条文（標準）',
                    desc: '特別な役割指定なし（原則はこちら）',
                  },
                  {
                    value: 'definition',
                    title: '定義条項 (#definition)',
                    desc: '用語台帳の登録漏れ監査・号の定義文抽出・AKN <definitions> 連携',
                  },
                  {
                    value: 'delegation',
                    title: '委任条項 (#delegation)',
                    desc: '下位規程リンクの必須監査・規程体系マップの委任関係と連動',
                  },
                  {
                    value: 'penalty',
                    title: '罰則・制裁条項 (#penalty)',
                    desc: '懲戒根拠規程（就業規則等）と措置明確性の監査チェックと連動',
                  },
                ] as const
              ).map((opt) => {
                const selected = activeRole === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      updateArticleById(article.id, (a) => ({
                        ...a,
                        semanticRole: opt.value,
                      }))
                    }
                    className={`text-left p-2 rounded-control border cursor-pointer transition-colors ${
                      selected
                        ? 'border-primary bg-primary/5 text-foreground'
                        : 'border-border bg-surface text-muted hover:text-foreground'
                    }`}
                  >
                    <div className="font-semibold text-xs flex items-center justify-between">
                      <span className={selected ? 'text-primary' : 'text-foreground'}>
                        {opt.title}
                      </span>
                      {selected && <span className="text-xs text-primary">選択中</span>}
                    </div>
                    <div className="text-xs text-muted mt-0.5 leading-snug">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
            {activeRole !== 'general' && (
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/60">
                {activeRole === 'definition' && (
                  <Button
                    size="sm"
                    tone="quiet"
                    onClick={() => {
                      setQuickDefineArticleId(article.id);
                      setQuickName('');
                      setQuickKind('term');
                      setQuickDesc('');
                    }}
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    この条の定義語を台帳に登録
                  </Button>
                )}
                {(activeRole === 'delegation' || activeRole === 'penalty') && (
                  <Button
                    size="sm"
                    tone="quiet"
                    onClick={() => onOpenCitationLink?.(article.id)}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {activeRole === 'delegation'
                      ? '委任先規程への引用リンクを設定'
                      : '根拠規程（就業規則等）を引用リンク'}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {/* 条文内の定義語・出現用語表示（自動検出＋台帳登録連携） */}
        {(() => {
          if (article.isDeleted) return null;

          const definedHere = resolvedDefinitions.filter(
            (def) => def.definedArticleId === article.id
          );
          const referencedHere = resolvedDefinitions.filter(
            (def) =>
              def.definedArticleId !== article.id &&
              def.occurrences.some((occ) => occ.articleId === article.id)
          );

          if (definedHere.length === 0 && referencedHere.length === 0) {
            return null;
          }

          return (
            <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-control bg-background border border-border/80 text-xs">
              <span className="text-xs text-muted flex items-center gap-1 font-medium whitespace-nowrap">
                <Users className="w-3 h-3 text-primary" />
                定義語・出現用語:
              </span>
              {definedHere.map((def) => (
                <button
                  key={def.id}
                  type="button"
                  onClick={() => setActivePopupTermId(def.id)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-control bg-valid/10 text-valid border border-valid/30 text-xs font-semibold cursor-pointer hover:bg-valid/20 whitespace-nowrap"
                  title="ここで定義されている用語（クリックで定義詳細・全出現箇所を表示）"
                >
                  <BookmarkPlus className="w-3 h-3" />
                  <span>定義: {def.name}</span>
                  {!def.isRegistered && (
                    <span className="text-xs font-normal text-muted">· 自動検出</span>
                  )}
                </button>
              ))}
              {referencedHere.map((def) => (
                <button
                  key={def.id}
                  type="button"
                  onClick={() => setActivePopupTermId(def.id)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-control bg-surface text-foreground border border-border hover:border-primary text-xs cursor-pointer whitespace-nowrap"
                  title="クリックで定義条項・意味を確認"
                >
                  <Tag className="w-3 h-3 text-primary" />
                  <span className="font-medium">{def.name}</span>
                  {def.definedArticleLabel && (
                    <span className="text-muted text-xs tabular-nums">
                      ({def.definedArticleLabel})
                    </span>
                  )}
                </button>
              ))}
            </div>
          );
        })()}

        {/* クイック役職・用語定義フォーム */}
        {quickDefineArticleId === article.id && (
          <div className="p-3 rounded-control border border-primary/40 bg-primary/5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between font-semibold text-primary">
              <span>この条文（{info?.displayLabel}）に役職・用語を定義</span>
              <button
                type="button"
                onClick={() => setQuickDefineArticleId(null)}
                className="text-muted hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Field label="名称">
                <input
                  type="text"
                  value={quickName}
                  onChange={(e) => setQuickName(e.target.value)}
                  placeholder="例: 情報セキュリティ責任者"
                  className={inputClassName}
                />
              </Field>
              <Field label="種別 (AKN 3.1)">
                <select
                  value={quickKind}
                  onChange={(e) => setQuickKind(e.target.value as EntityKind)}
                  className={selectClassName}
                >
                  <option value="role">役職・機関長 (TLCRole)</option>
                  <option value="organization">組織・委員会 (TLCOrganization)</option>
                  <option value="term">専門定義語 (TLCTerm)</option>
                  <option value="concept">法概念・原則 (TLCConcept)</option>
                </select>
              </Field>
              <Field label="定義内容" className="sm:col-span-1">
                <input
                  type="text"
                  value={quickDesc}
                  onChange={(e) => setQuickDesc(e.target.value)}
                  placeholder="定義・意義を入力..."
                  className={inputClassName}
                />
              </Field>
            </div>
            <div className="flex justify-end gap-1.5 pt-1">
              <Button size="sm" tone="ghost" onClick={() => setQuickDefineArticleId(null)}>
                キャンセル
              </Button>
              <Button
                size="sm"
                tone="primary"
                onClick={() => {
                  if (!quickName.trim()) return;
                  const newEnt: DefinedEntity = {
                    id: `ent_${Date.now()}`,
                    name: quickName.trim(),
                    kind: quickKind,
                    definedArticleId: article.id,
                    definedArticleLabel: info?.displayLabel,
                    definitionText: quickDesc.trim(),
                  };
                  onChangeDoc((prev) => ({
                    ...prev,
                    entities: [...(prev.entities || []), newEnt],
                    updatedAt: new Date().toISOString(),
                  }));
                  setQuickDefineArticleId(null);
                }}
              >
                登録
              </Button>
            </div>
          </div>
        )}

        {articlePrevention.length > 0 && !article.isDeleted && (
          <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-control bg-accent/5 border border-accent/30 text-xs">
            <span className="font-semibold text-accent flex items-center gap-1 text-xs whitespace-nowrap">
              条文ミス防止支援 ({articlePrevention.length}件):
            </span>
            {articlePrevention.map((iss) => (
              <span
                key={iss.id}
                title={`${iss.description}\n${iss.engineerTip}`}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-control bg-surface border border-border text-xs text-foreground"
              >
                <span className={iss.severity === 'error' ? 'text-accent font-medium' : ''}>
                  [{iss.categoryLabel}] {iss.title}
                </span>
                {iss.canQuickFix && (
                  <button
                    type="button"
                    onClick={() => onChangeDoc((prev) => applyPreventionFixToDocument(prev, iss))}
                    className="font-semibold text-primary hover:underline cursor-pointer"
                  >
                    修正
                  </button>
                )}
              </span>
            ))}
          </div>
        )}

        {articleClb.length > 0 && !article.isDeleted && (
          <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-control bg-primary/5 border border-primary/20 text-xs">
            <span className="font-semibold text-primary flex items-center gap-1 text-xs">
              表現・表記チェック ({articleClb.length}件):
            </span>
            {articleClb.map((adv) => (
              <span
                key={adv.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-control bg-surface border border-border text-xs text-foreground"
              >
                <span>{adv.title}</span>
                {adv.canQuickFix && (
                  <button
                    type="button"
                    onClick={() => onChangeDoc((prev) => applyClbFixToDocument(prev, adv))}
                    className="font-bold text-primary hover:underline cursor-pointer ml-0.5"
                  >
                    ワンクリック修正
                  </button>
                )}
              </span>
            ))}
          </div>
        )}

        {article.isDeleted ? (
          <p className="text-sm text-muted py-1">
            {info?.displayLabel}　削除（後続の条番号を繰り上げず欠番として保持します）
          </p>
        ) : (
          <div className="space-y-3 divide-y divide-border/40">
            {article.paragraphs.map((para, pIdx) => {
              const paraNum = pIdx + 1;
              const showNum = !(paraNum === 1 && doc.style.omitFirstParagraphNum);
              const paraNumLabel = showNum
                ? formatNumberByStyle(paraNum, doc.style.paragraphFormat)
                : '第1項(番号省略)';
              const cues = detectSentenceCues(para.content);

              const updateParagraph = (updater: (p: ParagraphNode) => ParagraphNode) => {
                updateArticleById(article.id, (a) => ({
                  ...a,
                  paragraphs: a.paragraphs.map((p) =>
                    p.id === para.id ? updater(p) : p
                  ),
                }));
              };

              return (
                <div
                  key={para.id}
                  className={pIdx > 0 ? 'pt-3 space-y-2' : 'space-y-2'}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-1.5 text-xs font-semibold tabular-nums shrink-0 ${
                        showNum ? 'text-primary min-w-7' : 'text-muted'
                      }`}
                    >
                      {paraNumLabel}
                    </span>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <TermHighlightedInput
                        rows={3}
                        ariaLabel={`${info?.shortLabel ?? '条'} 第${paraNum}項 本文`}
                        value={para.content}
                        onChange={(val) =>
                          updateParagraph((p) => ({ ...p, content: val }))
                        }
                        placeholder="条文の本文を入力..."
                        articleId={article.id}
                        paragraphId={para.id}
                        definitions={resolvedDefinitions}
                        onSelectTerm={(def) => setActivePopupTermId(def.id)}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateParagraph((p) => ({
                                ...p,
                                items: [
                                  ...p.items,
                                  { id: makeId('item'), content: '', children: [] },
                                ],
                              }))
                            }
                            className="text-primary hover:underline cursor-pointer font-medium"
                          >
                            + 号を追加
                          </button>
                          {article.paragraphs.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeParagraph(para.id)}
                              className="text-accent hover:underline cursor-pointer"
                            >
                              この項を削除
                            </button>
                          )}
                        </div>
                        {cues.length > 0 && (
                          <span className="text-xs text-muted">
                            {cues.join(' · ')}
                          </span>
                        )}
                      </div>

                      {para.items.length > 0 &&
                        renderItemList(para.items, 0, article.id, para.id)}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* この条文に紐づく手動引用リンク表示 */}
            {doc.citations && doc.citations.filter((c) => c.sourceArticleId === article.id).length > 0 && (
              <div className="pt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <span className="flex items-center gap-1 font-medium text-primary">
                  <Link2 className="w-3 h-3" />
                  引用リンク:
                </span>
                {doc.citations
                  .filter((c) => c.sourceArticleId === article.id)
                  .map((cite) => (
                    <div
                      key={cite.id}
                      className="px-2 py-0.5 rounded bg-background border border-border/80 text-foreground flex items-center gap-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenCitationLink?.(article.id)}
                        className="font-medium text-primary hover:underline cursor-pointer flex items-center gap-1"
                        title={cite.note || '引用設定を編集'}
                      >
                        <span>{cite.phrase}</span>
                        <span className="text-muted">
                          → {cite.targetType === 'internal' ? '内部条項' : cite.targetDocTitle}
                          {cite.targetArticleRef ? ` (${cite.targetArticleRef})` : ''}
                        </span>
                      </button>
                      {cite.targetDocId && onSelectDocument && (
                        <button
                          type="button"
                          onClick={() => onSelectDocument(cite.targetDocId!, cite.targetArticleId)}
                          className="px-1.5 py-0.2 rounded bg-primary/10 text-primary hover:bg-primary/20 text-xs font-semibold cursor-pointer flex items-center gap-0.5"
                          title={`「${cite.targetDocTitle}」へジャンプ`}
                        >
                          <span>規程を開く</span>
                          <ArrowRight className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            )}

            {/* 他規程からの参照（Incoming Cross-References） */}
            {(() => {
              const incoming = (allDocs || [])
                .filter((d) => d.id !== doc.id)
                .flatMap((d) =>
                  (d.citations || [])
                    .filter(
                      (c) =>
                        c.targetDocId === doc.id &&
                        (c.targetArticleId === article.id ||
                          (info?.displayLabel && c.targetArticleRef?.includes(info.displayLabel)) ||
                          (article.caption && c.targetArticleRef?.includes(article.caption)))
                    )
                    .map((c) => ({ fromDoc: d, citation: c }))
                );

              if (incoming.length === 0) return null;

              return (
                <div className="pt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="flex items-center gap-1 font-medium text-muted">
                    <ShieldCheck className="w-3 h-3 text-valid" />
                    他規程からの参照 ({incoming.length}件):
                  </span>
                  {incoming.map(({ fromDoc, citation }) => (
                    <button
                      key={citation.id}
                      type="button"
                      onClick={() => onSelectDocument?.(fromDoc.id, citation.sourceArticleId)}
                      className="px-2 py-0.5 rounded bg-valid/10 border border-valid/30 text-valid-foreground hover:bg-valid/20 cursor-pointer flex items-center gap-1 font-medium"
                      title={`「${fromDoc.meta.title}」へジャンプ`}
                    >
                      <span>{fromDoc.meta.title}</span>
                      <span className="text-muted text-xs">({citation.phrase})</span>
                      <ArrowRight className="w-2.5 h-2.5 opacity-70" />
                    </button>
                  ))}
                </div>
              );
            })()}

            <div className="pt-2">
              <Button size="sm" tone="quiet" onClick={addParagraph}>
                <Plus className="w-3.5 h-3.5" />
                項を追加（第{article.paragraphs.length + 1}項）
              </Button>
            </div>
          </div>
        )}
      </Surface>
    );
  };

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
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">本則</h2>
        </div>
        {renderProvisionTree(doc.provisions)}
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
