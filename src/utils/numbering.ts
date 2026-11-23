import type {
  ArticleNode,
  BranchJoinerStyle,
  ComputedNumberInfo,
  ContainerLevel,
  ContainerNode,
  ItemNode,
  LegalDocument,
  NumberFormatStyle,
  ProvisionNode,
  StyleConfig,
} from '../types/legal';

const KANJI_DIGITS = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const CIRCLED_NUMS = [
  '①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩',
  '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳',
];
const KATAKANA_AIUEO = [
  'ア', 'イ', 'ウ', 'エ', 'オ', 'カ', 'キ', 'ク', 'ケ', 'コ',
  'サ', 'シ', 'ス', 'セ', 'ソ', 'タ', 'チ', 'ツ', 'テ', 'ト',
  'ナ', 'ニ', 'ヌ', 'ネ', 'ノ', 'ハ', 'ヒ', 'フ', 'ヘ', 'ホ',
];
const KATAKANA_IROHA = [
  'イ', 'ロ', 'ハ', 'ニ', 'ホ', 'ヘ', 'ト', 'チ', 'リ', 'ヌ',
  'ル', 'ヲ', 'ワ', 'カ', 'ヨ', 'タ', 'レ', 'ソ', 'ツ', 'ネ',
  'ナ', 'ラ', 'ム', 'ウ', 'ヰ', 'ノ', 'オ', 'ク', 'ヤ', 'マ',
];
const HIRAGANA_AIUEO = [
  'あ', 'い', 'う', 'え', 'お', 'か', 'き', 'く', 'け', 'こ',
  'さ', 'し', 'す', 'せ', 'そ', 'た', 'ち', 'つ', 'て', 'と',
];

export const CONTAINER_LEVEL_LABELS: Record<ContainerLevel, { ja: string; akn: string; egov: string }> = {
  part: { ja: '編', akn: 'part', egov: 'Part' },
  chapter: { ja: '章', akn: 'chapter', egov: 'Chapter' },
  section: { ja: '節', akn: 'section', egov: 'Section' },
  subsection: { ja: '款', akn: 'subsection', egov: 'Subsection' },
  division: { ja: '目', akn: 'division', egov: 'Division' },
};

