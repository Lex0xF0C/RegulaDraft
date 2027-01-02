import { parseAnnotationFile } from './annotations';
import { STRUCTURE_PROFILES } from '../data/structureProfiles';
import {
  type AkomaNtosoVersion,
  type AppendixTable,
  type ArticleNode,
  type ArticleSemanticRole,
  CURRENT_SCHEMA_VERSION,
  type ContainerLevel,
  type ContainerNode,
  type DefinedEntity,
  type DocumentKind,
  type DocumentLifecycleStatus,
  type EraType,
  type InlineXmlNode,
  type ItemNode,
  type LawType,
  type LegalDocument,
  type ParagraphNode,
  type PreservedXmlFragment,
  type ProvisionNode,
  type Annotation,
  type StyleConfig,
  type SupplProvisionBlock,
  type XmlImportReport,
} from '../types/legal';
import { STYLE_PRESETS } from './numbering';
import {
  AKN_NAMESPACE_30,
  AKN_NAMESPACE_31_DRAFT,
  REGULADRAFT_NS_30,
  REGULADRAFT_NS_31,
  normalizeAknVersion,
  validateAkomaNtosoDetailed,
} from './xmlAkomaNtoso';

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

const AKN_TAG_TO_CONTAINER_LEVEL: Record<string, ContainerLevel> = {
  part: 'part',
  chapter: 'chapter',
  section: 'section',
  subsection: 'subsection',
  division: 'division',
};

const KNOWN_STANDARD_BODY_TAGS = new Set([
  'part',
  'chapter',
  'section',
  'subsection',
  'division',
  'article',
  'transitional',
  'schedule',
  'paragraph',
]);

const KNOWN_ARTICLE_CHILD_TAGS = new Set(['heading', 'num', 'paragraph']);

const KNOWN_META_TAGS = new Set([
  'identification',
  'classification',
  'lifecycle',
  'analysis',
  'references',
  'proprietary',
]);

function serializeElementXml(el: Element): string {
  try {
    return new XMLSerializer().serializeToString(el);
  } catch {
    return el.outerHTML || `<${el.tagName} />`;
  }
}

function getDirectChildrenByAknName(parent: Element, localName: string, aknNs: string): Element[] {
  return Array.from(parent.children).filter(
    (c) => c.namespaceURI === aknNs && c.localName === localName
  );
}

function getFirstDirectAknChild(
  parent: Element,
  localName: string,
  aknNs: string
): Element | undefined {
  return Array.from(parent.children).find(
    (c) => c.namespaceURI === aknNs && c.localName === localName
  );
}

function findFirstDescendantAkn(
  parent: Element,
  localName: string,
  aknNs: string
): Element | undefined {
  const stack = Array.from(parent.children);
  while (stack.length > 0) {
    const cur = stack.shift()!;
    if (cur.namespaceURI === aknNs && cur.localName === localName) {
      return cur;
    }
    stack.unshift(...Array.from(cur.children));
  }
  return undefined;
}

function classifyFragmentReason(
  el: Element,
  effectiveAknNs: string
): PreservedXmlFragment['reason'] {
  if (el.namespaceURI !== effectiveAknNs) {
    return 'external_namespace';
  }
  return 'unsupported_standard_element';
}

function stripOuterParens(text: string): string {
  return text.trim().replace(/^[（(]/, '').replace(/[）)]$/, '').trim();
}

function parseBranchFromEid(eid: string | null, marker: 'art_' | 'item_' | ContainerLevel): {
  isBranch: boolean;
  manualBranch?: string;
} {
  if (!eid) return { isBranch: false };

  if (marker === 'art_') {
    const match = eid.match(/(?:^|__)art_(\d+(?:__\d+)*)$/);
    if (match && match[1].includes('__')) {
      const parts = match[1].split('__').slice(1);
      return { isBranch: true, manualBranch: parts.join('_') };
    }
    return { isBranch: false };
  }

  if (marker === 'item_') {
    const match = eid.match(/__item_([^_]+(?:_[^_]+)*)$/);
    if (match && match[1].includes('_')) {
      const parts = match[1].split('_').slice(1);
      return { isBranch: true, manualBranch: parts.join('_') };
    }
    return { isBranch: false };
  }

  const aknPrefix = marker.slice(0, 4);
  const regex = new RegExp(`(?:^|__)${aknPrefix}_(\\d+(?:__\\d+)*)$`);
  const match = eid.match(regex);
  if (match && match[1].includes('__')) {
    const parts = match[1].split('__').slice(1);
    return { isBranch: true, manualBranch: parts.join('_') };
  }
  return { isBranch: false };
}

/** インポート時の集計(インライン保持・変更追跡・改正指示)。 */
interface ImportStats {
  preservedInlineCount: number;
  /** 変更追跡 <ins>/<del> を含む本文の数(LEOS の変更追跡と同じ AKN 要素)。 */
  trackedChangeCount: number;
  /** 改正指示 <mod>/<quotedStructure>/<quotedText> を含む本文の数。 */
  amendmentMarkupCount: number;
}

const TRACKED_DELETE = 'del';
const TRACKED_TAGS = new Set(['ins', 'del']);
const AMENDMENT_TAGS = new Set(['mod', 'quotedStructure', 'quotedText']);

function hasInlineLocalName(nodes: InlineXmlNode[], names: Set<string>): boolean {
  return nodes.some((n) => n.kind === 'element' && (names.has(n.localName) || hasInlineLocalName(n.children, names)));
}

/**
 * 編集用の本文テキスト。変更追跡の削除(<del>)は「受け入れ後」の文章に含めない。
 * 元の <ins>/<del> 構造は inlineNodes に残り、本文を編集しない限りそのまま再出力される。
 */
function collectInlineNodesPlainText(nodes: InlineXmlNode[]): string {
  return nodes
    .map((n) => {
      if (n.kind === 'text') return n.text;
      if (n.localName === TRACKED_DELETE) return '';
      return collectInlineNodesPlainText(n.children);
    })
    .join('');
}

function trimBlockContainerBoundaryPadding(nodes: InlineXmlNode[]): InlineXmlNode[] {
  const result = nodes.map((n) => ({ ...n }));
  while (result.length > 0) {
    const first = result[0];
    if (first.kind !== 'text') break;
    const trimmedStart = first.text.replace(/^[ \t]*\r?\n[ \t]*/, '');
    if (trimmedStart.length === 0) {
      result.shift();
    } else {
      result[0] = { kind: 'text', text: trimmedStart };
      break;
    }
  }
  while (result.length > 0) {
    const lastIdx = result.length - 1;
    const last = result[lastIdx];
    if (last.kind !== 'text') break;
    const trimmedEnd = last.text.replace(/[ \t]*\r?\n[ \t]*$/, '');
    if (trimmedEnd.length === 0) {
      result.pop();
    } else {
      result[lastIdx] = { kind: 'text', text: trimmedEnd };
      break;
    }
  }
  return result;
}

