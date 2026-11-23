export type DocumentKind = 'regulation' | 'guideline' | 'circular' | 'ordinance' | 'law';

export type LawType = 'CorporateRegulation' | 'Guideline' | 'Circular' | 'Rule' | 'Act' | 'CabinetOrder' | 'MinisterialOrdinance';

export type EraType = 'Reiwa' | 'Heisei' | 'Showa';

export type NumberFormatStyle =
  | 'kanji'        // 一、二、三 / 第一条
  | 'arabic'       // 1、2、3 / 第1条
  | 'paren_arabic' // (1)、(2)、(3)
  | 'circled'      // ①、②、③
  | 'katakana'     // ア、イ、ウ
  | 'iroha'        // イ、ロ、ハ
  | 'hiragana'     // あ、い、う
  | 'alpha_lower'  // a、b、c
  | 'roman_upper'; // I、II、III

export type ArticleDisplayFormat =
  | 'kanji_prefix'   // 第一条 / 第五条の二
  | 'arabic_prefix'  // 第1条 / 第5条の2
  | 'dotted_arabic'; // 1. / 5-2.

export type BranchJoinerStyle =
  | 'no'     // 第5条の2
  | 'hyphen' // 第5-2条
  | 'dot';   // 5.2

export interface IndentLevelConfig {
  indentEm: number;       // Left indentation in em (full-width character units)
  hangingEm: number;      // Hanging indent for wrapped lines in em
  format: NumberFormatStyle;
  suffix: string;         // e.g., '、' or '.' or ''
}

export interface StyleConfig {
  presetId: 'corporate_workrules' | 'corporate_standard' | 'guideline_circular' | 'egov_standard' | 'corporate_hierarchical' | 'custom';
  fontFamily: 'serif' | 'sans';
  articleFormat: ArticleDisplayFormat;
  branchStartFrom: 1 | 2;        // 2 = 第N条の2 (standard), 1 = 第N条の1 (corporate variant)
  branchJoiner: BranchJoinerStyle;
  omitFirstParagraphNum: boolean; // 日本の法制執務標準: 第1項の項番号を省略
  captionPosition: 'above' | 'inline'; // 見出しを条の前に置く(法令標準)か、条番号と同列か
  captionIndentEm: number;        // 見出しの字下げ (通常 1em)
  articleIndentEm: number;        // 条番号の字下げ (通常 0em)
  paragraphFormat: NumberFormatStyle;
  paragraphIndentEm: number;
  itemLevels: [IndentLevelConfig, IndentLevelConfig, IndentLevelConfig, IndentLevelConfig];
}

export interface DocumentMeta {
  title: string;
  lawNum: string;              // e.g. 就業規則第1号 / 規程第12号 / ガイドラインGL-04
  kind: DocumentKind;
  lawType: LawType;
  era: EraType;
  year: number;
  num: string;
  promulgationDate: string;    // YYYY-MM-DD
  effectiveDate: string;       // YYYY-MM-DD
  department: string;          // 所管部署 / 制定機関 (人事総務部、コンプライアンス室等)
  language: 'ja';
  enactingFormula: string;     // 制定文・前文・施行宣言
}

export type ContainerLevel = 'part' | 'chapter' | 'section' | 'subsection' | 'division';

export interface ItemNode {
  id: string;
  content: string;
  isBranch?: boolean;
  manualBranch?: string;
  isDeleted?: boolean;
  children: ItemNode[];
}

export interface ParagraphNode {
  id: string;
  content: string;
  isDeleted?: boolean;
  items: ItemNode[];
}

export type ArticleSemanticRole =
  | 'general'     // 通常条文（デフォルト・役割指定なし）
  | 'definition'  // 定義条項 (AKN #definition: 用語台帳・抽出と連動)
  | 'delegation'  // 委任条項 (AKN #delegation: 下位規程リンク監査と連動)
  | 'penalty';    // 罰則・制裁条項 (AKN #penalty: 根拠規程・構成要件の明確性監査と連動)

export interface ArticleNode {
  kind: 'article';
  id: string;
  caption: string;         // 見出し（括弧なしテキスト、例: 目的、休職の事由）
  semanticRole?: ArticleSemanticRole; // 機能連動型セマンティック役割 (AKN 3.1 refersTo)
  isBranch?: boolean;      // 第N条の2 等
  manualBranch?: string;   // 手動枝番 (例: "1", "2", "2_2")
  isDeleted?: boolean;     // 削除条文 (第N条 削除)
  paragraphs: ParagraphNode[];
}

export interface ContainerNode {
  kind: 'container';
  id: string;
  level: ContainerLevel;
  title: string;           // 章名など（例: 労働時間、休憩及び休日）
  isBranch?: boolean;
  manualBranch?: string;
  children: ProvisionNode[];
}

export type ProvisionNode = ContainerNode | ArticleNode;

export interface SupplProvisionBlock {
  id: string;
  title: string;           // 附則 / 附則（令和8年4月1日改定）
  amendLawNum?: string;
  articles: ArticleNode[];
  paragraphs: ParagraphNode[];
}

export interface AppendixTable {
  id: string;
  title: string;           // 別表第1 慶弔休暇基準表
  headers: string[];
  rows: string[][];
  note?: string;
}

