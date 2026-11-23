import type {
  DeonticCategory,
  ExtractedLegalRule,
  LegalDocument,
} from '../types/legal';
import { computeDocumentNumbers, flattenArticles } from './numbering';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function classifySentence(sentence: string): DeonticCategory | null {
  const trimmed = sentence.trim();
  if (!trimmed) return null;
  if (/してはならない|禁止する|許されない|できないものとする|禁ずる/.test(trimmed)) {
    return 'prohibition';
  }
  if (/しなければならない|義務を負う|努めなければならない|ものとする|提出する|報告する|届け出なければならない/.test(trimmed)) {
    return 'obligation';
  }
  if (/することができる|認めることができる|請求することができる|妨げない/.test(trimmed)) {
    return 'permission';
  }
  if (/権利を有する|保証される|取得する/.test(trimmed)) {
    return 'right';
  }
  if (/とは、|をいう|を目的とする/.test(trimmed)) {
    return 'definition';
  }
  return null;
}

function splitSubjectAndCondition(sentence: string): {
  subject: string;
  condition: string;
  effect: string;
} {
  let remaining = sentence.trim();
  let subject = '従業員（または会社）';
  let condition = '該当要件充足時';

  // Extract subject before 「は、」
  const subjMatch = remaining.match(/^([^、。]{2,28})は、(.*)$/);
  if (subjMatch) {
    subject = subjMatch[1].trim();
    remaining = subjMatch[2].trim();
  }

  // Extract conditional clause (〜とき、 / 〜場合において、 / 〜ときは、)
  const condMatch = remaining.match(/^(.*?(?:とき|場合において|場合|ときは|限り|際))、(.*)$/);
  if (condMatch) {
    condition = condMatch[1].trim();
    remaining = condMatch[2].trim();
  }

  return {
    subject,
    condition,
    effect: remaining.replace(/。$/, ''),
  };
}

export function extractLegalRules(doc: LegalDocument): ExtractedLegalRule[] {
  const nums = computeDocumentNumbers(doc);
  const articles = flattenArticles(doc.provisions);
  const rules: ExtractedLegalRule[] = [];

  for (const art of articles) {
    if (art.isDeleted) continue;
    const info = nums.get(art.id);
    const artLabel = info?.shortLabel ?? '条';
    const artEid = info?.aknEid ?? art.id;

    art.paragraphs.forEach((para, pIdx) => {
      const sentences = para.content
        .split(/(?<=。)/)
        .map((s) => s.trim())
        .filter(Boolean);

      sentences.forEach((sentence, sIdx) => {
        const category = classifySentence(sentence);
        if (!category) return;
        const parsed = splitSubjectAndCondition(sentence);
        rules.push({
          id: `rule_${artEid}_p${pIdx + 1}_s${sIdx + 1}`,
          articleId: art.id,
          articleLabel: artLabel,
          articleEid: artEid,
          paragraphIndex: pIdx + 1,
          category,
          subject: parsed.subject,
          condition: parsed.condition,
          effect: parsed.effect,
          sourceSentence: sentence,
        });
      });

      // Also check direct item texts when paragraph intro implies obligation/prohibition
      if (para.items.length > 0 && /次に掲げる|次の各号/.test(para.content)) {
        const parentCat = classifySentence(para.content);
        if (parentCat) {
          para.items.forEach((item, iIdx) => {
            if (item.isDeleted || !item.content.trim()) return;
            rules.push({
              id: `rule_${artEid}_p${pIdx + 1}_i${iIdx + 1}`,
              articleId: art.id,
              articleLabel: artLabel,
              articleEid: `${artEid}__para_${pIdx + 1}__item_${iIdx + 1}`,
              paragraphIndex: pIdx + 1,
              category: parentCat,
              subject: splitSubjectAndCondition(para.content).subject,
              condition: para.content.replace(/。$/, ''),
              effect: item.content.trim(),
              sourceSentence: item.content.trim(),
            });
          });
        }
      }
    });
  }

  return rules;
}

// OASIS LegalRuleML Core Spec v1.0 Section 2準拠のDeonticオペレータタグ
const DEONTIC_TO_LRML_TAG: Record<DeonticCategory, string> = {
  obligation: 'lrml:Obligation',
  prohibition: 'lrml:Prohibition',
  permission: 'lrml:Permission',
  right: 'lrml:Right',
  definition: 'lrml:ConstitutiveStatement',
};

