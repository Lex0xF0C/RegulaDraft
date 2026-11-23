import {
  CURRENT_SCHEMA_VERSION,
  type ContainerLevel,
  type DocumentRevision,
  type LegalDocument,
} from '../types/legal';
import { STYLE_PRESETS } from './numbering';

export interface SuiteBackupPayload {
  app: 'RegulaDraft';
  schemaVersion: number;
  exportedAt: string;
  documents: LegalDocument[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const MAX_INLINE_XML_DEPTH = 32;
export const MAX_REVISION_DEPTH = 2;
export const MAX_PROVISION_DEPTH = 10;
export const MAX_ITEM_DEPTH = 10;

const VALID_XML_QNAME_RE = /^[A-Za-z_][A-Za-z0-9._-]*(?::[A-Za-z_][A-Za-z0-9._-]*)?$/;
const VALID_XML_ATTR_NAME_RE = /^[A-Za-z_:][A-Za-z0-9._:-]*$/;

const VALID_CONTAINER_LEVELS = new Set<ContainerLevel>([
  'part',
  'chapter',
  'section',
  'subsection',
  'division',
]);

export function validateInlineXmlNode(raw: unknown, path: string, depth = 0): string | null {
  if (depth > MAX_INLINE_XML_DEPTH) {
    return `${path}: インラインXMLのネストが許容深度(${MAX_INLINE_XML_DEPTH})を超えています。`;
  }
  if (!isRecord(raw)) {
    return `${path}: インラインXMLノードがオブジェクトではありません。`;
  }
  if (raw.kind === 'text') {
    if (typeof raw.text !== 'string') {
      return `${path}: text ノードの text が文字列ではありません。`;
    }
    return null;
  }
  if (raw.kind === 'element') {
    if (typeof raw.tagName !== 'string' || !VALID_XML_QNAME_RE.test(raw.tagName)) {
      return `${path}: element ノードの tagName が有効な XML 要素名ではありません。`;
    }
    if (typeof raw.localName !== 'string' || !VALID_XML_QNAME_RE.test(raw.localName)) {
      return `${path}: element ノードの localName が有効な XML 要素名ではありません。`;
    }
    if (raw.namespaceUri !== undefined && typeof raw.namespaceUri !== 'string') {
      return `${path}: element ノードの namespaceUri が文字列ではありません。`;
    }
    if (raw.attributes !== undefined) {
      if (!isRecord(raw.attributes)) {
        return `${path}: element ノードの attributes がオブジェクトではありません。`;
      }
      for (const [k, v] of Object.entries(raw.attributes)) {
        if (!VALID_XML_ATTR_NAME_RE.test(k)) {
          return `${path}: attributes の属性名 "${k}" が有効な XML 属性名ではありません。`;
        }
        if (typeof v !== 'string') {
          return `${path}: attributes["${k}"] の値が文字列ではありません。`;
        }
      }
    }
    if (!Array.isArray(raw.children)) {
      return `${path}: element ノードの children が配列ではありません。`;
    }
    for (let i = 0; i < raw.children.length; i += 1) {
      const err = validateInlineXmlNode(raw.children[i], `${path}.children[${i}]`, depth + 1);
      if (err) return err;
    }
    return null;
  }
  return `${path}: 不明なインラインノード種別(kind)です。`;
}

function validateInlineFields(raw: Record<string, unknown>, path: string): string | null {
  if (raw.inlineSnapshotText !== undefined && typeof raw.inlineSnapshotText !== 'string') {
    return `${path}: inlineSnapshotText が文字列ではありません。`;
  }
  if (raw.inlineNodes !== undefined) {
    if (!Array.isArray(raw.inlineNodes)) {
      return `${path}: inlineNodes が配列ではありません。`;
    }
    for (let i = 0; i < raw.inlineNodes.length; i += 1) {
      const err = validateInlineXmlNode(raw.inlineNodes[i], `${path}.inlineNodes[${i}]`, 0);
      if (err) return err;
    }
  }
  return null;
}

function validateItemNode(raw: unknown, path: string, depth = 1): string | null {
  if (depth > MAX_ITEM_DEPTH) {
    return `${path}: 号の階層ネストが許容深度(${MAX_ITEM_DEPTH})を超えています。`;
  }
  if (!isRecord(raw)) return `${path}: 号データがオブジェクトではありません。`;
  if (typeof raw.content !== 'string') return `${path}: 号の本文(content)が文字列ではありません。`;
  const inlineErr = validateInlineFields(raw, path);
  if (inlineErr) return inlineErr;
  if (!Array.isArray(raw.children)) return `${path}: 子項目(children)が配列ではありません。`;
  for (let i = 0; i < raw.children.length; i += 1) {
    const err = validateItemNode(raw.children[i], `${path}.children[${i}]`, depth + 1);
    if (err) return err;
  }
  return null;
}

function validateParagraphNode(raw: unknown, path: string): string | null {
  if (!isRecord(raw)) return `${path}: 項データがオブジェクトではありません。`;
  if (typeof raw.content !== 'string') return `${path}: 項の本文(content)が文字列ではありません。`;
  const inlineErr = validateInlineFields(raw, path);
  if (inlineErr) return inlineErr;
  if (!Array.isArray(raw.items)) return `${path}: 号配列(items)が配列ではありません。`;
  for (let i = 0; i < raw.items.length; i += 1) {
    const err = validateItemNode(raw.items[i], `${path}.items[${i}]`, 1);
    if (err) return err;
  }
  return null;
}

function validateArticleNode(raw: unknown, path: string): string | null {
  if (!isRecord(raw)) return `${path}: 条文データがオブジェクトではありません。`;
  if (typeof raw.caption !== 'string') return `${path}: 条文見出し(caption)が文字列ではありません。`;
  if (!Array.isArray(raw.paragraphs)) return `${path}: 項配列(paragraphs)が配列ではありません。`;
  for (let i = 0; i < raw.paragraphs.length; i += 1) {
    const err = validateParagraphNode(raw.paragraphs[i], `${path}.paragraphs[${i}]`);
    if (err) return err;
  }
  return null;
}

function validateProvisionNode(raw: unknown, path: string, depth = 1): string | null {
  if (depth > MAX_PROVISION_DEPTH) {
    return `${path}: 条文・区分の階層ネストが許容深度(${MAX_PROVISION_DEPTH})を超えています。`;
  }
  if (!isRecord(raw)) return `${path}: 条文構成要素がオブジェクトではありません。`;
  if (raw.kind === 'article') {
    return validateArticleNode(raw, path);
  }
  if (raw.kind === 'container') {
    if (typeof raw.level !== 'string' || !VALID_CONTAINER_LEVELS.has(raw.level as ContainerLevel)) {
      return `${path}: 未対応の階層種別(level)です。`;
    }
    if (typeof raw.title !== 'string') return `${path}: 区分見出し(title)が文字列ではありません。`;
    if (!Array.isArray(raw.children)) return `${path}: 子要素(children)が配列ではありません。`;
    for (let i = 0; i < raw.children.length; i += 1) {
      const err = validateProvisionNode(raw.children[i], `${path}.children[${i}]`, depth + 1);
      if (err) return err;
    }
    return null;
  }
  return `${path}: 不明な条文構成要素(kind)です。`;
}

/**
 * Validate structural integrity of a LegalDocument before adopting it into application state.
 */
export function validateLegalDocument(
  raw: unknown,
  depth = 0
): { ok: true } | { ok: false; error: string } {
  if (depth > MAX_REVISION_DEPTH) {
    return { ok: false, error: '改版履歴のネストが許容範囲を超えています。' };
  }
  if (!isRecord(raw)) {
    return { ok: false, error: '文書データがオブジェクト形式ではありません。' };
  }
  if (raw.schemaVersion !== undefined) {
    if (
      typeof raw.schemaVersion !== 'number' ||
      !Number.isInteger(raw.schemaVersion) ||
      raw.schemaVersion < 1 ||
      raw.schemaVersion > CURRENT_SCHEMA_VERSION
    ) {
      return {
        ok: false,
        error: `文書の schemaVersion が不正または未対応です（検出値: ${String(raw.schemaVersion)}）。`,
      };
    }
  }
  if (!isRecord(raw.meta) || typeof raw.meta.title !== 'string') {
    return { ok: false, error: '文書メタデータ(meta.title)が不正です。' };
  }
  if (!isRecord(raw.style) || !Array.isArray(raw.style.itemLevels) || raw.style.itemLevels.length === 0) {
    return { ok: false, error: '文書体裁設定(style.itemLevels)が不正です。' };
  }
  if (!Array.isArray(raw.provisions)) {
    return { ok: false, error: '条文配列(provisions)が存在しないか配列ではありません。' };
  }
  for (let i = 0; i < raw.provisions.length; i += 1) {
    const err = validateProvisionNode(raw.provisions[i], `provisions[${i}]`, 1);
    if (err) return { ok: false, error: `文書構造エラー (${err})` };
  }
  if (raw.supplProvisions !== undefined) {
    if (!Array.isArray(raw.supplProvisions)) {
      return { ok: false, error: '附則(supplProvisions)が配列ではありません。' };
    }
    for (let i = 0; i < raw.supplProvisions.length; i += 1) {
      const s = raw.supplProvisions[i];
      if (!isRecord(s) || !Array.isArray(s.articles) || !Array.isArray(s.paragraphs)) {
        return { ok: false, error: `附則[${i}]の構造が不正です。` };
      }
      for (let j = 0; j < s.articles.length; j += 1) {
        const err = validateArticleNode(s.articles[j], `supplProvisions[${i}].articles[${j}]`);
        if (err) return { ok: false, error: `附則エラー (${err})` };
      }
      for (let j = 0; j < s.paragraphs.length; j += 1) {
        const err = validateParagraphNode(s.paragraphs[j], `supplProvisions[${i}].paragraphs[${j}]`);
        if (err) return { ok: false, error: `附則エラー (${err})` };
      }
    }
  }
  if (raw.appendices !== undefined) {
    if (!Array.isArray(raw.appendices)) {
      return { ok: false, error: '別表(appendices)が配列ではありません。' };
    }
    for (let i = 0; i < raw.appendices.length; i += 1) {
      const a = raw.appendices[i];
      if (!isRecord(a) || !Array.isArray(a.headers) || !Array.isArray(a.rows)) {
        return { ok: false, error: `別表[${i}]の構造が不正です。` };
      }
    }
  }

  const optionalArrayFields = [
    'citations',
    'entities',
    'delegatedToDocIds',
    'preservedXmlFragments',
    'securityRequirements',
    'securityRisks',
    'securityControls',
    'implementations',
    'evidenceDefinitions',
    'exceptions',
    'assessments',
    'responsibilities',
  ];
  for (const field of optionalArrayFields) {
    if (raw[field] !== undefined && !Array.isArray(raw[field])) {
      return { ok: false, error: `拡張フィールド ${field} が配列形式ではありません。` };
    }
  }

  if (raw.revisions !== undefined) {
    if (!Array.isArray(raw.revisions)) {
      return { ok: false, error: '版管理履歴(revisions)が配列ではありません。' };
    }
    for (let i = 0; i < raw.revisions.length; i += 1) {
      const rev = raw.revisions[i];
      if (!isRecord(rev) || !isRecord(rev.snapshot)) {
        return { ok: false, error: `改版履歴[${i}]のスナップショットが不正です。` };
      }
      const snapValid = validateLegalDocument(rev.snapshot, depth + 1);
      if (!snapValid.ok) {
        return {
          ok: false,
          error:
            snapValid.error === '改版履歴のネストが許容範囲を超えています。'
              ? snapValid.error
              : `改版履歴[${i}]内: ${snapValid.error}`,
        };
      }
    }
  }

  return { ok: true };
}

export type MigrateDocumentResult =
  | {
      ok: true;
      doc: LegalDocument;
      status: 'migrated' | 'current';
      migrated: boolean;
    }
  | {
      ok: false;
      reason: 'future_version' | 'invalid_structure';
      error: string;
      detectedVersion?: number;
    };

/**
 * Classify and migrate a single document non-destructively:
 * - Older version (< CURRENT_SCHEMA_VERSION): safe migration
 * - Current version (=== CURRENT_SCHEMA_VERSION): keep as-is after validation
 * - Future version (> CURRENT_SCHEMA_VERSION): reject to prevent downgrade data loss
 */
export function migrateDocument(raw: unknown, depth = 0): MigrateDocumentResult {
  if (depth > MAX_REVISION_DEPTH) {
    return {
      ok: false,
      reason: 'invalid_structure',
      error: '改版履歴のネストが許容範囲を超えています。',
    };
  }
  if (!isRecord(raw)) {
    return {
      ok: false,
      reason: 'invalid_structure',
      error: '文書データが有効な JSON オブジェクトではありません。',
    };
  }
  if (!isRecord(raw.meta) || typeof raw.meta.title !== 'string') {
    return {
      ok: false,
      reason: 'invalid_structure',
      error: '文書タイトル(meta.title)が見つからないため、有効な RegulaDraft 文書として読み込めません。',
    };
  }
  if (!Array.isArray(raw.provisions)) {
    return {
      ok: false,
      reason: 'invalid_structure',
      error: '条文構成(provisions)が配列ではありません。',
    };
  }

  let prevVersion = 1;
  if (raw.schemaVersion !== undefined) {
    if (
      typeof raw.schemaVersion !== 'number' ||
      !Number.isInteger(raw.schemaVersion) ||
      raw.schemaVersion < 1
    ) {
      return {
        ok: false,
        reason: 'invalid_structure',
        error: `schemaVersion の値が不正です（検出値: ${String(raw.schemaVersion)}）。`,
      };
    }
    prevVersion = raw.schemaVersion;
  }

  if (prevVersion > CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      reason: 'future_version',
      detectedVersion: prevVersion,
      error: `このデータはより新しい RegulaDraft（schemaVersion: ${prevVersion}）で作成されています。ダウングレードによるデータ損失を防ぐため、現行版（schemaVersion: ${CURRENT_SCHEMA_VERSION}）では読み込みを拒否しました。原本ファイルを保持したまま対応バージョンでご利用ください。`,
    };
  }

  const docObj = raw as unknown as LegalDocument;
  const defaultStyle = STYLE_PRESETS.corporate_standard.config;
  const mergedStyle = isRecord(docObj.style)
    ? {
        ...defaultStyle,
        ...docObj.style,
        itemLevels:
          Array.isArray(docObj.style.itemLevels) && docObj.style.itemLevels.length === 4
            ? docObj.style.itemLevels
            : defaultStyle.itemLevels,
      }
    : defaultStyle;

  let anyChildMigrated = false;
  let migratedRevisions: DocumentRevision[] | undefined;
  if (Array.isArray(docObj.revisions)) {
    migratedRevisions = [];
    for (let i = 0; i < docObj.revisions.length; i += 1) {
      const rev = docObj.revisions[i];
      if (!isRecord(rev) || !isRecord(rev.snapshot)) {
        return {
          ok: false,
          reason: 'invalid_structure',
          error: `改版履歴 #${i + 1} の形式が不正です。`,
        };
      }
      const snapRes = migrateDocument(rev.snapshot, depth + 1);
      if (!snapRes.ok) {
        return {
          ok: false,
          reason: snapRes.reason,
          detectedVersion: snapRes.detectedVersion,
          error:
            snapRes.error === '改版履歴のネストが許容範囲を超えています。'
              ? snapRes.error
              : `改版履歴 #${i + 1} 内のデータ検証エラー: ${snapRes.error}`,
        };
      }
      if (snapRes.migrated) anyChildMigrated = true;
      migratedRevisions.push({
        ...(rev as unknown as DocumentRevision),
        snapshot: snapRes.doc,
      });
    }
  }

  const nextDoc: LegalDocument = {
    ...docObj,
    id: typeof docObj.id === 'string' && docObj.id ? docObj.id : `doc_${Math.random().toString(36).slice(2, 10)}`,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    style: mergedStyle,
    preamble: typeof docObj.preamble === 'string' ? docObj.preamble : '',
    supplProvisions: Array.isArray(docObj.supplProvisions) ? docObj.supplProvisions : [],
    appendices: Array.isArray(docObj.appendices) ? docObj.appendices : [],
    revisions: migratedRevisions,
    updatedAt: typeof docObj.updatedAt === 'string' && docObj.updatedAt ? docObj.updatedAt : new Date().toISOString(),
  };

  const validation = validateLegalDocument(nextDoc, depth);
  if (!validation.ok) {
    return {
      ok: false,
      reason: 'invalid_structure',
      error: validation.error,
    };
  }

  const migrated = prevVersion < CURRENT_SCHEMA_VERSION || anyChildMigrated;
  return {
    ok: true,
    doc: nextDoc,
    status: migrated ? 'migrated' : 'current',
    migrated,
  };
}

export type CollectionMigrationResult =
  | { ok: true; docs: LegalDocument[]; migratedCount: number }
  | { ok: false; reason: 'future_version' | 'invalid_structure'; error: string };

/**
 * Migrate and validate an array of stored documents.
 * Rejects future schemaVersion and structurally invalid documents without altering existing storage.
 */
export function migrateDocumentCollection(raw: unknown): CollectionMigrationResult {
  if (!Array.isArray(raw) || raw.length === 0) {
    return {
      ok: false,
      reason: 'invalid_structure',
      error: '保存データの形式が不正、または文書配列が空です。',
    };
  }

  const docs: LegalDocument[] = [];
  let migratedCount = 0;

  for (let i = 0; i < raw.length; i += 1) {
    const res = migrateDocument(raw[i]);
    if (!res.ok) {
      return {
        ok: false,
        reason: res.reason,
        error: `文書 #${i + 1}: ${res.error}`,
      };
    }
    docs.push(res.doc);
    if (res.migrated) migratedCount += 1;
  }

  return { ok: true, docs, migratedCount };
}

export function buildSuiteBackupPayload(docs: LegalDocument[]): string {
  const payload: SuiteBackupPayload = {
    app: 'RegulaDraft',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    documents: docs.map((d) => ({
      ...d,
      schemaVersion: CURRENT_SCHEMA_VERSION,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export type JsonImportResult =
  | { ok: true; kind: 'single'; documents: [LegalDocument]; migratedCount: number }
  | { ok: true; kind: 'suite'; documents: LegalDocument[]; migratedCount: number }
  | { ok: false; reason: 'future_version' | 'invalid_structure' | 'parse_error'; error: string };

export function parseJsonImportPayload(rawText: string): JsonImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      reason: 'parse_error',
      error: 'JSON の構文解析に失敗しました。ファイル破損または不正な形式です。',
    };
  }

  if (isRecord(parsed) && Array.isArray(parsed.documents)) {
    if (parsed.schemaVersion !== undefined) {
      if (
        typeof parsed.schemaVersion !== 'number' ||
        !Number.isInteger(parsed.schemaVersion) ||
        parsed.schemaVersion < 1
      ) {
        return {
          ok: false,
          reason: 'invalid_structure',
          error: `全件バックアップの schemaVersion の値が不正です（検出値: ${String(parsed.schemaVersion)}）。`,
        };
      }
      if (parsed.schemaVersion > CURRENT_SCHEMA_VERSION) {
        return {
          ok: false,
          reason: 'future_version',
          error: `この全件バックアップ（schemaVersion: ${parsed.schemaVersion}）は現在のアプリ（schemaVersion: ${CURRENT_SCHEMA_VERSION}）より新しいため、読み込みを拒否しました。原本ファイルを保持してください。`,
        };
      }
    }
    const res = migrateDocumentCollection(parsed.documents);
    if (!res.ok) return res;
    return {
      ok: true,
      kind: 'suite',
      documents: res.docs,
      migratedCount: res.migratedCount,
    };
  }

  if (Array.isArray(parsed)) {
    const res = migrateDocumentCollection(parsed);
    if (!res.ok) return res;
    return {
      ok: true,
      kind: 'suite',
      documents: res.docs,
      migratedCount: res.migratedCount,
    };
  }

  const single = migrateDocument(parsed);
  if (!single.ok) {
    return {
      ok: false,
      reason: single.reason,
      error: single.error,
    };
  }

  return {
    ok: true,
    kind: 'single',
    documents: [single.doc],
    migratedCount: single.migrated ? 1 : 0,
  };
}
