import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  GitFork,
  Layers,
  Link2,
  Maximize2,
  Network,
  Unlink,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LegalDocument } from '../types/legal';
import {
  type SuiteAnalysis,
  type SuiteDocumentNode,
  type SuiteTreeEntry,
  analyzeRegulationSuite,
} from '../utils/suiteGraph';
import { Button, Surface } from './ui';

interface RegulationSuiteDashboardProps {
  activeDoc: LegalDocument;
  allDocs: LegalDocument[];
  onSelectDocument?: (docId: string, articleId?: string) => void;
  onOpenCitationForDoc?: (docId: string) => void;
}

type ViewMode = 'tree' | 'graph';
type RelationFilter = 'all' | 'connected' | 'isolated';
type EdgeFilter = 'all' | 'delegation' | 'citation';

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function getDepthHeaderLabel(depth: number): { title: string; subtitle: string } {
  if (depth === 1) {
    return { title: '第1階層（起点・最上位）', subtitle: '委任元を持たない起点文書' };
  }
  if (depth === 2) {
    return { title: '第2階層（第1階層の委任先）', subtitle: '第1階層から委任される規程・基準' };
  }
  return {
    title: `第${depth}階層（第${depth - 1}階層の委任先）`,
    subtitle: `第${depth - 1}階層から再委任される文書`,
  };
}

interface PositionedGraphNode {
  node: SuiteDocumentNode;
  x: number;
  y: number;
  w: number;
  h: number;
}

function buildGraphLayout(
  visibleNodes: SuiteDocumentNode[],
  visibleIsolated: SuiteDocumentNode[]
) {
  const connected = visibleNodes.filter((n) => !n.isIsolated);
  const maxDepth = Math.max(
    1,
    ...connected.map((n) => n.hierarchyDepth)
  );
  // Display at least 2 columns when there's any delegation, otherwise maxDepth columns
  const columnCount = Math.max(1, maxDepth);
  const colGap = 58;
  const nodeW = 212;
  const nodeH = 70;
  const rowGap = 20;
  const startY = 58;
  const leftMargin = 24;

  const colX = new Map<number, number>();
  for (let d = 1; d <= columnCount; d++) {
    colX.set(d, leftMargin + (d - 1) * (nodeW + colGap));
  }

  const byDepth = new Map<number, SuiteDocumentNode[]>();
  for (let d = 1; d <= columnCount; d++) {
    byDepth.set(d, []);
  }
  for (const n of connected) {
    const bucket = byDepth.get(n.hierarchyDepth) ?? [];
    bucket.push(n);
    byDepth.set(n.hierarchyDepth, bucket);
  }

  // Sort each depth column by systemName so same-system documents cluster vertically
  for (const [d, list] of byDepth.entries()) {
    list.sort((a, b) => a.systemName.localeCompare(b.systemName, 'ja'));
    byDepth.set(d, list);
  }

  const positions = new Map<string, PositionedGraphNode>();
  let maxConnectedHeight = startY + 116;

  for (let d = 1; d <= columnCount; d++) {
    const list = byDepth.get(d) || [];
    const x = colX.get(d)!;
    list.forEach((n, idx) => {
      const y = startY + idx * (nodeH + rowGap);
      positions.set(n.doc.id, { node: n, x, y, w: nodeW, h: nodeH });
      maxConnectedHeight = Math.max(maxConnectedHeight, y + nodeH + 28);
    });
  }

  const totalWidth = Math.max(
    540,
    leftMargin * 2 + columnCount * nodeW + Math.max(0, columnCount - 1) * colGap
  );

  // Isolated lane at the bottom
  const isolatedBandY = maxConnectedHeight + 16;
  const isolatedPerRow = Math.max(2, columnCount);
  const isolatedStartY = isolatedBandY + 38;
  let totalHeight = maxConnectedHeight + 24;

  if (visibleIsolated.length > 0) {
    visibleIsolated.forEach((n, idx) => {
      const col = idx % isolatedPerRow;
      const row = Math.floor(idx / isolatedPerRow);
      const x = leftMargin + col * (nodeW + colGap);
      const y = isolatedStartY + row * (nodeH + 18);
      positions.set(n.doc.id, { node: n, x, y, w: nodeW, h: nodeH });
      totalHeight = Math.max(totalHeight, y + nodeH + 26);
    });
  } else {
    totalHeight = isolatedBandY + 56;
  }

  return {
    width: totalWidth,
    height: Math.max(300, totalHeight),
    columnCount,
    colX,
    nodeW,
    nodeH,
    isolatedBandY,
    positions,
  };
}

