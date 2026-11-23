import type {
  ArticleNode,
  ContainerLevel,
  ItemNode,
  LegalDocument,
  ParagraphNode,
  ProvisionNode,
  SupplProvisionBlock,
} from '../types/legal';
import { STYLE_PRESETS } from './numbering';

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function getDirectChildrenByTag(parent: Element, tagName: string): Element[] {
  return Array.from(parent.children).filter((el) => el.tagName === tagName);
}

function extractSentencesText(el: Element | null): string {
  if (!el) return '';
  const sentences = Array.from(el.querySelectorAll(':scope > Sentence'));
  if (sentences.length > 0) {
    return sentences.map((s) => (s.textContent ?? '').trim()).join('');
  }
  return (el.textContent ?? '').trim();
}

function parseEGovSubitem(el: Element, depth: number): ItemNode {
  const subTag = depth === 0 ? 'Subitem1' : depth === 1 ? 'Subitem2' : 'Subitem3';
  const sentenceEl =
    el.querySelector(':scope > ItemSentence') ||
    el.querySelector(`:scope > ${el.tagName}Sentence`);
  const numAttr = el.getAttribute('Num') || '';
  const isBranch = numAttr.includes('_');
  const branchParts = numAttr.split('_').slice(1).join('_');
  const isDeleted = el.getAttribute('Delete') === 'true';

  const children =
    depth < 3
      ? getDirectChildrenByTag(el, subTag).map((child) => parseEGovSubitem(child, depth + 1))
      : [];

  return {
    id: makeId('item'),
    content: extractSentencesText(sentenceEl),
    isBranch,
    manualBranch: isBranch ? branchParts : undefined,
    isDeleted,
    children,
  };
}

function parseEGovParagraph(el: Element): ParagraphNode {
  const sentenceEl = el.querySelector(':scope > ParagraphSentence');
  const items = getDirectChildrenByTag(el, 'Item').map((it) => parseEGovSubitem(it, 0));
  return {
    id: makeId('para'),
    content: extractSentencesText(sentenceEl),
    items,
  };
}

function parseEGovArticle(el: Element): ArticleNode {
  const captionRaw = (el.querySelector(':scope > ArticleCaption')?.textContent ?? '').trim();
  const caption = captionRaw.replace(/^[（(]/, '').replace(/[）)]$/, '');
  const numAttr = el.getAttribute('Num') || '';
  const isBranch = numAttr.includes('_');
  const branchParts = numAttr.split('_').slice(1).join('_');
  const isDeleted = el.getAttribute('Delete') === 'true';
  const paragraphs = getDirectChildrenByTag(el, 'Paragraph').map(parseEGovParagraph);

  return {
    kind: 'article',
    id: makeId('art'),
    caption,
    isBranch,
    manualBranch: isBranch ? branchParts : undefined,
    isDeleted,
    paragraphs: paragraphs.length > 0 ? paragraphs : [{ id: makeId('para'), content: '', items: [] }],
  };
}

const TAG_TO_CONTAINER_LEVEL: Record<string, ContainerLevel> = {
  Part: 'part',
  Chapter: 'chapter',
  Section: 'section',
  Subsection: 'subsection',
  Division: 'division',
};

function stripLeadingContainerNumber(title: string): string {
  return title
    .replace(/^第[一二三四五六七八九十百千0-9]+(編|章|節|款|目)(の[一二三四五六七八九十0-9]+)?[\s　]*/, '')
    .trim();
}

function parseEGovProvisionChildren(parent: Element): ProvisionNode[] {
  const result: ProvisionNode[] = [];
  for (const child of Array.from(parent.children)) {
    const level = TAG_TO_CONTAINER_LEVEL[child.tagName];
    if (level) {
      const titleEl = child.querySelector(`:scope > ${child.tagName}Title`);
      const rawTitle = (titleEl?.textContent ?? '').trim();
      const numAttr = child.getAttribute('Num') || '';
      const isBranch = numAttr.includes('_');
      result.push({
        kind: 'container',
        id: makeId(level),
        level,
        title: stripLeadingContainerNumber(rawTitle) || rawTitle,
        isBranch,
        manualBranch: isBranch ? numAttr.split('_').slice(1).join('_') : undefined,
        children: parseEGovProvisionChildren(child),
      });
    } else if (child.tagName === 'Article') {
      result.push(parseEGovArticle(child));
    }
  }
  return result;
}

/**
 * Parse Japanese e-Gov Law XML (<Law>) into a LegalDocument for reference / external law citation lookup.
 */
export function parseEGovXmlToDocument(xmlText: string): LegalDocument {
  const parser = new DOMParser();
  const docXml = parser.parseFromString(xmlText, 'application/xml');
  if (docXml.querySelector('parsererror')) {
    throw new Error('XMLの構文解析に失敗しました。有効な e-Gov 法令XMLを選択してください。');
  }

  const lawEl = docXml.querySelector('Law');
  if (!lawEl) {
    throw new Error('<Law> 要素が見つかりませんでした。e-Gov 法令XML形式であることを確認してください。');
  }

  const lawNum = (lawEl.querySelector('LawNum')?.textContent ?? '').trim();
  const lawTitle = (lawEl.querySelector('LawBody > LawTitle')?.textContent ?? '').trim() || '読込法令';
  const enactStatement = (lawEl.querySelector('LawBody > EnactStatement')?.textContent ?? '').trim();
  const eraAttr = (lawEl.getAttribute('Era') || 'Reiwa') as LegalDocument['meta']['era'];
  const yearAttr = parseInt(lawEl.getAttribute('Year') || '1', 10) || 1;
  const numAttr = lawEl.getAttribute('Num') || '1';
  const lawTypeAttr = (lawEl.getAttribute('LawType') || 'Act') as LegalDocument['meta']['lawType'];

  const mainProvision = lawEl.querySelector('LawBody > MainProvision');
  const provisions = mainProvision ? parseEGovProvisionChildren(mainProvision) : [];

  const supplElements = getDirectChildrenByTag(lawEl.querySelector('LawBody') || lawEl, 'SupplProvision');
  const supplProvisions: SupplProvisionBlock[] = supplElements.map((suppl) => {
    const label = (suppl.querySelector(':scope > SupplProvisionLabel')?.textContent ?? '').trim() || '附則';
    const articles = getDirectChildrenByTag(suppl, 'Article').map(parseEGovArticle);
    const paragraphs = getDirectChildrenByTag(suppl, 'Paragraph').map(parseEGovParagraph);
    return {
      id: makeId('suppl'),
      title: label,
      amendLawNum: suppl.getAttribute('AmendLawNum') || undefined,
      articles,
      paragraphs,
    };
  });

  const today = new Date().toISOString().slice(0, 10);

  return {
    id: makeId('doc'),
    meta: {
      title: lawTitle,
      lawNum,
      kind: 'law',
      lawType: lawTypeAttr,
      era: eraAttr,
      year: yearAttr,
      num: numAttr,
      promulgationDate: today,
      effectiveDate: today,
      department: 'e-Gov法令データ（参照用）',
      language: 'ja',
      enactingFormula: enactStatement,
    },
    style: structuredClone(STYLE_PRESETS.egov_standard.config),
    preamble: '',
    provisions,
    supplProvisions,
    appendices: [],
    updatedAt: new Date().toISOString(),
  };
}