export const STYLE_PRESETS: Record<StyleConfig['presetId'], { label: string; description: string; config: StyleConfig }> = {
  corporate_workrules: {
    label: '社内規程・就業規則標準（推奨）',
    description: '第1条形式、第1項番号省略、(1)・ア・①による多層箇条書きの企業標準体裁',
    config: {
      presetId: 'corporate_workrules',
      fontFamily: 'sans',
      articleFormat: 'arabic_prefix',
      branchStartFrom: 2,
      branchJoiner: 'no',
      omitFirstParagraphNum: true,
      captionPosition: 'above',
      captionIndentEm: 0,
      articleIndentEm: 0,
      paragraphFormat: 'arabic',
      paragraphIndentEm: 0,
      itemLevels: [
        { indentEm: 1.5, hangingEm: 2, format: 'paren_arabic', suffix: '' },
        { indentEm: 3, hangingEm: 1.5, format: 'katakana', suffix: '.' },
        { indentEm: 4.5, hangingEm: 1.5, format: 'circled', suffix: '' },
        { indentEm: 6, hangingEm: 1.5, format: 'alpha_lower', suffix: ')' },
      ],
    },
  },
  corporate_standard: {
    label: '社内規程・見出し同列型',
    description: '「第1条（目的）」を1行で表記し、コンパクトにまとめる社内マニュアル・通達体裁',
    config: {
      presetId: 'corporate_standard',
      fontFamily: 'sans',
      articleFormat: 'arabic_prefix',
      branchStartFrom: 2,
      branchJoiner: 'no',
      omitFirstParagraphNum: true,
      captionPosition: 'inline',
      captionIndentEm: 0,
      articleIndentEm: 0,
      paragraphFormat: 'arabic',
      paragraphIndentEm: 0,
      itemLevels: [
        { indentEm: 1.5, hangingEm: 1.5, format: 'paren_arabic', suffix: '' },
        { indentEm: 3, hangingEm: 1.5, format: 'katakana', suffix: '' },
        { indentEm: 4.5, hangingEm: 1.5, format: 'circled', suffix: '' },
        { indentEm: 6, hangingEm: 1.5, format: 'alpha_lower', suffix: '.' },
      ],
    },
  },
  guideline_circular: {
    label: 'ガイドライン・通達型（要綱スタイル）',
    description: '1. / 1-2. のピリオド採番で、一般社員や外部関係者に馴染みやすい文書体裁',
    config: {
      presetId: 'guideline_circular',
      fontFamily: 'sans',
      articleFormat: 'dotted_arabic',
      branchStartFrom: 1,
      branchJoiner: 'hyphen',
      omitFirstParagraphNum: false,
      captionPosition: 'inline',
      captionIndentEm: 0,
      articleIndentEm: 0,
      paragraphFormat: 'paren_arabic',
      paragraphIndentEm: 1,
      itemLevels: [
        { indentEm: 2, hangingEm: 1.5, format: 'circled', suffix: '' },
        { indentEm: 3.5, hangingEm: 1.5, format: 'katakana', suffix: '.' },
        { indentEm: 5, hangingEm: 1.5, format: 'alpha_lower', suffix: ')' },
        { indentEm: 6.5, hangingEm: 1.5, format: 'roman_upper', suffix: '.' },
      ],
    },
  },
  corporate_hierarchical: {
    label: '社内規程・独自インデント（の1枝番）',
    description: 'すべての項に番号を付し、改正枝番を「の1」から開始するモダンな規程体裁',
    config: {
      presetId: 'corporate_hierarchical',
      fontFamily: 'sans',
      articleFormat: 'arabic_prefix',
      branchStartFrom: 1,
      branchJoiner: 'no',
      omitFirstParagraphNum: false,
      captionPosition: 'inline',
      captionIndentEm: 0,
      articleIndentEm: 0,
      paragraphFormat: 'paren_arabic',
      paragraphIndentEm: 1,
      itemLevels: [
        { indentEm: 2.5, hangingEm: 1.5, format: 'circled', suffix: '' },
        { indentEm: 4, hangingEm: 1.5, format: 'katakana', suffix: '）' },
        { indentEm: 5.5, hangingEm: 1.5, format: 'alpha_lower', suffix: '.' },
        { indentEm: 7, hangingEm: 1.5, format: 'roman_upper', suffix: '.' },
      ],
    },
  },
  egov_standard: {
    label: '日本法令標準・条例（e-Gov / 自治体法制執務）',
    description: '漢数字・第1項番号省略・1字下げ見出し・枝番「第○条の二」の公用文・条例標準体裁',
    config: {
      presetId: 'egov_standard',
      fontFamily: 'serif',
      articleFormat: 'kanji_prefix',
      branchStartFrom: 2,
      branchJoiner: 'no',
      omitFirstParagraphNum: true,
      captionPosition: 'above',
      captionIndentEm: 1,
      articleIndentEm: 0,
      paragraphFormat: 'arabic',
      paragraphIndentEm: 0,
      itemLevels: [
        { indentEm: 1, hangingEm: 1, format: 'kanji', suffix: '' },
        { indentEm: 2, hangingEm: 1, format: 'iroha', suffix: '' },
        { indentEm: 3, hangingEm: 1.5, format: 'paren_arabic', suffix: '' },
        { indentEm: 4, hangingEm: 1, format: 'alpha_lower', suffix: '.' },
      ],
    },
  },
  custom: {
    label: 'カスタム設定',
    description: 'インデント幅・採番方式を個別に調整した独自設計',
    config: {
      presetId: 'custom',
      fontFamily: 'sans',
      articleFormat: 'arabic_prefix',
      branchStartFrom: 2,
      branchJoiner: 'no',
      omitFirstParagraphNum: true,
      captionPosition: 'above',
      captionIndentEm: 1,
      articleIndentEm: 0,
      paragraphFormat: 'arabic',
      paragraphIndentEm: 0,
      itemLevels: [
        { indentEm: 1.5, hangingEm: 1.5, format: 'paren_arabic', suffix: '' },
        { indentEm: 3, hangingEm: 1.5, format: 'katakana', suffix: '' },
        { indentEm: 4.5, hangingEm: 1.5, format: 'circled', suffix: '' },
        { indentEm: 6, hangingEm: 1.5, format: 'alpha_lower', suffix: '.' },
      ],
    },
  },
};

