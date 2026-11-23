import {
  type AkomaNtosoValidationSummary,
  type AkomaNtosoVersion,
  type ArticleNode,
  CURRENT_SCHEMA_VERSION,
  type ComputedNumberInfo,
  type ContainerNode,
  type ItemNode,
  type LegalDocument,
  type ParagraphNode,
  type ProvisionNode,
  type XmlValidationIssue,
} from '../types/legal';
import {
  CONTAINER_LEVEL_LABELS,
  computeDocumentNumbers,
  computeItemNumbers,
  flattenArticles,
  formatItemPrefix,
  formatNumberByStyle,
} from './numbering';
import { extractDefinedTerms, normalizeSemanticRole } from './xmlAudit';

export type { AkomaNtosoVersion };

export const AKN_NAMESPACE_30 = 'http://docs.oasis-open.org/legaldocml/ns/akn/3.0';
export const REGULADRAFT_NS_31 = 'https://github.com/Lex0xF0C/reguladraft/ns/2.0';
export const REGULADRAFT_NS_30 = 'https://github.com/Lex0xF0C/reguladraft/ns/1.0';

export function normalizeAknVersion(version?: string): AkomaNtosoVersion {
  if (version === '3.0' || version === '1.0') return '3.0';
  return '3.1';
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCdata(value: string): string {
  return value.replace(/\]\]>/g, ']]]]><![CDATA[>');
}

function indent(level: number): string {
  return '  '.repeat(level);
}

/**
 * Convert ISO YYYY-MM-DD to Japanese Imperial Era string (e.g., "令和6年4月1日")
 * for AKN 3.1 non-Gregorian calendar support
 */
export function toJapaneseImperialDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length < 3) return isoDate;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  if (isNaN(year) || isNaN(month) || isNaN(day)) return isoDate;

  // Reiwa began 2019-05-01
  if (year > 2019 || (year === 2019 && (month > 5 || (month === 5 && day >= 1)))) {
    const reiwaYear = year - 2018;
    const yearStr = reiwaYear === 1 ? '元' : String(reiwaYear);
    return `令和${yearStr}年${month}月${day}日`;
  }
  // Heisei began 1989-01-08
  if (year > 1989 || (year === 1989 && (month > 1 || (month === 1 && day >= 8)))) {
    const heiseiYear = year - 1988;
    const yearStr = heiseiYear === 1 ? '元' : String(heiseiYear);
    return `平成${yearStr}年${month}月${day}日`;
  }
  // Showa
  if (year >= 1926) {
    const showaYear = year - 1925;
    const yearStr = showaYear === 1 ? '元' : String(showaYear);
    return `昭和${yearStr}年${month}月${day}日`;
  }
  return `${year}年${month}月${day}日`;
}

