import {
  ArrowDown,
  CheckCircle2,
  ArrowRight,
  ArrowUp,
  BookmarkPlus,
  CornerDownRight,
  GitBranch,
  Link2,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { memo } from 'react';
import type { Dispatch, MutableRefObject, ReactNode, SetStateAction } from 'react';
import type {
  ArticleNode,
  ArticleSemanticRole,
  ComputedNumberInfo,
  DefinedEntity,
  EntityKind,
  ItemNode,
  LegalDocument,
  ParagraphNode,
} from '../types/legal';
import {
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
  type ResolvedTermDefinition,
} from '../utils/termDefinitions';
import { normalizeSemanticRole } from '../utils/xmlAudit';
import {
  detectSentenceCues,
  makeId,
  mutateItemsTree,
} from '../utils/provisionOps';
import { ArticleBodySwitch } from './ArticleBodySwitch';
import { TermHighlightedInput } from './TermHighlightedInput';
import { Button, Field, Surface, inputClassName, selectClassName } from './ui';

/** ArticleCard が親(StructuredEditor)から受け取る状態・操作の束。 */
export interface ArticleCardContext {
  doc: LegalDocument;
  allDocs: LegalDocument[];
  numbers: Map<string, ComputedNumberInfo>;
  selectedId: string | null;
  highlightedArticleId: string | null;
  clbItems: ReturnType<typeof runClbAudit>;
  preventionAudit: ReturnType<typeof runMistakePreventionAudit>;
  resolvedDefinitions: ResolvedTermDefinition[];
  nodeRefs: MutableRefObject<Record<string, HTMLElement | null>>;
  onChangeDoc: (updater: (prev: LegalDocument) => LegalDocument) => void;
  onOpenCitationLink?: (articleId: string) => void;
  onSelectDocument?: (docId: string, articleId?: string) => void;
  updateArticleById: (articleId: string, updater: (a: ArticleNode) => ArticleNode) => void;
  insertArticleAfter: (targetId: string, asBranch: boolean) => void;
  moveProvisionNode: (nodeId: string, direction: -1 | 1) => void;
  deleteProvisionNode: (nodeId: string) => void;
  setActivePopupTermId: (id: string | null) => void;
  quickDefineArticleId: string | null;
  setQuickDefineArticleId: Dispatch<SetStateAction<string | null>>;
  quickName: string;
  setQuickName: (v: string) => void;
  quickKind: EntityKind;
  setQuickKind: (v: EntityKind) => void;
  quickDesc: string;
  setQuickDesc: (v: string) => void;
  editingArticleId: string | null;
  setEditingArticleId: Dispatch<SetStateAction<string | null>>;
  rolePanelArticleId: string | null;
  setRolePanelArticleId: Dispatch<SetStateAction<string | null>>;
}

function ArticleCardImpl({
  article,
  allowSiblingOps = true,
  ctx,
}: {
  article: ArticleNode;
  allowSiblingOps?: boolean;
  ctx: ArticleCardContext;
}) {
  const {
    doc, allDocs, numbers, selectedId, highlightedArticleId, clbItems, preventionAudit,
    resolvedDefinitions, nodeRefs, onChangeDoc, onOpenCitationLink, onSelectDocument,
    updateArticleById, insertArticleAfter, moveProvisionNode, deleteProvisionNode,
    setActivePopupTermId, quickDefineArticleId, setQuickDefineArticleId, quickName, setQuickName,
    quickKind, setQuickKind, quickDesc, setQuickDesc, rolePanelArticleId, setRolePanelArticleId,
    editingArticleId, setEditingArticleId,
  } = ctx;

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

  const renderArticleCard = () => {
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

    const isEditing = editingArticleId === article.id;
    const startEditing = () => setEditingArticleId(article.id);
    const stopEditing = () => {
      setEditingArticleId((prev) => (prev === article.id ? null : prev));
      window.setTimeout(() => nodeRefs.current[article.id]?.focus(), 0);
    };

    if (!isEditing) {
      // アウトラインの条横バッジ・精査件数と同じ基準(重大・要注意のみ)
      const issueCount =
        articleClb.filter((i) => i.severity === 'warning').length +
        articlePrevention.filter((i) => i.severity === 'error' || i.severity === 'warning').length;
      const flattenItems = (items: ItemNode[], depth: number): ReactNode[] => {
        const branchMap = computeItemNumbers(items, doc.style.branchStartFrom);
        return items.flatMap((item, idx) => [
          <li
            key={item.id}
            style={{ marginLeft: `${depth * 1.25}rem` }}
            className={item.isDeleted ? 'text-muted line-through' : ''}
          >
            <span className="text-primary tabular-nums mr-2">
              {formatItemPrefix(item, idx, depth, doc.style, branchMap.get(item.id))}
            </span>
            {item.isDeleted ? '削除' : item.content || <span className="text-muted">(未入力)</span>}
          </li>,
          ...flattenItems(item.children, depth + 1),
        ]);
      };
      return (
        <Surface
          key={article.id}
          ref={(el) => {
            nodeRefs.current[article.id] = el;
          }}
          role="button"
          tabIndex={0}
          aria-label={`${info?.displayLabel ?? '条'} ${article.caption} を編集する`}
          onClick={startEditing}
          onKeyDown={(e) => {
            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              startEditing();
            }
          }}
          className={`relative p-4 space-y-2 cursor-pointer transition-colors hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-primary ${
            highlightedArticleId === article.id
              ? 'border-primary ring-2 ring-primary/25'
              : isSelected
                ? 'border-primary'
                : 'border-border'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`text-base font-semibold tabular-nums ${
                article.isDeleted ? 'line-through text-muted' : 'text-primary'
              }`}
            >
              {info?.displayLabel ?? '第1条'}
            </span>
            {article.caption && <span className="text-sm font-medium">（{article.caption}）</span>}
            {article.isDeleted && <span className="text-xs font-semibold text-accent">[削除条文]</span>}
            {activeRole !== 'general' && (
              <span className="text-xs font-medium px-1.5 py-0.5 rounded border border-primary/30 bg-primary/5 text-primary">
                {roleLabelMap[activeRole]}
              </span>
            )}
            {issueCount > 0 && (
              <span className="text-xs font-medium px-1.5 py-0.5 rounded border border-accent/40 text-accent">
                確認 {issueCount}件
              </span>
            )}
            <span className="ml-auto text-xs text-muted shrink-0">クリック / Enter で編集</span>
          </div>
          {!article.isDeleted && (
            <div className="space-y-1.5 text-sm leading-relaxed">
              {article.paragraphs.map((para, pIdx) => {
                const paraNum = pIdx + 1;
                const showNum = !(paraNum === 1 && doc.style.omitFirstParagraphNum);
                return (
                  <div key={para.id}>
                    <p>
                      {showNum && (
                        <span className="text-primary tabular-nums mr-2">
                          {formatNumberByStyle(paraNum, doc.style.paragraphFormat)}
                        </span>
                      )}
                      {para.content || <span className="text-muted">(未入力)</span>}
                    </p>
                    {para.items.length > 0 && (
                      <ul className="mt-1 space-y-0.5 list-none">{flattenItems(para.items, 0)}</ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Surface>
      );
    }

    return (
      <Surface
        key={article.id}
        ref={(el) => {
          nodeRefs.current[article.id] = el;
        }}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.defaultPrevented) {
            e.preventDefault();
            stopEditing();
          }
        }}
        className={`relative group/card p-4 space-y-3 transition-colors ${
          highlightedArticleId === article.id
            ? 'border-primary ring-2 ring-primary/25'
            : isSelected
            ? 'border-primary'
            : 'border-border'
        }`}
      >
        <div className="flex justify-end">
          <Button size="sm" tone="quiet" onClick={stopEditing} title="編集を終えて整形表示に戻る(Esc)">
            <CheckCircle2 className="w-3.5 h-3.5" />
            編集を終える（Esc）
          </Button>
        </div>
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
          <ArticleBodySwitch
            article={article}
            style={doc.style}
            articleLabel={info?.displayLabel ?? '条'}
            onChangeBody={(body) => updateArticleById(article.id, (a) => ({ ...a, ...body }))}
          >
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
          </ArticleBodySwitch>
        )}
      </Surface>
    );
  };

  return renderArticleCard();
}

// 条ごとの検査の重大・要注意件数(整形表示のバッジと同じ基準)。検査結果の配列ごとに1回だけ集計して使い回す
const issueCountCache = new WeakMap<object, Map<string, number>>();
function issueCountFor(ctx: ArticleCardContext, articleId: string): number {
  let counts = issueCountCache.get(ctx.preventionAudit);
  if (!counts || (counts as Map<string, number> & { clb?: unknown }).clb !== ctx.clbItems) {
    const m = new Map<string, number>();
    for (const i of ctx.clbItems) if (i.articleId && i.severity === 'warning') m.set(i.articleId, (m.get(i.articleId) ?? 0) + 1);
    for (const i of ctx.preventionAudit.issues) {
      if (i.articleId && (i.severity === 'error' || i.severity === 'warning')) m.set(i.articleId, (m.get(i.articleId) ?? 0) + 1);
    }
    (m as Map<string, number> & { clb?: unknown }).clb = ctx.clbItems;
    issueCountCache.set(ctx.preventionAudit, m);
    counts = m;
  }
  return counts.get(articleId) ?? 0;
}

/**
 * 整形表示(編集していない条)は、その条自身と表示に使う値が変わらない限り描き直さない。
 * 300条の文書で1文字入力するたびに全条を描き直すのを避けるため。編集中の条は常に描き直す。
 */
export const ArticleCard = memo(ArticleCardImpl, (prev, next) => {
  if (prev.article !== next.article || prev.allowSiblingOps !== next.allowSiblingOps) return false;
  const id = next.article.id;
  const a = prev.ctx;
  const b = next.ctx;
  if (a.editingArticleId === id || b.editingArticleId === id) return false;
  if (a.rolePanelArticleId === id || b.rolePanelArticleId === id) return false;
  return (
    a.doc.style === b.doc.style &&
    a.numbers.get(id)?.displayLabel === b.numbers.get(id)?.displayLabel &&
    (a.selectedId === id) === (b.selectedId === id) &&
    (a.highlightedArticleId === id) === (b.highlightedArticleId === id) &&
    issueCountFor(a, id) === issueCountFor(b, id)
  );
});