function convertDomChildrenToInlineNodes(
  parent: Element,
  effectiveAknNs: string
): { nodes: InlineXmlNode[]; hasElement: boolean } {
  const nodes: InlineXmlNode[] = [];
  let hasElement = false;

  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === 3 || child.nodeType === 4) {
      // Preserve mixed-content text / CDATA whitespace verbatim (normalize CRLF -> LF)
      const raw = (child.nodeValue ?? '').replace(/\r\n?/g, '\n');
      if (raw.length > 0) {
        nodes.push({ kind: 'text', text: raw });
      }
      continue;
    }

    if (child.nodeType === 1) {
      const el = child as Element;
      hasElement = true;
      const attributes: Record<string, string> = {};
      for (const attr of Array.from(el.attributes)) {
        if (attr.name === 'xmlns' && el.namespaceURI === effectiveAknNs) {
          continue;
        }
        attributes[attr.name] = attr.value;
      }
      const nested = convertDomChildrenToInlineNodes(el, effectiveAknNs);
      nodes.push({
        kind: 'element',
        tagName: el.tagName,
        localName: el.localName,
        namespaceUri: el.namespaceURI || undefined,
        attributes: Object.keys(attributes).length > 0 ? attributes : undefined,
        children: nested.nodes,
      });
    }
  }

  return { nodes, hasElement };
}

function extractInlineTextAndNodes(
  containerEl: Element | undefined,
  effectiveAknNs: string
): {
  text: string;
  inlineNodes?: InlineXmlNode[];
  inlineSnapshotText?: string;
  hasInlineElements: boolean;
  hasTrackedChanges?: boolean;
  hasAmendmentMarkup?: boolean;
} {
  if (!containerEl) {
    return { text: '', hasInlineElements: false };
  }
  const rawResult = convertDomChildrenToInlineNodes(containerEl, effectiveAknNs);
  const nodes = trimBlockContainerBoundaryPadding(rawResult.nodes);
  const rawPlainText = collectInlineNodesPlainText(nodes);
  const plainText = rawResult.hasElement ? rawPlainText : rawPlainText.trim();

  if (!rawResult.hasElement || nodes.length === 0) {
    return { text: plainText, hasInlineElements: false };
  }

  return {
    text: plainText,
    inlineNodes: nodes,
    inlineSnapshotText: plainText,
    hasInlineElements: true,
    hasTrackedChanges: hasInlineLocalName(nodes, TRACKED_TAGS),
    hasAmendmentMarkup: hasInlineLocalName(nodes, AMENDMENT_TAGS),
  };
}

function parseBlockListItems(
  listEl: Element,
  aknNs: string,
  stats: ImportStats,
  warnings: string[]
): ItemNode[] {
  const itemEls = getDirectChildrenByAknName(listEl, 'item', aknNs);
  return itemEls.map((itemEl) => {
    const itemEid = itemEl.getAttribute('eId');
    const isDeleted = itemEl.getAttribute('status') === 'removed';
    const branchInfo = parseBranchFromEid(itemEid, 'item_');

    let extracted: ReturnType<typeof extractInlineTextAndNodes> = {
      text: '',
      hasInlineElements: false,
    };

    const directP = getFirstDirectAknChild(itemEl, 'p', aknNs);
    const directContent = getFirstDirectAknChild(itemEl, 'content', aknNs);
    if (directP) {
      extracted = extractInlineTextAndNodes(directP, aknNs);
    } else if (directContent) {
      const innerP = getFirstDirectAknChild(directContent, 'p', aknNs);
      extracted = extractInlineTextAndNodes(innerP || directContent, aknNs);
    } else {
      const cloneTexts: string[] = [];
      for (const child of Array.from(itemEl.children)) {
        const isSkippedAkn =
          child.namespaceURI === aknNs &&
          (child.localName === 'num' || child.localName === 'blockList' || child.localName === 'list');
        if (!isSkippedAkn) {
          cloneTexts.push((child.textContent ?? '').trim());
        }
      }
      extracted = { text: cloneTexts.join(''), hasInlineElements: false };
    }

    if (!isDeleted && extracted.hasInlineElements) {
      stats.preservedInlineCount += 1;
      if (extracted.hasTrackedChanges) stats.trackedChangeCount += 1;
      if (extracted.hasAmendmentMarkup) stats.amendmentMarkupCount += 1;
    }

    const nestedBlockList =
      getFirstDirectAknChild(itemEl, 'blockList', aknNs) ||
      getFirstDirectAknChild(itemEl, 'list', aknNs);
    if (getFirstDirectAknChild(itemEl, 'list', aknNs)) {
      warnings.push(
        `箇条書き要素 <list>（${itemEid || 'item'}）を検出し、<blockList> 互換として読み込みました。`
      );
    }

    const children = nestedBlockList
      ? parseBlockListItems(nestedBlockList, aknNs, stats, warnings)
      : [];

    return {
      id: makeId('item'),
      content: isDeleted ? '' : extracted.text,
      inlineNodes: !isDeleted ? extracted.inlineNodes : undefined,
      inlineSnapshotText: !isDeleted ? extracted.inlineSnapshotText : undefined,
      isBranch: branchInfo.isBranch || undefined,
      manualBranch: branchInfo.manualBranch,
      isDeleted: isDeleted || undefined,
      children,
    };
  });
}

