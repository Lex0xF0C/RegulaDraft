import type { ContainerLevel, StructureProfile } from '../types/legal';

/**
 * 同梱の構造プロファイル(JSONに直せるデータ)。
 * 既定の 'corporate_standard' は既存データの挙動を変えないよう、区分の入れ子を緩く許し、
 * 必須節は参考表示(info)にとどめる。厳密な法令形式は 'ordinance' を選ぶ。
 */
export const DEFAULT_STRUCTURE_PROFILE_ID = 'corporate_standard';

const FULL_HIERARCHY: Record<'part' | 'chapter' | 'section' | 'subsection' | 'division', ContainerLevel[]> = {
  part: ['chapter'],
  chapter: ['section'],
  section: ['subsection'],
  subsection: ['division'],
  division: [],
};

const PURPOSE = {
  id: 'purpose',
  label: '目的',
  kind: 'article' as const,
  captionPatterns: ['^目的$', '^趣旨$', '目的'],
  guidance: '「この規程は、〇〇に関し、必要な事項を定めることを目的とする。」のように、何のための規程かを1文で書きます。',
  alternatives: [
    'この規程は、当社における〇〇に関し、必要な事項を定めることを目的とする。',
    'この規程は、〇〇の適正な実施を確保するため、その基本的事項を定めることを目的とする。',
  ],
};
const DEFINITION = {
  id: 'definition',
  label: '定義',
  kind: 'article' as const,
  captionPatterns: ['定義', '用語の意義'],
  guidance: '本規程で使う主要な用語を、号を立てて定義します。他の条で使う用語はここに集めると参照が安定します。',
  alternatives: ['この規程において、次の各号に掲げる用語の意義は、当該各号に定めるところによる。'],
};
const SCOPE = {
  id: 'scope',
  label: '適用範囲',
  kind: 'article' as const,
  captionPatterns: ['適用範囲', '適用対象', '対象'],
  guidance: '誰(どの部署・役職・委託先)に、どの情報・業務について適用されるかを書きます。',
  alternatives: ['この規程は、役員、正社員、契約社員、パートタイマー及び派遣労働者を含むすべての従業員に適用する。'],
};

export const STRUCTURE_PROFILES: Record<string, StructureProfile> = {
  corporate_standard: {
    id: 'corporate_standard',
    label: '社内規程(標準・緩い)',
    description: '編・章・節・款・目を標準の順に入れ子にできます。最上位は編・章・節のいずれも可。必須節は参考表示のみ(既存規程の互換用の既定)。',
    profileVersion: 1,
    allowedChildLevels: { root: ['part', 'chapter', 'section'], ...FULL_HIERARCHY },
    articleAllowedIn: ['root', 'part', 'chapter', 'section', 'subsection', 'division'],
    maxContainerDepth: 5,
    requiredSections: [
      { ...PURPOSE, severity: 'info' },
      { ...DEFINITION, severity: 'info' },
    ],
    recommendedStylePresetId: 'corporate_standard',
  },
  ordinance: {
    id: 'ordinance',
    label: '日本法令標準(厳格)',
    description: '編>章>節>款>目の順を厳守し、最上位は編か章。目的・定義・適用範囲と附則を必須とします。',
    profileVersion: 1,
    allowedChildLevels: { root: ['part', 'chapter'], ...FULL_HIERARCHY },
    articleAllowedIn: ['root', 'chapter', 'section', 'subsection', 'division'],
    maxContainerDepth: 5,
    requiredSections: [
      { ...PURPOSE, severity: 'warning' },
      { ...DEFINITION, severity: 'warning' },
      { ...SCOPE, severity: 'info' },
      {
        id: 'suppl',
        label: '附則(施行日)',
        kind: 'suppl',
        severity: 'warning',
        guidance: '施行期日を附則に書きます(例: この規程は、令和〇年〇月〇日から施行する。)。',
      },
    ],
    recommendedStylePresetId: 'egov_standard',
  },
  guideline: {
    id: 'guideline',
    label: 'ガイドライン・要綱型(章のみ)',
    description: '区分は章までの1階層。節以下は使いません。目的を必須とします。',
    profileVersion: 1,
    allowedChildLevels: {
      root: ['chapter'],
      part: [],
      chapter: [],
      section: [],
      subsection: [],
      division: [],
    },
    articleAllowedIn: ['root', 'chapter'],
    maxContainerDepth: 1,
    requiredSections: [{ ...PURPOSE, severity: 'warning' }, { ...SCOPE, severity: 'info' }],
    recommendedStylePresetId: 'guideline_circular',
  },
};

export const STRUCTURE_PROFILE_LIST: StructureProfile[] = Object.values(STRUCTURE_PROFILES);
