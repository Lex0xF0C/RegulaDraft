import type { CustomCitationLink, LegalDocument } from '../types/legal';
import { computeDocumentNumbers } from './numbering';

export const DOCUMENT_CATEGORY_PRESETS = [
  '方針・ポリシー',
  '基本規程',
  '個別規程',
  '基準・スタンダード',
  '細則',
  '要綱・要領',
  'ガイドライン・ガイダンス',
  '手順書・運用要領・BCP',
  '様式・帳票',
  '法令・条例',
] as const;

export const REGULATION_SYSTEM_PRESETS = [
  '情報セキュリティ（ISMS）',
  '人事・労務',
  'DX・AIガバナンス',
  'コーポレート・法務',
  '参照法令・条例',
  '未分類・独立',
] as const;

export function inferDocumentCategory(doc: LegalDocument): string {
  if (doc.documentCategory && doc.documentCategory.trim()) {
    return doc.documentCategory.trim();
  }
  const title = doc.meta.title || '';
  if (doc.meta.kind === 'ordinance' || doc.meta.kind === 'law') {
    return '法令・条例';
  }
  if (/方針|ポリシー/.test(title)) return '方針・ポリシー';
  if (/ガイドライン|ガイダンス/.test(title)) return 'ガイドライン・ガイダンス';
  if (/手順書|マニュアル|BCP|インシデント対応/.test(title)) return '手順書・運用要領・BCP';
  if (/要綱|要領/.test(title)) return '要綱・要領';
  if (/基準|スタンダード/.test(title)) return '基準・スタンダード';
  if (/細則/.test(title)) return '細則';
  if (/様式|帳票/.test(title)) return '様式・帳票';
  if (/就業規則|管理規程/.test(title) && doc.hierarchyRank === 1) return '基本規程';
  if (doc.hierarchyRank === 1) return '基本規程';
  if (doc.meta.kind === 'guideline' || doc.meta.kind === 'circular') {
    return 'ガイドライン・ガイダンス';
  }
  return '個別規程';
}

export function inferRegulationSystem(doc: LegalDocument): string {
  if (doc.regulationSystem && doc.regulationSystem.trim()) {
    return doc.regulationSystem.trim();
  }
  if (doc.meta.kind === 'ordinance' || doc.meta.kind === 'law') {
    return '参照法令・条例';
  }
  const text = `${doc.meta.title || ''} ${doc.meta.department || ''}`;
  if (/セキュリティ|CSIRT|アクセス管理|物理的セキュリティ|端末・ネットワーク|委託先管理|インシデント/.test(text)) {
    return '情報セキュリティ（ISMS）';
  }
  if (/就業規則|人事|労務|給与|育児|介護/.test(text)) {
    return '人事・労務';
  }
  if (/生成AI|DX/.test(text)) {
    return 'DX・AIガバナンス';
  }
  if (/法務|コンプライアンス|コーポレート|取締役会/.test(text)) {
    return 'コーポレート・法務';
  }
  return '未分類・独立';
}

export interface SuiteCitationEdge {
  id: string;
  sourceDocId: string;
  sourceDocTitle: string;
  sourceSystem: string;
  sourceArticleId: string;
  sourceArticleLabel: string;
  targetDocId?: string;
  targetDocTitle: string;
  targetSystem?: string;
  targetArticleId?: string;
  targetArticleRef?: string;
  phrase: string;
  note?: string;
  targetType: CustomCitationLink['targetType'];
  isCrossSystem: boolean;
  status: 'healthy' | 'missing_doc' | 'missing_article' | 'deleted_target' | 'external_law';
}

export interface SuiteDelegationEdge {
  id: string;
  parentDocId: string;
  childDocId: string;
  isCrossSystem: boolean;
}

