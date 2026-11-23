import type {
  ArticleNode,
  ComputedNumberInfo,
  ItemNode,
  LegalDocument,
  ParagraphNode,
  ProvisionNode,
} from '../types/legal';
import { computeDocumentNumbers, flattenArticles } from './numbering';

export type PreventionCategory =
  | 'relative_ref'
  | 'ref_granularity'
  | 'mutatis_mutandis'
  | 'bracket_balance'
  | 'typo_guard'
  | 'structure_integrity'
  | 'revision_impact';

export interface PreventionIssue {
  id: string;
  ruleCode: string;
  category: PreventionCategory;
  categoryLabel: string;
  severity: 'error' | 'warning' | 'info';
  title: string;
  description: string;
  articleId?: string;
  articleLabel: string;
  targetType?: 'article' | 'paragraph' | 'item' | 'suppl' | 'meta';
  targetId?: string;
  originalText?: string;
  suggestedText?: string;
  canQuickFix: boolean;
  engineerTip: string;
}

export interface RelativeRefResolution {
  id: string;
  sourceArticleId: string;
  sourceLabel: string;
  token: string;
  resolvedLabel: string;
  isBroken: boolean;
  shiftedFromBaseline?: string;
}

export interface XmlBuiltInProtection {
  id: string;
  title: string;
  description: string;
  liveMetric: string;
}

export interface ReleaseChecklistTemplate {
  id: string;
  label: string;
  reason: string;
}

export const RELEASE_CHECKLIST_ITEMS: ReleaseChecklistTemplate[] = [
  {
    id: 'chk_context_readthrough',
    label: '新旧対照表だけでなく、変更条文の前後・元条文を通読して文意が通るか確認した',
    reason: '対照表の差分箇所だけを見ると、前後の文脈や「同条」「ただし書」との接続崩れを見落としやすいため',
  },
  {
    id: 'chk_numbers_dates_amounts',
    label: '日付・金額・割合・期間・閾値（「以上／以下」「未満／超える」）の誤記がないか確認した',
    reason: '「1年以下」と「1年以上」、「未満」と「以下」のような逆転は構文上エラーにならず人手での確認が必須なため',
  },
  {
    id: 'chk_external_laws',
    label: '参照している外部法令・他規程の最新の施行状況や条番号ズレがないか確認した',
    reason: '改正予定・未施行の他規程や法改正による番号変更は、単一XMLファイルの静的解析だけでは検知できないため',
  },
  {
    id: 'chk_effective_transition',
    label: '施行期日・経過措置・関連規程（賃金規程・手順書・様式等）の同時改定に漏れがないか確認した',
    reason: '適用開始日のズレや運用マニュアル側の記載未更新による現場混乱を防ぐため',
  },
  {
    id: 'chk_peer_review',
    label: '立案者以外の担当者によるレビュー（読み合わせ・二重確認）を実施した',
    reason: '作成者自身の思い込み（誤変換・語句抜け・意図しない意味変化）を第三者視点で検出するため',
  },
];

// =========================================================================
// 数値・条番号パース補助
// =========================================================================