function renderSemanticInline(
  text: string,
  doc: LegalDocument,
  version: AkomaNtosoVersion,
  eIdPrefix: string
): string {
  if (version !== '3.1' || !doc.entities || doc.entities.length === 0 || !text) {
    return escapeXml(text || '');
  }
  const entities = [...doc.entities]
    .filter((e) => e.name.trim().length > 0)
    .sort((a, b) => b.name.length - a.name.length);
  if (entities.length === 0) return escapeXml(text);

  const entityByEscapedName = new Map<string, (typeof entities)[number]>();
  const escapedPatterns: string[] = [];
  for (const ent of entities) {
    const escName = escapeXml(ent.name);
    if (!entityByEscapedName.has(escName)) {
      entityByEscapedName.set(escName, ent);
      escapedPatterns.push(escName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    }
  }
  if (escapedPatterns.length === 0) return escapeXml(text);

  const escapedText = escapeXml(text);
  const pattern = new RegExp(`(${escapedPatterns.join('|')})`, 'g');
  let seq = 0;
  return escapedText.replace(pattern, (matched) => {
    const ent = entityByEscapedName.get(matched);
    if (!ent) return matched;
    seq += 1;
    const tag = ent.kind === 'role' ? 'role' : ent.kind === 'organization' ? 'organization' : 'term';
    const inlineEid = `${eIdPrefix}__${tag}_${seq}`;
    return `<${tag} eId="${escapeXml(inlineEid)}" refersTo="#${escapeXml(ent.id)}">${matched}</${tag}>`;
  });
}

function renderItemXml(
  item: ItemNode,
  index: number,
  depth: number,
  parentEid: string,
  doc: LegalDocument,
  branchMap: Map<string, { base: number; branchChain: number[]; code: string }>,
  level: number,
  version: AkomaNtosoVersion
): string[] {
  const bState = branchMap.get(item.id);
  const code = bState ? bState.code : String(index + 1);
  const itemEid = `${parentEid}__item_${code}`;
  const prefix = formatItemPrefix(item, index, depth, doc.style, bState);
  const lines: string[] = [];
  const delAttr = item.isDeleted ? ' status="removed"' : '';

  lines.push(`${indent(level)}<item eId="${escapeXml(itemEid)}"${delAttr}>`);
  lines.push(`${indent(level + 1)}<num>${escapeXml(prefix)}</num>`);
  if (item.isDeleted) {
    lines.push(`${indent(level + 1)}<p>削除</p>`);
  } else {
    lines.push(`${indent(level + 1)}<p>${renderSemanticInline(item.content || '', doc, version, itemEid)}</p>`);
  }

  if (item.children.length > 0) {
    const childBranches = computeItemNumbers(item.children, doc.style.branchStartFrom);
    lines.push(`${indent(level + 1)}<blockList eId="${escapeXml(itemEid)}__list">`);
    item.children.forEach((child, idx) => {
      lines.push(
        ...renderItemXml(child, idx, depth + 1, itemEid, doc, childBranches, level + 2, version)
      );
    });
    lines.push(`${indent(level + 1)}</blockList>`);
  }

  lines.push(`${indent(level)}</item>`);
  return lines;
}

function renderParagraphXml(
  para: ParagraphNode,
  index: number,
  articleEid: string,
  doc: LegalDocument,
  level: number,
  version: AkomaNtosoVersion
): string[] {
  const paraNum = index + 1;
  const paraEid = `${articleEid}__para_${paraNum}`;
  const contentEid = `${paraEid}__content`;
  const lines: string[] = [];
  const numLabel =
    paraNum === 1 && doc.style.omitFirstParagraphNum
      ? ''
      : formatNumberByStyle(paraNum, doc.style.paragraphFormat);

  lines.push(`${indent(level)}<paragraph eId="${escapeXml(paraEid)}">`);
  if (numLabel) {
    lines.push(`${indent(level + 1)}<num>${escapeXml(numLabel)}</num>`);
  }

  lines.push(`${indent(level + 1)}<content eId="${escapeXml(contentEid)}">`);
  if (para.items.length > 0) {
    const itemBranches = computeItemNumbers(para.items, doc.style.branchStartFrom);
    lines.push(`${indent(level + 2)}<blockList eId="${escapeXml(paraEid)}__list">`);
    if (para.content.trim()) {
      lines.push(
        `${indent(level + 3)}<listIntroduction>${renderSemanticInline(
          para.content,
          doc,
          version,
          `${paraEid}__intro`
        )}</listIntroduction>`
      );
    }
    para.items.forEach((item, idx) => {
      lines.push(
        ...renderItemXml(item, idx, 0, paraEid, doc, itemBranches, level + 3, version)
      );
    });
    lines.push(`${indent(level + 2)}</blockList>`);
  } else {
    lines.push(
      `${indent(level + 2)}<p>${renderSemanticInline(para.content || '', doc, version, paraEid)}</p>`
    );
  }
  lines.push(`${indent(level + 1)}</content>`);

  lines.push(`${indent(level)}</paragraph>`);
  return lines;
}

function renderArticleXml(
  article: ArticleNode,
  nums: Map<string, ComputedNumberInfo>,
  doc: LegalDocument,
  level: number,
  version: AkomaNtosoVersion
): string[] {
  const info = nums.get(article.id);
  const eid = info?.aknEid ?? `art_${article.id.slice(0, 6)}`;
  const label = info?.displayLabel ?? '条';
  const lines: string[] = [];
  const statusAttr = article.isDeleted ? ' status="removed"' : '';

  const isV31 = version === '3.1';
  const normalizedRole = normalizeSemanticRole(article.semanticRole);
  const roleAttr =
    isV31 && normalizedRole !== 'general'
      ? ` refersTo="#${normalizedRole}"`
      : '';
  lines.push(`${indent(level)}<article eId="${escapeXml(eid)}"${roleAttr}${statusAttr}>`);
  if (article.caption.trim()) {
    lines.push(
      `${indent(level + 1)}<heading eId="${escapeXml(eid)}__heading">${escapeXml(
        `（${article.caption.trim()}）`
      )}</heading>`
    );
  }
  lines.push(`${indent(level + 1)}<num>${escapeXml(label)}</num>`);

  if (article.isDeleted) {
    lines.push(`${indent(level + 1)}<paragraph eId="${escapeXml(eid)}__para_1">`);
    lines.push(`${indent(level + 2)}<content eId="${escapeXml(eid)}__para_1__content"><p>削除</p></content>`);
    lines.push(`${indent(level + 1)}</paragraph>`);
  } else {
    article.paragraphs.forEach((para, idx) => {
      lines.push(...renderParagraphXml(para, idx, eid, doc, level + 1, version));
    });
  }

  lines.push(`${indent(level)}</article>`);
  return lines;
}

function renderContainerXml(
  node: ContainerNode,
  nums: Map<string, ComputedNumberInfo>,
  doc: LegalDocument,
  level: number,
  version: AkomaNtosoVersion
): string[] {
  const info = nums.get(node.id);
  const tag = CONTAINER_LEVEL_LABELS[node.level].akn;
  const eid = info?.aknEid ?? `${tag}_${node.id.slice(0, 6)}`;
  const label = info?.displayLabel ?? '';
  const lines: string[] = [];

  lines.push(`${indent(level)}<${tag} eId="${escapeXml(eid)}">`);
  lines.push(`${indent(level + 1)}<num>${escapeXml(label)}</num>`);
  if (node.title.trim()) {
    lines.push(
      `${indent(level + 1)}<heading eId="${escapeXml(eid)}__heading">${escapeXml(node.title.trim())}</heading>`
    );
  }

  for (const child of node.children) {
    lines.push(...renderProvisionNode(child, nums, doc, level + 1, version));
  }

  lines.push(`${indent(level)}</${tag}>`);
  return lines;
}

function renderProvisionNode(
  node: ProvisionNode,
  nums: Map<string, ComputedNumberInfo>,
  doc: LegalDocument,
  level: number,
  version: AkomaNtosoVersion
): string[] {
  if (node.kind === 'container') {
    return renderContainerXml(node, nums, doc, level, version);
  }
  return renderArticleXml(node, nums, doc, level, version);
}

/**
 * Render AKN 3.1 (Core v2.0) schedule / table inside <body>
 */
function renderAppendixV31(
  appdx: LegalDocument['appendices'][number],
  aIdx: number
): string[] {
  const lines: string[] = [];
  const sEid = `sch_${aIdx + 1}`;
  lines.push(`      <schedule eId="${sEid}">`);
  lines.push(`        <heading eId="${sEid}__heading">${escapeXml(appdx.title)}</heading>`);
  lines.push(`        <content eId="${sEid}__content">`);
  lines.push(`          <table eId="${sEid}__tbl">`);

  if (appdx.headers.length > 0) {
    lines.push('            <colgroup>');
    appdx.headers.forEach((_, cIdx) => {
      lines.push(`              <col eId="${sEid}__col_${cIdx + 1}" />`);
    });
    lines.push('            </colgroup>');
    lines.push('            <thead>');
    lines.push(`              <tr eId="${sEid}__row_h">`);
    appdx.headers.forEach((h, hIdx) => {
      lines.push(`                <th eId="${sEid}__cell_h_${hIdx + 1}"><p>${escapeXml(h)}</p></th>`);
    });
    lines.push('              </tr>');
    lines.push('            </thead>');
  }

  lines.push('            <tbody>');
  appdx.rows.forEach((row, rIdx) => {
    lines.push(`              <tr eId="${sEid}__row_${rIdx + 1}">`);
    row.forEach((cell, cIdx) => {
      lines.push(`                <td eId="${sEid}__cell_${rIdx + 1}_${cIdx + 1}"><p>${escapeXml(cell)}</p></td>`);
    });
    lines.push('              </tr>');
  });
  lines.push('            </tbody>');
  lines.push('          </table>');
  lines.push('        </content>');
  lines.push('      </schedule>');
  return lines;
}

/**
 * Render AKN 3.0 (Core v1.0) attachments
 */
function renderAppendixV30(
  appdx: LegalDocument['appendices'][number],
  aIdx: number,
  workUri: string,
  pubDate: string,
  effDate: string
): string[] {
  const lines: string[] = [];
  const aEid = `appdx_${aIdx + 1}`;
  const attWork = `${workUri}/appendix_${aIdx + 1}`;
  const attExpr = `${attWork}/jpn@${effDate}`;
  const attManif = `${attExpr}/main.xml`;
  lines.push(`      <attachment eId="${aEid}">`);
  lines.push('        <doc name="appendixTable">');
  lines.push('          <meta>');
  lines.push('            <identification source="#reguladraft">');
  lines.push('              <FRBRWork>');
  lines.push(`                <FRBRthis value="${escapeXml(attWork)}/!main"/>`);
  lines.push(`                <FRBRuri value="${escapeXml(attWork)}"/>`);
  lines.push(`                <FRBRdate date="${escapeXml(pubDate)}" name="制定・公布"/>`);
  lines.push('                <FRBRauthor href="#author"/>');
  lines.push('                <FRBRcountry value="jp"/>');
  lines.push('              </FRBRWork>');
  lines.push('              <FRBRExpression>');
  lines.push(`                <FRBRthis value="${escapeXml(attExpr)}/!main"/>`);
  lines.push(`                <FRBRuri value="${escapeXml(attExpr)}"/>`);
  lines.push(`                <FRBRdate date="${escapeXml(effDate)}" name="施行"/>`);
  lines.push('                <FRBRauthor href="#reguladraft"/>');
  lines.push('                <FRBRlanguage language="jpn"/>');
  lines.push('              </FRBRExpression>');
  lines.push('              <FRBRManifestation>');
  lines.push(`                <FRBRthis value="${escapeXml(attManif)}"/>`);
  lines.push(`                <FRBRuri value="${escapeXml(attManif)}"/>`);
  lines.push(`                <FRBRdate date="${new Date().toISOString().slice(0, 10)}" name="生成"/>`);
  lines.push('                <FRBRauthor href="#reguladraft"/>');
  lines.push('              </FRBRManifestation>');
  lines.push('            </identification>');
  lines.push('          </meta>');
  lines.push('          <mainBody>');
  lines.push(`            <p><docTitle>${escapeXml(appdx.title)}</docTitle></p>`);
  lines.push(`            <table eId="${aEid}__tbl">`);
  if (appdx.headers.length > 0) {
    lines.push('              <thead>');
    lines.push(`                <tr eId="${aEid}__row_h">`);
    appdx.headers.forEach((h, hIdx) =>
      lines.push(`                  <th eId="${aEid}__cell_h_${hIdx + 1}"><p>${escapeXml(h)}</p></th>`)
    );
    lines.push('                </tr>');
    lines.push('              </thead>');
  }
  lines.push('              <tbody>');
  appdx.rows.forEach((row, rIdx) => {
    lines.push(`                <tr eId="${aEid}__row_${rIdx + 1}">`);
    row.forEach((cell, cIdx) =>
      lines.push(`                  <td eId="${aEid}__cell_${rIdx + 1}_${cIdx + 1}"><p>${escapeXml(cell)}</p></td>`)
    );
    lines.push('                </tr>');
  });
  lines.push('              </tbody>');
  lines.push('            </table>');
  lines.push('          </mainBody>');
  lines.push('        </doc>');
  lines.push('      </attachment>');
  return lines;
}

/**
 * Serialize document to Akoma Ntoso XML.
 * Supports:
 * - '3.0': OASIS Akoma Ntoso 3.0 (Core v1.0)
 * - '3.1': OASIS Akoma Ntoso 3.1 (Core v2.0 / 2025-06-11 schema draft features)
 */
export function serializeToAkomaNtoso(
  doc: LegalDocument,
  versionInput: AkomaNtosoVersion | '1.0' | '2.0' = '3.1'
): string {
  const version = normalizeAknVersion(versionInput);
  const nums = computeDocumentNumbers(doc);
  const pubDate = doc.meta.promulgationDate || new Date().toISOString().slice(0, 10);
  const effDate = doc.meta.effectiveDate || pubDate;
  const workUri = `/akn/jp/${doc.meta.kind}/${pubDate}/${doc.meta.num || '1'}`;
  const exprUri = `${workUri}/jpn@${effDate}`;
  const manifUri = `${exprUri}/main.xml`;

  const isV31 = version === '3.1';
  const pubEraDate = toJapaneseImperialDate(pubDate);
  const effEraDate = toJapaneseImperialDate(effDate);

  const isRegulationKind =
    doc.meta.kind === 'regulation' || doc.meta.kind === 'guideline' || doc.meta.kind === 'circular';
  const rootTag = 'act';
  const rootNameAttr =
    !isV31 && isRegulationKind
      ? ' name="regulation"'
      : isV31
      ? ' name="corporate_regulation"'
      : ' name="act"';

  const entities = doc.entities && doc.entities.length > 0 ? doc.entities : [];
  const definedTerms = entities.length === 0 && isV31 ? extractDefinedTerms(doc, nums) : [];
  const branchEntries = Array.from(nums.entries()).filter(([_, info]) => info.branchChain.length > 0);
  const mainArticles = flattenArticles(doc.provisions);
  const firstArticle = mainArticles[0];
  const firstArtEid = firstArticle ? nums.get(firstArticle.id)?.aknEid : undefined;

  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];

  if (isV31) {
    lines.push(
      `<akomaNtoso xmlns="${AKN_NAMESPACE_30}"`,
      '            version="3.1"',
      `            xmlns:reguladraft="${REGULADRAFT_NS_31}">`
    );
  } else {
    lines.push(
      `<akomaNtoso xmlns="${AKN_NAMESPACE_30}"`,
      `            xmlns:reguladraft="${REGULADRAFT_NS_30}">`
    );
  }

  lines.push(`  <${rootTag}${rootNameAttr}>`);
  lines.push('    <meta>');
  lines.push('      <identification source="#reguladraft">');
  lines.push('        <FRBRWork>');
  lines.push(`          <FRBRthis value="${escapeXml(workUri)}/!main"/>`);
  lines.push(`          <FRBRuri value="${escapeXml(workUri)}"/>`);

  if (isV31 && pubEraDate) {
    lines.push(
      `          <FRBRdate date="${escapeXml(pubDate)}" name="制定・公布" calName="Japanese Imperial" verbatim="${escapeXml(pubEraDate)}"/>`
    );
  } else {
    lines.push(`          <FRBRdate date="${escapeXml(pubDate)}" name="制定・公布"/>`);
  }

  lines.push('          <FRBRauthor href="#author"/>');
  lines.push('          <FRBRcountry value="jp"/>');
  lines.push(`          <FRBRnumber value="${escapeXml(doc.meta.lawNum || doc.meta.num || '1')}"/>`);
  lines.push('        </FRBRWork>');
  lines.push('        <FRBRExpression>');
  lines.push(`          <FRBRthis value="${escapeXml(exprUri)}/!main"/>`);
  lines.push(`          <FRBRuri value="${escapeXml(exprUri)}"/>`);

  if (isV31 && effEraDate) {
    lines.push(
      `          <FRBRdate date="${escapeXml(effDate)}" name="施行" calName="Japanese Imperial" verbatim="${escapeXml(effEraDate)}"/>`
    );
  } else {
    lines.push(`          <FRBRdate date="${escapeXml(effDate)}" name="施行"/>`);
  }

  lines.push('          <FRBRauthor href="#reguladraft"/>');
  lines.push('          <FRBRlanguage language="jpn"/>');
  lines.push('        </FRBRExpression>');
  lines.push('        <FRBRManifestation>');
  lines.push(`          <FRBRthis value="${escapeXml(manifUri)}"/>`);
  lines.push(`          <FRBRuri value="${escapeXml(manifUri)}"/>`);
  lines.push(`          <FRBRdate date="${new Date().toISOString().slice(0, 10)}" name="生成"/>`);
  lines.push('          <FRBRauthor href="#reguladraft"/>');
  lines.push('        </FRBRManifestation>');
  lines.push('      </identification>');

  if (isV31) {
    lines.push('      <classification source="#reguladraft">');
    lines.push('        <keyword value="cybersecurity" showAs="サイバーセキュリティ・情報管理" dictionary="#lexSecurityFramework"/>');
    lines.push(`        <keyword value="${escapeXml(doc.meta.kind)}" showAs="${escapeXml(doc.meta.title)}" dictionary="#companyRegulations"/>`);
    lines.push('      </classification>');
  }

  lines.push('      <lifecycle source="#reguladraft">');
  lines.push(`        <eventRef date="${escapeXml(effDate)}" eId="evt_effective" source="#ro_1" type="generation"/>`);
  if (doc.status === 'repealed') {
    lines.push(`        <eventRef date="${escapeXml(doc.updatedAt.slice(0, 10))}" eId="evt_repealed" source="#ro_1" type="repeal"/>`);
  } else if (doc.status === 'under_revision') {
    lines.push(`        <eventRef date="${escapeXml(doc.updatedAt.slice(0, 10))}" eId="evt_revision_draft" source="#ro_1" type="amendment"/>`);
  }
  lines.push('      </lifecycle>');

  if (isV31 && (branchEntries.length > 0 || entities.length > 0 || definedTerms.length > 0)) {
    lines.push('      <analysis source="#reguladraft">');

    if (branchEntries.length > 0) {
      lines.push('        <mappings source="#reguladraft">');
      branchEntries.forEach(([_, info], mIdx) => {
        const currEid = info.aknEid;
        const origEid = currEid.replace(/__\d+(?:__\d+)*$/, '');
        lines.push(
          `          <mapping eId="map_${mIdx + 1}" original="#${escapeXml(origEid)}" current="#${escapeXml(currEid)}" start="#evt_effective"/>`
        );
      });
      lines.push('        </mappings>');
    }

    if (entities.length > 0 || definedTerms.length > 0) {
      lines.push('        <definitions source="#reguladraft">');
      if (entities.length > 0) {
        entities.forEach((ent) => {
          const defId = `def_${ent.id}`;
          const targetArtEid = ent.definedArticleId ? nums.get(ent.definedArticleId)?.aknEid : undefined;
          const resolvedArtEid = targetArtEid || firstArtEid;
          const headHref = resolvedArtEid ? `#${resolvedArtEid}` : '#body';
          const bodyHref = resolvedArtEid ? `#${resolvedArtEid}__para_1` : '#body';
          lines.push(`          <definition eId="${escapeXml(defId)}" refersTo="#${escapeXml(ent.id)}">`);
          lines.push(`            <definitionHead href="${escapeXml(headHref)}"/>`);
          lines.push(`            <definitionBody href="${escapeXml(bodyHref)}"/>`);
          lines.push('          </definition>');
        });
      } else {
        definedTerms.forEach((dt, dtIdx) => {
          const defId = `def_${dtIdx + 1}`;
          const targetArtEid = dt.definedInArticleId ? nums.get(dt.definedInArticleId)?.aknEid : undefined;
          const resolvedArtEid = targetArtEid || firstArtEid;
          const headHref = resolvedArtEid ? `#${resolvedArtEid}` : '#body';
          const bodyHref = resolvedArtEid ? `#${resolvedArtEid}__para_1` : '#body';
          lines.push(`          <definition eId="${defId}" refersTo="#term_${dtIdx + 1}">`);
          lines.push(`            <definitionHead href="${escapeXml(headHref)}"/>`);
          lines.push(`            <definitionBody href="${escapeXml(bodyHref)}"/>`);
          lines.push('          </definition>');
        });
      }
      lines.push('        </definitions>');
    }

    lines.push('      </analysis>');
  }

  lines.push('      <references source="#reguladraft">');
  lines.push(
    '        <TLCOrganization eId="reguladraft" href="/ontology/organization/jp/reguladraft" showAs="RegulaDraft"/>'
  );
  lines.push(
    `        <TLCOrganization eId="author" href="/ontology/organization/jp/${encodeURIComponent(
      doc.meta.department || 'org'
    )}" showAs="${escapeXml(doc.meta.department || '制定機関')}"/>`
  );
  lines.push(
    '        <TLCRole eId="ro_1" href="/ontology/role/jp/editor" showAs="規程整備担当"/>'
  );
  if (isV31) {
    lines.push(
      '        <TLCReference eId="lexSecurityFramework" name="thesaurus" href="/ontology/thesaurus/reguladraft/security_framework" showAs="サイバーセキュリティ規程分類体系"/>'
    );
    lines.push(
      '        <TLCReference eId="companyRegulations" name="thesaurus" href="/ontology/thesaurus/reguladraft/company_regulations" showAs="社内規程種別体系"/>'
    );

    const usedRoles = new Set<string>();
    for (const a of mainArticles) {
      const r = normalizeSemanticRole(a.semanticRole);
      if (r !== 'general') usedRoles.add(r);
    }
    for (const s of doc.supplProvisions) {
      for (const a of s.articles) {
        const r = normalizeSemanticRole(a.semanticRole);
        if (r !== 'general') usedRoles.add(r);
      }
    }
    const functionalRoles = [
      { id: 'definition', label: '定義条項' },
      { id: 'delegation', label: '下位規程委任条項' },
      { id: 'penalty', label: '罰則・制裁条項' },
    ];
    functionalRoles
      .filter((sr) => usedRoles.has(sr.id))
      .forEach((sr) => {
        lines.push(
          `        <TLCConcept eId="${sr.id}" href="/ontology/concept/reguladraft/${sr.id}" showAs="${sr.label}"/>`
        );
      });

    if (entities.length > 0) {
      entities.forEach((ent) => {
        const eId = escapeXml(ent.id);
        const name = escapeXml(ent.name);
        if (ent.kind === 'role') {
          lines.push(
            `        <TLCRole eId="${eId}" href="/ontology/role/jp/${encodeURIComponent(ent.id)}" showAs="${name}"/>`
          );
        } else if (ent.kind === 'organization') {
          lines.push(
            `        <TLCOrganization eId="${eId}" href="/ontology/organization/jp/${encodeURIComponent(ent.id)}" showAs="${name}"/>`
          );
        } else if (ent.kind === 'term') {
          lines.push(
            `        <TLCTerm eId="${eId}" href="/ontology/term/jp/${encodeURIComponent(ent.id)}" showAs="${name}"/>`
          );
        } else {
          lines.push(
            `        <TLCConcept eId="${eId}" href="/ontology/concept/jp/${encodeURIComponent(ent.id)}" showAs="${name}"/>`
          );
        }
      });
    } else {
      definedTerms.forEach((dt, dtIdx) => {
        lines.push(
          `        <TLCConcept eId="term_${dtIdx + 1}" href="/ontology/term/jp/${escapeXml(
            encodeURIComponent(dt.term)
          )}" showAs="${escapeXml(dt.term)}"/>`
        );
      });
    }
  }
  lines.push('      </references>');

  lines.push('      <proprietary source="#reguladraft">');
  lines.push(
    `        <reguladraft:aknStandardVersion>${
      isV31 ? '3.1 (OASIS Core v2.0)' : '3.0 (OASIS Core v1.0)'
    }</reguladraft:aknStandardVersion>`
  );
  lines.push(`        <reguladraft:schemaVersion>${doc.schemaVersion ?? CURRENT_SCHEMA_VERSION}</reguladraft:schemaVersion>`);
  lines.push(`        <reguladraft:stylePreset>${escapeXml(doc.style.presetId)}</reguladraft:stylePreset>`);
  lines.push(`        <reguladraft:branchStartFrom>${doc.style.branchStartFrom}</reguladraft:branchStartFrom>`);
  lines.push(`        <reguladraft:omitFirstParagraphNum>${doc.style.omitFirstParagraphNum}</reguladraft:omitFirstParagraphNum>`);
  if (doc.regulationSystem) {
    lines.push(`        <reguladraft:regulationSystem>${escapeXml(doc.regulationSystem)}</reguladraft:regulationSystem>`);
  }
  if (doc.documentCategory) {
    lines.push(`        <reguladraft:documentCategory>${escapeXml(doc.documentCategory)}</reguladraft:documentCategory>`);
  }
  if (doc.preservedXmlFragments && doc.preservedXmlFragments.length > 0) {
    lines.push('        <reguladraft:preservedFragments>');
    for (const frag of doc.preservedXmlFragments) {
      const parentAttr = frag.parentEid ? ` parentEid="${escapeXml(frag.parentEid)}"` : '';
      const nsAttr = frag.namespaceUri ? ` namespaceUri="${escapeXml(frag.namespaceUri)}"` : '';
      lines.push(
        `          <reguladraft:preservedFragment id="${escapeXml(frag.id)}" context="${escapeXml(
          frag.context
        )}"${parentAttr} tagName="${escapeXml(frag.tagName)}"${nsAttr} reason="${escapeXml(
          frag.reason
        )}"><![CDATA[${escapeCdata(frag.rawXml)}]]></reguladraft:preservedFragment>`
      );
    }
    lines.push('        </reguladraft:preservedFragments>');
  }
  lines.push('      </proprietary>');
  lines.push('    </meta>');

  lines.push('    <preface>');
  lines.push('      <p>');
  lines.push(`        <docTitle>${escapeXml(doc.meta.title || '無題の規程')}</docTitle>`);

  if (doc.meta.lawNum.trim()) {
    lines.push(`        <docNumber>${escapeXml(doc.meta.lawNum.trim())}</docNumber>`);
  }
  if (isV31 && pubEraDate) {
    lines.push(
      `        <docDate date="${escapeXml(pubDate)}" calName="Japanese Imperial" verbatim="${escapeXml(pubEraDate)}">${escapeXml(pubEraDate)}</docDate>`
    );
  }
  lines.push('      </p>', '    </preface>');

  if (doc.preamble.trim() || doc.meta.enactingFormula.trim()) {
    lines.push('    <preamble>');
    if (doc.meta.enactingFormula.trim()) {
      lines.push(
        `      <formula eId="formula_enacting" name="enactingFormula"><p>${escapeXml(
          doc.meta.enactingFormula.trim()
        )}</p></formula>`
      );
    }
    if (doc.preamble.trim()) {
      for (const p of doc.preamble.split(/\n+/).filter(Boolean)) {
        lines.push(`      <p>${escapeXml(p)}</p>`);
      }
    }
    lines.push('    </preamble>');
  }

  lines.push('    <body eId="body">');
  const hasBodyContent =
    doc.provisions.length > 0 ||
    doc.supplProvisions.length > 0 ||
    (isV31 && doc.appendices.length > 0);
  if (!hasBodyContent) {
    lines.push('      <paragraph eId="para_empty" status="incomplete">');
    lines.push('        <content eId="para_empty__content"><p/></content>');
    lines.push('      </paragraph>');
  } else {
    for (const node of doc.provisions) {
      lines.push(...renderProvisionNode(node, nums, doc, 3, version));
    }
    doc.supplProvisions.forEach((suppl, sIdx) => {
      const sEid = `suppl_${sIdx + 1}`;
      lines.push(`      <transitional eId="${sEid}">`);
      lines.push(`        <heading eId="${sEid}__heading">${escapeXml(suppl.title || '附則')}</heading>`);
      for (const art of suppl.articles) {
        lines.push(...renderArticleXml(art, nums, doc, 4, version));
      }
      suppl.paragraphs.forEach((p, pIdx) => {
        lines.push(...renderParagraphXml(p, pIdx, sEid, doc, 4, version));
      });
      lines.push('      </transitional>');
    });
    if (isV31) {
      doc.appendices.forEach((appdx, aIdx) => {
        lines.push(...renderAppendixV31(appdx, aIdx));
      });
    }
  }
  lines.push('    </body>');

  if (!isV31 && doc.appendices.length > 0) {
    lines.push('    <attachments>');
    doc.appendices.forEach((appdx, aIdx) => {
      lines.push(...renderAppendixV30(appdx, aIdx, workUri, pubDate, effDate));
    });
    lines.push('    </attachments>');
  }

  lines.push(`  </${rootTag}>`, '</akomaNtoso>');
  return lines.join('\n');
}