export type EntityKind = 'role' | 'term' | 'organization' | 'concept';

export interface DefinedEntity {
  id: string;               // e.g. "ciso", "cloud_service", "csirt"
  name: string;             // e.g. "情報セキュリティ責任者", "クラウドサービス"
  kind: EntityKind;         // 'role' | 'term' | 'organization' | 'concept'
  definedArticleId?: string; // 定義条項のID（例: "sec_art_3"）
  definedArticleLabel?: string; // 定義条項の表示ラベル（例: "第3条第1項第1号"）
  definitionText: string;   // 用語や役職の定義内容
  aliases?: string[];       // 別名・略称（例: ["CISO", "情報統括責任者"]）
  mandateArticleIds?: string[]; // 権限・責務が付与されている条文ID
}

// 手動で指定・注記できる外部・内部引用リンク
export interface CustomCitationLink {
  id: string;
  sourceArticleId: string; // 引用元の条文ID
  phrase: string;          // 引用しているフレーズ（例: 「育児介護休業法」「情報セキュリティ管理規程第5条」「テレワークガイドライン」）
  targetType: 'internal' | 'external_law' | 'external_regulation';
  targetDocTitle?: string; // 外部規程名・法令名（例: 「情報セキュリティ管理規程」「育児・介護休業法」）
  targetDocId?: string;    // アプリ内の別規程である場合の文書ID
  targetArticleRef?: string; // 該当条項（例: 「第5条第1項」「第9条」）
  targetArticleId?: string; // 規程内条文の場合のターゲットID
  note?: string;           // 備考・法的位置づけ
}

// 改版スナップショット履歴
export interface DocumentRevision {
  id: string;
  revisionName: string;    // e.g. "初版 (制定時)", "第2版 (テレワーク特命改定)"
  createdAt: string;       // ISO Timestamp
  note?: string;           // 改定理由・審議情報
  snapshot: LegalDocument;
}

export type DocumentLifecycleStatus = 'active' | 'under_revision' | 'repealed';

export interface LegalDocument {
  id: string;
  meta: DocumentMeta;
  style: StyleConfig;
  preamble: string;
  provisions: ProvisionNode[];
  supplProvisions: SupplProvisionBlock[];
  appendices: AppendixTable[];
  citations?: CustomCitationLink[];  // 手動引用リンク定義
  revisions?: DocumentRevision[];    // 版管理スナップショット履歴
  entities?: DefinedEntity[];        // 用語・役職・組織・概念の定義台帳 (AKN 3.1 TLCRole/TLCTerm)
  status?: DocumentLifecycleStatus;  // 現行・改正中・廃止 (AKN 3.1 lifecycle)
  regulationSystem?: string;         // 規程系統・体系名（例: 情報セキュリティ（ISMS）、人事・労務、DX・AIガバナンス）
  documentCategory?: string;         // 実務文書種別（例: 方針・ポリシー、基本規程、個別規程、基準、細則、要領、ガイドライン、手順書、様式）
  /** @deprecated 委任元リンク（delegatedFromDocId）から相対階層を自動算出するため非推奨（既存データ互換用） */
  hierarchyRank?: number;
  delegatedFromDocId?: string;       // 委任元規程ID
  delegatedToDocIds?: string[];      // 委任先規程ID一覧
  updatedAt: string;
}

export interface ComputedNumberInfo {
  baseNum: number;
  branchChain: number[];   // e.g. [2] for の2, [2, 3] for の2の3
  numericCode: string;     // e.g. "5_2" (for e-Gov Num)
  aknEid: string;          // e.g. "art_5__2" (for Akoma Ntoso eId)
  displayLabel: string;    // e.g. "第五条の二" or "第5条の2"
  shortLabel: string;      // e.g. "第5条の2"
}

export type DeonticCategory = 'obligation' | 'prohibition' | 'permission' | 'definition' | 'right';

export interface ExtractedLegalRule {
  id: string;
  articleId: string;
  articleLabel: string;
  articleEid: string;
  paragraphIndex: number;
  category: DeonticCategory;
  subject: string;
  condition: string;
  effect: string;
  sourceSentence: string;
}

export interface XmlValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  targetId?: string;
}

// === XML構造化の価値を実証する分析・検証型 ===

export interface InternalReferenceLink {
  sourceArticleId: string;
  sourceLabel: string;
  sourceText: string;
  targetNumText: string;
  targetNumericCode: string; // e.g. "15" or "15_2"
  targetArticleId?: string;  // 解決できた場合の実在条項ID
  isResolved: boolean;
  isDeletedTarget?: boolean;
  isManual?: boolean;        // 手動引用リンクかどうか
  customCitation?: CustomCitationLink;
}

export interface AuditCheckItem {
  id: string;
  category: 'dead_link' | 'orphan_branch' | 'empty_body' | 'term_consistency' | 'compliance_labor' | 'semantic_role';
  severity: 'error' | 'warning' | 'info';
  title: string;
  description: string;
  targetArticleId?: string;
  targetLabel?: string;
  suggestion?: string;
}

export interface SemanticTermNode {
  term: string;
  definedInArticleId?: string;
  definedInLabel?: string;
  usageCount: number;
  usedInArticleLabels: string[];
}
