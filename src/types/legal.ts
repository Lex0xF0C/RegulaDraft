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

/** 構造プロファイルの必須節(条の見出しで照合、または附則の有無)。 */
export interface StructureRequiredSection {
  id: string;
  label: string;
  /** 'article': 見出しが captionPatterns のいずれかに一致する条。 'suppl': 附則の有無 */
  kind: 'article' | 'suppl';
  /** 見出しに一致させる正規表現(ソース文字列) */
  captionPatterns?: string[];
  severity: 'warning' | 'info';
  /** 記入ガイド(編集中に表示) */
  guidance: string;
  /** 標準文案の選択肢(第1項が空のときだけ挿入できる) */
  alternatives?: string[];
}

/**
 * 構造プロファイル: 許される区分の入れ子、必須節、記入ガイド、標準文案を宣言するデータ。
 * LEOS の構造設定(structure XML)に相当する。コードに直書きせずここに集める。
 * JSON として保存・差し替え可能な形(関数を含まない)にしている。
 */
export interface StructureProfile {
  id: string;
  label: string;
  description: string;
  /** プロファイル定義の版(文書に記録して、規約が変わったときに追えるようにする) */
  profileVersion: number;
  /** 親区分('root'=最上位)の直下に置ける区分 */
  allowedChildLevels: Record<ContainerLevel | 'root', ContainerLevel[]>;
  /** 条を直接置ける場所 */
  articleAllowedIn: (ContainerLevel | 'root')[];
  /** 区分の入れ子の最大深さ */
  maxContainerDepth: number;
  requiredSections: StructureRequiredSection[];
  /** 推奨する体裁プリセット(参考表示のみ。自動では変えない) */
  recommendedStylePresetId?: StyleConfig['presetId'];
}

export type InlineXmlNode =
  | { kind: 'text'; text: string }
  | {
      kind: 'element';
      tagName: string;
      localName: string;
      namespaceUri?: string;
      attributes?: Record<string, string>;
      children: InlineXmlNode[];
    };

export interface ItemNode {
  id: string;
  content: string;
  inlineNodes?: InlineXmlNode[];
  inlineSnapshotText?: string;
  isBranch?: boolean;
  manualBranch?: string;
  isDeleted?: boolean;
  children: ItemNode[];
}

export interface ParagraphNode {
  id: string;
  content: string;
  inlineNodes?: InlineXmlNode[];
  inlineSnapshotText?: string;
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
  /**
   * 'auto'=自動(LEOSの自動minor版)、'manual'=明示保存(コメント付きmajor版)、
   * 'milestone'=手続き上の節目(改正開始時の現行基準・改正確定。LEOSのmilestone)。未指定は手動扱い。
   */
  kind?: 'auto' | 'manual' | 'milestone';
  snapshot: LegalDocument;
}

/** レビューでの役割ラベル(認証ではなく自己申告。強制ではなく表示とゲートのための区分)。 */
export type ReviewRole = 'drafter' | 'reviewer';

export type AnnotationKind = 'comment' | 'suggestion';
export type AnnotationStatus = 'open' | 'resolved' | 'accepted' | 'rejected';

/** 提案(suggestion)の差し替え内容。本文は変えず、受け入れたときだけ反映する。 */
export interface AnnotationSuggestion {
  targetType: 'caption' | 'paragraph' | 'item';
  targetId: string;
  /** 提案時点の本文(受け入れ時に現在の本文と照合する) */
  originalText: string;
  suggestedText: string;
}

/**
 * コメント・提案。本文(provisions)とは別の層で、条のID(nodeId)に紐付く。
 * LEOS の「注釈は本文の外に置く」「提案と変更追跡は別物」に倣う。
 */
