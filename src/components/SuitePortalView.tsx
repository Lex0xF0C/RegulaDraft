import { ChevronDown, ChevronRight, FileEdit, Link2, PenLine } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { LegalDocument } from '../types/legal';
import { computeDocumentNumbers, countArticles } from '../utils/numbering';
import { analyzeRegulationSuite, type SuiteDocumentNode, type SuiteTreeEntry } from '../utils/suiteGraph';
import type { AddDocumentMode } from './DocumentAddDialog';
import { Button } from './ui';

interface SuitePortalViewProps {
  activeDoc: LegalDocument;
  allDocs: LegalDocument[];
  onSelectDocument: (docId: string, articleId?: string) => void;
  onOpenAddDialog: (mode: AddDocumentMode) => void;
  onGoToEdit: () => void;
  onStartRevisionAndEdit: () => void;
  onOpenCitationForDoc: (docId: string) => void;
  onOpenGraph: () => void;
}

const statusLabel = (d: LegalDocument) => (d.status === 'under_revision' ? '改正中' : d.status === 'repealed' ? '廃止' : '現行');

/** 文書一覧: 左に系統ツリー、中央に文書の表、右に選んだ文書の詳細(3列)。 */
export function SuitePortalView({ activeDoc, allDocs, onSelectDocument, onGoToEdit, onStartRevisionAndEdit, onOpenCitationForDoc, onOpenGraph }: SuitePortalViewProps) {
  const suite = useMemo(() => analyzeRegulationSuite(allDocs), [allDocs]);
  const [system, setSystem] = useState<string | null>(null);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const activeNode = suite.nodeMap.get(activeDoc.id);
  const stats = useMemo(() => countArticles(activeDoc.provisions), [activeDoc.provisions]);

  const rows = useMemo(() => {
    const list: SuiteDocumentNode[] = [];
    for (const g of suite.systems) if (!system || g.systemName === system) list.push(...g.nodes);
    return list;
  }, [suite, system]);

  // 他規程から選択中規程への参照
  const incoming = useMemo(() => {
    const out: { sourceDoc: LegalDocument; articleId: string; label: string; phrase: string; ref?: string }[] = [];
    for (const d of allDocs) {
      if (d.id === activeDoc.id) continue;
      const nums = computeDocumentNumbers(d);
      for (const c of d.citations || []) {
        if (c.targetDocId === activeDoc.id) out.push({ sourceDoc: d, articleId: c.sourceArticleId, label: nums.get(c.sourceArticleId)?.displayLabel || '条', phrase: c.phrase, ref: c.targetArticleRef });
      }
    }
    return out;
  }, [allDocs, activeDoc.id]);
  const outgoingCount = activeNode?.outgoingDocCitations.length ?? 0;
  const delegationLinks = (activeNode?.childIds.length ?? 0) + (activeNode?.parentIds.length ?? 0);

  const open = (id: string) => {
    onSelectDocument(id);
    onGoToEdit();
  };

  const renderEntry = (e: SuiteTreeEntry, depth: number): React.ReactNode => {
    const n = e.node;
    const sel = n.doc.id === activeDoc.id;
    const isClosed = !!closed[n.doc.id];
    return (
      <li key={n.doc.id} role="none">
        <div role="treeitem" aria-selected={sel} aria-level={depth + 1} className={`flex items-center gap-0.5 pr-2 ${sel ? 'bg-selected' : 'hover:bg-background'}`} style={{ paddingLeft: 4 + depth * 14 }}>
          {e.children.length > 0 ? (
            <button type="button" aria-label={`${n.doc.meta.title}を${isClosed ? '開く' : '閉じる'}`} onClick={() => setClosed((c) => ({ ...c, [n.doc.id]: !c[n.doc.id] }))} className="p-0.5 text-muted cursor-pointer">
              {isClosed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          ) : (
            <span className="w-5" />
          )}
          <button type="button" onClick={() => onSelectDocument(n.doc.id)} onDoubleClick={() => open(n.doc.id)} className="flex-1 min-w-0 text-left truncate py-1 cursor-pointer" title={n.doc.meta.title}>
            {n.doc.meta.title}
          </button>
        </div>
        {!isClosed && e.children.length > 0 && <ul role="group">{e.children.map((c) => renderEntry(c, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <main className="flex-1 min-h-0 flex flex-col lg:flex-row bg-background text-sm">
      {/* 左: 系統ツリー */}
      <aside aria-label="系統ツリー" className="hidden lg:flex w-64 shrink-0 flex-col bg-surface border-r border-border min-h-0">
        <div className="px-3 py-2 border-b border-border flex items-center justify-between">
          <h2 className="text-sm font-semibold">系統</h2>
          <button type="button" onClick={() => setSystem(null)} className={`text-xs cursor-pointer ${system === null ? 'text-muted' : 'text-primary hover:underline'}`}>すべて</button>
        </div>
        <ul role="tree" aria-label="規程の系統と委任の階層" className="flex-1 overflow-y-auto py-1">
          {suite.systems.map((g) => (
            <li key={g.systemName} role="none" className="mb-1">
              <button type="button" onClick={() => setSystem(system === g.systemName ? null : g.systemName)} aria-pressed={system === g.systemName} className={`w-full text-left px-3 py-1 font-semibold cursor-pointer flex justify-between ${system === g.systemName ? 'bg-selected' : 'hover:bg-background'}`}>
                <span className="truncate">{g.systemName}</span>
                <span className="text-xs text-muted tabular-nums">{g.nodes.length}</span>
              </button>
              <ul role="group">
                {g.connectedTrees.map((t) => renderEntry(t, 0))}
                {g.isolatedNodes.map((n) => renderEntry({ node: n, children: [] }, 0))}
              </ul>
            </li>
          ))}
        </ul>
        <div className="px-3 py-2 border-t border-border">
          <Button size="sm" tone="quiet" className="w-full" onClick={onOpenGraph}>依存関係グラフ…</Button>
        </div>
      </aside>

      {/* 中央: 文書の表 */}
      <section aria-label="文書の表" className="flex-1 min-w-0 min-h-0 overflow-auto bg-surface">
        <div className="lg:hidden flex items-center gap-2 px-3 py-1.5 border-b border-border bg-background text-xs">
          <label htmlFor="suite-system-filter">系統</label>
          <select id="suite-system-filter" value={system ?? ''} onChange={(e) => setSystem(e.target.value || null)} className="min-h-7 border border-border bg-surface px-1">
            <option value="">すべて</option>
            {suite.systems.map((g) => (
              <option key={g.systemName} value={g.systemName}>{g.systemName} ({g.nodes.length})</option>
            ))}
          </select>
          <Button size="sm" tone="quiet" onClick={onOpenGraph}>依存関係グラフ…</Button>
        </div>
        <table className="w-full border-collapse">
          <caption className="sr-only">規程・文書の一覧(行を選ぶと右に詳細。ダブルクリックまたはEnterで執筆へ)</caption>
          <thead className="sticky top-0 bg-background text-left text-xs text-muted">
            <tr>
              {['文書名', '系統', '種別', '階層', '状態', '施行日'].map((h) => (
                <th key={h} scope="col" className={`px-3 py-1.5 font-medium border-b border-border whitespace-nowrap ${h === '系統' || h === '階層' || h === '種別' ? 'hidden md:table-cell' : ''}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((n) => {
              const sel = n.doc.id === activeDoc.id;
              return (
                <tr
                  key={n.doc.id}
                  tabIndex={0}
                  aria-selected={sel}
                  onClick={() => onSelectDocument(n.doc.id)}
                  onDoubleClick={() => open(n.doc.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') open(n.doc.id);
                    else if (e.key === ' ') { e.preventDefault(); onSelectDocument(n.doc.id); }
                  }}
                  className={`cursor-pointer border-b border-border/60 focus-visible:outline-2 focus-visible:outline-primary ${sel ? 'bg-selected' : 'hover:bg-background'}`}
                >
                  <td className="px-3 py-1.5 font-medium">{n.doc.meta.title}</td>
                  <td className="hidden md:table-cell px-3 py-1.5 text-muted">{n.systemName}</td>
                  <td className="hidden md:table-cell px-3 py-1.5 text-muted whitespace-nowrap">{n.documentCategory}</td>
                  <td className="hidden md:table-cell px-3 py-1.5 text-muted whitespace-nowrap">{n.hierarchyDepthLabel}</td>
                  <td className={`px-3 py-1.5 whitespace-nowrap ${n.doc.status === 'under_revision' ? 'text-accent font-medium' : 'text-muted'}`}>{statusLabel(n.doc)}</td>
                  <td className="px-3 py-1.5 text-muted whitespace-nowrap tabular-nums">{n.doc.meta.effectiveDate}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* 右: 詳細 */}
      <aside aria-label="選択した文書の詳細" className="w-full max-h-[45%] lg:max-h-none lg:w-80 shrink-0 min-h-0 overflow-y-auto bg-surface border-t lg:border-t-0 lg:border-l border-border p-4 space-y-3">
        <div>
          <div className="text-xs text-muted">{activeNode?.systemName} · {activeNode?.documentCategory}</div>
          <h2 className="text-base font-semibold leading-snug mt-0.5">{activeDoc.meta.title}</h2>
        </div>
        <dl className="grid grid-cols-[5.5rem_1fr] gap-y-1 text-xs">
          <dt className="text-muted">状態</dt><dd>{statusLabel(activeDoc)}</dd>
          <dt className="text-muted">階層</dt><dd>{activeNode?.hierarchyDepthLabel ?? '単体'}</dd>
          <dt className="text-muted">条数</dt><dd className="tabular-nums">{stats.total}条</dd>
          <dt className="text-muted">所管</dt><dd>{activeDoc.meta.department || '未設定'}</dd>
          <dt className="text-muted">規程番号</dt><dd>{activeDoc.meta.lawNum || '未設定'}</dd>
          <dt className="text-muted">施行日</dt><dd className="tabular-nums">{activeDoc.meta.effectiveDate}</dd>
          <dt className="text-muted">版履歴</dt><dd className="tabular-nums">{activeDoc.revisions?.length ?? 0}件</dd>
        </dl>
        <div className="space-y-1.5 pt-2 border-t border-border">
          <Button tone="primary" className="w-full" onClick={onGoToEdit}>
            <PenLine className="w-4 h-4" />
            執筆で開く
          </Button>
          {(activeDoc.status || 'active') === 'active' && (
            <Button tone="quiet" className="w-full" onClick={onStartRevisionAndEdit} title="現行版を履歴に保存して、改正案の編集に入ります">
              <FileEdit className="w-4 h-4" />
              改正を開始して開く
            </Button>
          )}
        </div>
        <div className="pt-2 border-t border-border space-y-1 text-xs">
          <div className="flex items-center justify-between">
            <span>委任リンク {delegationLinks}件 · 引用 {outgoingCount}件</span>
            <button type="button" onClick={() => onOpenCitationForDoc(activeDoc.id)} className="text-primary hover:underline cursor-pointer flex items-center gap-1">
              <Link2 className="w-3 h-3" />リンク管理…
            </button>
          </div>
          <details>
            <summary className="cursor-pointer text-muted">この規程を参照している他規程 ({incoming.length}件)</summary>
            {incoming.length === 0 ? (
              <p className="mt-1 text-muted">他規程からの引用リンクはありません。</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {incoming.map((it, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 border border-border px-2 py-1">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{it.sourceDoc.meta.title} ({it.label})</span>
                      <span className="block truncate text-muted">「{it.phrase}」{it.ref ? ` → ${it.ref}` : ''}</span>
                    </span>
                    <button type="button" onClick={() => { onSelectDocument(it.sourceDoc.id, it.articleId); onGoToEdit(); }} className="text-primary hover:underline cursor-pointer shrink-0">開く</button>
                  </li>
                ))}
              </ul>
            )}
          </details>
        </div>
      </aside>
    </main>
  );
}
