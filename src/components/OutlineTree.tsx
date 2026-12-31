import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FolderPlus,
  GitBranch,
  Plus,
  Table2,
} from 'lucide-react';
import { useState } from 'react';
import type {
  ComputedNumberInfo,
  ContainerLevel,
  LegalDocument,
  ProvisionNode,
} from '../types/legal';
import { CONTAINER_LEVEL_LABELS, countArticles } from '../utils/numbering';
import type { ArticleIssueCount } from '../utils/articleIssues';
import { Button } from './ui';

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
                isSelected ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-background text-foreground'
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
          className={`group flex items-center justify-between gap-1 py-1 pr-2 text-xs transition-colors ${
            isSelected ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-background text-foreground'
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
            return (
              <span
                className={`shrink-0 text-xs font-semibold tabular-nums px-1.5 rounded-control ${
                  c.error > 0 ? 'bg-accent text-primary-foreground' : 'border border-accent/40 text-accent'
                }`}
                title={`重大 ${c.error}件・要注意 ${c.warning}件(右「検証」タブで確認)`}
                aria-label={`確認 ${n}件`}
              >
                {n}
              </span>
            );
          })()}
          <button
            type="button"
            onClick={() => onInsertBranchAfter(node.id)}
            title="この条の直後に枝番（第○条の2等）を挿入"
            aria-label={`${info?.shortLabel ?? '条'}の直後に枝番を挿入`}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 text-muted hover:text-primary cursor-pointer rounded-control shrink-0"
          >
            <GitBranch className="w-3 h-3" />
          </button>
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

      <div className="px-2.5 py-2 border-b border-border flex flex-wrap gap-1.5">
        <Button size="sm" tone="quiet" onClick={() => onAddContainer('chapter')}>
          <FolderPlus className="w-3.5 h-3.5" />
          章追加
        </Button>
        <Button size="sm" tone="quiet" onClick={() => onAddContainer('section')}>
          <Plus className="w-3.5 h-3.5" />
          節追加
        </Button>
        <Button size="sm" tone="primary" onClick={onAddArticleAtEnd}>
          <FilePlus2 className="w-3.5 h-3.5" />
          条追加
        </Button>
      </div>

      <nav className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/40">
        <div className="py-1">
          <button
            type="button"
            onClick={() => onSelect('doc-meta')}
            className={`w-full text-left px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
              selectedId === 'doc-meta' ? 'bg-primary/10 text-primary' : 'text-muted hover:bg-background hover:text-foreground'
            }`}
          >
            題名・制定情報・前文
          </button>
        </div>

        <div className="py-1">
          <div className="px-3 py-1 text-xs font-medium text-muted">本則</div>
          {doc.provisions.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted">条文がありません。「条追加」から作成してください。</p>
          ) : (
            renderNodes(doc.provisions)
          )}
        </div>

        <div className="py-1">
          <div className="px-3 py-1 flex items-center justify-between">
            <span className="text-xs font-medium text-muted">附則</span>
            <button
              type="button"
              onClick={onAddSupplProvision}
              className="text-xs text-primary hover:underline cursor-pointer"
            >
              + 附則追加
            </button>
          </div>
          {doc.supplProvisions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelect(s.id)}
              className={`w-full text-left px-3 py-1.5 text-xs truncate cursor-pointer transition-colors ${
                selectedId === s.id ? 'bg-primary/10 text-primary font-medium' : 'text-foreground hover:bg-background'
              }`}
            >
              {s.title || '附則'}
            </button>
          ))}
        </div>

        <div className="py-1">
          <div className="px-3 py-1 flex items-center justify-between">
            <span className="text-xs font-medium text-muted">別表</span>
            <button
              type="button"
              onClick={onAddAppendix}
              className="text-xs text-primary hover:underline cursor-pointer"
            >
              + 別表追加
            </button>
          </div>
          {doc.appendices.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => onSelect(a.id)}
              className={`w-full text-left px-3 py-1.5 text-xs truncate flex items-center gap-1.5 cursor-pointer transition-colors ${
                selectedId === a.id ? 'bg-primary/10 text-primary font-medium' : 'text-foreground hover:bg-background'
              }`}
            >
              <Table2 className="w-3 h-3 shrink-0 text-muted" />
              <span className="truncate">{a.title}</span>
            </button>
          ))}
        </div>
      </nav>
    </aside>
  );
}