/**
 * OASIS LegalRuleML Core Specification v1.0 (OS) 準拠シリアライザ
 * 参考仕様: https://docs.oasis-open.org/legalruleml/legalruleml-core-spec/v1.0/os/legalruleml-core-spec-v1.0-os.html
 * lrml:LegalRuleML > lrml:LegalSources, lrml:Context, lrml:Statements (PrescriptiveStatement / ConstitutiveStatement)
 */
export function serializeToLegalRuleML(doc: LegalDocument): string {
  const rules = extractLegalRules(doc);
  const docKey = escapeXml(doc.meta.num || doc.id || 'reg1');
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!-- OASIS LegalRuleML Core Specification v1.0 (OS) Reference Implementation -->',
    '<!-- Documentation: https://docs.oasis-open.org/legalruleml/legalruleml-core-spec/v1.0/os/legalruleml-core-spec-v1.0-os.html -->',
    '<lrml:LegalRuleML xmlns:lrml="http://docs.oasis-open.org/legalruleml/ns/v1.0/"',
    '                  xmlns:ruleml="http://ruleml.org/spec"',
    '                  xmlns:akn="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"',
    '                  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    '  <!-- 1. 法的情報源 (LegalSources): 対象規程への準拠メタデータ -->',
    '  <lrml:LegalSources>',
    `    <lrml:LegalSource key="src_${docKey}" sameAs="#${escapeXml(doc.meta.title || 'CorporateRegulation')}"/>`,
    '  </lrml:LegalSources>',
    '  <!-- 2. コンテキスト (Context): 規程の適用範囲と主権ドメイン定義 -->',
    `  <lrml:Context key="ctx_${docKey}">`,
    `    <lrml:appliesSource keyref="#src_${docKey}"/>`,
    '  </lrml:Context>',
    '  <!-- 3. 規範ステートメント (Statements): 義務・禁止・許容および構成的ルールの定式化 -->',
    '  <lrml:Statements>',
  ];

  for (const rule of rules) {
    const tag = DEONTIC_TO_LRML_TAG[rule.category];
    const ruleKey = escapeXml(rule.id);
    const refEid = escapeXml(rule.articleEid);

    if (rule.category === 'definition') {
      // 構成的規範 (ConstitutiveStatement): 用語定義や効果発生ルール
      lines.push(`    <lrml:ConstitutiveStatement key="${ruleKey}">`);
      lines.push('      <lrml:hasTemplate>');
      lines.push('        <ruleml:Rule>');
      lines.push('          <ruleml:then>');
      lines.push('            <ruleml:Atom>');
      lines.push(`              <ruleml:Rel>${escapeXml(rule.effect)}</ruleml:Rel>`);
      lines.push(`              <ruleml:Var>${escapeXml(rule.subject)}</ruleml:Var>`);
      lines.push('            </ruleml:Atom>');
      lines.push('          </ruleml:then>');
      lines.push('        </ruleml:Rule>');
      lines.push('      </lrml:hasTemplate>');
      lines.push(`      <lrml:LegalReference refersTo="${refEid}"/>`);
      lines.push('    </lrml:ConstitutiveStatement>');
    } else {
      // 指示的規範 (PrescriptiveStatement): 義務 (Obligation) / 禁止 (Prohibition) / 許容 (Permission)
      lines.push(`    <lrml:PrescriptiveStatement key="${ruleKey}">`);
      lines.push('      <ruleml:Rule>');
      lines.push('        <ruleml:if>');
      lines.push('          <ruleml:Atom>');
      lines.push(`            <ruleml:Rel>${escapeXml(rule.condition)}</ruleml:Rel>`);
      lines.push(`            <ruleml:Var>${escapeXml(rule.subject)}</ruleml:Var>`);
      lines.push('          </ruleml:Atom>');
      lines.push('        </ruleml:if>');
      lines.push('        <ruleml:then>');
      lines.push(`          <${tag}>`);
      lines.push('            <ruleml:Atom>');
      lines.push(`              <ruleml:Rel>${escapeXml(rule.effect)}</ruleml:Rel>`);
      lines.push(`              <ruleml:Var>${escapeXml(rule.subject)}</ruleml:Var>`);
      lines.push('            </ruleml:Atom>');
      lines.push(`          </${tag}>`);
      lines.push('        </ruleml:then>');
      lines.push('      </ruleml:Rule>');
      lines.push(`      <lrml:LegalReference refersTo="${refEid}"/>`);
      lines.push('    </lrml:PrescriptiveStatement>');
    }
  }

  lines.push('  </lrml:Statements>');
  lines.push('</lrml:LegalRuleML>');
  return lines.join('\n');
}
