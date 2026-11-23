import {
  CURRENT_SCHEMA_VERSION,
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

/**
 * Migrate a single document non-destructively to CURRENT_SCHEMA_VERSION.
 * Preserves any unknown or custom fields so future/external metadata is not lost.
 */
export function migrateDocument(raw: unknown): { doc: LegalDocument; migrated: boolean } | null {
  if (!isRecord(raw)) return null;
  if (!isRecord(raw.meta) || typeof raw.meta.title !== 'string') return null;
  if (!Array.isArray(raw.provisions)) return null;

  const docObj = raw as unknown as LegalDocument;
  const prevVersion = typeof docObj.schemaVersion === 'number' ? docObj.schemaVersion : 1;
  const migrated = prevVersion < CURRENT_SCHEMA_VERSION;

  const defaultStyle = STYLE_PRESETS.corporate_standard.config;
  const mergedStyle = isRecord(docObj.style)
    ? { ...defaultStyle, ...docObj.style }
    : defaultStyle;

  const migratedRevisions: DocumentRevision[] | undefined = Array.isArray(docObj.revisions)
    ? docObj.revisions.map((rev) => {
        if (!isRecord(rev) || !isRecord(rev.snapshot)) return rev;
        const snapRes = migrateDocument(rev.snapshot);
        return snapRes ? { ...rev, snapshot: snapRes.doc } : rev;
      })
    : docObj.revisions;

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

  return { doc: nextDoc, migrated };
}

export type CollectionMigrationResult =
  | { ok: true; docs: LegalDocument[]; migratedCount: number }
  | { ok: false; error: string };

/**
 * Migrate an array of stored documents.
 * Fails safely without discarding data if the input structure is invalid.
 */
export function migrateDocumentCollection(raw: unknown): CollectionMigrationResult {
  if (!Array.isArray(raw) || raw.length === 0) {
    return {
      ok: false,
      error: '保存データの形式が不正、または文書配列が空です。',
    };
  }

  const docs: LegalDocument[] = [];
  let migratedCount = 0;

  for (let i = 0; i < raw.length; i += 1) {
    const res = migrateDocument(raw[i]);
    if (!res) {
      return {
        ok: false,
        error: `保存データ内の文書 #${i + 1} が有効な RegulaDraft 文書形式ではありません。既存データ保護のため上書きを中止しました。`,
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
  | { ok: false; error: string };

export function parseJsonImportPayload(rawText: string): JsonImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'JSON の構文解析に失敗しました。ファイル破損または不正な形式です。' };
  }

  if (isRecord(parsed) && Array.isArray(parsed.documents)) {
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
  if (!single) {
    return {
      ok: false,
      error: '有効な RegulaDraft 単体文書 JSON または全件バックアップ JSON ではありません。',
    };
  }

  return {
    ok: true,
    kind: 'single',
    documents: [single.doc],
    migratedCount: single.migrated ? 1 : 0,
  };
}