export interface SuiteDocumentNode {
  doc: LegalDocument;
  systemName: string;
  documentCategory: string;
  /** 1-based relative depth derived from delegation chain (1 = top/root of chain, 2 = child, 3+ = grandchild...) */
  hierarchyDepth: number;
  hierarchyDepthLabel: string;
  parentIds: string[];
  childIds: string[];
  outgoingDocCitations: SuiteCitationEdge[];
  incomingDocCitations: SuiteCitationEdge[];
  externalLawCitations: SuiteCitationEdge[];
  brokenCitationCount: number;
  isIsolated: boolean;
}

export interface SuiteTreeEntry {
  node: SuiteDocumentNode;
  children: SuiteTreeEntry[];
}

export interface SuiteSystemGroup {
  systemName: string;
  nodes: SuiteDocumentNode[];
  connectedTrees: SuiteTreeEntry[];
  isolatedNodes: SuiteDocumentNode[];
  maxDepth: number;
}

export interface SuiteAnalysis {
  nodes: SuiteDocumentNode[];
  nodeMap: Map<string, SuiteDocumentNode>;
  systems: SuiteSystemGroup[];
  systemNames: string[];
  delegationEdges: SuiteDelegationEdge[];
  docCitationEdges: SuiteCitationEdge[];
  externalLawEdges: SuiteCitationEdge[];
  connectedTrees: SuiteTreeEntry[];
  isolatedNodes: SuiteDocumentNode[];
  maxDepth: number;
  stats: {
    totalDocs: number;
    systemCount: number;
    maxDepth: number;
    delegationCount: number;
    citationCount: number;
    crossSystemCitationCount: number;
    brokenCount: number;
    isolatedCount: number;
  };
}