function parseParagraphElement(
  paraEl: Element,
  aknNs: string,
  preserved: PreservedXmlFragment[],
  stats: ImportStats,
  warnings: string[]
): ParagraphNode {
  const paraEid = paraEl.getAttribute('eId') || undefined;
  const isDeleted = paraEl.getAttribute('status') === 'removed';
  const contentEl = getFirstDirectAknChild(paraEl, 'content', aknNs);

  let extracted: ReturnType<typeof extractInlineTextAndNodes> = {
    text: '',
    hasInlineElements: false,
  };
  let items: ItemNode[] = [];

  if (contentEl) {
    const blockListEl = getFirstDirectAknChild(contentEl, 'blockList', aknNs);
    const legacyListEl = getFirstDirectAknChild(contentEl, 'list', aknNs);
    if (blockListEl) {
      const introEl = getFirstDirectAknChild(blockListEl, 'listIntroduction', aknNs);
      extracted = extractInlineTextAndNodes(introEl, aknNs);
      items = parseBlockListItems(blockListEl, aknNs, stats, warnings);
    } else if (legacyListEl) {
      warnings.push(
        `<content> 直下の非推奨 <list> 要素（${paraEid || 'paragraph'}）を <blockList> 互換として取り込みました。`
      );
      const introEl =
        getFirstDirectAknChild(legacyListEl, 'intro', aknNs) ||
        getFirstDirectAknChild(legacyListEl, 'listIntroduction', aknNs);
      extracted = extractInlineTextAndNodes(introEl, aknNs);
      items = parseBlockListItems(legacyListEl, aknNs, stats, warnings);
    } else {
      const pEl = getFirstDirectAknChild(contentEl, 'p', aknNs);
      extracted = extractInlineTextAndNodes(pEl || contentEl, aknNs);
    }
  } else {
    const introEl = getFirstDirectAknChild(paraEl, 'intro', aknNs);
    const directList =
      getFirstDirectAknChild(paraEl, 'list', aknNs) ||
      getFirstDirectAknChild(paraEl, 'blockList', aknNs);
    if (directList) {
      const introP = introEl ? getFirstDirectAknChild(introEl, 'p', aknNs) || introEl : undefined;
      extracted = extractInlineTextAndNodes(introP, aknNs);
      items = parseBlockListItems(directList, aknNs, stats, warnings);
    } else {
      const directP = getFirstDirectAknChild(paraEl, 'p', aknNs);
      extracted = extractInlineTextAndNodes(directP, aknNs);
    }
  }

  for (const child of Array.from(paraEl.children)) {
    const isKnownAkn =
      child.namespaceURI === aknNs &&
      ['num', 'heading', 'content', 'intro', 'list', 'blockList', 'p'].includes(child.localName);
    if (!isKnownAkn) {
      preserved.push({
        id: makeId('frag'),
        context: 'paragraph',
        parentEid: paraEid,
        preservationScope: 'metadata_fallback',
        tagName: child.tagName,
        namespaceUri: child.namespaceURI || undefined,
        reason: classifyFragmentReason(child, aknNs),
        rawXml: serializeElementXml(child),
      });
      warnings.push(
        `項内の未対応ブロック要素 <${child.tagName}>（${paraEid || 'paragraph'}）をメタデータ領域へ退避保持しました。`
      );
    }
  }

  const isEffectiveDeleted = isDeleted && extracted.text === '削除';
  if (!isEffectiveDeleted && extracted.hasInlineElements) {
    stats.preservedInlineCount += 1;
    if (extracted.hasTrackedChanges) stats.trackedChangeCount += 1;
    if (extracted.hasAmendmentMarkup) stats.amendmentMarkupCount += 1;
  }

  return {
    id: makeId('para'),
    content: isEffectiveDeleted ? '' : extracted.text,
    inlineNodes: !isEffectiveDeleted ? extracted.inlineNodes : undefined,
    inlineSnapshotText: !isEffectiveDeleted ? extracted.inlineSnapshotText : undefined,
    isDeleted: isDeleted || undefined,
    items,
  };
}

