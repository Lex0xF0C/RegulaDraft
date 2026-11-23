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
  type ItemNode,
  type LawType,
  type LegalDocument,
  type ParagraphNode,
  type PreservedXmlFragment,
  type ProvisionNode,
  type StyleConfig,
  type SupplProvisionBlock,
  type XmlImportReport,
} from '../types/legal';
import { STYLE_PRESETS } from './numbering';
import { AKN_NAMESPACE_30, validateAkomaNtosoDetailed } from './xmlAkomaNtoso';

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

const KNOWN_INLINE_SAFE_TAGS = new Set([
  'role',
  'term',
  'organization',
  'entity',
  'concept',
  'span',
  'b',
  'i',
  'u',
]);

const BUILTIN_REF_IDS = new Set([
  'reguladraft',
  'author',
  'ro_1',
  'lexSecurityFramework',
  'companyRegulations',
  'definition',
  'delegation',
  'penalty',
]);

function serializeElementXml(el: Element): string {
  try {
    return new XMLSerializer().serializeToString(el);
  } catch {
    return el.outerHTML || `<${el.tagName} />`;
  }
}

function getDirectChildrenByLocalName(parent: Element, localName: string): Element[] {
  return Array.from(parent.children).filter((c) => c.localName === localName);
}

function getFirstDirectChild(parent: Element, localName: string): Element | undefined {
  return Array.from(parent.children).find((c) => c.localName === localName);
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

function extractInlineTextAndPreserveUnknown(
  containerEl: Element | undefined,
  parentEid: string | undefined,
  preserved: PreservedXmlFragment[],
  warnings: string[]
): string {
  if (!containerEl) return '';
  for (const child of Array.from(containerEl.children)) {
    if (!KNOWN_INLINE_SAFE_TAGS.has(child.localName)) {
      const isExternalNs =
        Boolean(child.namespaceURI) &&
        child.namespaceURI !== AKN_NAMESPACE_30 &&
        !child.namespaceURI?.endsWith('/ns/akn/3.1');
      preserved.push({
        id: makeId('frag'),
        context: 'paragraph',
        parentEid,
        tagName: child.tagName,
        namespaceUri: child.namespaceURI || undefined,
        reason: isExternalNs ? 'external_namespace' : 'unsupported_standard_element',
        rawXml: serializeElementXml(child),
      });
      warnings.push(
        `インライン要素 <${child.tagName}>（${parentEid || '本文'}）はプレーンテキスト化しつつ XML 断片として保持しました。`
      );
    }
  }
  return (containerEl.textContent ?? '').replace(/\s*\n\s*/g, '').trim();
}

function parseBlockListItems(
  listEl: Element,
  preserved: PreservedXmlFragment[],
  warnings: string[]
): ItemNode[] {
  const itemEls = getDirectChildrenByLocalName(listEl, 'item');
  return itemEls.map((itemEl) => {
    const itemEid = itemEl.getAttribute('eId');
    const isDeleted = itemEl.getAttribute('status') === 'removed';
    const branchInfo = parseBranchFromEid(itemEid, 'item_');

    let content = '';
    const directP = getFirstDirectChild(itemEl, 'p');
    const directContent = getFirstDirectChild(itemEl, 'content');
    if (directP) {
      content = extractInlineTextAndPreserveUnknown(
        directP,
        itemEid || undefined,
        preserved,
        warnings
      );
    } else if (directContent) {
      const innerP = getFirstDirectChild(directContent, 'p');
      content = extractInlineTextAndPreserveUnknown(
        innerP || directContent,
        itemEid || undefined,
        preserved,
        warnings
      );
    } else {
      const cloneTexts: string[] = [];
      for (const child of Array.from(itemEl.children)) {
        if (child.localName !== 'num' && child.localName !== 'blockList' && child.localName !== 'list') {
          cloneTexts.push((child.textContent ?? '').trim());
        }
      }
      content = cloneTexts.join('');
    }

    const nestedBlockList =
      getFirstDirectChild(itemEl, 'blockList') || getFirstDirectChild(itemEl, 'list');
    if (getFirstDirectChild(itemEl, 'list')) {
      warnings.push(
        `箇条書き要素 <list>（${itemEid || 'item'}）を検出し、<blockList> 互換として読み込みました。`
      );
    }

    const children = nestedBlockList
      ? parseBlockListItems(nestedBlockList, preserved, warnings)
      : [];

    return {
      id: makeId('item'),
      content: isDeleted ? '' : content,
      isBranch: branchInfo.isBranch || undefined,
      manualBranch: branchInfo.manualBranch,
      isDeleted: isDeleted || undefined,
      children,
    };
  });
}

function parseParagraphElement(
  paraEl: Element,
  preserved: PreservedXmlFragment[],
  warnings: string[]
): ParagraphNode {
  const paraEid = paraEl.getAttribute('eId') || undefined;
  const isDeleted = paraEl.getAttribute('status') === 'removed';
  const contentEl = getFirstDirectChild(paraEl, 'content');

  let content = '';
  let items: ItemNode[] = [];

  if (contentEl) {
    const blockListEl = getFirstDirectChild(contentEl, 'blockList');
    const legacyListEl = getFirstDirectChild(contentEl, 'list');
    if (blockListEl) {
      const introEl = getFirstDirectChild(blockListEl, 'listIntroduction');
      content = extractInlineTextAndPreserveUnknown(introEl, paraEid, preserved, warnings);
      items = parseBlockListItems(blockListEl, preserved, warnings);
    } else if (legacyListEl) {
      warnings.push(
        `<content> 直下の非推奨 <list> 要素（${paraEid || 'paragraph'}）を <blockList> 互換として取り込みました。`
      );
      const introEl = getFirstDirectChild(legacyListEl, 'intro') || getFirstDirectChild(legacyListEl, 'listIntroduction');
      content = extractInlineTextAndPreserveUnknown(introEl, paraEid, preserved, warnings);
      items = parseBlockListItems(legacyListEl, preserved, warnings);
    } else {
      const pEl = getFirstDirectChild(contentEl, 'p');
      content = extractInlineTextAndPreserveUnknown(
        pEl || contentEl,
        paraEid,
        preserved,
        warnings
      );
    }
  } else {
    const introEl = getFirstDirectChild(paraEl, 'intro');
    const directList = getFirstDirectChild(paraEl, 'list') || getFirstDirectChild(paraEl, 'blockList');
    if (directList) {
      const introP = introEl ? getFirstDirectChild(introEl, 'p') || introEl : undefined;
      content = extractInlineTextAndPreserveUnknown(introP, paraEid, preserved, warnings);
      items = parseBlockListItems(directList, preserved, warnings);
    } else {
      const directP = getFirstDirectChild(paraEl, 'p');
      content = extractInlineTextAndPreserveUnknown(directP, paraEid, preserved, warnings);
    }
  }

  for (const child of Array.from(paraEl.children)) {
    if (!['num', 'heading', 'content', 'intro', 'list', 'blockList', 'p'].includes(child.localName)) {
      preserved.push({
        id: makeId('frag'),
        context: 'paragraph',
        parentEid: paraEid,
        tagName: child.tagName,
        namespaceUri: child.namespaceURI || undefined,
        reason:
          child.namespaceURI && child.namespaceURI !== AKN_NAMESPACE_30
            ? 'external_namespace'
            : 'unsupported_standard_element',
        rawXml: serializeElementXml(child),
      });
    }
  }

  return {
    id: makeId('para'),
    content: isDeleted && content === '削除' ? '' : content,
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
  preserved: PreservedXmlFragment[],
  warnings: string[],
  eidToArtId: Map<string, string>
): ArticleNode {
  const artEid = artEl.getAttribute('eId');
  const artId = makeId('art');
  if (artEid) {
    eidToArtId.set(artEid, artId);
  }

  const headingEl = getFirstDirectChild(artEl, 'heading');
  const caption = headingEl ? stripOuterParens(headingEl.textContent ?? '') : '';
  const isDeleted = artEl.getAttribute('status') === 'removed';
  const semanticRole = parseSemanticRoleFromAttr(artEl.getAttribute('refersTo'));
  const branchInfo = parseBranchFromEid(artEid, 'art_');

  const paraEls = getDirectChildrenByLocalName(artEl, 'paragraph');
  const paragraphs =
    paraEls.length > 0
      ? paraEls.map((pEl) => parseParagraphElement(pEl, preserved, warnings))
      : [{ id: makeId('para'), content: '', items: [] }];

  for (const child of Array.from(artEl.children)) {
    if (!KNOWN_ARTICLE_CHILD_TAGS.has(child.localName)) {
      preserved.push({
        id: makeId('frag'),
        context: 'article',
        parentEid: artEid || undefined,
        tagName: child.tagName,
        namespaceUri: child.namespaceURI || undefined,
        reason:
          child.namespaceURI && child.namespaceURI !== AKN_NAMESPACE_30
            ? 'external_namespace'
            : 'unsupported_standard_element',
        rawXml: serializeElementXml(child),
      });
      warnings.push(
        `条文内の未対応要素 <${child.tagName}>（${artEid || caption || 'article'}）をメタデータ領域に保持しました。`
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

function parseTableElement(tableEl: Element, title: string, fallbackIdx: number): AppendixTable {
  const headers: string[] = [];
  const rows: string[][] = [];

  const theadEl = getFirstDirectChild(tableEl, 'thead');
  if (theadEl) {
    const tr = getFirstDirectChild(theadEl, 'tr');
    if (tr) {
      for (const cell of Array.from(tr.children)) {
        if (cell.localName === 'th' || cell.localName === 'td') {
          headers.push((cell.textContent ?? '').trim());
        }
      }
    }
  }

  const tbodyEl = getFirstDirectChild(tableEl, 'tbody');
  const rowContainers = tbodyEl
    ? getDirectChildrenByLocalName(tbodyEl, 'tr')
    : getDirectChildrenByLocalName(tableEl, 'tr');

  for (const tr of rowContainers) {
    const thCells = Array.from(tr.children).filter((c) => c.localName === 'th');
    const tdCells = Array.from(tr.children).filter((c) => c.localName === 'td');
    if (headers.length === 0 && thCells.length > 0 && tdCells.length === 0) {
      thCells.forEach((th) => headers.push((th.textContent ?? '').trim()));
      continue;
    }
    const rowCells = Array.from(tr.children)
      .filter((c) => c.localName === 'td' || c.localName === 'th')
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
 * Preserves unrecognized or external-namespace elements inside `doc.preservedXmlFragments`.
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

  const warnings: string[] = [];
  const preserved: PreservedXmlFragment[] = [];

  const verAttr = rootEl.getAttribute('version') || undefined;
  const targetVersion: AkomaNtosoVersion = verAttr === '3.1' ? '3.1' : verAttr ? '3.0' : '3.0';

  const rootChildren = Array.from(rootEl.children);
  const docTypeEl = rootChildren[0];
  if (!docTypeEl) {
    throw new Error('<akomaNtoso> 内に文書要素（<act>, <doc> 等）が見つかりません。');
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
      tagName: extra.tagName,
      namespaceUri: extra.namespaceURI || undefined,
      reason: 'unsupported_standard_element',
      rawXml: serializeElementXml(extra),
    });
    warnings.push(`ルート直下の要素 <${extra.tagName}> をメタデータ領域に保持しました。`);
  }

  const metaEl = getFirstDirectChild(docTypeEl, 'meta');
  const prefaceEl = getFirstDirectChild(docTypeEl, 'preface');
  const preambleEl = getFirstDirectChild(docTypeEl, 'preamble');
  const bodyEl =
    getFirstDirectChild(docTypeEl, 'body') || getFirstDirectChild(docTypeEl, 'mainBody');
  const attachmentsEl = getFirstDirectChild(docTypeEl, 'attachments');

  // Preserve unrecognized top-level sections inside <act>/<doc>
  for (const child of Array.from(docTypeEl.children)) {
    if (
      !['meta', 'preface', 'preamble', 'body', 'mainBody', 'attachments'].includes(child.localName)
    ) {
      const ctx: PreservedXmlFragment['context'] =
        child.localName === 'conclusions' ? 'conclusions' : 'other';
      preserved.push({
        id: makeId('frag'),
        context: ctx,
        tagName: child.tagName,
        namespaceUri: child.namespaceURI || undefined,
        reason:
          child.namespaceURI && child.namespaceURI !== AKN_NAMESPACE_30
            ? 'external_namespace'
            : 'unsupported_standard_element',
        rawXml: serializeElementXml(child),
      });
      warnings.push(`要素 <${child.tagName}> は編集画面未対応のため XML 断片として保持しました。`);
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
  let regulationSystem: string | undefined;
  let documentCategory: string | undefined;
  let stylePresetId: StyleConfig['presetId'] = 'corporate_standard';
  let branchStartFrom: 1 | 2 = 2;
  let omitFirstParagraphNum = true;
  let detectedTargetVersion: AkomaNtosoVersion = targetVersion;

  const entities: DefinedEntity[] = [];
  const defLinks = new Map<string, string>(); // entityId -> headHref (#art_X)

  if (metaEl) {
    for (const child of Array.from(metaEl.children)) {
      if (!KNOWN_META_TAGS.has(child.localName)) {
        preserved.push({
          id: makeId('frag'),
          context: 'meta',
          tagName: child.tagName,
          namespaceUri: child.namespaceURI || undefined,
          reason: 'unsupported_standard_element',
          rawXml: serializeElementXml(child),
        });
        warnings.push(`<meta> 内の <${child.tagName}> をメタデータ領域に保持しました。`);
      }
    }

    const idEl = getFirstDirectChild(metaEl, 'identification');
    if (idEl) {
      const workEl = getFirstDirectChild(idEl, 'FRBRWork');
      const exprEl = getFirstDirectChild(idEl, 'FRBRExpression');
      if (workEl) {
        const workUri = getFirstDirectChild(workEl, 'FRBRuri')?.getAttribute('value') || '';
        kind = parseDocumentKindFromUri(workUri, docTypeEl.getAttribute('name'));
        const wDate = getFirstDirectChild(workEl, 'FRBRdate')?.getAttribute('date');
        if (wDate) pubDate = wDate;
        const wNum = getFirstDirectChild(workEl, 'FRBRnumber')?.getAttribute('value');
        if (wNum) lawNum = wNum;
      }
      if (exprEl) {
        const eDate = getFirstDirectChild(exprEl, 'FRBRdate')?.getAttribute('date');
        if (eDate) effDate = eDate;
      }
    }

    const classEl = getFirstDirectChild(metaEl, 'classification');
    if (classEl) {
      const keywords = getDirectChildrenByLocalName(classEl, 'keyword');
      const titleKw = keywords.find(
        (kw) => kw.getAttribute('dictionary') === '#companyRegulations'
      );
      if (titleKw?.getAttribute('showAs')) {
        title = titleKw.getAttribute('showAs') || '';
      }
    }

    const lifecycleEl = getFirstDirectChild(metaEl, 'lifecycle');
    if (lifecycleEl) {
      const eventRefs = getDirectChildrenByLocalName(lifecycleEl, 'eventRef');
      if (eventRefs.some((ev) => ev.getAttribute('type') === 'repeal')) {
        status = 'repealed';
      } else if (eventRefs.some((ev) => ev.getAttribute('type') === 'amendment')) {
        status = 'under_revision';
      }
    }

    const analysisEl = getFirstDirectChild(metaEl, 'analysis');
    if (analysisEl) {
      const defsEl = getFirstDirectChild(analysisEl, 'definitions');
      if (defsEl) {
        for (const defEl of getDirectChildrenByLocalName(defsEl, 'definition')) {
          const ref = (defEl.getAttribute('refersTo') || '').replace(/^#/, '');
          const headHref = getFirstDirectChild(defEl, 'definitionHead')?.getAttribute('href');
          if (ref && headHref) {
            defLinks.set(ref, headHref.replace(/^#/, ''));
          }
        }
      }
    }

    const refsEl = getFirstDirectChild(metaEl, 'references');
    if (refsEl) {
      for (const child of Array.from(refsEl.children)) {
        const eId = child.getAttribute('eId') || '';
        const showAs = child.getAttribute('showAs') || '';
        if (eId === 'author' && showAs) {
          department = showAs;
          continue;
        }
        if (!eId || BUILTIN_REF_IDS.has(eId)) continue;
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

    const propEl = getFirstDirectChild(metaEl, 'proprietary');
    if (propEl) {
      for (const child of Array.from(propEl.children)) {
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
        } else if (ln === 'regulationSystem' && txt) {
          regulationSystem = txt;
        } else if (ln === 'documentCategory' && txt) {
          documentCategory = txt;
        } else if (ln === 'preservedFragments') {
          for (const fragEl of Array.from(child.children)) {
            if (fragEl.localName === 'preservedFragment') {
              const rawXml = (fragEl.textContent ?? '').trim();
              if (rawXml) {
                preserved.push({
                  id: fragEl.getAttribute('id') || makeId('frag'),
                  context: (fragEl.getAttribute('context') as PreservedXmlFragment['context']) || 'other',
                  parentEid: fragEl.getAttribute('parentEid') || undefined,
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
    const docTitleEl = prefaceEl.getElementsByTagNameNS('*', 'docTitle')[0];
    if (docTitleEl?.textContent?.trim()) {
      title = docTitleEl.textContent.trim();
    }
    const docNumberEl = prefaceEl.getElementsByTagNameNS('*', 'docNumber')[0];
    if (docNumberEl?.textContent?.trim()) {
      lawNum = docNumberEl.textContent.trim();
    }
    const docDateEl = prefaceEl.getElementsByTagNameNS('*', 'docDate')[0];
    const docDateAttr = docDateEl?.getAttribute('date');
    if (docDateAttr) pubDate = docDateAttr;
  }

  // --- Parse <preamble> ---
  let enactingFormula = '';
  let preamble = '';
  if (preambleEl) {
    const formulaEl = getFirstDirectChild(preambleEl, 'formula');
    if (formulaEl) {
      enactingFormula = (formulaEl.textContent ?? '').trim();
    }
    const pEls = getDirectChildrenByLocalName(preambleEl, 'p');
    preamble = pEls
      .map((p) => (p.textContent ?? '').trim())
      .filter(Boolean)
      .join('\n');
  }

  // --- Parse <body> / <mainBody> ---
  const eidToArtId = new Map<string, string>();
  const provisions: ProvisionNode[] = [];
  const supplProvisions: SupplProvisionBlock[] = [];
  const appendices: AppendixTable[] = [];
  let importedArticlesCount = 0;
  let importedContainersCount = 0;

  const parseContainerChild = (el: Element): ProvisionNode | null => {
    const level = AKN_TAG_TO_CONTAINER_LEVEL[el.localName];
    if (level) {
      importedContainersCount += 1;
      const eid = el.getAttribute('eId');
      const branch = parseBranchFromEid(eid, level);
      const headingEl = getFirstDirectChild(el, 'heading');
      const numEl = getFirstDirectChild(el, 'num');
      const rawTitle = (headingEl?.textContent ?? numEl?.textContent ?? '').trim();
      const children: ProvisionNode[] = [];
      for (const sub of Array.from(el.children)) {
        if (sub.localName === 'heading' || sub.localName === 'num') continue;
        const parsedSub = parseContainerChild(sub);
        if (parsedSub) children.push(parsedSub);
      }
      return {
        kind: 'container',
        id: makeId(level),
        level,
        title: stripLeadingContainerNum(rawTitle) || rawTitle || '無題の区分',
        isBranch: branch.isBranch || undefined,
        manualBranch: branch.manualBranch,
        children,
      } satisfies ContainerNode;
    }

    if (el.localName === 'article') {
      importedArticlesCount += 1;
      return parseArticleElement(el, preserved, warnings, eidToArtId);
    }

    if (el.localName === 'hcontainer') {
      importedContainersCount += 1;
      const headingEl = getFirstDirectChild(el, 'heading');
      const children: ProvisionNode[] = [];
      for (const sub of Array.from(el.children)) {
        if (sub.localName === 'heading' || sub.localName === 'num') continue;
        const parsedSub = parseContainerChild(sub);
        if (parsedSub) children.push(parsedSub);
      }
      warnings.push(
        `汎用コンテナ <hcontainer name="${el.getAttribute('name') || ''}"> を「節」として取り込みました。`
      );
      return {
        kind: 'container',
        id: makeId('section'),
        level: 'section',
        title: (headingEl?.textContent ?? el.getAttribute('name') ?? '区分').trim(),
        children,
      };
    }

    preserved.push({
      id: makeId('frag'),
      context: 'body',
      parentEid: el.parentElement?.getAttribute('eId') || undefined,
      tagName: el.tagName,
      namespaceUri: el.namespaceURI || undefined,
      reason:
        el.namespaceURI && el.namespaceURI !== AKN_NAMESPACE_30
          ? 'external_namespace'
          : 'unsupported_standard_element',
      rawXml: serializeElementXml(el),
    });
    warnings.push(`未対応の構造要素 <${el.tagName}> をメタデータ領域に保持しました。`);
    return null;
  };

  if (bodyEl) {
    for (const child of Array.from(bodyEl.children)) {
      if (child.localName === 'transitional') {
        const headingEl = getFirstDirectChild(child, 'heading');
        const supplTitle = (headingEl?.textContent ?? '').trim() || '附則';
        const articles = getDirectChildrenByLocalName(child, 'article').map((aEl) => {
          importedArticlesCount += 1;
          return parseArticleElement(aEl, preserved, warnings, eidToArtId);
        });
        const paragraphs = getDirectChildrenByLocalName(child, 'paragraph').map((pEl) =>
          parseParagraphElement(pEl, preserved, warnings)
        );
        supplProvisions.push({
          id: makeId('suppl'),
          title: supplTitle,
          articles,
          paragraphs,
        });
      } else if (child.localName === 'schedule') {
        const schTitle = (getFirstDirectChild(child, 'heading')?.textContent ?? '').trim();
        const tableEl = child.getElementsByTagNameNS('*', 'table')[0];
        if (tableEl) {
          appendices.push(parseTableElement(tableEl, schTitle, appendices.length + 1));
        } else {
          preserved.push({
            id: makeId('frag'),
            context: 'body',
            parentEid: child.getAttribute('eId') || undefined,
            tagName: child.tagName,
            namespaceUri: child.namespaceURI || undefined,
            reason: 'unsupported_standard_element',
            rawXml: serializeElementXml(child),
          });
          warnings.push(`<schedule>（${schTitle || '表なし'}）を XML 断片として保持しました。`);
        }
      } else if (child.localName === 'paragraph') {
        const pEid = child.getAttribute('eId');
        if (pEid !== 'para_empty') {
          const parsedPara = parseParagraphElement(child, preserved, warnings);
          provisions.push({
            kind: 'article',
            id: makeId('art'),
            caption: '',
            paragraphs: [parsedPara],
          });
          importedArticlesCount += 1;
        }
      } else if (KNOWN_STANDARD_BODY_TAGS.has(child.localName) || child.localName === 'hcontainer') {
        const node = parseContainerChild(child);
        if (node) provisions.push(node);
      } else {
        preserved.push({
          id: makeId('frag'),
          context: 'body',
          parentEid: 'body',
          tagName: child.tagName,
          namespaceUri: child.namespaceURI || undefined,
          reason:
            child.namespaceURI && child.namespaceURI !== AKN_NAMESPACE_30
              ? 'external_namespace'
              : 'unsupported_standard_element',
          rawXml: serializeElementXml(child),
        });
        warnings.push(`<body> 内の未対応要素 <${child.tagName}> をメタデータ領域に保持しました。`);
      }
    }
  }

  // --- Parse <attachments> (AKN 3.0 appendices) ---
  if (attachmentsEl) {
    for (const attEl of getDirectChildrenByLocalName(attachmentsEl, 'attachment')) {
      const docEl = getFirstDirectChild(attEl, 'doc');
      const mainBodyEl = docEl ? getFirstDirectChild(docEl, 'mainBody') : undefined;
      const tableEl = mainBodyEl ? mainBodyEl.getElementsByTagNameNS('*', 'table')[0] : undefined;
      if (tableEl) {
        const titleEl = mainBodyEl?.getElementsByTagNameNS('*', 'docTitle')[0];
        const attTitle = (titleEl?.textContent ?? '').trim();
        appendices.push(parseTableElement(tableEl, attTitle, appendices.length + 1));
      } else {
        preserved.push({
          id: makeId('frag'),
          context: 'attachments',
          parentEid: attEl.getAttribute('eId') || undefined,
          tagName: attEl.tagName,
          namespaceUri: attEl.namespaceURI || undefined,
          reason: 'unsupported_standard_element',
          rawXml: serializeElementXml(attEl),
        });
        warnings.push(`<attachment>（テーブル外構造）を XML 断片として保持しました。`);
      }
    }
  }

  // Resolve definition links back to imported article IDs
  for (const ent of entities) {
    const targetEid = defLinks.get(ent.id);
    if (targetEid) {
      const mappedArtId = eidToArtId.get(targetEid);
      if (mappedArtId) ent.definedArticleId = mappedArtId;
    }
  }

  const baseStyle = structuredClone(
    STYLE_PRESETS[stylePresetId]?.config ?? STYLE_PRESETS.corporate_standard.config
  );
  baseStyle.branchStartFrom = branchStartFrom;
  baseStyle.omitFirstParagraphNum = omitFirstParagraphNum;

  const eraInfo = inferEraFromDate(pubDate);
  const lawType: LawType = kind === 'guideline' ? 'Guideline' : kind === 'circular' ? 'Circular' : 'CorporateRegulation';

  const doc: LegalDocument = {
    id: makeId('doc'),
    schemaVersion: CURRENT_SCHEMA_VERSION,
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
    preservedXmlFragments: preserved.length > 0 ? preserved : undefined,
    updatedAt: new Date().toISOString(),
  };

  const validation = validateAkomaNtosoDetailed(xmlText, doc, detectedTargetVersion);
  if (validation.schemaRuleErrors > 0) {
    warnings.unshift(
      `内蔵 AKN 構造チェックで ${validation.schemaRuleErrors} 件の構造規則エラーが検出されました（互換補完で読込済み）。`
    );
  }

  const report: XmlImportReport = {
    importedAt: new Date().toISOString(),
    sourceFormat: detectedTargetVersion === '3.1' ? 'akn_3_1' : 'akn_3_0',
    detectedVersionAttr: verAttr,
    importedArticlesCount,
    importedContainersCount,
    importedEntitiesCount: entities.length,
    preservedFragmentsCount: preserved.length,
    warnings,
    schemaIssues: validation.issues,
  };

  doc.lastXmlImportReport = report;

  return { doc, report };
}