export function toKanjiNumber(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return String(num);
  if (num >= 10000) return String(num);
  const units = ['', '十', '百', '千'];
  const digits = String(Math.floor(num)).split('').reverse();
  let result = '';
  for (let i = digits.length - 1; i >= 0; i--) {
    const d = Number(digits[i]);
    if (d === 0) continue;
    if (d === 1 && i > 0) {
      result += units[i];
    } else {
      result += KANJI_DIGITS[d] + units[i];
    }
  }
  return result || '〇';
}

export function toRomanUpper(num: number): string {
  const map: [number, string][] = [
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let n = Math.max(1, Math.floor(num));
  let out = '';
  for (const [val, sym] of map) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

export function formatNumberByStyle(num: number, style: NumberFormatStyle, suffix = ''): string {
  const n = Math.max(1, Math.floor(num));
  let core: string;
  switch (style) {
    case 'kanji':
      core = toKanjiNumber(n);
      break;
    case 'arabic':
      core = String(n);
      break;
    case 'paren_arabic':
      core = `(${n})`;
      break;
    case 'circled':
      core = CIRCLED_NUMS[n - 1] ?? `(${n})`;
      break;
    case 'katakana':
      core = KATAKANA_AIUEO[n - 1] ?? String(n);
      break;
    case 'iroha':
      core = KATAKANA_IROHA[n - 1] ?? String(n);
      break;
    case 'hiragana':
      core = HIRAGANA_AIUEO[n - 1] ?? String(n);
      break;
    case 'alpha_lower':
      core = String.fromCharCode(96 + (((n - 1) % 26) + 1));
      break;
    case 'roman_upper':
      core = toRomanUpper(n);
      break;
    default:
      core = String(n);
  }
  return `${core}${suffix}`;
}

function parseBranchChain(manualBranch: string | undefined, fallbackSeq: number): number[] {
  if (!manualBranch || !manualBranch.trim()) {
    return [fallbackSeq];
  }
  const normalized = manualBranch
    .trim()
    .replace(/^の/, '')
    .replace(/[-_・.]/g, 'の');
  const parts = normalized
    .split('の')
    .map((p) => parseInt(p, 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  return parts.length > 0 ? parts : [fallbackSeq];
}

export function formatArticleLabel(
  baseNum: number,
  branchChain: number[],
  style: StyleConfig
): { displayLabel: string; shortLabel: string; numericCode: string; aknEid: string } {
  const numericCode =
    branchChain.length > 0 ? `${baseNum}_${branchChain.join('_')}` : String(baseNum);
  const aknEid =
    branchChain.length > 0 ? `art_${baseNum}__${branchChain.join('__')}` : `art_${baseNum}`;

  const useKanji = style.articleFormat === 'kanji_prefix';
  const baseStr = useKanji ? toKanjiNumber(baseNum) : String(baseNum);
  const branchPartsStr = branchChain.map((b) => (useKanji ? toKanjiNumber(b) : String(b)));

  const shortBranch = branchChain.map(String).join('の');
  const shortLabel =
    branchChain.length > 0 ? `第${baseNum}条の${shortBranch}` : `第${baseNum}条`;

  if (style.articleFormat === 'dotted_arabic') {
    const joined = branchChain.length > 0 ? `${baseNum}-${branchChain.join('-')}` : String(baseNum);
    return { displayLabel: `${joined}.`, shortLabel, numericCode, aknEid };
  }

  const joiner: BranchJoinerStyle = style.branchJoiner;
  if (branchChain.length === 0) {
    return {
      displayLabel: `第${baseStr}条`,
      shortLabel,
      numericCode,
      aknEid,
    };
  }

  if (joiner === 'hyphen') {
    return {
      displayLabel: `第${baseStr}-${branchPartsStr.join('-')}条`,
      shortLabel,
      numericCode,
      aknEid,
    };
  }
  if (joiner === 'dot') {
    return {
      displayLabel: `${baseNum}.${branchChain.join('.')}`,
      shortLabel,
      numericCode,
      aknEid,
    };
  }
  return {
    displayLabel: `第${baseStr}条の${branchPartsStr.join('の')}`,
    shortLabel,
    numericCode,
    aknEid,
  };
}

export function formatContainerLabel(
  level: ContainerLevel,
  baseNum: number,
  branchChain: number[],
  style: StyleConfig
): { displayLabel: string; numericCode: string; aknEid: string } {
  const unit = CONTAINER_LEVEL_LABELS[level].ja;
  const aknPrefix = CONTAINER_LEVEL_LABELS[level].akn.slice(0, 4);
  const useKanji = style.articleFormat === 'kanji_prefix';
  const baseStr = useKanji ? toKanjiNumber(baseNum) : String(baseNum);
  const branchStr = branchChain.map((b) => (useKanji ? toKanjiNumber(b) : String(b))).join('の');
  const numericCode =
    branchChain.length > 0 ? `${baseNum}_${branchChain.join('_')}` : String(baseNum);
  const aknEid =
    branchChain.length > 0
      ? `${aknPrefix}_${baseNum}__${branchChain.join('__')}`
      : `${aknPrefix}_${baseNum}`;

  const displayLabel =
    branchChain.length > 0 ? `第${baseStr}${unit}の${branchStr}` : `第${baseStr}${unit}`;

  return { displayLabel, numericCode, aknEid };
}

export function computeDocumentNumbers(doc: LegalDocument): Map<string, ComputedNumberInfo> {
  const map = new Map<string, ComputedNumberInfo>();
  let articleBase = 0;
  let articleBranchSeq = doc.style.branchStartFrom - 1;

  const containerCounters = new Map<string, { base: number; branchSeq: number }>();

  const walkProvisions = (nodes: ProvisionNode[], parentKey: string) => {
    for (const node of nodes) {
      if (node.kind === 'container') {
        const counterKey = `${parentKey}:${node.level}`;
        const counter = containerCounters.get(counterKey) ?? {
          base: 0,
          branchSeq: doc.style.branchStartFrom - 1,
        };

        let branchChain: number[] = [];
        if (node.isBranch && counter.base > 0) {
          counter.branchSeq += 1;
          branchChain = parseBranchChain(node.manualBranch, counter.branchSeq);
        } else {
          counter.base += 1;
          counter.branchSeq = doc.style.branchStartFrom - 1;
        }
        containerCounters.set(counterKey, counter);

        const formatted = formatContainerLabel(node.level, counter.base, branchChain, doc.style);
        map.set(node.id, {
          baseNum: counter.base,
          branchChain,
          numericCode: formatted.numericCode,
          aknEid: formatted.aknEid,
          displayLabel: formatted.displayLabel,
          shortLabel: formatted.displayLabel,
        });

        walkProvisions(node.children, node.id);
      } else {
        let branchChain: number[] = [];
        if (node.isBranch && articleBase > 0) {
          articleBranchSeq += 1;
          branchChain = parseBranchChain(node.manualBranch, articleBranchSeq);
        } else {
          articleBase += 1;
          articleBranchSeq = doc.style.branchStartFrom - 1;
        }

        const formatted = formatArticleLabel(articleBase, branchChain, doc.style);
        map.set(node.id, {
          baseNum: articleBase,
          branchChain,
          ...formatted,
        });
      }
    }
  };

  walkProvisions(doc.provisions, 'root');

  // Supplementary provisions numbering (独立採番 per 附則 block)
  for (const suppl of doc.supplProvisions) {
    let supplBase = 0;
    let supplBranchSeq = doc.style.branchStartFrom - 1;
    for (const art of suppl.articles) {
      let branchChain: number[] = [];
      if (art.isBranch && supplBase > 0) {
        supplBranchSeq += 1;
        branchChain = parseBranchChain(art.manualBranch, supplBranchSeq);
      } else {
        supplBase += 1;
        supplBranchSeq = doc.style.branchStartFrom - 1;
      }
      const formatted = formatArticleLabel(supplBase, branchChain, doc.style);
      map.set(art.id, {
        baseNum: supplBase,
        branchChain,
        numericCode: formatted.numericCode,
        aknEid: `suppl_${suppl.id.slice(0, 4)}__${formatted.aknEid}`,
        displayLabel: formatted.displayLabel,
        shortLabel: formatted.shortLabel,
      });
    }
  }

  return map;
}

export function formatItemPrefix(
  item: ItemNode,
  indexInSiblings: number,
  depth: number,
  style: StyleConfig,
  branchState?: { base: number; branchChain: number[] }
): string {
  const levelCfg = style.itemLevels[Math.min(depth, style.itemLevels.length - 1)];
  if (branchState && branchState.branchChain.length > 0) {
    const base = formatNumberByStyle(branchState.base, levelCfg.format, '');
    const branch = branchState.branchChain
      .map((b) => formatNumberByStyle(b, levelCfg.format, ''))
      .join('の');
    return `${base}の${branch}${levelCfg.suffix}`;
  }
  return formatNumberByStyle(indexInSiblings + 1, levelCfg.format, levelCfg.suffix);
}

export function computeItemNumbers(items: ItemNode[], branchStartFrom: 1 | 2): Map<string, { base: number; branchChain: number[]; code: string }> {
  const result = new Map<string, { base: number; branchChain: number[]; code: string }>();
  let base = 0;
  let branchSeq = branchStartFrom - 1;
  for (const item of items) {
    let branchChain: number[] = [];
    if (item.isBranch && base > 0) {
      branchSeq += 1;
      branchChain = parseBranchChain(item.manualBranch, branchSeq);
    } else {
      base += 1;
      branchSeq = branchStartFrom - 1;
    }
    const code = branchChain.length > 0 ? `${base}_${branchChain.join('_')}` : String(base);
    result.set(item.id, { base, branchChain, code });
  }
  return result;
}

export function countArticles(nodes: ProvisionNode[]): { total: number; branches: number; deleted: number } {
  let total = 0;
  let branches = 0;
  let deleted = 0;
  const walk = (list: ProvisionNode[]) => {
    for (const n of list) {
      if (n.kind === 'article') {
        total += 1;
        if (n.isBranch) branches += 1;
        if (n.isDeleted) deleted += 1;
      } else {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return { total, branches, deleted };
}

export function flattenArticles(nodes: ProvisionNode[]): ArticleNode[] {
  const list: ArticleNode[] = [];
  const walk = (arr: ProvisionNode[]) => {
    for (const n of arr) {
      if (n.kind === 'article') list.push(n);
      else walk(n.children);
    }
  };
  walk(nodes);
  return list;
}

export function findContainerPath(nodes: ProvisionNode[], targetId: string): ContainerNode[] {
  for (const n of nodes) {
    if (n.kind === 'container') {
      if (n.id === targetId) return [n];
      const sub = findContainerPath(n.children, targetId);
      if (sub.length > 0) return [n, ...sub];
    }
  }
  return [];
}
