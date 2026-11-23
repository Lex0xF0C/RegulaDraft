import type {
  ArticleNode,
  ComputedNumberInfo,
  ContainerNode,
  ItemNode,
  LegalDocument,
  ParagraphNode,
  ProvisionNode,
  XmlValidationIssue,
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

export type AkomaNtosoVersion = '1.0' | '2.0';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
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
  if (version !== '2.0' || !doc.entities || doc.entities.length === 0 || !text) {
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

  const isV2 = version === '2.0';
  const normalizedRole = normalizeSemanticRole(article.semanticRole);
  const roleAttr =
    isV2 && normalizedRole !== 'general'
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
 * Render AKN 2.0 (AKN 3.1) schedule / table inside <body>
 */
function renderAppendixV2(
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
 * Render AKN 1.0 attachments
 */
function renderAppendixV1(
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
 * - '1.0': Akoma Ntoso Core v1.0 (AKN 3.0, 2017)
 * - '2.0': Akoma Ntoso Core v2.0 (AKN 3.1, 2025/2026 OASIS Standard)
 */
export function serializeToAkomaNtoso(
  doc: LegalDocument,
  version: AkomaNtosoVersion = '2.0'
): string {
  const nums = computeDocumentNumbers(doc);
  const pubDate = doc.meta.promulgationDate || new Date().toISOString().slice(0, 10);
  const effDate = doc.meta.effectiveDate || pubDate;
  const workUri = `/akn/jp/${doc.meta.kind}/${pubDate}/${doc.meta.num || '1'}`;
  const exprUri = `${workUri}/jpn@${effDate}`;
  const manifUri = `${exprUri}/main.xml`;

  const isV2 = version === '2.0';
  const pubEraDate = toJapaneseImperialDate(pubDate);
  const effEraDate = toJapaneseImperialDate(effDate);

  // Use <act> from @@documentType; in both AKN 3.0 and 3.1 (<regulation> is a body hierarchy element, not a root documentType)
  const isRegulationKind =
    doc.meta.kind === 'regulation' || doc.meta.kind === 'guideline' || doc.meta.kind === 'circular';
  const rootTag = 'act';
  const rootNameAttr = !isV2 && isRegulationKind ? ' name="regulation"' : isV2 ? ' name="corporate_regulation"' : ' name="act"';

  // Analysis / Definitions extraction for AKN 3.1
  const entities = doc.entities && doc.entities.length > 0 ? doc.entities : [];
  const definedTerms = entities.length === 0 && isV2 ? extractDefinedTerms(doc, nums) : [];
  const branchEntries = Array.from(nums.entries()).filter(([_, info]) => info.branchChain.length > 0);
  const mainArticles = flattenArticles(doc.provisions);
  const firstArticle = mainArticles[0];
  const firstArtEid = firstArticle ? nums.get(firstArticle.id)?.aknEid : undefined;

  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];

  if (isV2) {
    lines.push(
      '<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"',
      '            version="3.1"',
      '            xmlns:reguladraft="https://github.com/Lex0xF0C/reguladraft/ns/2.0">'
    );
  } else {
    lines.push(
      '<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"',
      '            xmlns:reguladraft="https://github.com/Lex0xF0C/reguladraft/ns/1.0">'
    );
  }

  lines.push(`  <${rootTag}${rootNameAttr}>`);
  lines.push('    <meta>');
  lines.push('      <identification source="#reguladraft">');
  lines.push('        <FRBRWork>');
  lines.push(`          <FRBRthis value="${escapeXml(workUri)}/!main"/>`);
  lines.push(`          <FRBRuri value="${escapeXml(workUri)}"/>`);

  if (isV2 && pubEraDate) {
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

  if (isV2 && effEraDate) {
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

  // Schema <meta> order: identification, publication?, classification*, lifecycle*, workflow*, analysis*, temporalData*, references*, notes*, proprietary*, presentation*
  if (isV2) {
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

  // Schema <analysis> order: ..., mappings?, otherReferences*, definitions?, otherAnalysis*
  if (isV2 && (branchEntries.length > 0 || entities.length > 0 || definedTerms.length > 0)) {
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
  if (isV2) {
    lines.push(
      '        <TLCReference eId="lexSecurityFramework" name="thesaurus" href="/ontology/thesaurus/reguladraft/security_framework" showAs="サイバーセキュリティ規程分類体系"/>'
    );
    lines.push(
      '        <TLCReference eId="companyRegulations" name="thesaurus" href="/ontology/thesaurus/reguladraft/company_regulations" showAs="社内規程種別体系"/>'
    );

    // 本文中で実際に使用されている機能役割のみ TLCConcept として宣言 (AKN 3.1)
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
  lines.push(`        <reguladraft:aknStandardVersion>${isV2 ? '3.1 (OASIS Core v2.0)' : '3.0 (OASIS Core v1.0)'}</reguladraft:aknStandardVersion>`);
  lines.push(`        <reguladraft:stylePreset>${escapeXml(doc.style.presetId)}</reguladraft:stylePreset>`);
  lines.push(`        <reguladraft:branchStartFrom>${doc.style.branchStartFrom}</reguladraft:branchStartFrom>`);
  lines.push(`        <reguladraft:omitFirstParagraphNum>${doc.style.omitFirstParagraphNum}</reguladraft:omitFirstParagraphNum>`);
  lines.push('      </proprietary>');
  lines.push('    </meta>');

  lines.push('    <preface>');
  lines.push('      <p>');
  lines.push(`        <docTitle>${escapeXml(doc.meta.title || '無題の規程')}</docTitle>`);

  if (doc.meta.lawNum.trim()) {
    lines.push(`        <docNumber>${escapeXml(doc.meta.lawNum.trim())}</docNumber>`);
  }
  if (isV2 && pubEraDate) {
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
    (isV2 && doc.appendices.length > 0);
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
    if (isV2) {
      doc.appendices.forEach((appdx, aIdx) => {
        lines.push(...renderAppendixV2(appdx, aIdx));
      });
    }
  }
  lines.push('    </body>');

  if (!isV2 && doc.appendices.length > 0) {
    lines.push('    <attachments>');
    doc.appendices.forEach((appdx, aIdx) => {
      lines.push(...renderAppendixV1(appdx, aIdx, workUri, pubDate, effDate));
    });
    lines.push('    </attachments>');
  }

  lines.push(`  </${rootTag}>`, '</akomaNtoso>');
  return lines.join('\n');
}

export function validateAkomaNtosoXml(
  xmlText: string,
  doc: LegalDocument,
  version: AkomaNtosoVersion = '2.0'
): XmlValidationIssue[] {
  const issues: XmlValidationIssue[] = [];
  if (!doc.meta.title.trim()) {
    issues.push({ severity: 'error', code: 'AKN-001', message: '法令名・規程名（docTitle）が空です。' });
  }

  try {
    const parser = new DOMParser();
    const parsed = parser.parseFromString(xmlText, 'application/xml');
    const parserErr = parsed.querySelector('parsererror');
    if (parserErr) {
      issues.push({ severity: 'error', code: 'XML-PARSE', message: 'XML構文エラーが検出されました。' });
      return issues;
    }

    if (version === '2.0') {
      const rootEl = parsed.documentElement;
      if (rootEl.getAttribute('version') !== '3.1') {
        issues.push({
          severity: 'warning',
          code: 'AKN-V31-VER',
          message: 'Akoma Ntoso v2.0仕様ではルート要素に version="3.1" 属性が必要です。',
        });
      }
    }

    const eidSet = new Set<string>();
    const elementsWithEid = parsed.querySelectorAll('[eId]');
    elementsWithEid.forEach((el) => {
      const eid = el.getAttribute('eId') || '';
      if (!eid) {
        issues.push({ severity: 'error', code: 'AKN-EID-EMPTY', message: '空の eId 属性が存在します。' });
      } else if (eidSet.has(eid)) {
        issues.push({
          severity: 'error',
          code: 'AKN-EID-DUP',
          message: `eId "${eid}" が重複しています。枝番設定を確認してください。`,
        });
      }
      eidSet.add(eid);
    });
  } catch {
    issues.push({ severity: 'error', code: 'XML-DOM', message: 'XML検証パーサの初期化に失敗しました。' });
  }

  const nums = computeDocumentNumbers(doc);
  const checkNodes = (nodes: ProvisionNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'article') {
        const label = nums.get(node.id)?.shortLabel ?? '条';
        if (!node.isDeleted && node.paragraphs.every((p) => !p.content.trim() && p.items.length === 0)) {
          issues.push({
            severity: 'warning',
            code: 'DRAFT-EMPTY',
            message: `${label} の本文が空です。`,
            targetId: node.id,
          });
        }
      } else {
        if (!node.title.trim()) {
          issues.push({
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

  return issues;
}