export interface Annotation {
  id: string;
  /** 紐付け先の条ID */
  nodeId: string;
  /** 表示用の条ラベル(提案時点。番号が変わっても読めるように保持) */
  nodeLabel?: string;
  kind: AnnotationKind;
  body: string;
  suggestion?: AnnotationSuggestion;
  authorName: string;
  authorRole: ReviewRole;
  status: AnnotationStatus;
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

/** 承認記録(自己申告。署名の真正性は保証しない)。承認時点の版を節目として保存する。 */
export interface ApprovalRecord {
  id: string;
  approverName: string;
  approverRole: ReviewRole;
  at: string;
  note?: string;
  /** 承認時点の版(DocumentRevision.id) */
  revisionId: string;
  /** 承認時点の未解決コメント数 */
  openAnnotationsAtApproval: number;
  /** 承認時点の人手チェックリストの状況(未記録の旧データでは無い) */
  checklistAtApproval?: { checked: number; total: number };
}

export type DocumentLifecycleStatus = 'active' | 'under_revision' | 'repealed';

export const CURRENT_SCHEMA_VERSION = 2;

export type AkomaNtosoVersion = '3.0' | '3.1';

export type ValidationStage = 'syntax' | 'schema' | 'semantic';

export interface PreservedXmlFragment {
  id: string;
  context:
    | 'meta'
    | 'preface'
    | 'preamble'
    | 'body'
    | 'conclusions'
    | 'attachments'
    | 'proprietary'
    | 'article'
    | 'paragraph'
    | 'other';
  parentEid?: string;
  targetNodeId?: string;
  siblingIndex?: number;
  anchorEid?: string;
  preservationScope?: 'structural_restorable' | 'metadata_fallback';
  tagName: string;
  namespaceUri?: string;
  reason: 'unsupported_standard_element' | 'external_namespace' | 'proprietary_extension';
  rawXml: string;
}

export interface XmlImportReport {
  importedAt: string;
  sourceFormat: 'akn_3_0' | 'akn_3_1' | 'egov' | 'unknown';
  detectedNamespaceUri?: string;
  detectedVersionAttr?: string;
  importedArticlesCount: number;
  importedContainersCount: number;
  importedEntitiesCount: number;
  preservedFragmentsCount: number;
  restorableFragmentsCount?: number;
  metadataFallbackFragmentsCount?: number;
  preservedInlineCount?: number;
  /** 変更追跡(<ins>/<del>)を含む本文の数 */
  trackedChangeCount?: number;
  /** 改正指示(<mod>/<quotedStructure>/<quotedText>)を含む本文の数 */
  amendmentMarkupCount?: number;
  warnings: string[];
  schemaIssues?: XmlValidationIssue[];
}

export interface AkomaNtosoValidationSummary {
  targetVersion: AkomaNtosoVersion;
  syntaxPassed: boolean;
  schemaCheckMode: 'built_in_rules_only';
  xsdValidated: false;
  xsdNotice: string;
  schemaRuleScopeNote: string;
  schemaRuleErrors: number;
  semanticErrors: number;
  warnings: number;
  issues: XmlValidationIssue[];
}

// === Phase 2〜4 拡張向けセキュリティガバナンス基盤型（データモデル土台） ===

export type ThresholdOperator = 'lte' | 'lt' | 'eq' | 'gte' | 'within';
export type DurationUnit = 'minute' | 'hour' | 'day' | 'month' | 'year';

export interface StructuredDurationThreshold {
  value: number;
  unit: DurationUnit;
  operator: ThresholdOperator;
  trigger?: string;
}

export type RequirementModality = 'obligation' | 'prohibition' | 'permission';
export type RequirementStatus = 'draft' | 'approved' | 'retired';

export type TargetScopeCategory =
  | 'information_asset'
  | 'hardware'
  | 'server'
  | 'network'
  | 'cloud_service'
  | 'saas'
  | 'application'
  | 'data'
  | 'user_role'
  | 'vendor_third_party'
  | 'prod_dev_stage_env';

export interface SecurityRequirement {
  id: string;
  ruleId: string;
  title: string;
  category: string;
  modality: RequirementModality;
  subjectEntityId?: string;
  subjectText: string;
  targetScopes: TargetScopeCategory[];
  targetDescription: string;
  action: string;
  condition?: string;
  deadline?: StructuredDurationThreshold;
  frequency?: StructuredDurationThreshold;
  applicabilityNote?: string;
  exceptionSummary?: string;
  approvalRoleEntityId?: string;
  evidenceIds: string[];
  verificationMethod?: string;
  riskIds: string[];
  controlIds: string[];
  sourceArticleId: string;
  sourceExtractedRuleId?: string;
  status: RequirementStatus;
}

export interface SecurityRisk {
  id: string;
  riskId: string;
  title: string;
  description: string;
  threatCategory?: string;
  inherentImpact: 'critical' | 'high' | 'medium' | 'low';
  residualRiskLevel?: 'critical' | 'high' | 'medium' | 'low';
  relatedControlIds: string[];
}

export type ControlType = 'preventive' | 'detective' | 'corrective';
export type FrameworkId = 'NIST_CSF_2_0' | 'ISO_27001_2022' | 'CIS_CONTROLS_V8' | 'OTHER';

export interface FrameworkMapping {
  framework: FrameworkId;
  frameworkVersion: string;
  controlCode: string;
  controlTitle?: string;
  coverage: 'full' | 'partial' | 'planned';
}

export interface SecurityControl {
  id: string;
  controlId: string;
  title: string;
  objective: string;
  controlType: ControlType;
  ownerEntityId?: string;
  frameworkMappings: FrameworkMapping[];
}

export interface ImplementationMethod {
  id: string;
  requirementId: string;
  title: string;
  procedureSummary: string;
  technicalMechanism?: string;
  ownerEntityId?: string;
  status: 'planned' | 'implemented' | 'operating';
}

export interface EvidenceDefinition {
  id: string;
  title: string;
  artifactType: string;
  collectionMethod: string;
  retentionPeriod?: StructuredDurationThreshold;
  custodianEntityId?: string;
}

export type ExceptionStatus = 'requested' | 'approved' | 'expired' | 'closed';

export interface ExceptionRecord {
  id: string;
  exceptionId: string;
  requirementId: string;
  reason: string;
  targetScope: string;
  riskLevel: 'critical' | 'high' | 'medium' | 'low';
  compensatingControls: string;
  approverEntityId?: string;
  approvedAt?: string;
  expiresAt: string;
  reviewDueAt?: string;
  status: ExceptionStatus;
}

export type ControlMaturityStatus =
  | 'designed'
  | 'implemented'
  | 'operating'
  | 'verified'
  | 'needs_improvement'
  | 'unassessed';

export interface AssessmentRecord {
  id: string;
  targetType: 'control' | 'requirement';
  targetId: string;
  maturityStatus: ControlMaturityStatus;
  assessedAt?: string;
  assessorEntityId?: string;
  findings?: string;
}

export interface ResponsibilityAssignment {
  requirementId: string;
  policyOwnerId?: string;
  controlOwnerId?: string;
  operatorIds: string[];
  reviewerIds: string[];
  approverIds: string[];
  auditorIds: string[];
}

export interface LegalDocument {
  id: string;
  schemaVersion?: number;
  meta: DocumentMeta;
  style: StyleConfig;
  preamble: string;
  provisions: ProvisionNode[];
  supplProvisions: SupplProvisionBlock[];
  appendices: AppendixTable[];
  citations?: CustomCitationLink[];  // 手動引用リンク定義
  revisions?: DocumentRevision[];    // 版管理スナップショット履歴
  profileId?: string;                // 構造プロファイルID(未指定は 'corporate_standard')
  annotations?: Annotation[];        // レビューのコメント・提案(本文とは別の層。任意)
  approvals?: ApprovalRecord[];      // 承認記録(任意)
  entities?: DefinedEntity[];        // 用語・役職・組織・概念の定義台帳 (AKN 3.1 TLCRole/TLCTerm)
  status?: DocumentLifecycleStatus;  // 現行・改正中・廃止 (AKN 3.1 lifecycle)
  regulationSystem?: string;         // 規程系統・体系名（例: 情報セキュリティ（ISMS）、人事・労務、DX・AIガバナンス）
  documentCategory?: string;         // 実務文書種別（例: 方針・ポリシー、基本規程、個別規程、基準、細則、要領、ガイドライン、手順書、様式）
  /** @deprecated 委任元リンク（delegatedFromDocId）から相対階層を自動算出するため非推奨（既存データ互換用） */
  hierarchyRank?: number;
  delegatedFromDocId?: string;       // 委任元規程ID
  delegatedToDocIds?: string[];      // 委任先規程ID一覧
  // Phase 1: AKN XML 往復変換時の未対応要素保持・検証レポート
  preservedXmlFragments?: PreservedXmlFragment[];
  lastXmlImportReport?: XmlImportReport;
  // Phase 2〜4 土台: セキュリティ要求事項・統制・リスク等（JSON正本）
  securityRequirements?: SecurityRequirement[];
  securityRisks?: SecurityRisk[];
  securityControls?: SecurityControl[];
  implementations?: ImplementationMethod[];
  evidenceDefinitions?: EvidenceDefinition[];
  exceptions?: ExceptionRecord[];
  assessments?: AssessmentRecord[];
  responsibilities?: ResponsibilityAssignment[];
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
  stage?: ValidationStage;
  severity: 'error' | 'warning' | 'info';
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
  category: 'structure' | 'dead_link' | 'orphan_branch' | 'empty_body' | 'term_consistency' | 'compliance_labor' | 'semantic_role';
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