export function analyzeRegulationSuite(allDocs: LegalDocument[]): SuiteAnalysis {
  const docById = new Map<string, LegalDocument>();
  const docNumsById = new Map<string, ReturnType<typeof computeDocumentNumbers>>();
  const systemByDocId = new Map<string, string>();
  const categoryByDocId = new Map<string, string>();

  for (const d of allDocs) {
    docById.set(d.id, d);
    docNumsById.set(d.id, computeDocumentNumbers(d));
    systemByDocId.set(d.id, inferRegulationSystem(d));
    categoryByDocId.set(d.id, inferDocumentCategory(d));
  }

  // 1. Delegation relationships (merge delegatedFromDocId & delegatedToDocIds cleanly)
  const parentSetByDoc = new Map<string, Set<string>>();
  const childSetByDoc = new Map<string, Set<string>>();
  for (const d of allDocs) {
    parentSetByDoc.set(d.id, new Set());
    childSetByDoc.set(d.id, new Set());
  }

  for (const d of allDocs) {
    if (d.delegatedFromDocId && docById.has(d.delegatedFromDocId) && d.delegatedFromDocId !== d.id) {
      parentSetByDoc.get(d.id)!.add(d.delegatedFromDocId);
      childSetByDoc.get(d.delegatedFromDocId)!.add(d.id);
    }
    for (const childId of d.delegatedToDocIds || []) {
      if (docById.has(childId) && childId !== d.id) {
        childSetByDoc.get(d.id)!.add(childId);
        parentSetByDoc.get(childId)!.add(d.id);
      }
    }
  }

  const delegationEdges: SuiteDelegationEdge[] = [];
  for (const [parentDocId, childIds] of childSetByDoc.entries()) {
    const pSys = systemByDocId.get(parentDocId)!;
    for (const childDocId of childIds) {
      const cSys = systemByDocId.get(childDocId)!;
      delegationEdges.push({
        id: `del_${parentDocId}_${childDocId}`,
        parentDocId,
        childDocId,
        isCrossSystem: pSys !== cSys,
      });
    }
  }

  // 2. Compute relative hierarchy depth from delegation graph (longest-path DAG/cycle-safe BFS)
  const depthByDocId = new Map<string, number>();
  for (const d of allDocs) {
    depthByDocId.set(d.id, 1);
  }

  const roots = allDocs.filter((d) => parentSetByDoc.get(d.id)!.size === 0);
  const queue: { id: string; depth: number; trail: Set<string> }[] = roots.map((r) => ({
    id: r.id,
    depth: 1,
    trail: new Set([r.id]),
  }));

  while (queue.length > 0) {
    const current = queue.shift()!;
    const existingDepth = depthByDocId.get(current.id) ?? 1;
    if (current.depth > existingDepth) {
      depthByDocId.set(current.id, current.depth);
    }
    for (const childId of childSetByDoc.get(current.id) || []) {
      if (current.trail.has(childId)) continue; // Cycle guard
      const nextDepth = current.depth + 1;
      if (nextDepth > (depthByDocId.get(childId) ?? 1) || !current.trail.has(childId)) {
        const nextTrail = new Set(current.trail);
        nextTrail.add(childId);
        if (nextDepth >= (depthByDocId.get(childId) ?? 1)) {
          depthByDocId.set(childId, nextDepth);
          queue.push({ id: childId, depth: nextDepth, trail: nextTrail });
        }
      }
    }
  }

  // 3. Citation edges across all documents
  const docCitationEdges: SuiteCitationEdge[] = [];
  const externalLawEdges: SuiteCitationEdge[] = [];
  const outgoingByDoc = new Map<string, SuiteCitationEdge[]>();
  const incomingByDoc = new Map<string, SuiteCitationEdge[]>();
  const externalLawByDoc = new Map<string, SuiteCitationEdge[]>();

  for (const d of allDocs) {
    outgoingByDoc.set(d.id, []);
    incomingByDoc.set(d.id, []);
    externalLawByDoc.set(d.id, []);
  }

  for (const srcDoc of allDocs) {
    const srcNums = docNumsById.get(srcDoc.id)!;
    const srcSys = systemByDocId.get(srcDoc.id)!;

    for (const cite of srcDoc.citations || []) {
      if (cite.targetType === 'internal') continue;
      const srcArtInfo = srcNums.get(cite.sourceArticleId);
      const sourceArticleLabel = srcArtInfo?.shortLabel || srcArtInfo?.displayLabel || '条文';

      if (cite.targetType === 'external_law') {
        const edge: SuiteCitationEdge = {
          id: cite.id,
          sourceDocId: srcDoc.id,
          sourceDocTitle: srcDoc.meta.title,
          sourceSystem: srcSys,
          sourceArticleId: cite.sourceArticleId,
          sourceArticleLabel,
          targetDocTitle: cite.targetDocTitle || '外部法令',
          targetArticleRef: cite.targetArticleRef,
          phrase: cite.phrase,
          note: cite.note,
          targetType: cite.targetType,
          isCrossSystem: false,
          status: 'external_law',
        };
        externalLawEdges.push(edge);
        externalLawByDoc.get(srcDoc.id)!.push(edge);
        continue;
      }

      const tgtDoc = allDocs.find(
        (d) =>
          d.id === cite.targetDocId ||
          (cite.targetDocTitle && d.meta.title === cite.targetDocTitle)
      );

      if (!tgtDoc) {
        const edge: SuiteCitationEdge = {
          id: cite.id,
          sourceDocId: srcDoc.id,
          sourceDocTitle: srcDoc.meta.title,
          sourceSystem: srcSys,
          sourceArticleId: cite.sourceArticleId,
          sourceArticleLabel,
          targetDocTitle: cite.targetDocTitle || '未登録規程',
          targetArticleRef: cite.targetArticleRef,
          phrase: cite.phrase,
          note: cite.note,
          targetType: cite.targetType,
          isCrossSystem: false,
          status: 'missing_doc',
        };
        docCitationEdges.push(edge);
        outgoingByDoc.get(srcDoc.id)!.push(edge);
        continue;
      }

      const tgtNums = docNumsById.get(tgtDoc.id)!;
      const tgtSys = systemByDocId.get(tgtDoc.id)!;
      let isArticleFound = false;
      let isArticleDeleted = false;
      let resolvedTargetArtId = cite.targetArticleId;

      const checkNodes = (nodes: LegalDocument['provisions']) => {
        for (const n of nodes) {
          if (n.kind === 'article') {
            const info = tgtNums.get(n.id);
            const matched =
              n.id === cite.targetArticleId ||
              (cite.targetArticleRef &&
                info?.displayLabel &&
                cite.targetArticleRef.includes(info.displayLabel)) ||
              (cite.targetArticleRef &&
                info?.shortLabel &&
                cite.targetArticleRef.includes(info.shortLabel)) ||
              (cite.targetArticleRef && n.caption && cite.targetArticleRef.includes(n.caption));
            if (matched) {
              isArticleFound = true;
              resolvedTargetArtId = resolvedTargetArtId || n.id;
              if (n.isDeleted) isArticleDeleted = true;
            }
          } else {
            checkNodes(n.children);
          }
        }
      };
      checkNodes(tgtDoc.provisions);

      const status: SuiteCitationEdge['status'] = isArticleDeleted
        ? 'deleted_target'
        : !isArticleFound && cite.targetArticleRef
        ? 'missing_article'
        : 'healthy';

      const edge: SuiteCitationEdge = {
        id: cite.id,
        sourceDocId: srcDoc.id,
        sourceDocTitle: srcDoc.meta.title,
        sourceSystem: srcSys,
        sourceArticleId: cite.sourceArticleId,
        sourceArticleLabel,
        targetDocId: tgtDoc.id,
        targetDocTitle: tgtDoc.meta.title,
        targetSystem: tgtSys,
        targetArticleId: resolvedTargetArtId,
        targetArticleRef: cite.targetArticleRef,
        phrase: cite.phrase,
        note: cite.note,
        targetType: cite.targetType,
        isCrossSystem: srcSys !== tgtSys,
        status,
      };
      docCitationEdges.push(edge);
      outgoingByDoc.get(srcDoc.id)!.push(edge);
      incomingByDoc.get(tgtDoc.id)!.push(edge);
    }
  }

  // 4. Build document nodes
  const nodes: SuiteDocumentNode[] = allDocs.map((d) => {
    const parentIds = Array.from(parentSetByDoc.get(d.id)!);
    const childIds = Array.from(childSetByDoc.get(d.id)!);
    const outgoingDocCitations = outgoingByDoc.get(d.id)!;
    const incomingDocCitations = incomingByDoc.get(d.id)!;
    const externalLawCitations = externalLawByDoc.get(d.id)!;

    const hasResolvedDocOutgoing = outgoingDocCitations.some((e) => Boolean(e.targetDocId));
    const isIsolated =
      parentIds.length === 0 &&
      childIds.length === 0 &&
      !hasResolvedDocOutgoing &&
      incomingDocCitations.length === 0;

    const brokenCitationCount = outgoingDocCitations.filter(
      (e) =>
        e.status === 'deleted_target' ||
        e.status === 'missing_doc' ||
        e.status === 'missing_article'
    ).length;

    const hierarchyDepth = depthByDocId.get(d.id) ?? 1;
    const hierarchyDepthLabel = isIsolated
      ? '単体（未連携）'
      : hierarchyDepth === 1
      ? childIds.length > 0
        ? '第1階層（最上位・委任元）'
        : '第1階層（引用接続）'
      : `第${hierarchyDepth}階層`;

    return {
      doc: d,
      systemName: systemByDocId.get(d.id)!,
      documentCategory: categoryByDocId.get(d.id)!,
      hierarchyDepth,
      hierarchyDepthLabel,
      parentIds,
      childIds,
      outgoingDocCitations,
      incomingDocCitations,
      externalLawCitations,
      brokenCitationCount,
      isIsolated,
    };
  });

  const nodeMap = new Map<string, SuiteDocumentNode>(nodes.map((n) => [n.doc.id, n]));

  const buildTreesForSubset = (subsetNodes: SuiteDocumentNode[]): SuiteTreeEntry[] => {
    const subsetIds = new Set(subsetNodes.map((n) => n.doc.id));
    const connectedSubset = subsetNodes.filter((n) => !n.isIsolated);
    const visited = new Set<string>();

    const canonicalParent = (cid: string): string | undefined => {
      const ps = (nodeMap.get(cid)?.parentIds ?? []).filter((pid) => subsetIds.has(pid));
      if (ps.length <= 1) return ps[0];
      return [...ps].sort((x, y) => (nodeMap.get(y)?.hierarchyDepth ?? 1) - (nodeMap.get(x)?.hierarchyDepth ?? 1))[0];
    };

    const buildEntry = (node: SuiteDocumentNode, ancestors: Set<string>): SuiteTreeEntry => {
      visited.add(node.doc.id);
      const nextAncestors = new Set(ancestors);
      nextAncestors.add(node.doc.id);

      const children: SuiteTreeEntry[] = [];
      const sortedChildIds = [...node.childIds]
        .filter((cid) => subsetIds.has(cid))
        // 親が複数ある文書は、最も深い階層の親の下にだけ置く(同じ文書が木に2回出ないように)
        .filter((cid) => canonicalParent(cid) === node.doc.id)
        .sort((a, b) => {
          const na = nodeMap.get(a);
          const nb = nodeMap.get(b);
          return (na?.hierarchyDepth ?? 1) - (nb?.hierarchyDepth ?? 1);
        });

      for (const cid of sortedChildIds) {
        if (nextAncestors.has(cid)) continue;
        const childNode = nodeMap.get(cid);
        if (childNode && !childNode.isIsolated) {
          children.push(buildEntry(childNode, nextAncestors));
        }
      }
      return { node, children };
    };

    const rootsInSubset = connectedSubset
      .filter((n) => n.parentIds.every((pid) => !subsetIds.has(pid)))
      .sort((a, b) => a.hierarchyDepth - b.hierarchyDepth);

    const trees = rootsInSubset.map((r) => buildEntry(r, new Set()));

    for (const n of connectedSubset) {
      if (!visited.has(n.doc.id)) {
        trees.push(buildEntry(n, new Set()));
      }
    }
    return trees;
  };

  // 5. Group by Regulation System
  const nodesBySystem = new Map<string, SuiteDocumentNode[]>();
  for (const n of nodes) {
    if (!nodesBySystem.has(n.systemName)) {
      nodesBySystem.set(n.systemName, []);
    }
    nodesBySystem.get(n.systemName)!.push(n);
  }

  const systems: SuiteSystemGroup[] = Array.from(nodesBySystem.entries())
    .sort((a, b) => b[1].length - a[1].length)
    .map(([systemName, sysNodes]) => {
      const sysConnected = sysNodes.filter((n) => !n.isIsolated);
      const maxSysDepth =
        sysConnected.length > 0
          ? Math.max(...sysConnected.map((n) => n.hierarchyDepth))
          : 1;
      return {
        systemName,
        nodes: sysNodes,
        connectedTrees: buildTreesForSubset(sysNodes),
        isolatedNodes: sysNodes.filter((n) => n.isIsolated),
        maxDepth: maxSysDepth,
      };
    });

  const isolatedNodes = nodes.filter((n) => n.isIsolated);
  const connectedNodes = nodes.filter((n) => !n.isIsolated);
  const connectedTrees = buildTreesForSubset(nodes);
  const maxDepth =
    connectedNodes.length > 0
      ? Math.max(...connectedNodes.map((n) => n.hierarchyDepth))
      : 1;

  return {
    nodes,
    nodeMap,
    systems,
    systemNames: systems.map((s) => s.systemName),
    delegationEdges,
    docCitationEdges,
    externalLawEdges,
    connectedTrees,
    isolatedNodes,
    maxDepth,
    stats: {
      totalDocs: nodes.length,
      systemCount: systems.length,
      maxDepth,
      delegationCount: delegationEdges.length,
      citationCount: docCitationEdges.length,
      crossSystemCitationCount: docCitationEdges.filter((e) => e.isCrossSystem).length,
      brokenCount: docCitationEdges.filter(
        (e) =>
          e.status === 'deleted_target' ||
          e.status === 'missing_doc' ||
          e.status === 'missing_article'
      ).length,
      isolatedCount: isolatedNodes.length,
    },
  };
}