const VALID_AKN_DOCUMENT_TYPES = new Set([
  'amendmentList',
  'officialGazette',
  'documentCollection',
  'act',
  'bill',
  'debateReport',
  'debate',
  'statement',
  'amendment',
  'judgment',
  'judgmentSummary',
  'portion',
  'doc',
]);

const META_CHILD_ORDER = [
  'identification',
  'publication',
  'classification',
  'lifecycle',
  'workflow',
  'analysis',
  'temporalData',
  'references',
  'notes',
  'proprietary',
  'presentation',
];

const ANALYSIS_CHILD_ORDER = [
  'activeModifications',
  'passiveModifications',
  'restrictions',
  'judicial',
  'parliamentary',
  'mappings',
  'otherReferences',
  'definitions',
  'otherAnalysis',
];

function checkSequenceOrder(
  parentEl: Element,
  order: string[],
  code: string,
  sectionLabel: string,
  issues: XmlValidationIssue[]
) {
  let maxIdx = -1;
  let maxTag = '';
  for (const child of Array.from(parentEl.children)) {
    const idx = order.indexOf(child.localName);
    if (idx === -1) {
      issues.push({
        stage: 'schema',
        severity: 'error',
        code: `${code}-UNKNOWN`,
        message: `<${sectionLabel}> 直下に未定義の標準要素 <${child.localName}> が含まれています。`,
      });
      continue;
    }
    if (idx < maxIdx) {
      issues.push({
        stage: 'schema',
        severity: 'error',
        code,
        message: `<${sectionLabel}> 内の要素順序違反: <${child.localName}> は <${maxTag}> より前に配置する必要があります。`,
      });
    } else {
      maxIdx = idx;
      maxTag = child.localName;
    }
  }
}