function parseSemanticRoleFromAttr(refersTo: string | null): ArticleSemanticRole | undefined {
  if (!refersTo) return undefined;
  const clean = refersTo.replace(/^#/, '');
  if (clean === 'definition' || clean === 'delegation' || clean === 'penalty') {
    return clean;
  }
  return undefined;
}

function parseArticleElement(
  artEl: Element,
  aknNs: string,
  preserved: PreservedXmlFragment[],
  stats: ImportStats,
  warnings: string[],
  eidToNodeId: Map<string, string>
): ArticleNode {
  const artEid = artEl.getAttribute('eId');
  const artId = makeId('art');
  if (artEid) {
    eidToNodeId.set(artEid, artId);
  }

  const headingEl = getFirstDirectAknChild(artEl, 'heading', aknNs);
  const caption = headingEl ? stripOuterParens(headingEl.textContent ?? '') : '';
  const isDeleted = artEl.getAttribute('status') === 'removed';
  const semanticRole = parseSemanticRoleFromAttr(artEl.getAttribute('refersTo'));
  const branchInfo = parseBranchFromEid(artEid, 'art_');

  const paraEls = getDirectChildrenByAknName(artEl, 'paragraph', aknNs);
  const paragraphs =
    paraEls.length > 0
      ? paraEls.map((pEl) => parseParagraphElement(pEl, aknNs, preserved, stats, warnings))
      : [{ id: makeId('para'), content: '', items: [] }];

  for (const child of Array.from(artEl.children)) {
    const isKnown = child.namespaceURI === aknNs && KNOWN_ARTICLE_CHILD_TAGS.has(child.localName);
    if (!isKnown) {
      preserved.push({
        id: makeId('frag'),
        context: 'article',
        parentEid: artEid || undefined,
        preservationScope: 'metadata_fallback',
        tagName: child.tagName,
        namespaceUri: child.namespaceURI || undefined,
        reason: classifyFragmentReason(child, aknNs),
        rawXml: serializeElementXml(child),
      });
      warnings.push(
        `条文内の未対応要素 <${child.tagName}>（${artEid || caption || 'article'}）をメタデータ領域へ退避保持しました。`
      );
    }
  }

  return {
    kind: 'article',
    id: artId,
    caption,
    semanticRole,
    isBranch: branchInfo.isBranch || undefined,
    manualBranch: branchInfo.manualBranch,
    isDeleted: isDeleted || undefined,
    paragraphs,
  };
}

function stripLeadingContainerNum(title: string): string {
  return title
    .replace(/^第[一二三四五六七八九十百千0-9]+(編|章|節|款|目)(の[一二三四五六七八九十0-9]+)?[\s　]*/, '')
    .trim();
}

function parseTableElement(
  tableEl: Element,
  aknNs: string,
  title: string,
  fallbackIdx: number
): AppendixTable {
  const headers: string[] = [];
  const rows: string[][] = [];

  const theadEl = getFirstDirectAknChild(tableEl, 'thead', aknNs);
  if (theadEl) {
    const tr = getFirstDirectAknChild(theadEl, 'tr', aknNs);
    if (tr) {
      for (const cell of Array.from(tr.children)) {
        if (cell.namespaceURI === aknNs && (cell.localName === 'th' || cell.localName === 'td')) {
          headers.push((cell.textContent ?? '').trim());
        }
      }
    }
  }

  const tbodyEl = getFirstDirectAknChild(tableEl, 'tbody', aknNs);
  const rowContainers = tbodyEl
    ? getDirectChildrenByAknName(tbodyEl, 'tr', aknNs)
    : getDirectChildrenByAknName(tableEl, 'tr', aknNs);

  for (const tr of rowContainers) {
    const thCells = Array.from(tr.children).filter(
      (c) => c.namespaceURI === aknNs && c.localName === 'th'
    );
    const tdCells = Array.from(tr.children).filter(
      (c) => c.namespaceURI === aknNs && c.localName === 'td'
    );
    if (headers.length === 0 && thCells.length > 0 && tdCells.length === 0) {
      thCells.forEach((th) => headers.push((th.textContent ?? '').trim()));
      continue;
    }
    const rowCells = Array.from(tr.children)
      .filter((c) => c.namespaceURI === aknNs && (c.localName === 'td' || c.localName === 'th'))
      .map((c) => (c.textContent ?? '').trim());
    if (rowCells.length > 0) {
      rows.push(rowCells);
    }
  }

  return {
    id: makeId('appdx'),
    title: title || `別表第${fallbackIdx}`,
    headers: headers.length > 0 ? headers : ['項目', '内容'],
    rows,
  };
}

function parseDocumentKindFromUri(workUri: string, nameAttr: string | null): DocumentKind {
  if (workUri.includes('/guideline/')) return 'guideline';
  if (workUri.includes('/circular/')) return 'circular';
  if (workUri.includes('/ordinance/')) return 'ordinance';
  if (workUri.includes('/law/')) return 'law';
  if (nameAttr === 'guideline') return 'guideline';
  return 'regulation';
}

function inferEraFromDate(isoDate: string): { era: EraType; year: number } {
  const y = parseInt((isoDate || '').slice(0, 4), 10);
  if (!Number.isFinite(y)) return { era: 'Reiwa', year: 1 };
  if (y >= 2019) return { era: 'Reiwa', year: Math.max(1, y - 2018) };
  if (y >= 1989) return { era: 'Heisei', year: Math.max(1, y - 1988) };
  return { era: 'Showa', year: Math.max(1, y - 1925) };
}

/**
 * Safely check if an XML string looks like an OASIS Akoma Ntoso document.
 */
export function isAkomaNtosoXml(xmlText: string): boolean {
  const stripped = xmlText.replace(/^\uFEFF/, '').trim();
  if (!stripped.startsWith('<')) return false;
  return /<(?:\w+:)?akomaNtoso[\s>]/i.test(stripped);
}

/**
 * Import an Akoma Ntoso 3.0 / 3.1 XML string into a RegulaDraft LegalDocument.
 * Enforces strict namespace & version validation (Option B compatibility for ns/akn/3.1),
 * preserves inline markup directly on paragraphs/items without duplicate fragment storage,
 * and tracks restorable body/conclusions fragments vs metadata fallbacks.
 */
export function parseAkomaNtosoXmlToDocument(xmlText: string): {
  doc: LegalDocument;
  report: XmlImportReport;
} {
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error(
      '外部実体参照等のセキュリティリスク回避のため、DOCTYPE / ENTITY 宣言を含む XML は読み込めません。'
    );
  }

  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  if (xmlDoc.querySelector('parsererror')) {
    throw new Error(
      'XML の構文解析に失敗しました。整形式の Akoma Ntoso XML ファイルを選択してください。'
    );
  }

  const rootEl = xmlDoc.documentElement;
  if (!rootEl || rootEl.localName !== 'akomaNtoso') {
    throw new Error(
      'ルート要素が <akomaNtoso> ではありません。Akoma Ntoso XML 形式であることを確認してください。'
    );
  }

  const rootNs = rootEl.namespaceURI;
  if (rootNs !== AKN_NAMESPACE_30 && rootNs !== AKN_NAMESPACE_31_DRAFT) {
    throw new Error(
      `ルート要素 <akomaNtoso> の名前空間が Akoma Ntoso 3.0/3.1 ではありません（検出値: ${rootNs ?? '名前空間なし'}）。正しい OASIS Akoma Ntoso XML か確認してください。`
    );
  }
  const effectiveAknNs = rootNs;

  const warnings: string[] = [];
  if (effectiveAknNs === AKN_NAMESPACE_31_DRAFT) {
    warnings.push(
      `仕様書 Conformance 条項記載の名前空間（${AKN_NAMESPACE_31_DRAFT}）を 3.1 プロファイル互換として読み込みました。AGENTS.md §5.3 に基づき、再出力時の名前空間は ${AKN_NAMESPACE_30} となります。`
    );
  }

  const verAttrRaw = rootEl.getAttribute('version');
  let targetVersion: AkomaNtosoVersion;
  if (verAttrRaw !== null && verAttrRaw.trim() !== '') {
    const parsedVer = normalizeAknVersion(verAttrRaw.trim());
    if (!parsedVer) {
      throw new Error(
        `ルート要素 <akomaNtoso> の version 属性値 "${verAttrRaw}" は非対応です（許容値: "3.0" / "3.1"）。`
      );
    }
    targetVersion = parsedVer;
  } else {
    targetVersion = effectiveAknNs === AKN_NAMESPACE_31_DRAFT ? '3.1' : '3.0';
  }

  const preserved: PreservedXmlFragment[] = [];
  const rootChildren = Array.from(rootEl.children);
  const docTypeEl = rootChildren[0];
  if (!docTypeEl) {
    throw new Error('<akomaNtoso> 内に文書要素（<act>, <doc> 等）が見つかりません。');
  }
  if (docTypeEl.namespaceURI !== effectiveAknNs) {
    throw new Error(
      `文書型要素 <${docTypeEl.tagName}> の名前空間（${docTypeEl.namespaceURI ?? 'なし'}）がルート名前空間（${effectiveAknNs}）と一致しません。`
    );
  }
  if (docTypeEl.localName !== 'act') {
    warnings.push(
      `文書型要素 <${docTypeEl.localName}> を汎用規程文書として取り込みました（出力時は <act> となります）。`
    );
  }

  for (let i = 1; i < rootChildren.length; i += 1) {
    const extra = rootChildren[i];
    preserved.push({
      id: makeId('frag'),
      context: 'other',
      preservationScope: 'metadata_fallback',
      tagName: extra.tagName,
      namespaceUri: extra.namespaceURI || undefined,
      reason: classifyFragmentReason(extra, effectiveAknNs),
      rawXml: serializeElementXml(extra),
    });
    warnings.push(`ルート直下の要素 <${extra.tagName}> をメタデータ領域へ退避保持しました。`);
  }

  const metaEl = getFirstDirectAknChild(docTypeEl, 'meta', effectiveAknNs);
  const prefaceEl = getFirstDirectAknChild(docTypeEl, 'preface', effectiveAknNs);
  const preambleEl = getFirstDirectAknChild(docTypeEl, 'preamble', effectiveAknNs);
  const bodyEl =
    getFirstDirectAknChild(docTypeEl, 'body', effectiveAknNs) ||
    getFirstDirectAknChild(docTypeEl, 'mainBody', effectiveAknNs);
  const attachmentsEl = getFirstDirectAknChild(docTypeEl, 'attachments', effectiveAknNs);

  for (const child of Array.from(docTypeEl.children)) {
    const isKnownTop =
      child.namespaceURI === effectiveAknNs &&
      ['meta', 'preface', 'preamble', 'body', 'mainBody', 'attachments'].includes(child.localName);
    if (!isKnownTop) {
      const isConclusions =
        child.namespaceURI === effectiveAknNs && child.localName === 'conclusions';
      preserved.push({
        id: makeId('frag'),
        context: isConclusions ? 'conclusions' : 'other',
        preservationScope: isConclusions ? 'structural_restorable' : 'metadata_fallback',
        tagName: child.tagName,
        namespaceUri: child.namespaceURI || undefined,
        reason: classifyFragmentReason(child, effectiveAknNs),
        rawXml: serializeElementXml(child),
      });
      warnings.push(
        isConclusions
          ? `<${child.tagName}> は編集非対応ですが、再出力時に元の配置へ復元可能な XML 断片として保持しました。`
          : `要素 <${child.tagName}> は編集画面未対応のためメタデータ領域へ退避保持しました。`
      );
    }
  }

  // --- Parse <meta> ---
  const today = new Date().toISOString().slice(0, 10);
  let title = '';
  let lawNum = '';
  let kind: DocumentKind = 'regulation';
  let pubDate = today;
  let effDate = today;
  let department = '規程管理部門';
  let status: DocumentLifecycleStatus = 'active';
  let structureProfileId: string | undefined;
  let regulationSystem: string | undefined;
  let documentCategory: string | undefined;
  let importedAnnotations: Annotation[] | undefined;
  let stylePresetId: StyleConfig['presetId'] = 'corporate_standard';
  let branchStartFrom: 1 | 2 = 2;
  let omitFirstParagraphNum = true;
  let detectedTargetVersion: AkomaNtosoVersion = targetVersion;

  const entities: DefinedEntity[] = [];
  const defLinks = new Map<string, string>();
  const importedPreservedFromProp: PreservedXmlFragment[] = [];

  if (metaEl) {
    for (const child of Array.from(metaEl.children)) {
      const isKnownMeta =
        child.namespaceURI === effectiveAknNs && KNOWN_META_TAGS.has(child.localName);
      if (!isKnownMeta) {
        preserved.push({
          id: makeId('frag'),
          context: 'meta',
          preservationScope: 'metadata_fallback',
          tagName: child.tagName,
          namespaceUri: child.namespaceURI || undefined,
          reason: classifyFragmentReason(child, effectiveAknNs),
          rawXml: serializeElementXml(child),
        });
        warnings.push(`<meta> 内の <${child.tagName}> をメタデータ領域へ退避保持しました。`);
      }
    }

    const idEl = getFirstDirectAknChild(metaEl, 'identification', effectiveAknNs);
    if (idEl) {
      const workEl = getFirstDirectAknChild(idEl, 'FRBRWork', effectiveAknNs);
      const exprEl = getFirstDirectAknChild(idEl, 'FRBRExpression', effectiveAknNs);
      if (workEl) {
        const workUri =
          getFirstDirectAknChild(workEl, 'FRBRuri', effectiveAknNs)?.getAttribute('value') || '';
        kind = parseDocumentKindFromUri(workUri, docTypeEl.getAttribute('name'));
        const wDate = getFirstDirectAknChild(workEl, 'FRBRdate', effectiveAknNs)?.getAttribute('date');
        if (wDate) pubDate = wDate;
        const wNum =
          getFirstDirectAknChild(workEl, 'FRBRnumber', effectiveAknNs)?.getAttribute('value');
        if (wNum) lawNum = wNum;
      }
      if (exprEl) {
        const eDate =
          getFirstDirectAknChild(exprEl, 'FRBRdate', effectiveAknNs)?.getAttribute('date');
        if (eDate) effDate = eDate;
      }
    }

    const classEl = getFirstDirectAknChild(metaEl, 'classification', effectiveAknNs);
    if (classEl) {
      const keywords = getDirectChildrenByAknName(classEl, 'keyword', effectiveAknNs);
      const titleKw = keywords.find(
        (kw) => kw.getAttribute('dictionary') === '#companyRegulations'
      );
      if (titleKw?.getAttribute('showAs')) {
        title = titleKw.getAttribute('showAs') || '';
      }
    }

    const lifecycleEl = getFirstDirectAknChild(metaEl, 'lifecycle', effectiveAknNs);
    if (lifecycleEl) {
      const eventRefs = getDirectChildrenByAknName(lifecycleEl, 'eventRef', effectiveAknNs);
      if (eventRefs.some((ev) => ev.getAttribute('type') === 'repeal')) {
        status = 'repealed';
      } else if (eventRefs.some((ev) => ev.getAttribute('type') === 'amendment')) {
        status = 'under_revision';
      }
    }

    const analysisEl = getFirstDirectAknChild(metaEl, 'analysis', effectiveAknNs);
    if (analysisEl) {
      const defsEl = getFirstDirectAknChild(analysisEl, 'definitions', effectiveAknNs);
      if (defsEl) {
        for (const defEl of getDirectChildrenByAknName(defsEl, 'definition', effectiveAknNs)) {
          const ref = (defEl.getAttribute('refersTo') || '').replace(/^#/, '');
          const headHref = getFirstDirectAknChild(
            defEl,
            'definitionHead',
            effectiveAknNs
          )?.getAttribute('href');
          if (ref && headHref) {
            defLinks.set(ref, headHref.replace(/^#/, ''));
          }
        }
      }
    }

    const refsEl = getFirstDirectAknChild(metaEl, 'references', effectiveAknNs);
    if (refsEl) {
      for (const child of Array.from(refsEl.children)) {
        if (child.namespaceURI !== effectiveAknNs) continue;
        const eId = child.getAttribute('eId') || '';
        const showAs = child.getAttribute('showAs') || '';
        if (eId === 'author' && showAs) {
          department = showAs;
          continue;
        }
        if (
          !eId ||
          ['reguladraft', 'author', 'ro_1', 'lexSecurityFramework', 'companyRegulations', 'definition', 'delegation', 'penalty'].includes(
            eId
          )
        ) {
          continue;
        }
        if (child.localName === 'TLCRole') {
          entities.push({
            id: eId,
            name: showAs || eId,
            kind: 'role',
            definitionText: `${showAs || eId}（XMLインポート）`,
          });
        } else if (child.localName === 'TLCOrganization') {
          entities.push({
            id: eId,
            name: showAs || eId,
            kind: 'organization',
            definitionText: `${showAs || eId}（XMLインポート）`,
          });
        } else if (child.localName === 'TLCTerm') {
          entities.push({
            id: eId,
            name: showAs || eId,
            kind: 'term',
            definitionText: `${showAs || eId}（XMLインポート）`,
          });
        } else if (child.localName === 'TLCConcept') {
          entities.push({
            id: eId,
            name: showAs || eId,
            kind: 'concept',
            definitionText: `${showAs || eId}（XMLインポート）`,
          });
        }
      }
    }

    const propEl = getFirstDirectAknChild(metaEl, 'proprietary', effectiveAknNs);
    if (propEl) {
      for (const child of Array.from(propEl.children)) {
        const isRegulaDraftNs =
          child.namespaceURI === REGULADRAFT_NS_31 || child.namespaceURI === REGULADRAFT_NS_30;
        if (!isRegulaDraftNs) {
          preserved.push({
            id: makeId('frag'),
            context: 'proprietary',
            preservationScope: 'metadata_fallback',
            tagName: child.tagName,
            namespaceUri: child.namespaceURI || undefined,
            reason:
              child.namespaceURI === effectiveAknNs ? 'proprietary_extension' : 'external_namespace',
            rawXml: serializeElementXml(child),
          });
          continue;
        }

        const ln = child.localName;
        const txt = (child.textContent ?? '').trim();
        if (ln === 'aknStandardVersion') {
          if (txt.startsWith('3.0') || txt.includes('v1.0')) detectedTargetVersion = '3.0';
          else if (txt.startsWith('3.1') || txt.includes('v2.0')) detectedTargetVersion = '3.1';
        } else if (ln === 'stylePreset' && txt in STYLE_PRESETS) {
          stylePresetId = txt as StyleConfig['presetId'];
        } else if (ln === 'branchStartFrom') {
          branchStartFrom = txt === '1' ? 1 : 2;
        } else if (ln === 'omitFirstParagraphNum') {
          omitFirstParagraphNum = txt !== 'false';
        } else if (ln === 'structureProfile' && txt in STRUCTURE_PROFILES) {
          structureProfileId = txt;
        } else if (ln === 'regulationSystem' && txt) {
          regulationSystem = txt;
        } else if (ln === 'documentCategory' && txt) {
          documentCategory = txt;
        } else if (ln === 'annotations') {
          const parsed = parseAnnotationFile(child.textContent ?? '');
          if (parsed.ok) {
            importedAnnotations = parsed.file.annotations;
            warnings.push(`レビュー注釈 ${parsed.file.annotations.length} 件を読み込みました。`);
          } else {
            warnings.push(`<proprietary> 内のレビュー注釈を読み込めませんでした(${parsed.error})。`);
          }
        } else if (ln === 'preservedFragments') {
          for (const fragEl of Array.from(child.children)) {
            const isFragEl =
              (fragEl.namespaceURI === REGULADRAFT_NS_31 ||
                fragEl.namespaceURI === REGULADRAFT_NS_30) &&
              fragEl.localName === 'preservedFragment';
            if (isFragEl) {
              const rawXml = (fragEl.textContent ?? '').trim();
              if (rawXml) {
                const siblingRaw = fragEl.getAttribute('siblingIndex');
                const siblingParsed =
                  siblingRaw !== null && siblingRaw !== '' ? Number.parseInt(siblingRaw, 10) : undefined;
                const scopeAttr = fragEl.getAttribute('preservationScope');
                importedPreservedFromProp.push({
                  id: fragEl.getAttribute('id') || makeId('frag'),
                  context:
                    (fragEl.getAttribute('context') as PreservedXmlFragment['context']) || 'other',
                  parentEid: fragEl.getAttribute('parentEid') || undefined,
                  targetNodeId: fragEl.getAttribute('targetNodeId') || undefined,
                  siblingIndex: Number.isFinite(siblingParsed) ? siblingParsed : undefined,
                  anchorEid: fragEl.getAttribute('anchorEid') || undefined,
                  preservationScope:
                    scopeAttr === 'structural_restorable' || scopeAttr === 'metadata_fallback'
                      ? scopeAttr
                      : undefined,
                  tagName: fragEl.getAttribute('tagName') || 'unknown',
                  namespaceUri: fragEl.getAttribute('namespaceUri') || undefined,
                  reason:
                    (fragEl.getAttribute('reason') as PreservedXmlFragment['reason']) ||
                    'proprietary_extension',
                  rawXml,
                });
              }
            }
          }
        } else if (ln !== 'schemaVersion') {
          preserved.push({
            id: makeId('frag'),
            context: 'proprietary',
            preservationScope: 'metadata_fallback',
            tagName: child.tagName,
            namespaceUri: child.namespaceURI || undefined,
            reason: 'proprietary_extension',
            rawXml: serializeElementXml(child),
          });
        }
      }
    }
  }

  // --- Parse <preface> ---
  if (prefaceEl) {
    const docTitleEl = findFirstDescendantAkn(prefaceEl, 'docTitle', effectiveAknNs);
    if (docTitleEl?.textContent?.trim()) {
      title = docTitleEl.textContent.trim();
    }
    const docNumberEl = findFirstDescendantAkn(prefaceEl, 'docNumber', effectiveAknNs);
    if (docNumberEl?.textContent?.trim()) {
      lawNum = docNumberEl.textContent.trim();
    }
    const docDateEl = findFirstDescendantAkn(prefaceEl, 'docDate', effectiveAknNs);
    const docDateAttr = docDateEl?.getAttribute('date');
    if (docDateAttr) pubDate = docDateAttr;
  }

  // --- Parse <preamble> ---
  let enactingFormula = '';
  let preamble = '';
  if (preambleEl) {
    const formulaEl = getFirstDirectAknChild(preambleEl, 'formula', effectiveAknNs);
    if (formulaEl) {
      enactingFormula = (formulaEl.textContent ?? '').trim();
    }
    const pEls = getDirectChildrenByAknName(preambleEl, 'p', effectiveAknNs);
    preamble = pEls
      .map((p) => (p.textContent ?? '').trim())
      .filter(Boolean)
      .join('\n');
  }

  // --- Parse <body> / <mainBody> ---
  const eidToNodeId = new Map<string, string>();
  const provisions: ProvisionNode[] = [];
  const supplProvisions: SupplProvisionBlock[] = [];
  const appendices: AppendixTable[] = [];
  let importedArticlesCount = 0;
  let importedContainersCount = 0;
  const stats: ImportStats = { preservedInlineCount: 0, trackedChangeCount: 0, amendmentMarkupCount: 0 };

  const parseContainerChild = (
    el: Element,
    parentTargetNodeId: string | undefined,
    siblingIndex: number
  ): ProvisionNode | null => {
    if (el.namespaceURI === effectiveAknNs) {
      const level = AKN_TAG_TO_CONTAINER_LEVEL[el.localName];
      if (level) {
        importedContainersCount += 1;
        const containerId = makeId(level);
        const eid = el.getAttribute('eId');
        if (eid) {
          eidToNodeId.set(eid, containerId);
        }
        const branch = parseBranchFromEid(eid, level);
        const headingEl = getFirstDirectAknChild(el, 'heading', effectiveAknNs);
        const numEl = getFirstDirectAknChild(el, 'num', effectiveAknNs);
        const rawTitle = (headingEl?.textContent ?? numEl?.textContent ?? '').trim();
        const children: ProvisionNode[] = [];
        for (const sub of Array.from(el.children)) {
          if (
            sub.namespaceURI === effectiveAknNs &&
            (sub.localName === 'heading' || sub.localName === 'num')
          ) {
            continue;
          }
          const parsedSub = parseContainerChild(sub, containerId, children.length);
          if (parsedSub) children.push(parsedSub);
        }
        return {
          kind: 'container',
          id: containerId,
          level,
          title: stripLeadingContainerNum(rawTitle) || rawTitle || '無題の区分',
          isBranch: branch.isBranch || undefined,
          manualBranch: branch.manualBranch,
          children,
        } satisfies ContainerNode;
      }

      if (el.localName === 'article') {
        importedArticlesCount += 1;
        return parseArticleElement(
          el,
          effectiveAknNs,
          preserved,
          stats,
          warnings,
          eidToNodeId
        );
      }

      if (el.localName === 'hcontainer') {
        importedContainersCount += 1;
        const containerId = makeId('section');
        const eid = el.getAttribute('eId');
        if (eid) {
          eidToNodeId.set(eid, containerId);
        }
        const headingEl = getFirstDirectAknChild(el, 'heading', effectiveAknNs);
        const children: ProvisionNode[] = [];
        for (const sub of Array.from(el.children)) {
          if (
            sub.namespaceURI === effectiveAknNs &&
            (sub.localName === 'heading' || sub.localName === 'num')
          ) {
            continue;
          }
          const parsedSub = parseContainerChild(sub, containerId, children.length);
          if (parsedSub) children.push(parsedSub);
        }
        warnings.push(
          `汎用コンテナ <hcontainer name="${el.getAttribute('name') || ''}"> を「節」として取り込みました。`
        );
        return {
          kind: 'container',
          id: containerId,
          level: 'section',
          title: (headingEl?.textContent ?? el.getAttribute('name') ?? '区分').trim(),
          children,
        };
      }
    }

    const parentEid = el.parentElement?.getAttribute('eId') || undefined;
    preserved.push({
      id: makeId('frag'),
      context: 'body',
      parentEid,
      targetNodeId: parentTargetNodeId,
      siblingIndex,
      preservationScope: 'structural_restorable',
      tagName: el.tagName,
      namespaceUri: el.namespaceURI || undefined,
      reason: classifyFragmentReason(el, effectiveAknNs),
      rawXml: serializeElementXml(el),
    });
    warnings.push(
      `未対応の構造要素 <${el.tagName}>（${parentEid || 'body'}）を元位置復元可能な XML 断片として保持しました。`
    );
    return null;
  };

  if (bodyEl) {
    for (const child of Array.from(bodyEl.children)) {
      if (child.namespaceURI === effectiveAknNs && child.localName === 'transitional') {
        const headingEl = getFirstDirectAknChild(child, 'heading', effectiveAknNs);
        const supplTitle = (headingEl?.textContent ?? '').trim() || '附則';
        const articles = getDirectChildrenByAknName(child, 'article', effectiveAknNs).map((aEl) => {
          importedArticlesCount += 1;
          return parseArticleElement(
            aEl,
            effectiveAknNs,
            preserved,
            stats,
            warnings,
            eidToNodeId
          );
        });
        const paragraphs = getDirectChildrenByAknName(child, 'paragraph', effectiveAknNs).map(
          (pEl) => parseParagraphElement(pEl, effectiveAknNs, preserved, stats, warnings)
        );
        supplProvisions.push({
          id: makeId('suppl'),
          title: supplTitle,
          articles,
          paragraphs,
        });
      } else if (child.namespaceURI === effectiveAknNs && child.localName === 'schedule') {
        const schTitle = (
          getFirstDirectAknChild(child, 'heading', effectiveAknNs)?.textContent ?? ''
        ).trim();
        const tableEl = findFirstDescendantAkn(child, 'table', effectiveAknNs);
        if (tableEl) {
          appendices.push(parseTableElement(tableEl, effectiveAknNs, schTitle, appendices.length + 1));
        } else {
          preserved.push({
            id: makeId('frag'),
            context: 'body',
            parentEid: 'body',
            siblingIndex: provisions.length,
            preservationScope: 'structural_restorable',
            tagName: child.tagName,
            namespaceUri: child.namespaceURI || undefined,
            reason: 'unsupported_standard_element',
            rawXml: serializeElementXml(child),
          });
          warnings.push(
            `<schedule>（${schTitle || '表なし'}）を元位置復元可能な XML 断片として保持しました。`
          );
        }
      } else if (child.namespaceURI === effectiveAknNs && child.localName === 'paragraph') {
        const pEid = child.getAttribute('eId');
        if (pEid !== 'para_empty') {
          const parsedPara = parseParagraphElement(
            child,
            effectiveAknNs,
            preserved,
            stats,
            warnings
          );
          provisions.push({
            kind: 'article',
            id: makeId('art'),
            caption: '',
            paragraphs: [parsedPara],
          });
          importedArticlesCount += 1;
        }
      } else if (
        child.namespaceURI === effectiveAknNs &&
        (KNOWN_STANDARD_BODY_TAGS.has(child.localName) || child.localName === 'hcontainer')
      ) {
        const node = parseContainerChild(child, undefined, provisions.length);
        if (node) provisions.push(node);
      } else {
        preserved.push({
          id: makeId('frag'),
          context: 'body',
          parentEid: 'body',
          siblingIndex: provisions.length,
          preservationScope: 'structural_restorable',
          tagName: child.tagName,
          namespaceUri: child.namespaceURI || undefined,
          reason: classifyFragmentReason(child, effectiveAknNs),
          rawXml: serializeElementXml(child),
        });
        warnings.push(
          `<body> 内の未対応要素 <${child.tagName}> を元位置復元可能な XML 断片として保持しました。`
        );
      }
    }
  }

  // --- Parse <attachments> (AKN 3.0 appendices) ---
  if (attachmentsEl) {
    for (const attEl of getDirectChildrenByAknName(attachmentsEl, 'attachment', effectiveAknNs)) {
      const docEl = getFirstDirectAknChild(attEl, 'doc', effectiveAknNs);
      const mainBodyEl = docEl
        ? getFirstDirectAknChild(docEl, 'mainBody', effectiveAknNs)
        : undefined;
      const tableEl = mainBodyEl
        ? findFirstDescendantAkn(mainBodyEl, 'table', effectiveAknNs)
        : undefined;
      if (tableEl) {
        const titleEl = mainBodyEl
          ? findFirstDescendantAkn(mainBodyEl, 'docTitle', effectiveAknNs)
          : undefined;
        const attTitle = (titleEl?.textContent ?? '').trim();
        appendices.push(
          parseTableElement(tableEl, effectiveAknNs, attTitle, appendices.length + 1)
        );
      } else {
        preserved.push({
          id: makeId('frag'),
          context: 'attachments',
          parentEid: attEl.getAttribute('eId') || undefined,
          preservationScope: 'metadata_fallback',
          tagName: attEl.tagName,
          namespaceUri: attEl.namespaceURI || undefined,
          reason: 'unsupported_standard_element',
          rawXml: serializeElementXml(attEl),
        });
        warnings.push(`<attachment>（テーブル外構造）をメタデータ領域へ退避保持しました。`);
      }
    }
  }

  // Re-attach preserved fragments previously exported inside <reguladraft:preservedFragments>
  for (const propFrag of importedPreservedFromProp) {
    const remappedTarget =
      propFrag.parentEid && propFrag.parentEid !== 'body'
        ? eidToNodeId.get(propFrag.parentEid) ?? propFrag.targetNodeId
        : propFrag.targetNodeId;
    preserved.push({
      ...propFrag,
      targetNodeId: remappedTarget,
    });
  }

  // Resolve definition links back to imported article IDs
  for (const ent of entities) {
    const targetEid = defLinks.get(ent.id);
    if (targetEid) {
      const mappedArtId = eidToNodeId.get(targetEid);
      if (mappedArtId) ent.definedArticleId = mappedArtId;
    }
  }

  const baseStyle = structuredClone(
    STYLE_PRESETS[stylePresetId]?.config ?? STYLE_PRESETS.corporate_standard.config
  );
  baseStyle.branchStartFrom = branchStartFrom;
  baseStyle.omitFirstParagraphNum = omitFirstParagraphNum;

  const eraInfo = inferEraFromDate(pubDate);
  const lawType: LawType =
    kind === 'guideline'
      ? 'Guideline'
      : kind === 'circular'
      ? 'Circular'
      : 'CorporateRegulation';

  const doc: LegalDocument = {
    id: makeId('doc'),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    profileId: structureProfileId,
    meta: {
      title: title || 'Akoma Ntoso 取込文書',
      lawNum,
      kind,
      lawType,
      era: eraInfo.era,
      year: eraInfo.year,
      num: lawNum || '1',
      promulgationDate: pubDate,
      effectiveDate: effDate,
      department,
      language: 'ja',
      enactingFormula,
    },
    style: baseStyle,
    preamble,
    provisions,
    supplProvisions,
    appendices,
    entities: entities.length > 0 ? entities : undefined,
    status,
    regulationSystem,
    documentCategory,
    annotations: importedAnnotations,
    preservedXmlFragments: preserved.length > 0 ? preserved : undefined,
    updatedAt: new Date().toISOString(),
  };

  const validation = validateAkomaNtosoDetailed(xmlText, doc, detectedTargetVersion);
  if (validation.schemaRuleErrors > 0) {
    warnings.unshift(
      `内蔵 AKN 構造チェックで ${validation.schemaRuleErrors} 件の構造規則エラーが検出されました（互換補完で読込済み）。`
    );
  }

  const restorableFragmentsCount = preserved.filter(
    (f) => f.preservationScope === 'structural_restorable'
  ).length;
  const metadataFallbackFragmentsCount = preserved.length - restorableFragmentsCount;

  if (stats.trackedChangeCount > 0) {
    warnings.push(
      `変更追跡 <ins>/<del> を含む本文が ${stats.trackedChangeCount} 箇所あります。編集画面には削除分を除いた(受け入れ後の)文章を表示します。本文を編集すると、その箇所の変更追跡の記録(誰がいつ変えたか)は失われます。`
    );
  }
  if (stats.amendmentMarkupCount > 0) {
    warnings.push(
      `改正指示 <mod>/<quotedStructure>/<quotedText> を含む本文が ${stats.amendmentMarkupCount} 箇所あります。RegulaDraft は改正指示を構造として編集できません(対応外)。未編集であればそのまま再出力しますが、編集すると構造は文章に置き換わります。`
    );
  }

  const report: XmlImportReport = {
    importedAt: new Date().toISOString(),
    sourceFormat: detectedTargetVersion === '3.1' ? 'akn_3_1' : 'akn_3_0',
    detectedNamespaceUri: effectiveAknNs,
    detectedVersionAttr: verAttrRaw || undefined,
    importedArticlesCount,
    importedContainersCount,
    importedEntitiesCount: entities.length,
    preservedFragmentsCount: preserved.length,
    restorableFragmentsCount,
    metadataFallbackFragmentsCount,
    preservedInlineCount: stats.preservedInlineCount,
    trackedChangeCount: stats.trackedChangeCount,
    amendmentMarkupCount: stats.amendmentMarkupCount,
    warnings,
    schemaIssues: validation.issues,
  };

  doc.lastXmlImportReport = report;

  return { doc, report };
}