function parseJapaneseNumber(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const v = parseInt(s, 10);
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  const kanjiMap: Record<string, number> = {
    〇: 0,
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  let total = 0;
  let current = 0;
  let valid = false;
  for (const ch of s) {
    if (ch === '千') {
      total += (current || 1) * 1000;
      current = 0;
      valid = true;
    } else if (ch === '百') {
      total += (current || 1) * 100;
      current = 0;
      valid = true;
    } else if (ch === '十') {
      total += (current || 1) * 10;
      current = 0;
      valid = true;
    } else if (kanjiMap[ch] !== undefined) {
      current = kanjiMap[ch];
      valid = true;
    } else {
      return null;
    }
  }
  total += current;
  return valid && total > 0 ? total : null;
}

function normalizeArticleRefCode(articleRef: string): string | null {
  const cleaned = articleRef.replace(/^第/, '').replace(/条.*$/, '');
  const parts = cleaned.split('の');
  const parsed: number[] = [];
  for (const p of parts) {
    const n = parseJapaneseNumber(p);
    if (n === null) return null;
    parsed.push(n);
  }
  return parsed.join('_');
}

function isExternalLawPrefix(prefix: string | undefined): boolean {
  if (!prefix) return false;
  return !['本規則', '本規程', 'この規則', 'この規程', '当規則', '当規程'].includes(prefix);
}

function collectFlatItems(items: ItemNode[]): ItemNode[] {
  const out: ItemNode[] = [];
  for (const it of items) {
    out.push(it);
    if (it.children.length > 0) {
      out.push(...collectFlatItems(it.children));
    }
  }
  return out;
}

function collectArticleFullText(art: ArticleNode): string {
  const parts: string[] = [];
  if (art.caption) parts.push(art.caption);
  for (const p of art.paragraphs) {
    if (p.isDeleted) continue;
    if (p.content) parts.push(p.content);
    for (const it of collectFlatItems(p.items)) {
      if (!it.isDeleted && it.content) parts.push(it.content);
    }
  }
  return parts.join('\n');
}

// =========================================================================
// 1. 括弧・引用符バランス検証
// =========================================================================

const BRACKET_PAIRS: { open: string; close: string; name: string }[] = [
  { open: '「', close: '」', name: 'かぎ括弧「」' },
  { open: '『', close: '』', name: '二重かぎ括弧『』' },
  { open: '（', close: '）', name: '全角丸括弧（）' },
  { open: '(', close: ')', name: '半角丸括弧()' },
  { open: '【', close: '】', name: '隅付き括弧【】' },
];

function checkBracketBalance(
  text: string,
  targetType: 'article' | 'paragraph' | 'item',
  targetId: string,
  articleId: string,
  articleLabel: string
): PreventionIssue[] {
  if (!text) return [];
  const issues: PreventionIssue[] = [];

  for (const pair of BRACKET_PAIRS) {
    let depth = 0;
    let extraClose = 0;
    for (const ch of text) {
      if (ch === pair.open) {
        depth += 1;
      } else if (ch === pair.close) {
        if (depth > 0) {
          depth -= 1;
        } else {
          extraClose += 1;
        }
      }
    }

    if (depth > 0 || extraClose > 0) {
      const detail =
        depth > 0 && extraClose > 0
          ? `閉じ忘れ ${depth}件・余分な閉じ括弧 ${extraClose}件`
          : depth > 0
          ? `「${pair.open}」に対して「${pair.close}」が ${depth}箇所不足しています`
          : `対応する「${pair.open}」がない余分な「${pair.close}」が ${extraClose}箇所あります`;

      issues.push({
        id: `prev_brk_${targetId}_${pair.open}`,
        ruleCode: 'PREV-BRK-01',
        category: 'bracket_balance',
        categoryLabel: '括弧開閉不整合',
        severity: 'error',
        title: `${pair.name} の開閉が一致していません`,
        description: `${articleLabel}内で${detail}。読替え文言や略称定義の範囲が壊れる原因になります。`,
        articleId,
        articleLabel,
        targetType,
        targetId,
        originalText: text,
        canQuickFix: false,
        engineerTip: '文字列リテラルの閉じ忘れに相当する構文エラーです。該当箇所の括弧ペアを揃えてください。',
      });
    }
  }

  return issues;
}

// =========================================================================
// 2. 誤字・脱字・重複・表記揺れガード
// =========================================================================

interface TypoPatternRule {
  code: string;
  pattern: RegExp;
  replace: string | ((...args: string[]) => string);
  title: string;
  description: string;
  severity: 'error' | 'warning';
}

const TYPO_RULES: TypoPatternRule[] = [
  {
    code: 'PREV-TYPO-DUP01',
    pattern: /第第/g,
    replace: '第',
    title: '重複文字: 「第第」→「第」',
    description: '条・項番号の接頭辞「第」が重複しています。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-DUP02',
    pattern: /条条/g,
    replace: '条',
    title: '重複文字: 「条条」→「条」',
    description: '「条」が2文字連続しています。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-DUP03',
    pattern: /項項/g,
    replace: '項',
    title: '重複文字: 「項項」→「項」',
    description: '「項」が2文字連続しています。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-DUP04',
    pattern: /ととともに/g,
    replace: 'とともに',
    title: '重複文字: 「ととともに」→「とともに」',
    description: '助詞「と」が重複しています（実務手引での頻出誤記）。',
    severity: 'warning',
  },
  {
    code: 'PREV-TYPO-DUP05',
    pattern: /若ししくは/g,
    replace: '若しくは',
    title: '重複文字: 「若ししくは」→「若しくは」',
    description: '改行や変換時に生じやすい「若ししくは」の重複誤記です。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-DUP06',
    pattern: /においてにおいて/g,
    replace: 'において',
    title: '重複表現: 「においてにおいて」→「において」',
    description: '「において」が重複しています。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-DUP07',
    pattern: /。。/g,
    replace: '。',
    title: '句点の重複: 「。。」→「。」',
    description: '句点「。」が2つ連続しています。',
    severity: 'warning',
  },
  {
    code: 'PREV-TYPO-DUP08',
    pattern: /、、/g,
    replace: '、',
    title: '読点の重複: 「、、」→「、」',
    description: '読点「、」が2つ連続しています。',
    severity: 'warning',
  },
  {
    code: 'PREV-TYPO-REL01',
    pattern: /同法同項/g,
    replace: '同項',
    title: '重複表現: 「同法同項」',
    description: '「同法同項」は誤用です。同一規程の項を指す場合は「同項」、別規程を指す場合は「同法第○条第○項」と記載します。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-REL02',
    pattern: /同条同項/g,
    replace: '同項',
    title: '重複表現: 「同条同項」→「同項」',
    description: '「同条同項」ではなく「同項」または「同条第○項」と記載するのが標準です。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-OMIT01',
    pattern: /第([一二三四五六七八九十百千0-9]+)の([一二三四五六七八九十0-9]+)(?=第[一二三四五六七八九十0-9]+[項号]|の規定|に|を|から|まで)/g,
    replace: '第$1条の$2',
    title: '「条」の脱字疑い（例: 第23の2 → 第23条の2）',
    description: '枝番付き条番号の「条」が抜け落ちている可能性があります。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-OMIT02',
    pattern: /(同法|同規程|同規則|本規程|本規則|この規程|この規則)([一二三四五六七八九十百千0-9]+条)/g,
    replace: '$1第$2',
    title: '「第」の脱字（例: 同法3条 → 同法第3条）',
    description: '「同法」「本規程」等に続く条番号の「第」が抜けています。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-HOMO01',
    pattern: /末満/g,
    replace: '未満',
    title: '誤変換: 「末満」→「未満」',
    description: '「末（すえ）」と「未（いま）だ」の類似漢字による誤記です。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-HOMO02',
    pattern: /他数/g,
    replace: '多数',
    title: '同音異義誤変換: 「他数」→「多数」',
    description: '「他数」は誤変換の可能性が高い表現です。',
    severity: 'warning',
  },
  {
    code: 'PREV-TYPO-HOMO03',
    pattern: /徴役/g,
    replace: '懲役',
    title: '類似漢字誤記: 「徴役」→「懲役」',
    description: '「徴（ちょう）」と「懲（ちょう）」の類似漢字による誤記です。',
    severity: 'error',
  },
  {
    code: 'PREV-TYPO-HOMO04',
    pattern: /異義(?!を唱|なく)/g,
    replace: '異議',
    title: '同音異義誤変換: 「異義」→「異議」',
    description: '異議申立て・異議の場面では「異議」を用います（「異なる意味」の意図でないか確認してください）。',
    severity: 'warning',
  },
  {
    code: 'PREV-TYPO-STD01',
    pattern: /行なう/g,
    replace: '行う',
    title: '送り仮名表記: 「行なう」→「行う」',
    description: '公用文・社内規程では「行う」と送るのが標準です。',
    severity: 'warning',
  },
  {
    code: 'PREV-TYPO-STD02',
    pattern: /但し/g,
    replace: 'ただし',
    title: '接続詞のひらがな化: 「但し」→「ただし」',
    description: 'ただし書の「ただし」は平仮名表記にするのが標準です。',
    severity: 'warning',
  },
];

function checkTypoPatterns(
  text: string,
  targetType: 'article' | 'paragraph' | 'item',
  targetId: string,
  articleId: string,
  articleLabel: string
): PreventionIssue[] {
  if (!text) return [];
  const issues: PreventionIssue[] = [];

  for (const rule of TYPO_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(text)) {
      rule.pattern.lastIndex = 0;
      const suggested =
        typeof rule.replace === 'string'
          ? text.replace(rule.pattern, rule.replace)
          : text.replace(rule.pattern, rule.replace);

      if (suggested === text) continue;

      issues.push({
        id: `prev_typo_${rule.code}_${targetId}`,
        ruleCode: rule.code,
        category: 'typo_guard',
        categoryLabel: '誤字・脱字・重複',
        severity: rule.severity,
        title: rule.title,
        description: rule.description,
        articleId,
        articleLabel,
        targetType,
        targetId,
        originalText: text,
        suggestedText: suggested,
        canQuickFix: true,
        engineerTip: '自動置換によるワンクリック修正が可能です（意図した専門用語でないか差分を確認してください）。',
      });
    }
  }

  // 「（以下同じ）」の句点抜けチェック（公用文では「（以下同じ。）」が原則、企業規程での統一確認）
  if (/（以下(?:この[章節条項]において)?同じ）/.test(text)) {
    const fixed = text.replace(/（以下((?:この[章節条項]において)?)同じ）/g, '（以下$1同じ。）');
    issues.push({
      id: `prev_typo_onaji_${targetId}`,
      ruleCode: 'PREV-TYPO-PUNCT',
      category: 'typo_guard',
      categoryLabel: '略称末尾句点',
      severity: 'info',
      title: '「（以下同じ。）」の末尾句点',
      description: '「（以下同じ）」に句点「。」が抜けています。公用文・規程標準では「（以下同じ。）」とします。',
      articleId,
      articleLabel,
      targetType,
      targetId,
      originalText: text,
      suggestedText: fixed,
      canQuickFix: true,
      engineerTip: '括弧で閉じる略称定義・範囲指定の文末には句点「。」を付けることで、文の切れ目を明確化できます。',
    });
  }

  return issues;
}

// =========================================================================
// 3. 相対参照（前条・次条・前項・次項・同条）の解決＆ポインタ検証
// =========================================================================

