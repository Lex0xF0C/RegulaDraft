import { ChevronDown, ChevronRight, CircleAlert, Table2 } from 'lucide-react';
import { useState } from 'react';
import type {
  ComputedNumberInfo,
  ContainerLevel,
  LegalDocument,
  ProvisionNode,
} from '../types/legal';
import { CONTAINER_LEVEL_LABELS, countArticles } from '../utils/numbering';
import type { ArticleIssueCount } from '../utils/articleIssues';
import { ContextMenu } from './ContextMenu';
import type { MenuEntry } from './MenuBar';

interface OutlineTreeProps {
  doc: LegalDocument;
  numbers: Map<string, ComputedNumberInfo>;
  selectedId: string | null;
  /** 条ごとの確認件数(条横バッジ) */
  issueCounts?: Map<string, ArticleIssueCount>;
  onSelect: (id: string) => void;
  onAddContainer: (level: ContainerLevel) => void;
  onAddArticleAtEnd: () => void;
  onInsertBranchAfter: (articleId: string) => void;
  onAddSupplProvision: () => void;
  onAddAppendix: () => void;
}

export function OutlineTree({
  doc,
  numbers,
  selectedId,
  issueCounts,
  onSelect,
  onAddContainer,
  onAddArticleAtEnd,
  onInsertBranchAfter,
  onAddSupplProvision,
  onAddAppendix,
}: OutlineTreeProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const stats = countArticles(doc.provisions);
  // 追加・枝番の操作は右クリック(またはメニューキー/Shift+F10)で出すメニューにまとめた
  const [ctx, setCtx] = useState<{ x: number; y: number; articleId: string | null } | null>(null);
  const openCtx = (e: React.MouseEvent, articleId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    setCtx({ x: e.clientX, y: e.clientY, articleId });
  };
  const ctxItems = (articleId: string | null): MenuEntry[] => [
    ...(articleId ? [{ label: 'この条の直後に枝番の条を挿入', onSelect: () => onInsertBranchAfter(articleId) } as MenuEntry, { type: 'separator' } as MenuEntry] : []),
    { label: '条を末尾に追加', onSelect: onAddArticleAtEnd },
    { label: '章を追加', onSelect: () => onAddContainer('chapter') },
    { label: '節を追加', onSelect: () => onAddContainer('section') },
    { type: 'separator' },
    { label: '附則を追加', onSelect: onAddSupplProvision },
    { label: '別表を追加', onSelect: onAddAppendix },
  ];

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderNodes = (nodes: ProvisionNode[], depth = 0) =>
    nodes.map((node) => {
      const info = numbers.get(node.id);
      const isSelected = selectedId === node.id;

      if (node.kind === 'container') {
        const isClosed = Boolean(collapsed[node.id]);
        const levelLabel = CONTAINER_LEVEL_LABELS[node.level].ja;
        return (
          <div key={node.id}>
            <div
              className={`group flex items-center gap-1 py-1.5 pr-2 text-sm transition-colors ${
                isSelected ? 'bg-selected text-foreground font-medium' : 'hover:bg-background text-foreground'
              }`}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
            >
              <button
                type="button"
                aria-label={`${info?.displayLabel ?? levelLabel}を開閉`}
                onClick={() => toggleCollapse(node.id)}
                className="p-0.5 text-muted hover:text-foreground cursor-pointer shrink-0"
              >
                {isClosed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => onSelect(node.id)}
                className="flex-1 min-w-0 text-left truncate cursor-pointer focus-visible:outline-2 focus-visible:outline-primary rounded-control px-1 py-0.5"
                title={`${info?.displayLabel ?? ''} ${node.title}`}
              >
                <span className="font-semibold">{info?.displayLabel ?? levelLabel}</span>{' '}
                <span className="text-muted">{node.title || '（無題）'}</span>
              </button>
            </div>
            {!isClosed && node.children.length > 0 && (
              <div>{renderNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      return (
        <div
          key={node.id}
          onContextMenu={(e) => openCtx(e, node.id)}
          className={`group flex items-center justify-between gap-1 py-1 pr-2 text-xs transition-colors ${
            isSelected ? 'bg-selected text-foreground font-medium' : 'hover:bg-background text-foreground'
          }`}
          style={{ paddingLeft: `${22 + depth * 12}px` }}
        >
          <button
            type="button"
            onClick={() => onSelect(node.id)}
            className="flex-1 min-w-0 text-left truncate cursor-pointer focus-visible:outline-2 focus-visible:outline-primary rounded-control px-1 py-0.5"
            title={`${info?.displayLabel ?? '条'} ${node.caption ? `（${node.caption}）` : ''}`}
          >
            <span className={`tabular-nums font-medium ${node.isDeleted ? 'line-through text-muted' : ''}`}>
              {info?.shortLabel ?? '条'}
            </span>
            {node.isBranch && (
              <span className="ml-1 text-xs font-medium text-primary">枝番</span>
            )}
            {node.isDeleted ? (
              <span className="ml-1 text-xs font-medium text-accent">削除</span>
            ) : (
              node.caption && (
                <span className="ml-1 text-muted">（{node.caption}）</span>
              )
            )}
          </button>
          {(() => {
            const c = issueCounts?.get(node.id);
            if (!c) return null;
            const n = c.error + c.warning;
            return c.error > 0 ? (
              <span className="shrink-0 flex items-center gap-0.5 text-xs font-semibold tabular-nums text-accent" title={`重大 ${c.error}件・要注意 ${c.warning}件(右「検証」タブで確認)`} aria-label={`重大 ${c.error}件、要注意 ${c.warning}件`}>
                <CircleAlert className="w-3.5 h-3.5" aria-hidden="true" />
                {c.error > 1 ? c.error : ''}
              </span>
            ) : (
              <span className="shrink-0 text-xs tabular-nums text-muted" title={`要注意 ${c.warning}件(右「検証」タブで確認)`} aria-label={`要注意 ${c.warning}件`}>
                {n}
              </span>
            );
          })()}
        </div>
      );
    });

  return (
    <aside
      aria-label="条文構成アウトライン"
      className="flex flex-col h-full bg-surface border-r border-border select-none"
    >
      <div className="px-3 py-2.5 border-b border-border flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">条文構成</h2>
        <span className="text-xs text-muted tabular-nums">
          {stats.total}条 · 枝番{stats.branches} · 削除{stats.deleted}
        </span>
      </div>

      <nav className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/40" onContextMenu={(e) => openCtx(e, null)}>
        <div className="py-1">
          <button
            type="button"
            onClick={() => onSelect('doc-meta')}
            className={`w-full text-left px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
              selectedId === 'doc-meta' ? 'bg-selected text-foreground' : 'text-muted hover:bg-background hover:text-foreground'
            }`}
          >
            題名・制定情報・前文
          </button>
        </div>

        <div className="py-1">
          <div className="px-3 py-1 text-xs font-medium text-muted">本則</div>
          {doc.provisions.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted">条文がありません。右クリックまたは「挿入」メニューから作成してください。</p>
          ) : (
            renderNodes(doc.provisions)
          )}
        </div>

        <div className="py-1">
          <div className="px-3 py-1 flex items-center justify-between">
            <span className="text-xs font-medium text-muted">附則</span>
          </div>
          {doc.supplProvisions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelect(s.id)}
              className={`w-full text-left px-3 py-1.5 text-xs truncate cursor-pointer transition-colors ${
                selectedId === s.id ? 'bg-selected text-foreground font-medium' : 'text-foreground hover:bg-background'
              }`}
            >
              {s.title || '附則'}
            </button>
          ))}
        </div>

        <div className="py-1">
          <div className="px-3 py-1 flex items-center justify-between">
            <span className="text-xs font-medium text-muted">別表</span>
          </div>
          {doc.appendices.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => onSelect(a.id)}
              className={`w-full text-left px-3 py-1.5 text-xs truncate flex items-center gap-1.5 cursor-pointer transition-colors ${
                selectedId === a.id ? 'bg-selected text-foreground font-medium' : 'text-foreground hover:bg-background'
              }`}
            >
              <Table2 className="w-3 h-3 shrink-0 text-muted" />
              <span className="truncate">{a.title}</span>
            </button>
          ))}
        </div>
      </nav>
      {ctx && <ContextMenu x={ctx.x} y={ctx.y} label="条文構成の操作" items={ctxItems(ctx.articleId)} onClose={() => setCtx(null)} />}
    </aside>
  );
}