function SuiteSvgGraph({
  analysis,
  selectedSystem,
  activeDocId,
  focusedDocId,
  edgeFilter,
  onFocusNode,
  onOpenDoc,
}: {
  analysis: SuiteAnalysis;
  selectedSystem: string;
  activeDocId: string;
  focusedDocId: string;
  edgeFilter: EdgeFilter;
  onFocusNode: (docId: string) => void;
  onOpenDoc?: (docId: string) => void;
}) {
  const visibleNodes = useMemo(() => {
    if (selectedSystem === 'ALL') return analysis.nodes;
    return analysis.nodes.filter((n) => n.systemName === selectedSystem);
  }, [analysis.nodes, selectedSystem]);

  const visibleNodeIds = useMemo(
    () => new Set(visibleNodes.map((n) => n.doc.id)),
    [visibleNodes]
  );

  const visibleIsolated = useMemo(
    () => visibleNodes.filter((n) => n.isIsolated),
    [visibleNodes]
  );

  const layout = useMemo(
    () => buildGraphLayout(visibleNodes, visibleIsolated),
    [visibleNodes, visibleIsolated]
  );

  const focusedNode = analysis.nodeMap.get(focusedDocId);

  const relatedDocIds = useMemo(() => {
    const set = new Set<string>([focusedDocId]);
    if (!focusedNode) return set;
    focusedNode.parentIds.forEach((id) => set.add(id));
    focusedNode.childIds.forEach((id) => set.add(id));
    focusedNode.outgoingDocCitations.forEach((c) => c.targetDocId && set.add(c.targetDocId));
    focusedNode.incomingDocCitations.forEach((c) => set.add(c.sourceDocId));
    return set;
  }, [focusedDocId, focusedNode]);

  const aggregatedCitations = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        sourceDocId: string;
        targetDocId: string;
        count: number;
        hasError: boolean;
        isCrossSystem: boolean;
      }
    >();
    for (const edge of analysis.docCitationEdges) {
      if (!edge.targetDocId) continue;
      if (!visibleNodeIds.has(edge.sourceDocId) || !visibleNodeIds.has(edge.targetDocId)) {
        continue;
      }
      const key = `${edge.sourceDocId}__${edge.targetDocId}`;
      const existing = map.get(key);
      const isErr =
        edge.status === 'deleted_target' ||
        edge.status === 'missing_doc' ||
        edge.status === 'missing_article';
      if (existing) {
        existing.count += 1;
        existing.hasError = existing.hasError || isErr;
        existing.isCrossSystem = existing.isCrossSystem || edge.isCrossSystem;
      } else {
        map.set(key, {
          key,
          sourceDocId: edge.sourceDocId,
          targetDocId: edge.targetDocId,
          count: 1,
          hasError: isErr,
          isCrossSystem: edge.isCrossSystem,
        });
      }
    }
    return Array.from(map.values());
  }, [analysis.docCitationEdges, visibleNodeIds]);

  const visibleDelegations = useMemo(
    () =>
      analysis.delegationEdges.filter(
        (e) => visibleNodeIds.has(e.parentDocId) && visibleNodeIds.has(e.childDocId)
      ),
    [analysis.delegationEdges, visibleNodeIds]
  );

  const buildCurvePath = (
    src: PositionedGraphNode,
    tgt: PositionedGraphNode,
    offsetIndex = 0
  ) => {
    const sameCol = Math.abs(src.x - tgt.x) < 10;
    const isForward = tgt.x > src.x;

    if (sameCol) {
      const xStart = src.x + src.w;
      const yStart = src.y + src.h / 2 + (offsetIndex === 0 ? -8 : 8);
      const xEnd = tgt.x + tgt.w;
      const yEnd = tgt.y + tgt.h / 2 + (offsetIndex === 0 ? -8 : 8);
      const arcOffset = 42 + offsetIndex * 14;
      return `M ${xStart} ${yStart} C ${xStart + arcOffset} ${yStart}, ${xEnd + arcOffset} ${yEnd}, ${xEnd} ${yEnd}`;
    }

    const x1 = isForward ? src.x + src.w : src.x;
    const x2 = isForward ? tgt.x : tgt.x + tgt.w;
    const yShift = offsetIndex === 0 ? 0 : offsetIndex % 2 === 1 ? -10 : 10;
    const y1 = src.y + src.h / 2 + yShift;
    const y2 = tgt.y + tgt.h / 2 + yShift;
    const dx = Math.abs(x2 - x1) * 0.48;
    const c1x = isForward ? x1 + dx : x1 - dx;
    const c2x = isForward ? x2 - dx : x2 + dx;
    return `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
  };

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-control border border-border bg-surface">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="w-full min-w-[560px] h-auto block select-none"
          role="img"
          aria-label="委任階層と相互参照の依存関係グラフ"
        >
          <defs>
            <marker
              id="arrow-delegation"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--color-primary)" />
            </marker>
            <marker
              id="arrow-citation-out"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--color-valid)" />
            </marker>
            <marker
              id="arrow-citation-err"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--color-accent)" />
            </marker>
            <marker
              id="arrow-muted"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--color-muted)" />
            </marker>
          </defs>

          {/* Dynamic Depth Column Headers */}
          {Array.from({ length: layout.columnCount }, (_, i) => i + 1).map((depth) => {
            const x = layout.colX.get(depth)!;
            const header = getDepthHeaderLabel(depth);
            return (
              <g key={depth}>
                <rect
                  x={x}
                  y={12}
                  width={layout.nodeW}
                  height={32}
                  rx={4}
                  fill="var(--color-background)"
                  stroke="var(--color-border)"
                  strokeWidth="1"
                />
                <text
                  x={x + 10}
                  y={26}
                  fontSize="10.5"
                  fontWeight="600"
                  fill="var(--color-foreground)"
                >
                  {header.title}
                </text>
                <text x={x + 10} y={38} fontSize="8.5" fill="var(--color-muted)">
                  {header.subtitle}
                </text>
              </g>
            );
          })}

          {/* Isolated / Unlinked Zone Backdrop */}
          <g>
            <rect
              x={16}
              y={layout.isolatedBandY}
              width={layout.width - 32}
              height={layout.height - layout.isolatedBandY - 12}
              rx={6}
              fill="var(--color-background)"
              stroke="var(--color-border)"
              strokeDasharray="5 4"
              strokeWidth="1"
            />
            <text
              x={28}
              y={layout.isolatedBandY + 21}
              fontSize="11"
              fontWeight="600"
              fill="var(--color-muted)"
            >
              他文書との関係を持たない独立文書（委任・引用ー被引用リンクなし: {visibleIsolated.length}件）
            </text>
            {visibleIsolated.length === 0 && (
              <text
                x={28}
                y={layout.isolatedBandY + 41}
                fontSize="10.5"
                fill="var(--color-valid)"
              >
                表示中の範囲では、すべての文書が委任または引用関係で接続されています。
              </text>
            )}
          </g>

          {/* Delegation Edges (Solid) */}
          {edgeFilter !== 'citation' &&
            visibleDelegations.map((edge) => {
              const src = layout.positions.get(edge.parentDocId);
              const tgt = layout.positions.get(edge.childDocId);
              if (!src || !tgt) return null;
              const isHighlighted =
                edge.parentDocId === focusedDocId || edge.childDocId === focusedDocId;
              return (
                <path
                  key={edge.id}
                  d={buildCurvePath(src, tgt, 0)}
                  fill="none"
                  stroke={isHighlighted ? 'var(--color-primary)' : 'var(--color-muted)'}
                  strokeWidth={isHighlighted ? 2 : 1.15}
                  strokeOpacity={isHighlighted ? 0.95 : 0.22}
                  markerEnd={isHighlighted ? 'url(#arrow-delegation)' : 'url(#arrow-muted)'}
                />
              );
            })}

          {/* Citation / Back-Reference Edges (Dashed) */}
          {edgeFilter !== 'delegation' &&
            aggregatedCitations.map((edge) => {
              const src = layout.positions.get(edge.sourceDocId);
              const tgt = layout.positions.get(edge.targetDocId);
              if (!src || !tgt) return null;
              const isHighlighted =
                edge.sourceDocId === focusedDocId || edge.targetDocId === focusedDocId;
              const isOutgoing = edge.sourceDocId === focusedDocId;
              const strokeColor = edge.hasError
                ? 'var(--color-accent)'
                : isHighlighted
                ? isOutgoing
                  ? 'var(--color-primary)'
                  : 'var(--color-valid)'
                : edge.isCrossSystem
                ? 'var(--color-valid)'
                : 'var(--color-muted)';

              return (
                <path
                  key={edge.key}
                  d={buildCurvePath(src, tgt, 1)}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isHighlighted ? 1.85 : edge.isCrossSystem ? 1.25 : 1}
                  strokeDasharray={edge.isCrossSystem ? '2 2' : '5 3'}
                  strokeOpacity={isHighlighted ? 0.95 : edge.hasError ? 0.6 : edge.isCrossSystem ? 0.45 : 0.22}
                  markerEnd={
                    edge.hasError
                      ? 'url(#arrow-citation-err)'
                      : isHighlighted
                      ? isOutgoing
                        ? 'url(#arrow-delegation)'
                        : 'url(#arrow-citation-out)'
                      : 'url(#arrow-muted)'
                  }
                />
              );
            })}

          {/* Document Nodes */}
          {Array.from(layout.positions.values()).map(({ node, x, y, w, h }) => {
            const isFocused = node.doc.id === focusedDocId;
            const isCurrentEditor = node.doc.id === activeDocId;
            const isRelated = relatedDocIds.has(node.doc.id);
            const hasBroken = node.brokenCitationCount > 0;
            const dimmed = !isRelated && !node.isIsolated;

            const borderColor = isFocused
              ? 'var(--color-primary)'
              : hasBroken
              ? 'var(--color-accent)'
              : 'var(--color-border)';

            const metaLine =
              selectedSystem === 'ALL'
                ? `${truncateText(node.documentCategory, 8)} · ${truncateText(node.systemName, 9)}`
                : `${node.documentCategory}${node.doc.meta.lawNum ? ` · ${truncateText(node.doc.meta.lawNum, 9)}` : ''}`;

            return (
              <g
                key={node.doc.id}
                transform={`translate(${x}, ${y})`}
                onClick={() => onFocusNode(node.doc.id)}
                onDoubleClick={() => onOpenDoc?.(node.doc.id)}
                style={{ cursor: 'pointer', opacity: dimmed ? 0.48 : 1 }}
              >
                <rect
                  x={0}
                  y={0}
                  width={w}
                  height={h}
                  rx={5}
                  fill="var(--color-surface)"
                  stroke={borderColor}
                  strokeWidth={isFocused ? 2 : 1}
                  strokeDasharray={node.isIsolated ? '4 2' : undefined}
                />
                {/* Top Category & System Micro-text */}
                <text x={10} y={17} fontSize="9" fill="var(--color-muted)">
                  {metaLine}
                  {isCurrentEditor ? ' · 編集中' : ''}
                </text>
                {/* Title */}
                <text
                  x={10}
                  y={36}
                  fontSize="11.5"
                  fontWeight="600"
                  fill={isFocused ? 'var(--color-primary)' : 'var(--color-foreground)'}
                >
                  {truncateText(node.doc.meta.title || '無題', 15)}
                </text>
                {/* Citation / Back-citation counts */}
                <text
                  x={10}
                  y={55}
                  fontSize="9.5"
                  fill={
                    node.isIsolated || hasBroken
                      ? 'var(--color-accent)'
                      : 'var(--color-muted)'
                  }
                >
                  {node.isIsolated
                    ? '未連携（関係なし）'
                    : `引用 ${node.outgoingDocCitations.length} / 被引用 ${node.incomingDocCitations.length}${
                        node.externalLawCitations.length > 0
                          ? ` · 法令 ${node.externalLawCitations.length}`
                          : ''
                      }`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Graph Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted px-1">
        <span className="inline-flex items-center gap-1.5">
          <svg width="24" height="10" aria-hidden="true">
            <line x1="0" y1="5" x2="22" y2="5" stroke="var(--color-primary)" strokeWidth="2" />
          </svg>
          <span>委任階層（親 → 子）</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="24" height="10" aria-hidden="true">
            <line
              x1="0"
              y1="5"
              x2="22"
              y2="5"
              stroke="var(--color-primary)"
              strokeWidth="1.8"
              strokeDasharray="5 3"
            />
          </svg>
          <span>引用（発信 →）</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="24" height="10" aria-hidden="true">
            <line
              x1="0"
              y1="5"
              x2="22"
              y2="5"
              stroke="var(--color-valid)"
              strokeWidth="1.8"
              strokeDasharray="2 2"
            />
          </svg>
          <span>着信 / 系統横断引用</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="24" height="10" aria-hidden="true">
            <line
              x1="0"
              y1="5"
              x2="22"
              y2="5"
              stroke="var(--color-accent)"
              strokeWidth="1.8"
              strokeDasharray="4 2"
            />
          </svg>
          <span>リンク切れ / 未確認条項</span>
        </span>
      </div>
    </div>
  );
}

export function RegulationSuiteDashboard({
  activeDoc,
  allDocs,
  onSelectDocument,
  onOpenCitationForDoc,
}: RegulationSuiteDashboardProps) {
  const analysis = useMemo(() => analyzeRegulationSuite(allDocs), [allDocs]);
  const [selectedSystem, setSelectedSystem] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<ViewMode>('tree');
  const [relationFilter, setRelationFilter] = useState<RelationFilter>('all');
  const [edgeFilter, setEdgeFilter] = useState<EdgeFilter>('all');
  const [focusedDocId, setFocusedDocId] = useState<string>(activeDoc.id);
  const [expandedGraphOpen, setExpandedGraphOpen] = useState(false);
  const modalRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    setFocusedDocId(activeDoc.id);
  }, [activeDoc.id]);

  // If the previously selected system no longer exists (e.g. doc moved), reset to ALL
  useEffect(() => {
    if (selectedSystem !== 'ALL' && !analysis.systemNames.includes(selectedSystem)) {
      setSelectedSystem('ALL');
    }
  }, [selectedSystem, analysis.systemNames]);

  useEffect(() => {
    const dialog = modalRef.current;
    if (!dialog) return;
    if (expandedGraphOpen && !dialog.open) {
      dialog.showModal();
    } else if (!expandedGraphOpen && dialog.open) {
      dialog.close();
    }
  }, [expandedGraphOpen]);

  const activeSystems = useMemo(() => {
    if (selectedSystem === 'ALL') return analysis.systems;
    return analysis.systems.filter((s) => s.systemName === selectedSystem);
  }, [analysis.systems, selectedSystem]);

  const focusedNode = analysis.nodeMap.get(focusedDocId) ?? analysis.nodes[0];

  const renderTreeNode = (entry: SuiteTreeEntry, depth = 0) => {
    const { node, children } = entry;
    const isCurrent = node.doc.id === activeDoc.id;
    const isFocused = node.doc.id === focusedDocId;

    return (
      <div key={node.doc.id} className="space-y-2">
        <div
          className={`p-3 rounded-control border transition-colors ${
            isCurrent
              ? 'border-primary bg-primary/5'
              : isFocused
              ? 'border-primary/60 bg-surface'
              : 'border-border bg-surface'
          }`}
        >
          {/* Header Row */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] text-muted flex flex-wrap items-center gap-1.5 tabular-nums">
                <span className="font-semibold text-primary">{node.documentCategory}</span>
                <span aria-hidden="true">·</span>
                <span>{node.hierarchyDepthLabel}</span>
                {node.doc.meta.lawNum && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{node.doc.meta.lawNum}</span>
                  </>
                )}
                {isCurrent && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-primary">編集中</span>
                  </>
                )}
                {node.doc.status === 'under_revision' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-accent">改正中</span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setFocusedDocId(node.doc.id)}
                className="text-left text-xs font-semibold text-foreground hover:text-primary cursor-pointer block truncate"
              >
                {node.doc.meta.title || '無題の規程'}
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {!isCurrent && onSelectDocument && (
                <Button
                  size="sm"
                  tone="quiet"
                  onClick={() => onSelectDocument(node.doc.id)}
                >
                  開く
                </Button>
              )}
            </div>
          </div>

          {/* Citation & Back-Reference Rows */}
          <div className="mt-2 pt-2 border-t border-border/50 space-y-1.5 text-[11px]">
            {/* Outgoing Citations (引用 →) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted font-medium shrink-0 inline-flex items-center gap-1">
                <ArrowRight className="w-3 h-3 text-primary" />
                引用 ({node.outgoingDocCitations.length}):
              </span>
              {node.outgoingDocCitations.length === 0 ? (
                <span className="text-muted">なし</span>
              ) : (
                node.outgoingDocCitations.map((cite) => (
                  <button
                    key={cite.id}
                    type="button"
                    onClick={() =>
                      cite.targetDocId &&
                      onSelectDocument?.(cite.targetDocId, cite.targetArticleId)
                    }
                    className={`px-1.5 py-0.5 rounded-control border text-[10.5px] cursor-pointer whitespace-nowrap ${
                      cite.status === 'deleted_target' || cite.status === 'missing_doc'
                        ? 'border-accent/40 bg-accent/5 text-accent font-medium'
                        : 'border-border bg-background text-foreground hover:border-primary'
                    }`}
                    title={`${cite.sourceArticleLabel}「${cite.phrase}」→ ${cite.targetDocTitle} ${cite.targetArticleRef || ''}`}
                  >
                    {cite.targetDocTitle}
                    {cite.targetArticleRef ? ` (${truncateText(cite.targetArticleRef, 10)})` : ''}
                    {cite.isCrossSystem ? ' [他系統]' : ''}
                  </button>
                ))
              )}
            </div>

            {/* Incoming Back-References (被引用 ←) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted font-medium shrink-0 inline-flex items-center gap-1">
                <ArrowLeft className="w-3 h-3 text-valid" />
                被引用 ({node.incomingDocCitations.length}):
              </span>
              {node.incomingDocCitations.length === 0 ? (
                <span className="text-muted">なし</span>
              ) : (
                node.incomingDocCitations.map((cite) => (
                  <button
                    key={cite.id}
                    type="button"
                    onClick={() =>
                      onSelectDocument?.(cite.sourceDocId, cite.sourceArticleId)
                    }
                    className="px-1.5 py-0.5 rounded-control border border-border bg-background text-foreground hover:border-primary text-[10.5px] cursor-pointer whitespace-nowrap"
                    title={`${cite.sourceDocTitle} ${cite.sourceArticleLabel} からの引用`}
                  >
                    {cite.sourceDocTitle} ({cite.sourceArticleLabel})
                    {cite.isCrossSystem ? ' [他系統]' : ''}
                  </button>
                ))
              )}
            </div>

            {node.externalLawCitations.length > 0 && (
              <div className="text-[10.5px] text-muted">
                外部根拠法引用:{' '}
                {node.externalLawCitations
                  .map(
                    (c) =>
                      `${c.targetDocTitle}${c.targetArticleRef ? ` ${c.targetArticleRef}` : ''}`
                  )
                  .join(' / ')}
              </div>
            )}
          </div>
        </div>

        {/* Recursive Child Nodes */}
        {children.length > 0 && (
          <div className="ml-4 pl-3 border-l border-border space-y-2">
            {children.map((child) => renderTreeNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header & KPI Metrics */}
      <Surface className="p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-primary" />
            <h3 className="text-xs font-semibold text-foreground">
              規程一覧・系統別階層＆引用依存関係
            </h3>
          </div>
          <Button
            size="sm"
            tone="quiet"
            onClick={() => setExpandedGraphOpen(true)}
            title="全規程の相対階層と相互参照グラフをワイド画面で表示"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            グラフ拡大表示
          </Button>
        </div>

        {/* 4-column tabular KPI summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-border/60 text-xs">
          <div>
            <div className="text-[10.5px] text-muted">登録文書 / 系統</div>
            <div className="text-sm font-semibold tabular-nums font-mono text-foreground">
              {analysis.stats.totalDocs}件
            </div>
            <div className="text-[10px] text-muted tabular-nums">
              {analysis.stats.systemCount}つの規程系統
            </div>
          </div>
          <div>
            <div className="text-[10.5px] text-muted">委任階層の深さ</div>
            <div className="text-sm font-semibold tabular-nums font-mono text-foreground">
              最深 {analysis.stats.maxDepth}階層
            </div>
            <div className="text-[10px] text-muted tabular-nums">
              委任リンク {analysis.stats.delegationCount}本
            </div>
          </div>
          <div>
            <div className="text-[10.5px] text-muted">引用ー被引用</div>
            <div className="text-sm font-semibold tabular-nums font-mono text-foreground">
              {analysis.stats.citationCount}本
            </div>
            <div
              className={`text-[10px] tabular-nums ${
                analysis.stats.brokenCount > 0 ? 'text-accent font-medium' : 'text-valid'
              }`}
            >
              {analysis.stats.brokenCount > 0
                ? `不整合 ${analysis.stats.brokenCount}件`
                : `系統横断 ${analysis.stats.crossSystemCitationCount}本`}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] text-muted">他文書と無関係</div>
            <div
              className={`text-sm font-semibold tabular-nums font-mono ${
                analysis.stats.isolatedCount > 0 ? 'text-accent' : 'text-valid'
              }`}
            >
              {analysis.stats.isolatedCount}件
            </div>
            <div className="text-[10px] text-muted">孤立・未連携文書</div>
          </div>
        </div>

        {/* Regulation System Selector Tabs */}
        <div className="space-y-1.5 pt-2 border-t border-border/60">
          <div className="text-[10.5px] font-medium text-muted">
            規程系統で絞り込み（別系統を無理に横並び比較せず系統内で階層化）:
          </div>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setSelectedSystem('ALL')}
              className={`px-2 py-1 rounded-control border text-[11px] cursor-pointer whitespace-nowrap tabular-nums ${
                selectedSystem === 'ALL'
                  ? 'border-primary bg-primary text-primary-foreground font-semibold'
                  : 'border-border bg-background text-foreground hover:border-primary/60'
              }`}
            >
              全系統 ({analysis.stats.totalDocs})
            </button>
            {analysis.systems.map((sys) => (
              <button
                key={sys.systemName}
                type="button"
                onClick={() => setSelectedSystem(sys.systemName)}
                className={`px-2 py-1 rounded-control border text-[11px] cursor-pointer whitespace-nowrap tabular-nums ${
                  selectedSystem === sys.systemName
                    ? 'border-primary bg-primary text-primary-foreground font-semibold'
                    : 'border-border bg-background text-foreground hover:border-primary/60'
                }`}
              >
                {sys.systemName} ({sys.nodes.length})
              </button>
            ))}
          </div>
        </div>

        {/* Interactive View Switcher & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
          <div className="inline-flex items-center rounded-control border border-border bg-background p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('tree')}
              className={`px-2.5 py-1 rounded-control text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                viewMode === 'tree'
                  ? 'bg-surface text-foreground border border-border/60 font-semibold'
                  : 'text-muted hover:text-foreground'
              }`}
            >
              <GitFork className="w-3.5 h-3.5" />
              系統・階層ツリー
            </button>
            <button
              type="button"
              onClick={() => setViewMode('graph')}
              className={`px-2.5 py-1 rounded-control text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                viewMode === 'graph'
                  ? 'bg-surface text-foreground border border-border/60 font-semibold'
                  : 'text-muted hover:text-foreground'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              依存関係グラフ
            </button>
          </div>

          {viewMode === 'tree' ? (
            <div className="inline-flex items-center rounded-control border border-border bg-background p-0.5 text-[11px]">
              {(
                [
                  { id: 'all', label: 'すべて' },
                  { id: 'connected', label: '連携済み' },
                  { id: 'isolated', label: '未連携のみ' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRelationFilter(opt.id)}
                  className={`px-2 py-0.5 rounded-control cursor-pointer whitespace-nowrap ${
                    relationFilter === opt.id
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="inline-flex items-center rounded-control border border-border bg-background p-0.5 text-[11px]">
              {(
                [
                  { id: 'all', label: '全エッジ' },
                  { id: 'delegation', label: '階層委任のみ' },
                  { id: 'citation', label: '引用関係のみ' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEdgeFilter(opt.id)}
                  className={`px-2 py-0.5 rounded-control cursor-pointer whitespace-nowrap ${
                    edgeFilter === opt.id
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </Surface>

      {/* VIEW 1: System-grouped Hierarchy Trees + Isolated Section */}
      {viewMode === 'tree' && (
        <div className="space-y-4">
          {relationFilter !== 'isolated' &&
            activeSystems.map((sys) => {
              if (sys.connectedTrees.length === 0) return null;
              return (
                <div key={sys.systemName} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span className="text-xs font-semibold text-foreground">
                      {sys.systemName}
                    </span>
                    <span className="text-[10.5px] text-muted tabular-nums">
                      連携文書 {sys.nodes.length - sys.isolatedNodes.length}件 · 相対階層 {sys.maxDepth}段
                    </span>
                  </div>
                  <div className="space-y-3">
                    {sys.connectedTrees.map((tree) => renderTreeNode(tree, 0))}
                  </div>
                </div>
              );
            })}

          {relationFilter !== 'isolated' &&
            activeSystems.every((s) => s.connectedTrees.length === 0) && (
              <Surface className="p-4 text-xs text-muted text-center">
                この系統内には委任・引用関係で接続された文書がありません（下の独立文書欄を確認してください）。
              </Surface>
            )}

          {relationFilter !== 'connected' && (() => {
            const visibleIsolated = activeSystems.flatMap((s) => s.isolatedNodes);
            return (
              <Surface className="p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Unlink className="w-3.5 h-3.5 text-accent" />
                    他文書との関係を持たない独立文書 ({visibleIsolated.length}件)
                  </span>
                  <span className="text-[10.5px] text-muted">
                    委任関係・引用・被引用のいずれも未接続
                  </span>
                </div>

                {visibleIsolated.length === 0 ? (
                  <div className="p-2.5 rounded-control border border-border bg-background text-xs text-valid flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>表示中の規程系統では、すべての文書が他の規程と接続されています。</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {visibleIsolated.map((n) => {
                      const isCurrent = n.doc.id === activeDoc.id;
                      return (
                        <div
                          key={n.doc.id}
                          className={`p-2.5 rounded-control border border-dashed ${
                            isCurrent
                              ? 'border-primary bg-primary/5'
                              : 'border-border bg-background'
                          } flex flex-wrap items-center justify-between gap-2 text-xs`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="text-[10.5px] text-muted">
                              {n.systemName} · {n.documentCategory}
                              {n.doc.meta.lawNum ? ` · ${n.doc.meta.lawNum}` : ''}
                              {isCurrent ? ' · 編集中' : ''}
                              {n.externalLawCitations.length > 0
                                ? ` · 外部法令のみ参照 (${n.externalLawCitations.length}件)`
                                : ' · 関係リンク 0件'}
                            </div>
                            <div className="font-semibold text-foreground truncate">
                              {n.doc.meta.title}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isCurrent && onSelectDocument && (
                              <Button
                                size="sm"
                                tone="quiet"
                                onClick={() => onSelectDocument(n.doc.id)}
                              >
                                開く
                              </Button>
                            )}
                            {onOpenCitationForDoc && (
                              <Button
                                size="sm"
                                tone="quiet"
                                onClick={() => onOpenCitationForDoc(n.doc.id)}
                                title="他の社内規程への引用リンクを追加して体系へ接続します"
                              >
                                <Link2 className="w-3 h-3" />
                                リンク紐づけ
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Surface>
            );
          })()}
        </div>
      )}

      {/* VIEW 2: Interactive Dependency Graph + Focused Node Inspector */}
      {viewMode === 'graph' && (
        <div className="space-y-3">
          <SuiteSvgGraph
            analysis={analysis}
            selectedSystem={selectedSystem}
            activeDocId={activeDoc.id}
            focusedDocId={focusedDocId}
            edgeFilter={edgeFilter}
            onFocusNode={setFocusedDocId}
            onOpenDoc={(id) => onSelectDocument?.(id)}
          />

          {focusedNode && (
            <Surface className="p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10.5px] text-muted">
                    {focusedNode.systemName} · {focusedNode.documentCategory} ·{' '}
                    {focusedNode.hierarchyDepthLabel}
                  </div>
                  <div className="font-semibold text-foreground truncate">
                    {focusedNode.doc.meta.title}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {focusedNode.doc.id !== activeDoc.id && onSelectDocument && (
                    <Button
                      size="sm"
                      tone="primary"
                      onClick={() => onSelectDocument(focusedNode.doc.id)}
                    >
                      エディタで開く
                    </Button>
                  )}
                  {onOpenCitationForDoc && (
                    <Button
                      size="sm"
                      tone="quiet"
                      onClick={() => onOpenCitationForDoc(focusedNode.doc.id)}
                    >
                      <Link2 className="w-3 h-3" />
                      引用追加
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-border/50 text-[11px]">
                <div className="space-y-1">
                  <div className="font-medium text-muted">
                    引用している規程・法令 (
                    {focusedNode.outgoingDocCitations.length +
                      focusedNode.externalLawCitations.length}
                    )
                  </div>
                  {focusedNode.outgoingDocCitations.length === 0 &&
                  focusedNode.externalLawCitations.length === 0 ? (
                    <p className="text-muted">引用なし</p>
                  ) : (
                    <ul className="space-y-1">
                      {focusedNode.outgoingDocCitations.map((c) => (
                        <li key={c.id} className="flex items-center gap-1">
                          {c.status !== 'healthy' && (
                            <AlertTriangle className="w-3 h-3 text-accent shrink-0" />
                          )}
                          <span className="truncate">
                            {c.sourceArticleLabel} → {c.targetDocTitle}
                            {c.isCrossSystem ? ' [他系統]' : ''}
                          </span>
                        </li>
                      ))}
                      {focusedNode.externalLawCitations.map((c) => (
                        <li key={c.id} className="text-muted truncate">
                          {c.sourceArticleLabel} → [法令] {c.targetDocTitle}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="font-medium text-muted">
                    この規程を参照している規程 ({focusedNode.incomingDocCitations.length})
                  </div>
                  {focusedNode.incomingDocCitations.length === 0 ? (
                    <p className="text-muted">被引用なし</p>
                  ) : (
                    <ul className="space-y-1">
                      {focusedNode.incomingDocCitations.map((c) => (
                        <li key={c.id} className="truncate">
                          ← {c.sourceDocTitle} ({c.sourceArticleLabel})
                          {c.isCrossSystem ? ' [他系統]' : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </Surface>
          )}
        </div>
      )}

      {/* Expanded Full-Width Graph Dialog */}
      <dialog
        ref={modalRef}
        onClose={() => setExpandedGraphOpen(false)}
        aria-labelledby="expanded-suite-graph-title"
        className="m-auto w-[min(70rem,calc(100vw-2rem))] rounded-card border border-border bg-surface p-0 text-foreground backdrop:bg-foreground/30 shadow-lg"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-primary" />
            <h2 id="expanded-suite-graph-title" className="text-base font-semibold">
              規程系統・相対階層・相互参照 依存関係グラフ（{selectedSystem === 'ALL' ? '全系統' : selectedSystem}）
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-control border border-border bg-background p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: '全関係' },
                  { id: 'delegation', label: '階層委任のみ' },
                  { id: 'citation', label: '引用関係のみ' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEdgeFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-control cursor-pointer whitespace-nowrap ${
                    edgeFilter === opt.id
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setExpandedGraphOpen(false)}
              aria-label="閉じる"
              className="p-1.5 rounded-control text-muted hover:text-foreground hover:bg-background cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3 max-h-[82vh] overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">
              各文書の階層位置（第1階層・第2階層…）は「委任元規程リンク」から自動算出されます。
            </p>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setSelectedSystem('ALL')}
                className={`px-2 py-0.5 rounded-control border text-[11px] cursor-pointer whitespace-nowrap ${
                  selectedSystem === 'ALL'
                    ? 'border-primary bg-primary text-primary-foreground font-semibold'
                    : 'border-border bg-background text-foreground'
                }`}
              >
                全系統
              </button>
              {analysis.systemNames.map((sysName) => (
                <button
                  key={sysName}
                  type="button"
                  onClick={() => setSelectedSystem(sysName)}
                  className={`px-2 py-0.5 rounded-control border text-[11px] cursor-pointer whitespace-nowrap ${
                    selectedSystem === sysName
                      ? 'border-primary bg-primary text-primary-foreground font-semibold'
                      : 'border-border bg-background text-foreground'
                  }`}
                >
                  {sysName}
                </button>
              ))}
            </div>
          </div>

          <SuiteSvgGraph
            analysis={analysis}
            selectedSystem={selectedSystem}
            activeDocId={activeDoc.id}
            focusedDocId={focusedDocId}
            edgeFilter={edgeFilter}
            onFocusNode={setFocusedDocId}
            onOpenDoc={(id) => {
              setExpandedGraphOpen(false);
              onSelectDocument?.(id);
            }}
          />

          {focusedNode && (
            <div className="p-3 rounded-control border border-border bg-background flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-foreground">{focusedNode.doc.meta.title}</span>
                <span className="text-muted ml-2">
                  ({focusedNode.systemName} · {focusedNode.documentCategory} ·{' '}
                  {focusedNode.hierarchyDepthLabel} · 引用 {focusedNode.outgoingDocCitations.length}件 · 被引用{' '}
                  {focusedNode.incomingDocCitations.length}件)
                </span>
              </div>
              <div className="flex items-center gap-2">
                {focusedNode.doc.id !== activeDoc.id && onSelectDocument && (
                  <Button
                    size="sm"
                    tone="primary"
                    onClick={() => {
                      setExpandedGraphOpen(false);
                      onSelectDocument(focusedNode.doc.id);
                    }}
                  >
                    この規程を開く
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </dialog>
    </div>
  );
}