function inspectRelativeReferences(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>,
  baselineDoc?: LegalDocument
): { issues: PreventionIssue[]; resolutions: RelativeRefResolution[] } {
  const issues: PreventionIssue[] = [];
  const resolutions: RelativeRefResolution[] = [];

  const baselineNums = baselineDoc ? computeDocumentNumbers(baselineDoc) : null;
  const baselineArticles = baselineDoc ? flattenArticles(baselineDoc.provisions) : [];
  const baselineArticleMap = new Map(baselineArticles.map((a) => [a.id, a]));

  const buildBaselineIndex = () => {
    const map = new Map<string, { prevArt?: ArticleNode; nextArt?: ArticleNode }>();
    for (let i = 0; i < baselineArticles.length; i++) {
      map.set(baselineArticles[i].id, {
        prevArt: i > 0 ? baselineArticles[i - 1] : undefined,
        nextArt: i < baselineArticles.length - 1 ? baselineArticles[i + 1] : undefined,
      });
    }
    return map;
  };
  const baselineNeighborMap = baselineDoc ? buildBaselineIndex() : null;

  const inspectScope = (scopeArticles: ArticleNode[], scopePrefix: string) => {
    for (let aIdx = 0; aIdx < scopeArticles.length; aIdx++) {
      const art = scopeArticles[aIdx];
      if (art.isDeleted) continue;

      const artInfo = numbers.get(art.id);
      const artLabel = `${scopePrefix}${artInfo?.shortLabel ?? '条'}`;
      const prevArt = aIdx > 0 ? scopeArticles[aIdx - 1] : undefined;
      const nextArt = aIdx < scopeArticles.length - 1 ? scopeArticles[aIdx + 1] : undefined;
      const prevArtLabel = prevArt
        ? `${scopePrefix}${numbers.get(prevArt.id)?.shortLabel ?? '条'}${prevArt.caption ? `（${prevArt.caption}）` : ''}`
        : undefined;
      const nextArtLabel = nextArt
        ? `${scopePrefix}${numbers.get(nextArt.id)?.shortLabel ?? '条'}${nextArt.caption ? `（${nextArt.caption}）` : ''}`
        : undefined;

      // 改版前の同一条文の前後条文と比較（XML IDベースで厳密比較）
      let baselineShiftedPrev: string | undefined;
      let baselineShiftedNext: string | undefined;
      if (baselineNeighborMap && baselineNums && baselineArticleMap.has(art.id)) {
        const bNeighbors = baselineNeighborMap.get(art.id);
        if (bNeighbors?.prevArt && prevArt && bNeighbors.prevArt.id !== prevArt.id) {
          const bPrevLabel = baselineNums.get(bNeighbors.prevArt.id)?.shortLabel ?? '旧条';
          baselineShiftedPrev = `改定前は ${bPrevLabel}（${bNeighbors.prevArt.caption || '無題'}）`;
        }
        if (bNeighbors?.nextArt && nextArt && bNeighbors.nextArt.id !== nextArt.id) {
          const bNextLabel = baselineNums.get(bNeighbors.nextArt.id)?.shortLabel ?? '旧条';
          baselineShiftedNext = `改定前は ${bNextLabel}（${bNeighbors.nextArt.caption || '無題'}）`;
        }
      }

      art.paragraphs.forEach((para, pIdx) => {
        if (para.isDeleted) return;
        const paraLabel = `${artLabel}第${pIdx + 1}項`;

        const checkText = (
          text: string,
          targetType: 'paragraph' | 'item',
          targetId: string,
          itemIndex?: number,
          siblingItems?: ItemNode[]
        ) => {
          if (!text) return;

          // 3a. 前条
          if (/前条/.test(text)) {
            const broken = !prevArt || Boolean(prevArt.isDeleted);
            resolutions.push({
              id: `rel_prev_art_${targetId}`,
              sourceArticleId: art.id,
              sourceLabel: artLabel,
              token: '前条',
              resolvedLabel: !prevArt
                ? '解決不能（先頭条文）'
                : prevArt.isDeleted
                ? `${prevArtLabel} [削除扱い]`
                : prevArtLabel!,
              isBroken: broken,
              shiftedFromBaseline: baselineShiftedPrev,
            });

            if (!prevArt) {
              issues.push({
                id: `prev_rel_no_prev_art_${targetId}`,
                ruleCode: 'PREV-REL-01',
                category: 'relative_ref',
                categoryLabel: '相対参照エラー',
                severity: 'error',
                title: '「前条」の参照先が存在しません',
                description: `${paraLabel}で「前条」を参照していますが、この条が先頭条文のため前の条が存在しません。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '先頭位置への移動または削除によって「前条」が無効になっています。具体的な「第○条」に書き換えてください。',
              });
            } else if (prevArt.isDeleted) {
              issues.push({
                id: `prev_rel_del_prev_art_${targetId}`,
                ruleCode: 'PREV-REL-01',
                category: 'relative_ref',
                categoryLabel: '相対参照エラー',
                severity: 'error',
                title: '「前条」が削除扱いの条文を指しています',
                description: `${paraLabel}の「前条」は削除扱いとなった ${prevArtLabel} を指しています。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '手前の条が削除されると「前条」が欠番条文を指してしまいます。実在する条番号を明示してください。',
              });
            } else if (baselineShiftedPrev) {
              issues.push({
                id: `prev_rel_shift_prev_${targetId}`,
                ruleCode: 'PREV-REV-REL01',
                category: 'revision_impact',
                categoryLabel: '改版ポインタズレ',
                severity: 'warning',
                title: '改定により「前条」の指す条文が変化しました',
                description: `${paraLabel}の「前条」は現在 ${prevArtLabel} を指していますが、${baselineShiftedPrev} を指していました（条の挿入・削除によるポインタズレ）。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '直前に新条文を挿入した場合、「前条」のままでは意図しない新条文を参照してしまいます。「第○条」の絶対指定へ直すことを検討してください。',
              });
            }
          }

          // 3b. 次条
          if (/次条/.test(text)) {
            const broken = !nextArt || Boolean(nextArt.isDeleted);
            resolutions.push({
              id: `rel_next_art_${targetId}`,
              sourceArticleId: art.id,
              sourceLabel: artLabel,
              token: '次条',
              resolvedLabel: !nextArt
                ? '解決不能（最終条文）'
                : nextArt.isDeleted
                ? `${nextArtLabel} [削除扱い]`
                : nextArtLabel!,
              isBroken: broken,
              shiftedFromBaseline: baselineShiftedNext,
            });

            if (!nextArt) {
              issues.push({
                id: `prev_rel_no_next_art_${targetId}`,
                ruleCode: 'PREV-REL-01',
                category: 'relative_ref',
                categoryLabel: '相対参照エラー',
                severity: 'error',
                title: '「次条」の参照先が存在しません',
                description: `${paraLabel}で「次条」を参照していますが、末尾条文のため次の条が存在しません。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '末尾条文や条の削除により「次条」が無効になっています。参照先を確認してください。',
              });
            } else if (nextArt.isDeleted) {
              issues.push({
                id: `prev_rel_del_next_art_${targetId}`,
                ruleCode: 'PREV-REL-01',
                category: 'relative_ref',
                categoryLabel: '相対参照エラー',
                severity: 'error',
                title: '「次条」が削除扱いの条文を指しています',
                description: `${paraLabel}の「次条」は削除扱いとなった ${nextArtLabel} を指しています。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '次の条文が削除されると「次条」が欠番を指します。有効な条番号で明示指定してください。',
              });
            } else if (baselineShiftedNext) {
              issues.push({
                id: `prev_rel_shift_next_${targetId}`,
                ruleCode: 'PREV-REV-REL02',
                category: 'revision_impact',
                categoryLabel: '改版ポインタズレ',
                severity: 'warning',
                title: '改定により「次条」の指す条文が変化しました',
                description: `${paraLabel}の「次条」は現在 ${nextArtLabel} を指していますが、${baselineShiftedNext} を指していました（直後への条追加・削除によるズレ）。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '直後に枝番や新条を挿入すると「次条」の意味が変わります。「第○条の2」のように絶対参照へ変更してください。',
              });
            }
          }

          // 3c. 前項 / 次項
          if (/前項/.test(text)) {
            const prevPara = pIdx > 0 ? art.paragraphs[pIdx - 1] : undefined;
            const broken = !prevPara || Boolean(prevPara.isDeleted);
            resolutions.push({
              id: `rel_prev_para_${targetId}`,
              sourceArticleId: art.id,
              sourceLabel: paraLabel,
              token: '前項',
              resolvedLabel: !prevPara
                ? '解決不能（第1項）'
                : prevPara.isDeleted
                ? `${artLabel}第${pIdx}項 [削除扱い]`
                : `${artLabel}第${pIdx}項`,
              isBroken: broken,
            });
            if (broken) {
              issues.push({
                id: `prev_rel_prev_para_${targetId}`,
                ruleCode: 'PREV-REL-02',
                category: 'relative_ref',
                categoryLabel: '相対参照エラー',
                severity: 'error',
                title: !prevPara ? '第1項内で「前項」が使用されています' : '「前項」が削除された項を指しています',
                description: `${paraLabel}内で「前項」を使用していますが、有効な前の項が存在しません。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '項の順序変更や削除で「前項」が境界外になっています。',
              });
            }
          }

          if (/次項/.test(text)) {
            const nextPara = pIdx < art.paragraphs.length - 1 ? art.paragraphs[pIdx + 1] : undefined;
            const broken = !nextPara || Boolean(nextPara.isDeleted);
            resolutions.push({
              id: `rel_next_para_${targetId}`,
              sourceArticleId: art.id,
              sourceLabel: paraLabel,
              token: '次項',
              resolvedLabel: !nextPara
                ? '解決不能（最終項）'
                : nextPara.isDeleted
                ? `${artLabel}第${pIdx + 2}項 [削除扱い]`
                : `${artLabel}第${pIdx + 2}項`,
              isBroken: broken,
            });
            if (broken) {
              issues.push({
                id: `prev_rel_next_para_${targetId}`,
                ruleCode: 'PREV-REL-02',
                category: 'relative_ref',
                categoryLabel: '相対参照エラー',
                severity: 'error',
                title: !nextPara ? '最終項内で「次項」が使用されています' : '「次項」が削除された項を指しています',
                description: `${paraLabel}内で「次項」を使用していますが、有効な次の項が存在しません。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '後続の項が削除・分離された可能性があります。参照先を確認してください。',
              });
            }
          }

          // 3d. 前号 / 次号 (号内部のみ)
          if (targetType === 'item' && itemIndex !== undefined && siblingItems) {
            if (/前号/.test(text) && (itemIndex === 0 || siblingItems[itemIndex - 1]?.isDeleted)) {
              issues.push({
                id: `prev_rel_prev_item_${targetId}`,
                ruleCode: 'PREV-REL-02',
                category: 'relative_ref',
                categoryLabel: '相対参照エラー',
                severity: 'error',
                title: itemIndex === 0 ? '第1号内で「前号」が使用されています' : '「前号」が削除された号を指しています',
                description: `${paraLabel}の第${itemIndex + 1}号で「前号」を参照していますが、有効な前の号がありません。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '先頭の号では「前号」は使えません。号の並べ替え・削除後の修正漏れを確認してください。',
              });
            }
            if (
              /次号/.test(text) &&
              (itemIndex === siblingItems.length - 1 || siblingItems[itemIndex + 1]?.isDeleted)
            ) {
              issues.push({
                id: `prev_rel_next_item_${targetId}`,
                ruleCode: 'PREV-REL-02',
                category: 'relative_ref',
                categoryLabel: '相対参照エラー',
                severity: 'error',
                title:
                  itemIndex === siblingItems.length - 1
                    ? '最終号内で「次号」が使用されています'
                    : '「次号」が削除された号を指しています',
                description: `${paraLabel}の第${itemIndex + 1}号で「次号」を参照していますが、有効な次の号がありません。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '末尾の号では「次号」は無効参照となります。',
              });
            }
          }

          // 3e. 「同条」の先行詞曖昧性・欠落チェック（例: 第Y条…第Z条…同条 の間に別条が入ったケース）
          if (/同条/.test(text)) {
            const firstDoujouIdx = text.indexOf('同条');
            const beforeDoujou = text.slice(0, firstDoujouIdx);
            const priorRefs = Array.from(
              new Set(
                beforeDoujou.match(/第[一二三四五六七八九十百千0-9]+条(?:の[一二三四五六七八九十0-9]+)?/g) || []
              )
            );
            const prevParaText = pIdx > 0 ? art.paragraphs[pIdx - 1]?.content || '' : '';
            const prevParaRefs = Array.from(
              new Set(
                prevParaText.match(/第[一二三四五六七八九十百千0-9]+条(?:の[一二三四五六七八九十0-9]+)?/g) || []
              )
            );

            if (priorRefs.length >= 2) {
              resolutions.push({
                id: `rel_doujou_${targetId}`,
                sourceArticleId: art.id,
                sourceLabel: paraLabel,
                token: '同条',
                resolvedLabel: `要確認（直前に ${priorRefs.join(' / ')} が混在）`,
                isBroken: true,
              });
              issues.push({
                id: `prev_rel_doujou_ambig_${targetId}`,
                ruleCode: 'PREV-REL-03',
                category: 'relative_ref',
                categoryLabel: '同条の参照ズレ疑い',
                severity: 'warning',
                title: '「同条」の前に複数の異なる条番号が出現しています',
                description: `${paraLabel}で「同条」を使用していますが、直前に「${priorRefs.join('」「')}」が並んでいるため、「同条」が直前の別条にすり替わっているおそれがあります。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '条文追記で途中に別の「第Z条」が割り込むと、「同条」が意図せず第Z条を指すバグ（実務手引 別紙1の頻出誤り）になります。具体的な条番号へ明記することを推奨します。',
              });
            } else if (priorRefs.length === 1) {
              resolutions.push({
                id: `rel_doujou_${targetId}`,
                sourceArticleId: art.id,
                sourceLabel: paraLabel,
                token: '同条',
                resolvedLabel: `${priorRefs[0]}（同文内先行詞）`,
                isBroken: false,
              });
            } else if (prevParaRefs.length > 0) {
              resolutions.push({
                id: `rel_doujou_${targetId}`,
                sourceArticleId: art.id,
                sourceLabel: paraLabel,
                token: '同条',
                resolvedLabel: `${prevParaRefs[prevParaRefs.length - 1]}（前項より継承）`,
                isBroken: false,
              });
            } else {
              resolutions.push({
                id: `rel_doujou_${targetId}`,
                sourceArticleId: art.id,
                sourceLabel: paraLabel,
                token: '同条',
                resolvedLabel: '解決不能（先行条番号なし）',
                isBroken: true,
              });
              issues.push({
                id: `prev_rel_doujou_missing_${targetId}`,
                ruleCode: 'PREV-REL-04',
                category: 'relative_ref',
                categoryLabel: '同条の参照先不明',
                severity: 'error',
                title: '「同条」が指すべき直前の条番号が見つかりません',
                description: `${paraLabel}内で「同条」を使用していますが、同じ項・直前項に先行する「第○条」がありません。`,
                articleId: art.id,
                articleLabel: artLabel,
                targetType,
                targetId,
                canQuickFix: false,
                engineerTip: '先行する記述の削除や項の分離により、代名詞「同条」が宙に浮いています。',
              });
            }
          }
        };

        checkText(para.content, 'paragraph', para.id);

        const walkItems = (items: ItemNode[]) => {
          items.forEach((it, idx) => {
            if (!it.isDeleted) {
              checkText(it.content, 'item', it.id, idx, items);
            }
            if (it.children.length > 0) walkItems(it.children);
          });
        };
        walkItems(para.items);
      });
    }
  };

  inspectScope(flattenArticles(doc.provisions), '');
  for (const suppl of doc.supplProvisions) {
    inspectScope(suppl.articles, '附則');
  }

  return { issues, resolutions };
}

// =========================================================================
// 4. 項・号・範囲指定の粒度チェック + 5. 準用・読替え元文言の実在チェック
// =========================================================================

function inspectGranularityAndMutatisMutandis(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>
): PreventionIssue[] {
  const issues: PreventionIssue[] = [];
  const mainArticles = flattenArticles(doc.provisions);

  const codeToArticle = new Map<string, { art: ArticleNode; index: number; label: string }>();
  mainArticles.forEach((art, idx) => {
    const info = numbers.get(art.id);
    if (!info) return;
    const entry = { art, index: idx, label: info.shortLabel };
    codeToArticle.set(info.numericCode, entry);
    if (info.branchChain.length === 0) {
      codeToArticle.set(String(info.baseNum), entry);
    }
  });

  // 項・号の存在チェック用正規表現
  const granularRefRegex =
    /(?:([一-龠ぁ-んァ-ヶa-zA-Z0-9]+法|[一-龠ぁ-んァ-ヶa-zA-Z0-9]+令|[一-龠ぁ-んァ-ヶa-zA-Z0-9]+規則))?(第[一二三四五六七八九十百千0-9]+条(?:の[一二三四五六七八九十0-9]+)?)(?:第([一二三四五六七八九十0-9]+)項)?(?:第([一二三四五六七八九十0-9]+)号)?/g;

  // 範囲参照: 第X条から第Y条まで
  const rangeRegex =
    /(?:([一-龠ぁ-んァ-ヶa-zA-Z0-9]+法|[一-龠ぁ-んァ-ヶa-zA-Z0-9]+令|[一-龠ぁ-んァ-ヶa-zA-Z0-9]+規則))?(第[一二三四五六七八九十百千0-9]+条(?:の[一二三四五六七八九十0-9]+)?)から(第[一二三四五六七八九十百千0-9]+条(?:の[一二三四五六七八九十0-9]+)?)まで/g;

  // 読替え元文言抽出: 第Y条(第Z項)...中「○○」とあるのは「△△」
  const readReplaceRegex =
    /(?:([一-龠ぁ-んァ-ヶa-zA-Z0-9]+法|[一-龠ぁ-んァ-ヶa-zA-Z0-9]+令|[一-龠ぁ-んァ-ヶa-zA-Z0-9]+規則))?(第[一二三四五六七八九十百千0-9]+条(?:の[一二三四五六七八九十0-9]+)?)(?:第([一二三四五六七八九十0-9]+)項)?(?:[^。「」\n]{0,24})中\s*「([^」]{1,120})」とあるのは\s*「([^」]{0,120})」/g;

  const inspectText = (
    text: string,
    srcArt: ArticleNode,
    srcLabel: string,
    targetType: 'paragraph' | 'item',
    targetId: string
  ) => {
    if (!text) return;

    // 4a. 項・号の粒度検証
    granularRefRegex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = granularRefRegex.exec(text)) !== null) {
      const extPrefix = m[1];
      if (isExternalLawPrefix(extPrefix)) continue;

      const artStr = m[2];
      const paraNumRaw = m[3];
      const itemNumRaw = m[4];
      if (!paraNumRaw && !itemNumRaw) continue; // 第○条のみは xmlAudit.ts が検証済み

      const code = normalizeArticleRefCode(artStr);
      if (!code) continue;
      const targetEntry = codeToArticle.get(code);
      if (!targetEntry || targetEntry.art.isDeleted) continue;

      const targetArt = targetEntry.art;
      const paraNum = paraNumRaw ? parseJapaneseNumber(paraNumRaw) : null;
      const itemNum = itemNumRaw ? parseJapaneseNumber(itemNumRaw) : null;

      if (paraNum !== null) {
        if (paraNum > targetArt.paragraphs.length) {
          issues.push({
            id: `prev_gran_para_missing_${targetId}_${code}_${paraNum}`,
            ruleCode: 'PREV-GRAN-01',
            category: 'ref_granularity',
            categoryLabel: '項番号エラー',
            severity: 'error',
            title: `存在しない項の参照: ${artStr}第${paraNumRaw}項`,
            description: `${srcLabel}で「${artStr}第${paraNumRaw}項」を参照していますが、${targetEntry.label}は全${targetArt.paragraphs.length}項しかありません。`,
            articleId: srcArt.id,
            articleLabel: srcLabel,
            targetType,
            targetId,
            canQuickFix: false,
            engineerTip: '項の統合や削除によって参照先の項番号が存在しなくなっています。',
          });
          continue;
        }

        if (
          paraNum === 1 &&
          targetArt.paragraphs.length === 1 &&
          doc.style.omitFirstParagraphNum &&
          itemNum === null
        ) {
          issues.push({
            id: `prev_gran_omit_p1_${targetId}_${code}`,
            ruleCode: 'PREV-GRAN-02',
            category: 'ref_granularity',
            categoryLabel: '項指定の過剰表記',
            severity: 'warning',
            title: `単一項の条文に「第${paraNumRaw}項」が付いています: ${artStr}第${paraNumRaw}項`,
            description: `${targetEntry.label}は1項のみ（第1項番号省略）のため、「${artStr}」と記載するのが標準ルールです（逆に将来第2項を追加した際に整合確認が必要になります）。`,
            articleId: srcArt.id,
            articleLabel: srcLabel,
            targetType,
            targetId,
            canQuickFix: false,
            engineerTip: '項建てがない条文への「第1項」付け誤りは法制執務手引（別紙2）で典型的な確認対象です。',
          });
        }
      }

      if (itemNum !== null) {
        if (paraNum === null && targetArt.paragraphs.length > 1) {
          issues.push({
            id: `prev_gran_miss_para_${targetId}_${code}_${itemNum}`,
            ruleCode: 'PREV-GRAN-03',
            category: 'ref_granularity',
            categoryLabel: '項指定の書き漏れ',
            severity: 'warning',
            title: `複数項ある条文の号参照で「第○項」が省略されています: ${artStr}第${itemNumRaw}号`,
            description: `${targetEntry.label}には${targetArt.paragraphs.length}つの項があるため、「${artStr}第○項第${itemNumRaw}号」と項を特定しないとどの項の号か曖昧になります。`,
            articleId: srcArt.id,
            articleLabel: srcLabel,
            targetType,
            targetId,
            canQuickFix: false,
            engineerTip: '別紙1例2「第Y条第1項第7号とすべきところ第Y条第7号と書き漏らした」に相当するバグを防止します。',
          });
        } else {
          const targetPara = targetArt.paragraphs[(paraNum ?? 1) - 1];
          if (targetPara && itemNum > targetPara.items.length) {
            issues.push({
              id: `prev_gran_item_missing_${targetId}_${code}_${paraNum ?? 1}_${itemNum}`,
              ruleCode: 'PREV-GRAN-04',
              category: 'ref_granularity',
              categoryLabel: '号番号エラー',
              severity: 'error',
              title: `存在しない号の参照: ${m[0]}`,
              description: `${srcLabel}で「${m[0]}」を参照していますが、該当項には現在 ${targetPara.items.length}号しか存在しません。`,
              articleId: srcArt.id,
              articleLabel: srcLabel,
              targetType,
              targetId,
              canQuickFix: false,
              engineerTip: '号の削除や追加に伴って参照先の号数がズレています。',
            });
          }
        }
      }
    }

    // 4b. 範囲参照チェック（第○条から第△条まで）
    rangeRegex.lastIndex = 0;
    let rm: RegExpExecArray | null;
    while ((rm = rangeRegex.exec(text)) !== null) {
      if (isExternalLawPrefix(rm[1])) continue;
      const startCode = normalizeArticleRefCode(rm[2]);
      const endCode = normalizeArticleRefCode(rm[3]);
      if (!startCode || !endCode) continue;
      const startEntry = codeToArticle.get(startCode);
      const endEntry = codeToArticle.get(endCode);
      if (!startEntry || !endEntry) continue;

      if (startEntry.index >= endEntry.index) {
        issues.push({
          id: `prev_range_order_${targetId}_${startCode}_${endCode}`,
          ruleCode: 'PREV-GRAN-05',
          category: 'ref_granularity',
          categoryLabel: '範囲参照の逆転',
          severity: 'error',
          title: `条文範囲の順序が不正です: ${rm[2]}から${rm[3]}まで`,
          description: `${srcLabel}の範囲指定で開始条（${startEntry.label}）が終了条（${endEntry.label}）より後または同一になっています。`,
          articleId: srcArt.id,
          articleLabel: srcLabel,
          targetType,
          targetId,
          canQuickFix: false,
          engineerTip: '条の移動や削除により範囲指定の前後関係が破綻しています。',
        });
      } else {
        const deletedInRange = mainArticles
          .slice(startEntry.index, endEntry.index + 1)
          .filter((a) => a.isDeleted)
          .map((a) => numbers.get(a.id)?.shortLabel ?? '条');
        if (deletedInRange.length > 0) {
          issues.push({
            id: `prev_range_deleted_${targetId}_${startCode}_${endCode}`,
            ruleCode: 'PREV-GRAN-06',
            category: 'ref_granularity',
            categoryLabel: '範囲内の削除条文',
            severity: 'warning',
            title: `参照範囲（${rm[2]}〜${rm[3]}）に削除条文が含まれています`,
            description: `${srcLabel}で参照している範囲内に削除扱いの条文（${deletedInRange.join('、')}）が含まれています。範囲の意図に誤りがないか確認してください。`,
            articleId: srcArt.id,
            articleLabel: srcLabel,
            targetType,
            targetId,
            canQuickFix: false,
            engineerTip: '別紙2「第○条から第△条まで」の中に追加・削除された条文がある場合、単純検索で見落とされやすいため自動警告します。',
          });
        }
      }
    }

    // 5. 準用・読替え規定の検証
    if (/準用|読み替え|例による/.test(text)) {
      readReplaceRegex.lastIndex = 0;
      let rr: RegExpExecArray | null;
      while ((rr = readReplaceRegex.exec(text)) !== null) {
        if (isExternalLawPrefix(rr[1])) continue;
        const targetArtStr = rr[2];
        const targetParaRaw = rr[3];
        const sourcePhrase = rr[4];
        const code = normalizeArticleRefCode(targetArtStr);
        if (!code) continue;
        const targetEntry = codeToArticle.get(code);
        if (!targetEntry) continue;

        let targetCorpus = '';
        if (targetParaRaw) {
          const pNum = parseJapaneseNumber(targetParaRaw);
          const pNode = pNum ? targetEntry.art.paragraphs[pNum - 1] : undefined;
          targetCorpus = pNode
            ? `${pNode.content}\n${collectFlatItems(pNode.items).map((i) => i.content).join('\n')}`
            : collectArticleFullText(targetEntry.art);
        } else {
          targetCorpus = collectArticleFullText(targetEntry.art);
        }

        if (!targetCorpus.includes(sourcePhrase)) {
          issues.push({
            id: `prev_read_mismatch_${targetId}_${code}_${sourcePhrase.slice(0, 12)}`,
            ruleCode: 'PREV-READ-01',
            category: 'mutatis_mutandis',
            categoryLabel: '読替え元文言の不一致',
            severity: 'error',
            title: `読替元の文言「${sourcePhrase}」が ${targetArtStr}${targetParaRaw ? `第${targetParaRaw}項` : ''} に存在しません`,
            description: `${srcLabel}で ${targetArtStr}${targetParaRaw ? `第${targetParaRaw}項` : ''} 中「${sourcePhrase}」の読替えを指定していますが、参照先の条文テキストに一致する文字列が見つかりません。`,
            articleId: srcArt.id,
            articleLabel: srcLabel,
            targetType,
            targetId,
            canQuickFix: false,
            engineerTip: '別紙4の最重要バグ「準用先の文言を改定したのに、読替元の文字列を更新し忘れた（または書き漏らした）」状態を自動検知しています。',
          });
        }
      }

      // 孫準用の検出
      granularRefRegex.lastIndex = 0;
      let gr: RegExpExecArray | null;
      while ((gr = granularRefRegex.exec(text)) !== null) {
        if (isExternalLawPrefix(gr[1])) continue;
        const code = normalizeArticleRefCode(gr[2]);
        if (!code) continue;
        const targetEntry = codeToArticle.get(code);
        if (!targetEntry || targetEntry.art.id === srcArt.id) continue;
        if (/準用/.test(collectArticleFullText(targetEntry.art)) && /準用/.test(text)) {
          issues.push({
            id: `prev_magoyunyo_${targetId}_${code}`,
            ruleCode: 'PREV-READ-02',
            category: 'mutatis_mutandis',
            categoryLabel: '孫準用（多段準用）注意',
            severity: 'info',
            title: `${targetEntry.label}（別の準用規定）をさらに準用しています（孫準用）`,
            description: `${srcLabel}が参照する ${targetEntry.label} も準用規定を含んでいます。多段の準用は解釈ミスを誘発するため、必要な事項は直接書き下すことが推奨されます。`,
            articleId: srcArt.id,
            articleLabel: srcLabel,
            targetType,
            targetId,
            canQuickFix: false,
            engineerTip: '別紙4「孫準用はできる限り避ける」原則に基づく警告です。対象条文をコピーして明文化すると可読性と保守性が向上します。',
          });
          break;
        }
      }
    }
  };

  for (const art of mainArticles) {
    if (art.isDeleted) continue;
    const label = numbers.get(art.id)?.shortLabel ?? '条';
    for (const para of art.paragraphs) {
      if (para.isDeleted) continue;
      inspectText(para.content, art, label, 'paragraph', para.id);
      for (const it of collectFlatItems(para.items)) {
        if (!it.isDeleted) {
          inspectText(it.content, art, label, 'item', it.id);
        }
      }
    }
  }

  return issues;
}

// =========================================================================
// 6. 構造・定義スコープ・施行期日整合チェック
// =========================================================================

function inspectStructureAndScope(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>
): PreventionIssue[] {
  const issues: PreventionIssue[] = [];
  const mainArticles = flattenArticles(doc.provisions);

  // 6a. 枝番ブロックの末尾が「削除扱い」になっているケース (別紙6の1④)
  for (let i = 0; i < mainArticles.length; i++) {
    const art = mainArticles[i];
    const info = numbers.get(art.id);
    if (!info || !art.isBranch || !art.isDeleted) continue;

    const nextArt = mainArticles[i + 1];
    const nextInfo = nextArt ? numbers.get(nextArt.id) : undefined;
    const hasFollowingSameBaseBranch =
      nextInfo && nextInfo.baseNum === info.baseNum && nextInfo.branchChain.length > 0;

    if (!hasFollowingSameBaseBranch) {
      issues.push({
        id: `prev_struct_trail_branch_${art.id}`,
        ruleCode: 'PREV-STR-01',
        category: 'structure_integrity',
        categoryLabel: '末尾枝番の削除残存',
        severity: 'warning',
        title: `枝番の末尾「${info.shortLabel}」が削除扱い（欠番）になっています`,
        description: `${info.shortLabel}は枝番グループの最後尾に位置しています。後に続く枝番がない場合、「削除（欠番）」として残さず条自体を削除するのが標準ルールです。`,
        articleId: art.id,
        articleLabel: info.shortLabel,
        targetType: 'article',
        targetId: art.id,
        canQuickFix: false,
        engineerTip: '別紙6「枝番の最後のものについて『第○条の○ 削除』としていないか」のチェック項目です。',
      });
    }
  }

  // 6b. 1条のみの章・節で、章名と条の見出しが完全重複 (別紙6の1⑥)
  const checkSingleArticleContainers = (nodes: ProvisionNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'container') {
        if (
          node.children.length === 1 &&
          node.children[0].kind === 'article' &&
          !node.children[0].isDeleted &&
          node.children[0].caption &&
          node.children[0].caption.trim() === node.title.trim()
        ) {
          const child = node.children[0];
          const childLabel = numbers.get(child.id)?.shortLabel ?? '条';
          issues.push({
            id: `prev_struct_dup_cap_${child.id}`,
            ruleCode: 'PREV-STR-02',
            category: 'structure_integrity',
            categoryLabel: '見出し重複',
            severity: 'info',
            title: `章・節名と単一条の見出し「${child.caption}」が重複しています`,
            description: `「${node.title}」は1条（${childLabel}）のみで構成されていますが、章名と同じ見出しが付いています。`,
            articleId: child.id,
            articleLabel: childLabel,
            targetType: 'article',
            targetId: child.id,
            canQuickFix: false,
            engineerTip: '別紙6「章（節等）が一条のみで構成される場合に、当該条に章（節等）名と重複する見出しを付していないか」のチェックです。',
          });
        }
        checkSingleArticleContainers(node.children);
      }
    }
  };
  checkSingleArticleContainers(doc.provisions);

  // 6c. 略称定義の縦断チェック（重複定義・定義前使用・章限定スコープ漏れ）
  const registeredNames = new Set<string>();
  for (const ent of doc.entities || []) {
    registeredNames.add(ent.name);
    for (const al of ent.aliases || []) registeredNames.add(al);
  }

  interface AbbrDefSite {
    abbr: string;
    fullPhrase?: string;
    scope: 'doc' | 'chapter' | 'next_para';
    chapterId?: string;
    articleIndex: number;
    articleId: string;
    articleLabel: string;
    paraIndex: number;
  }
  const abbrSites: AbbrDefSite[] = [];

  const walkWithChapter = (nodes: ProvisionNode[], currentChapterId?: string) => {
    for (const node of nodes) {
      if (node.kind === 'container') {
        const nextChap = node.level === 'chapter' ? node.id : currentChapterId;
        walkWithChapter(node.children, nextChap);
      } else if (!node.isDeleted) {
        const artIdx = mainArticles.findIndex((a) => a.id === node.id);
        const artLabel = numbers.get(node.id)?.shortLabel ?? '条';
        node.paragraphs.forEach((p, pIdx) => {
          if (p.isDeleted) return;
          const texts = [p.content, ...collectFlatItems(p.items).map((i) => i.content)];
          for (const t of texts) {
            const abbrRegex =
              /([一-龠ぁ-んァ-ヶーA-Za-z0-9・]{2,30})?（以下(?:この章において同じ|次項において同じ|「([^」]{2,20})」と(?:いう|称する))。?）/g;
            let am: RegExpExecArray | null;
            while ((am = abbrRegex.exec(t)) !== null) {
              const matchedFull = am[1]?.trim();
              const matchedAbbr = am[2]?.trim();
              if (matchedAbbr) {
                abbrSites.push({
                  abbr: matchedAbbr,
                  fullPhrase: matchedFull,
                  scope: t.includes('以下この章において') ? 'chapter' : 'doc',
                  chapterId: currentChapterId,
                  articleIndex: artIdx,
                  articleId: node.id,
                  articleLabel: artLabel,
                  paraIndex: pIdx,
                });
              }
            }
          }
        });
      }
    }
  };
  walkWithChapter(doc.provisions);

  // 重複定義の検出
  const seenAbbrMap = new Map<string, AbbrDefSite>();
  for (const site of abbrSites) {
    const prev = seenAbbrMap.get(site.abbr);
    if (prev && prev.articleId !== site.articleId) {
      issues.push({
        id: `prev_scope_dup_abbr_${site.articleId}_${site.abbr}`,
        ruleCode: 'PREV-SCOPE-01',
        category: 'structure_integrity',
        categoryLabel: '略称の重複定義',
        severity: 'warning',
        title: `略称「${site.abbr}」が複数箇所で定義されています`,
        description: `略称「${site.abbr}」はすでに ${prev.articleLabel} で定義されていますが、${site.articleLabel} でも再度「以下『${site.abbr}』という」と定義されています。`,
        articleId: site.articleId,
        articleLabel: site.articleLabel,
        targetType: 'article',
        targetId: site.articleId,
        canQuickFix: false,
        engineerTip: '別紙3「定義語・略称の定め方に重複や混乱がないか」の縦断チェックです。定義の二重管理は改定時の更新漏れを招きます。',
      });
    } else if (!prev) {
      seenAbbrMap.set(site.abbr, site);
    }
  }

  // 定義前使用（前方参照）の検出（台帳登録語・正式名称の一部として出現しているケースは除外）
  const sortedRegisteredNames = Array.from(registeredNames)
    .filter((n) => n.length >= 2)
    .sort((a, b) => b.length - a.length);

  for (const [abbr, site] of seenAbbrMap.entries()) {
    if (abbr.length < 2 || registeredNames.has(abbr)) continue;
    for (let i = 0; i < site.articleIndex; i++) {
      const earlierArt = mainArticles[i];
      if (earlierArt.isDeleted) continue;
      let maskedText = collectArticleFullText(earlierArt);
      if (site.fullPhrase && site.fullPhrase.length > abbr.length) {
        maskedText = maskedText.split(site.fullPhrase).join(' ');
      }
      for (const regName of sortedRegisteredNames) {
        if (regName.length > abbr.length && regName.includes(abbr)) {
          maskedText = maskedText.split(regName).join(' ');
        }
      }
      if (maskedText.includes(abbr)) {
        const earlierLabel = numbers.get(earlierArt.id)?.shortLabel ?? '条';
        issues.push({
          id: `prev_scope_forward_${earlierArt.id}_${abbr}`,
          ruleCode: 'PREV-SCOPE-02',
          category: 'structure_integrity',
          categoryLabel: '略称の定義前使用',
          severity: 'warning',
          title: `略称「${abbr}」が定義（${site.articleLabel}）より前の条文で使われています`,
          description: `${earlierLabel}で「${abbr}」が登場していますが、その略称定義「以下『${abbr}』という」は後の ${site.articleLabel} に置かれています。`,
          articleId: earlierArt.id,
          articleLabel: earlierLabel,
          targetType: 'article',
          targetId: earlierArt.id,
          canQuickFix: false,
          engineerTip: '変数宣言前の参照（Use-Before-Declaration）に相当します。最初に登場する条文で略称を定義してください。',
        });
        break;
      }
    }
  }

  // 6d. 施行期日の整合チェック (別紙5)
  if (
    doc.meta.effectiveDate &&
    doc.meta.promulgationDate &&
    doc.meta.effectiveDate < doc.meta.promulgationDate
  ) {
    issues.push({
      id: `prev_date_retroactive_${doc.id}`,
      ruleCode: 'PREV-DATE-01',
      category: 'structure_integrity',
      categoryLabel: '施行日の前後矛盾',
      severity: 'warning',
      title: `施行日（${doc.meta.effectiveDate}）が制定・公布日（${doc.meta.promulgationDate}）より前になっています`,
      description: '意図した遡及適用でない場合、施行期日または制定日の入力ミスである可能性があります。',
      articleLabel: '基本メタ情報',
      targetType: 'meta',
      targetId: 'doc-meta',
      canQuickFix: false,
      engineerTip: '別紙5「施行期日が適切に定められているか」の基本チェックです。日付の前後関係を確認してください。',
    });
  }

  if (doc.supplProvisions.length > 0 && doc.meta.effectiveDate) {
    const effParts = doc.meta.effectiveDate.split('-');
    if (effParts.length === 3) {
      const effYear = parseInt(effParts[0], 10);
      const effMonth = parseInt(effParts[1], 10);
      const effDay = parseInt(effParts[2], 10);
      const reiwaYear = effYear - 2018;

      const supplText = doc.supplProvisions
        .map(
          (s) =>
            `${s.title} ${s.paragraphs.map((p) => p.content).join(' ')} ${s.articles.map(collectArticleFullText).join(' ')}`
        )
        .join(' ');

      const dateMatch = supplText.match(/(?:令和(\d+|元)年|(\d{4})年)\s*(\d+)月\s*(\d+)日/);
      if (dateMatch && supplText.includes('施行')) {
        const yParsed = dateMatch[1]
          ? dateMatch[1] === '元'
            ? 2019
            : 2018 + parseInt(dateMatch[1], 10)
          : parseInt(dateMatch[2], 10);
        const mParsed = parseInt(dateMatch[3], 10);
        const dParsed = parseInt(dateMatch[4], 10);

        if (yParsed !== effYear || mParsed !== effMonth || dParsed !== effDay) {
          const textDateStr = reiwaYear > 0
            ? `${yParsed}年${mParsed}月${dParsed}日`
            : `${yParsed}-${mParsed}-${dParsed}`;
          issues.push({
            id: `prev_date_suppl_mismatch_${doc.id}`,
            ruleCode: 'PREV-DATE-02',
            category: 'structure_integrity',
            categoryLabel: '施行日メタ不一致',
            severity: 'warning',
            title: `附則の施行日表記（${textDateStr}）とメタデータの施行日（${doc.meta.effectiveDate}）が異なっています`,
            description: '基本メタ情報の「施行日」と附則本文に記載された施行日付が食い違っています。',
            articleLabel: '附則 / メタ情報',
            targetType: 'meta',
            targetId: 'doc-meta',
            canQuickFix: false,
            engineerTip: 'Akoma Ntoso XML の <FRBRdate> 属性と本文の施行日表示が不一致になるのを防ぎます。',
          });
        }
      }
    }
  }

  return issues;
}

// =========================================================================
// 7. 改版時波及影響チェック（他規程からの引用ズレ・削除条文の定義喪失）
// =========================================================================

function inspectRevisionImpact(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>,
  allDocs: LegalDocument[],
  baselineDoc?: LegalDocument
): PreventionIssue[] {
  const issues: PreventionIssue[] = [];

  // 他規程の citations がこの規程の削除条文・改番条文を参照していないかチェック
  for (const other of allDocs) {
    if (other.id === doc.id) continue;
    for (const cite of other.citations || []) {
      const pointsToThisDoc =
        cite.targetDocId === doc.id ||
        (cite.targetDocTitle && cite.targetDocTitle === doc.meta.title);
      if (!pointsToThisDoc) continue;

      if (cite.targetArticleId) {
        const targetArt = flattenArticles(doc.provisions).find((a) => a.id === cite.targetArticleId);
        if (!targetArt) {
          issues.push({
            id: `prev_rev_broken_ext_${other.id}_${cite.id}`,
            ruleCode: 'PREV-REV-01',
            category: 'revision_impact',
            categoryLabel: '他規程への改版波及',
            severity: 'error',
            title: `他規程「${other.meta.title}」が参照している条文が削除されました`,
            description: `「${other.meta.title}」は本規程の（${cite.targetArticleRef || cite.phrase}）を引用していますが、現在その条文が見つかりません。`,
            articleLabel: '他規程連携',
            canQuickFix: false,
            engineerTip: '別紙2例13「他規程からの引用先を移動・削除して改正漏れが生じる」ミスを防止します。',
          });
        } else if (targetArt.isDeleted) {
          const nowLabel = numbers.get(targetArt.id)?.shortLabel ?? '条';
          issues.push({
            id: `prev_rev_deleted_ext_${other.id}_${cite.id}`,
            ruleCode: 'PREV-REV-02',
            category: 'revision_impact',
            categoryLabel: '他規程への改版波及',
            severity: 'error',
            title: `他規程「${other.meta.title}」が本規程の削除条文（${nowLabel}）を参照中`,
            description: `「${other.meta.title}」の引用「${cite.phrase}」が指す ${nowLabel} が削除扱いとなっています。他規程側の同時改定が必要です。`,
            articleId: targetArt.id,
            articleLabel: nowLabel,
            canQuickFix: false,
            engineerTip: '委任元や参照元の条文を削除する際は、参照している下位規程側の修正も同時に起票してください。',
          });
        } else if (
          cite.targetArticleRef &&
          /第[0-9０-９一二三四五六七八九十百千]+条/.test(cite.targetArticleRef)
        ) {
          const nowInfo = numbers.get(targetArt.id);
          if (
            nowInfo &&
            !cite.targetArticleRef.includes(nowInfo.shortLabel) &&
            !cite.targetArticleRef.includes(nowInfo.displayLabel)
          ) {
            issues.push({
              id: `prev_rev_shifted_ext_${other.id}_${cite.id}`,
              ruleCode: 'PREV-REV-03',
              category: 'revision_impact',
              categoryLabel: '他規程との番号ズレ',
              severity: 'warning',
              title: `他規程「${other.meta.title}」の引用表記（${cite.targetArticleRef}）と現在の条番号（${nowInfo.shortLabel}）が不一致`,
              description: `本規程の改番・繰下げにより、他規程側に記載された引用番号と現在の条番号がズレている可能性があります。`,
              articleId: targetArt.id,
              articleLabel: nowInfo.shortLabel,
              canQuickFix: false,
              engineerTip: 'ID紐付けされているためジャンプは保たれていますが、相手規程の本文テキスト側の条番号表記を更新してください。',
            });
          }
        }
      }
    }
  }

  // スナップショットと比較して「前版で定義条文だった条」が削除された場合の通知
  if (baselineDoc) {
    const currentArticles = new Map(flattenArticles(doc.provisions).map((a) => [a.id, a]));
    for (const bArt of flattenArticles(baselineDoc.provisions)) {
      const curArt = currentArticles.get(bArt.id);
      if ((!curArt || curArt.isDeleted) && !bArt.isDeleted) {
        const linkedEntities = (doc.entities || []).filter((e) => e.definedArticleId === bArt.id);
        if (linkedEntities.length > 0) {
          issues.push({
            id: `prev_rev_lost_def_${bArt.id}`,
            ruleCode: 'PREV-REV-04',
            category: 'revision_impact',
            categoryLabel: '定義条文の喪失',
            severity: 'warning',
            title: `削除された旧条文（${bArt.caption || '無題'}）に定義語台帳が紐付いたままです`,
            description: `用語「${linkedEntities.map((e) => e.name).join('、')}」の定義元が削除された条文を指しています。新しい定義条文に付け替えるか台帳を整理してください。`,
            articleLabel: '用語台帳',
            canQuickFix: false,
            engineerTip: '別紙3「定義規定を削除する際は、後続条文に代替定義を設けるか参照先を切り替える」のチェックです。',
          });
        }
      }
    }
  }

  return issues;
}

// =========================================================================
// XML構造化による既防ミス一覧（本ツールの設計特性の可視化）
// =========================================================================

function buildXmlBuiltInProtections(doc: LegalDocument): XmlBuiltInProtection[] {
  const articles = flattenArticles(doc.provisions);
  const branches = articles.filter((a) => a.isBranch).length;
  const deleted = articles.filter((a) => a.isDeleted).length;
  const revs = doc.revisions?.length ?? 0;

  return [
    {
      id: 'xml_prot_tokekomi',
      title: '「改め文」の誤ヒット・溶け込み失敗を構造上ゼロ化',
      description:
        '文字列置換（「〇〇」を「△△」に改める）ではなくXMLノード（条・項・号ID）を直接編集するため、意図しない箇所への誤置換や引用漏れが起きません。',
      liveMetric: `構造化管理中: ${articles.length}条`,
    },
    {
      id: 'xml_prot_numbering',
      title: '条番号・枝番・欠番の自動採番と重複防止',
      description:
        '「枝番挿入」「削除扱い」により、後続の条番号ズレや枝番の重複・飛び番をリアルタイムで自動計算し、Akoma Ntoso の一意な eId と同期します。',
      liveMetric: `枝番 ${branches}条 · 削除保持 ${deleted}条`,
    },
    {
      id: 'xml_prot_diff',
      title: '新旧対照表・現行版との転記ミスを防止',
      description:
        '新旧対照表を手作業のWord表で作ると改定案と乖離するリスクがありますが、本ツールは保存済みスナップショットから直接差分を生成します。',
      liveMetric: `保存済み版履歴: ${revs}版`,
    },
    {
      id: 'xml_prot_layout',
      title: '字下げ（配字）・番号体裁・禁則崩れを排除',
      description:
        '1字下げや項番号省略、号の階層インデントをスタイル設定から一元レンダリングするため、手入力スペースによる行ズレが発生しません。',
      liveMetric: 'インデント・プレビュー自動同期',
    },
  ];
}

// =========================================================================
// メインエントリポイント
// =========================================================================

export function runMistakePreventionAudit(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>,
  allDocs: LegalDocument[] = []
): {
  issues: PreventionIssue[];
  relativeRefs: RelativeRefResolution[];
  xmlProtections: XmlBuiltInProtection[];
} {
  const issues: PreventionIssue[] = [];
  const mainArticles = flattenArticles(doc.provisions);

  // 1 & 2. 括弧整合・誤字脱字チェック
  const inspectArticleNodes = (articles: ArticleNode[], prefix = '') => {
    for (const art of articles) {
      if (art.isDeleted) continue;
      const label = `${prefix}${numbers.get(art.id)?.shortLabel ?? '条'}`;

      if (art.caption) {
        issues.push(...checkBracketBalance(art.caption, 'article', art.id, art.id, label));
        issues.push(...checkTypoPatterns(art.caption, 'article', art.id, art.id, label));
      }

      for (const para of art.paragraphs) {
        if (para.isDeleted) continue;
        issues.push(...checkBracketBalance(para.content, 'paragraph', para.id, art.id, label));
        issues.push(...checkTypoPatterns(para.content, 'paragraph', para.id, art.id, label));

        for (const it of collectFlatItems(para.items)) {
          if (it.isDeleted) continue;
          issues.push(...checkBracketBalance(it.content, 'item', it.id, art.id, label));
          issues.push(...checkTypoPatterns(it.content, 'item', it.id, art.id, label));
        }
      }
    }
  };

  inspectArticleNodes(mainArticles);
  for (const suppl of doc.supplProvisions) {
    inspectArticleNodes(suppl.articles, '附則');
    for (const p of suppl.paragraphs) {
      issues.push(...checkBracketBalance(p.content, 'paragraph', p.id, suppl.id, '附則'));
      issues.push(...checkTypoPatterns(p.content, 'paragraph', p.id, suppl.id, '附則'));
    }
  }

  // 3. 相対参照（前条・次条・前項・次項・同条）の解決＋改版比較
  const baselineDoc = doc.revisions?.[0]?.snapshot;
  const { issues: relIssues, resolutions } = inspectRelativeReferences(doc, numbers, baselineDoc);
  issues.push(...relIssues);

  // 4 & 5. 項・号・範囲参照の粒度検証＆準用・読替え元文言の実在検証
  issues.push(...inspectGranularityAndMutatisMutandis(doc, numbers));

  // 6. 構造・略称スコープ・施行日整合検証
  issues.push(...inspectStructureAndScope(doc, numbers));

  // 7. 改版時他規程波及チェック
  issues.push(...inspectRevisionImpact(doc, numbers, allDocs, baselineDoc));

  // 重複ID排除＆重要度順ソート（error -> warning -> info）
  const deduped = new Map<string, PreventionIssue>();
  for (const iss of issues) {
    if (!deduped.has(iss.id)) {
      deduped.set(iss.id, iss);
    }
  }
  const severityRank = { error: 0, warning: 1, info: 2 };
  const sortedIssues = Array.from(deduped.values()).sort(
    (a, b) => severityRank[a.severity] - severityRank[b.severity]
  );

  return {
    issues: sortedIssues,
    relativeRefs: resolutions,
    xmlProtections: buildXmlBuiltInProtections(doc),
  };
}

// =========================================================================
// クイック修正適用ヘルパー
// =========================================================================

export function applyPreventionFixToDocument(
  doc: LegalDocument,
  issue: PreventionIssue
): LegalDocument {
  if (!issue.canQuickFix || !issue.suggestedText || !issue.targetId) return doc;

  const replaceInItem = (items: ItemNode[]): ItemNode[] =>
    items.map((it) => ({
      ...it,
      content: it.id === issue.targetId ? issue.suggestedText! : it.content,
      children: replaceInItem(it.children),
    }));

  const replaceInParagraph = (paragraphs: ParagraphNode[]): ParagraphNode[] =>
    paragraphs.map((p) => ({
      ...p,
      content: p.id === issue.targetId ? issue.suggestedText! : p.content,
      items: replaceInItem(p.items),
    }));

  const replaceInArticle = (art: ArticleNode): ArticleNode => ({
    ...art,
    caption:
      art.id === issue.targetId && issue.targetType === 'article'
        ? issue.suggestedText!
        : art.caption,
    paragraphs: replaceInParagraph(art.paragraphs),
  });

  const replaceInProvisions = (nodes: ProvisionNode[]): ProvisionNode[] =>
    nodes.map((node) =>
      node.kind === 'article'
        ? replaceInArticle(node)
        : { ...node, children: replaceInProvisions(node.children) }
    );

  return {
    ...doc,
    provisions: replaceInProvisions(doc.provisions),
    supplProvisions: doc.supplProvisions.map((s) => ({
      ...s,
      articles: s.articles.map(replaceInArticle),
      paragraphs: replaceInParagraph(s.paragraphs),
    })),
    updatedAt: new Date().toISOString(),
  };
}

export function batchApplyPreventionFixes(
  doc: LegalDocument,
  issues: PreventionIssue[]
): LegalDocument {
  // 同一targetIdに複数の修正が重なる場合、直前のテキストへ上書き衝突しないようtargetId単位で最初の1件を適用し再計算を促すか、置換を再適用
  let current = doc;
  const seenTargets = new Set<string>();
  for (const iss of issues) {
    if (!iss.canQuickFix || !iss.targetId || seenTargets.has(iss.targetId)) continue;
    seenTargets.add(iss.targetId);
    current = applyPreventionFixToDocument(current, iss);
  }
  return current;
}