export function validateAkomaNtosoDetailed(
  xmlText: string,
  doc?: LegalDocument,
  versionInput: AkomaNtosoVersion | '1.0' | '2.0' = '3.1'
): AkomaNtosoValidationSummary {
  const targetVersion = normalizeAknVersion(versionInput);
  const issues: XmlValidationIssue[] = [];
  const xsdNotice =
    'ブラウザ内蔵の Akoma Ntoso 3.0/3.1 構造規則（akomantoso30.xml 準拠）による静的チェックを実施しました。公式 XSD バリデータによる完全照合は未実施です。';

  // Stage 1: XML Syntax / Safety
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    issues.push({
      stage: 'syntax',
      severity: 'error',
      code: 'XML-UNSAFE-DTD',
      message: '外部実体参照等のリスク回避のため、DOCTYPE / ENTITY 宣言を含む XML は検証対象外とします。',
    });
    return {
      targetVersion,
      syntaxPassed: false,
      schemaCheckMode: 'built_in_rules_only',
      xsdValidated: false,
      xsdNotice,
      schemaRuleErrors: 0,
      semanticErrors: 0,
      warnings: 0,
      issues,
    };
  }

  let parsed: Document;
  try {
    const parser = new DOMParser();
    parsed = parser.parseFromString(xmlText, 'application/xml');
    const parserErr = parsed.querySelector('parsererror');
    if (parserErr) {
      issues.push({
        stage: 'syntax',
        severity: 'error',
        code: 'XML-PARSE',
        message: '第1段階（構文検証）: XML 構文エラーが検出されました。',
      });
      return {
        targetVersion,
        syntaxPassed: false,
        schemaCheckMode: 'built_in_rules_only',
        xsdValidated: false,
        xsdNotice,
        schemaRuleErrors: 0,
        semanticErrors: 0,
        warnings: 0,
        issues,
      };
    }
  } catch {
    issues.push({
      stage: 'syntax',
      severity: 'error',
      code: 'XML-DOM',
      message: '第1段階（構文検証）: XML パーサの初期化に失敗しました。',
    });
    return {
      targetVersion,
      syntaxPassed: false,
      schemaCheckMode: 'built_in_rules_only',
      xsdValidated: false,
      xsdNotice,
      schemaRuleErrors: 0,
      semanticErrors: 0,
      warnings: 0,
      issues,
    };
  }

  const rootEl = parsed.documentElement;
  if (!rootEl || rootEl.localName !== 'akomaNtoso') {
    issues.push({
      stage: 'syntax',
      severity: 'error',
      code: 'XML-ROOT',
      message: '第1段階（構文検証）: ルート要素が <akomaNtoso> ではありません。',
    });
    return {
      targetVersion,
      syntaxPassed: false,
      schemaCheckMode: 'built_in_rules_only',
      xsdValidated: false,
      xsdNotice,
      schemaRuleErrors: 0,
      semanticErrors: 0,
      warnings: 0,
      issues,
    };
  }

  // Stage 2: Built-in Akoma Ntoso Structural Rules (non-XSD)
  if (rootEl.namespaceURI !== AKN_NAMESPACE_30) {
    issues.push({
      stage: 'schema',
      severity: 'error',
      code: 'AKN-SCH-NS',
      message: `名前空間が "${AKN_NAMESPACE_30}" ではありません（検出値: ${rootEl.namespaceURI ?? 'なし'}）。`,
    });
  }

  const verAttr = rootEl.getAttribute('version');
  if (targetVersion === '3.1' && verAttr !== '3.1') {
    issues.push({
      stage: 'schema',
      severity: 'warning',
      code: 'AKN-SCH-VER-31',
      message: 'Akoma Ntoso 3.1（Core v2.0）モードではルート要素に version="3.1" 属性が規定されています。',
    });
  } else if (targetVersion === '3.0' && verAttr === '3.1') {
    issues.push({
      stage: 'schema',
      severity: 'warning',
      code: 'AKN-SCH-VER-30',
      message: 'Akoma Ntoso 3.0（Core v1.0）選択時に version="3.1" 属性が付与されています。',
    });
  }

  const rootChildren = Array.from(rootEl.children);
  const docTypeEl = rootChildren[0];
  if (!docTypeEl || !VALID_AKN_DOCUMENT_TYPES.has(docTypeEl.localName)) {
    issues.push({
      stage: 'schema',
      severity: 'error',
      code: 'AKN-SCH-DOCTYPE',
      message: `<akomaNtoso> 直下の文書型 <${docTypeEl?.localName ?? 'なし'}> は @@documentType に含まれません（<act> または <doc> 等が必要）。`,
    });
  }
  if (rootChildren.length > 2 || (rootChildren.length === 2 && rootChildren[1].localName !== 'components')) {
    issues.push({
      stage: 'schema',
      severity: 'error',
      code: 'AKN-SCH-ROOT-CHILDREN',
      message: '<akomaNtoso> 直下は ((@@documentType;), components?) のみ許可されています。',
    });
  }

  const metaEl = docTypeEl
    ? Array.from(docTypeEl.children).find((el) => el.localName === 'meta')
    : undefined;
  if (!metaEl) {
    issues.push({
      stage: 'schema',
      severity: 'error',
      code: 'AKN-SCH-META-MISSING',
      message: '必須の <meta> 要素が見つかりません。',
    });
  } else {
    checkSequenceOrder(metaEl, META_CHILD_ORDER, 'AKN-SCH-META-ORDER', 'meta', issues);
    for (const analysisEl of Array.from(metaEl.children).filter((c) => c.localName === 'analysis')) {
      checkSequenceOrder(analysisEl, ANALYSIS_CHILD_ORDER, 'AKN-SCH-ANALYSIS-ORDER', 'analysis', issues);
    }
  }

  const allElements = Array.from(parsed.getElementsByTagName('*'));
  for (const el of allElements) {
    const ns = el.namespaceURI;
    if (ns !== AKN_NAMESPACE_30) continue;

    switch (el.localName) {
      case 'definition': {
        if (el.hasAttribute('id')) {
          issues.push({
            stage: 'schema',
            severity: 'error',
            code: 'AKN-SCH-DEF-ID',
            message: '<definition> では id 属性ではなく eId 属性が必要です。',
          });
        }
        break;
      }
      case 'list': {
        if (Array.from(el.children).some((c) => c.localName === 'item')) {
          issues.push({
            stage: 'schema',
            severity: 'error',
            code: 'AKN-SCH-LIST-ITEM',
            message: '<list> 直下に <item> は配置できません（<blockList> を使用してください）。',
          });
        }
        break;
      }
      case 'item': {
        if (el.parentElement?.localName !== 'blockList') {
          issues.push({
            stage: 'schema',
            severity: 'error',
            code: 'AKN-SCH-ITEM-PARENT',
            message: '<item> は <blockList> の子要素として配置する必要があります。',
          });
        }
        if (Array.from(el.children).some((c) => c.localName === 'content' || c.localName === 'list')) {
          issues.push({
            stage: 'schema',
            severity: 'error',
            code: 'AKN-SCH-ITEM-CHILD',
            message: '<item> 直下に <content> や <list> は配置できません（<p> / <blockList> を使用してください）。',
          });
        }
        break;
      }
      case 'conclusions':
      case 'container': {
        if (
          Array.from(el.children).some(
            (c) => c.localName === 'article' || c.localName === 'paragraph'
          )
        ) {
          issues.push({
            stage: 'schema',
            severity: 'error',
            code: 'AKN-SCH-CONCLUSIONS-HIER',
            message: `<${el.localName}> 直下に階層要素（<article> / <paragraph>）は配置できません。`,
          });
        }
        break;
      }
      case 'component': {
        if (Array.from(el.children).some((c) => c.localName === 'schedule')) {
          issues.push({
            stage: 'schema',
            severity: 'error',
            code: 'AKN-SCH-COMPONENT-SCHEDULE',
            message: '<component> 直下に <schedule> は配置できません（<body> 配下または <doc> ラップが必要）。',
          });
        }
        break;
      }
      case 'schedule': {
        if (Array.from(el.children).some((c) => c.localName === 'mainBody')) {
          issues.push({
            stage: 'schema',
            severity: 'error',
            code: 'AKN-SCH-SCHEDULE-MAINBODY',
            message: '<schedule> 内に <mainBody> は配置できません（<content> 等を使用してください）。',
          });
        }
        break;
      }
      case 'identification':
      case 'classification':
      case 'lifecycle':
      case 'references':
      case 'proprietary': {
        if (!el.getAttribute('source')) {
          issues.push({
            stage: 'schema',
            severity: 'error',
            code: 'AKN-SCH-ATTR-SOURCE',
            message: `<${el.localName}> に必須属性 source がありません。`,
          });
        }
        break;
      }
      case 'keyword': {
        if (!el.getAttribute('value') || !el.getAttribute('dictionary')) {
          issues.push({
            stage: 'schema',
            severity: 'error',
            code: 'AKN-SCH-ATTR-KEYWORD',
            message: '<keyword> に必須属性 value または dictionary がありません。',
          });
        }
        break;
      }
      case 'FRBRdate':
      case 'eventRef': {
        if (!el.getAttribute('date')) {
          issues.push({
            stage: 'schema',
            severity: 'error',
            code: 'AKN-SCH-ATTR-DATE',
            message: `<${el.localName}> に必須属性 date がありません。`,
          });
        }
        break;
      }
      default:
        break;
    }
  }

  // Stage 3: Semantic & Referential Integrity
  const eidSet = new Set<string>();
  const elementsWithEid = parsed.querySelectorAll('[eId]');
  elementsWithEid.forEach((el) => {
    const eid = el.getAttribute('eId') || '';
    if (!eid) {
      issues.push({
        stage: 'semantic',
        severity: 'error',
        code: 'AKN-EID-EMPTY',
        message: '空の eId 属性が存在します。',
      });
    } else if (eidSet.has(eid)) {
      issues.push({
        stage: 'semantic',
        severity: 'error',
        code: 'AKN-EID-DUP',
        message: `eId "${eid}" が重複しています。枝番設定を確認してください。`,
      });
    }
    eidSet.add(eid);
  });

  const refAttrs = ['href', 'refersTo', 'dictionary', 'source', 'current', 'start'];
  const missingTargets = new Set<string>();
  for (const el of allElements) {
    for (const attr of refAttrs) {
      const val = el.getAttribute(attr);
      if (val && val.startsWith('#')) {
        const targetId = val.slice(1);
        if (targetId && !eidSet.has(targetId) && !missingTargets.has(targetId)) {
          missingTargets.add(targetId);
          issues.push({
            stage: 'semantic',
            severity: 'warning',
            code: 'AKN-SEM-REF-MISSING',
            message: `参照先 "#${targetId}"（${el.localName}/@${attr}）に対応する eId が文書内に見つかりません。`,
          });
        }
      }
    }
  }

  if (doc) {
    if (!doc.meta.title.trim()) {
      issues.push({
        stage: 'semantic',
        severity: 'error',
        code: 'AKN-001',
        message: '法令名・規程名（docTitle）が空です。',
      });
    }

    const nums = computeDocumentNumbers(doc);
    const checkNodes = (nodes: ProvisionNode[]) => {
      for (const node of nodes) {
        if (node.kind === 'article') {
          const label = nums.get(node.id)?.shortLabel ?? '条';
          if (
            !node.isDeleted &&
            node.paragraphs.every((p) => !p.content.trim() && p.items.length === 0)
          ) {
            issues.push({
              stage: 'semantic',
              severity: 'warning',
              code: 'DRAFT-EMPTY',
              message: `${label} の本文が空です。`,
              targetId: node.id,
            });
          }
        } else {
          if (!node.title.trim()) {
            issues.push({
              stage: 'semantic',
              severity: 'warning',
              code: 'DRAFT-HEADING',
              message: `${nums.get(node.id)?.displayLabel ?? '区分'} の見出しが空です。`,
              targetId: node.id,
            });
          }
          checkNodes(node.children);
        }
      }
    };
    checkNodes(doc.provisions);
  }

  const schemaRuleErrors = issues.filter(
    (i) => i.stage === 'schema' && i.severity === 'error'
  ).length;
  const semanticErrors = issues.filter(
    (i) => i.stage === 'semantic' && i.severity === 'error'
  ).length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;

  return {
    targetVersion,
    syntaxPassed: true,
    schemaCheckMode: 'built_in_rules_only',
    xsdValidated: false,
    xsdNotice,
    schemaRuleErrors,
    semanticErrors,
    warnings,
    issues,
  };
}

export function validateAkomaNtosoXml(
  xmlText: string,
  doc: LegalDocument,
  version: AkomaNtosoVersion | '1.0' | '2.0' = '3.1'
): XmlValidationIssue[] {
  return validateAkomaNtosoDetailed(xmlText, doc, version).issues;
}
