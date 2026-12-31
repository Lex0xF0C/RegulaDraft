import type {
  Annotation,
  AnnotationKind,
  AnnotationStatus,
  ArticleNode,
  ItemNode,
  LegalDocument,
  ReviewRole,
} from '../types/legal';
import { flattenArticles } from './numbering';
import { makeId, mutateItemsTree, updateArticleInDoc } from './provisionOps';

export const ANNOTATION_FILE_FORMAT = 'reguladraft.annotations';
export const ANNOTATION_FILE_VERSION = 1;
const MAX_ANNOTATIONS = 2000;
const MAX_TEXT = 20000;

export interface AnnotationFile {
  format: typeof ANNOTATION_FILE_FORMAT;
  version: number;
  docId: string;
  docTitle: string;
  /** 書き出し時点の文書更新日時(どの版に対するレビューかの目安) */
  docUpdatedAt: string;
  exportedAt: string;
  annotations: Annotation[];
}

const STATUS_RANK: Record<AnnotationStatus, number> = { open: 0, resolved: 1, accepted: 2, rejected: 2 };

export function createAnnotationId(): string {
  return makeId('ann');
}

export function buildAnnotationFile(doc: LegalDocument, now = new Date()): string {
  const file: AnnotationFile = {
    format: ANNOTATION_FILE_FORMAT,
    version: ANNOTATION_FILE_VERSION,
    docId: doc.id,
    docTitle: doc.meta.title,
    docUpdatedAt: doc.updatedAt,
    exportedAt: now.toISOString(),
    annotations: doc.annotations ?? [],
  };
  return JSON.stringify(file, null, 2);
}

const isRec = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = MAX_TEXT): v is string => typeof v === 'string' && v.length <= max;

function parseAnnotation(raw: unknown, idx: number): Annotation | string {
  const at = `annotations[${idx}]`;
  if (!isRec(raw)) return `${at}: オブジェクトではありません。`;
  if (!str(raw.id, 200) || !raw.id) return `${at}.id が不正です。`;
  if (!str(raw.nodeId, 200) || !raw.nodeId) return `${at}.nodeId が不正です。`;
  if (raw.kind !== 'comment' && raw.kind !== 'suggestion') return `${at}.kind が不正です。`;
  if (!str(raw.body)) return `${at}.body が不正です。`;
  if (!str(raw.authorName, 200)) return `${at}.authorName が不正です。`;
  if (raw.authorRole !== 'drafter' && raw.authorRole !== 'reviewer') return `${at}.authorRole が不正です。`;
  if (!['open', 'resolved', 'accepted', 'rejected'].includes(String(raw.status))) return `${at}.status が不正です。`;
  if (!str(raw.createdAt, 64)) return `${at}.createdAt が不正です。`;
  const ann: Annotation = {
    id: raw.id,
    nodeId: raw.nodeId,
    nodeLabel: str(raw.nodeLabel, 200) ? raw.nodeLabel : undefined,
    kind: raw.kind as AnnotationKind,
    body: raw.body,
    authorName: raw.authorName,
    authorRole: raw.authorRole as ReviewRole,
    status: raw.status as AnnotationStatus,
    createdAt: raw.createdAt,
    resolvedAt: str(raw.resolvedAt, 64) ? raw.resolvedAt : undefined,
    resolvedBy: str(raw.resolvedBy, 200) ? raw.resolvedBy : undefined,
  };
  if (raw.kind === 'suggestion') {
    const s = raw.suggestion;
    if (
      !isRec(s) ||
      !['caption', 'paragraph', 'item'].includes(String(s.targetType)) ||
      !str(s.targetId, 200) ||
      !str(s.originalText) ||
      !str(s.suggestedText)
    ) {
      return `${at}.suggestion が不正です。`;
    }
    ann.suggestion = {
      targetType: s.targetType as 'caption' | 'paragraph' | 'item',
      targetId: s.targetId as string,
      originalText: s.originalText as string,
      suggestedText: s.suggestedText as string,
    };
  }
  return ann;
}

/** 返送された注釈ファイルを検証して読み込む。不正な内容は丸ごと拒否する(部分取込はしない)。 */
export function parseAnnotationFile(
  text: string
): { ok: true; file: AnnotationFile } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'JSON として読み込めませんでした。' };
  }
  if (!isRec(raw) || raw.format !== ANNOTATION_FILE_FORMAT) {
    return { ok: false, error: 'RegulaDraft の注釈ファイル(*.annotations.json)ではありません。' };
  }
  if (typeof raw.version !== 'number' || raw.version > ANNOTATION_FILE_VERSION) {
    return { ok: false, error: '注釈ファイルの版が新しすぎるか不正です。アプリを更新してください。' };
  }
  if (!Array.isArray(raw.annotations) || raw.annotations.length > MAX_ANNOTATIONS) {
    return { ok: false, error: `注釈の配列が不正、または ${MAX_ANNOTATIONS} 件を超えています。` };
  }
  const annotations: Annotation[] = [];
  for (let i = 0; i < raw.annotations.length; i += 1) {
    const a = parseAnnotation(raw.annotations[i], i);
    if (typeof a === 'string') return { ok: false, error: a };
    annotations.push(a);
  }
  return {
    ok: true,
    file: {
      format: ANNOTATION_FILE_FORMAT,
      version: raw.version,
      docId: str(raw.docId, 200) ? raw.docId : '',
      docTitle: str(raw.docTitle, 500) ? raw.docTitle : '',
      docUpdatedAt: str(raw.docUpdatedAt, 64) ? raw.docUpdatedAt : '',
      exportedAt: str(raw.exportedAt, 64) ? raw.exportedAt : '',
      annotations,
    },
  };
}

/**
 * 注釈の統合。ID が同じものは、状態がより進んでいる方(open < resolved < accepted/rejected)を採る。
 * 本文・提案内容は既存側を保つ(返送側で書き換えられても影響しない)。
 */
export function mergeAnnotations(
  existing: Annotation[],
  incoming: Annotation[]
): { merged: Annotation[]; added: number; updated: number; unchanged: number } {
  const map = new Map(existing.map((a) => [a.id, a]));
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  for (const inc of incoming) {
    const cur = map.get(inc.id);
    if (!cur) {
      map.set(inc.id, inc);
      added += 1;
    } else if (STATUS_RANK[inc.status] > STATUS_RANK[cur.status]) {
      map.set(inc.id, { ...cur, status: inc.status, resolvedAt: inc.resolvedAt, resolvedBy: inc.resolvedBy });
      updated += 1;
    } else {
      unchanged += 1;
    }
  }
  const merged = [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { merged, added, updated, unchanged };
}

export interface SuggestionTarget {
  targetType: 'caption' | 'paragraph' | 'item';
  targetId: string;
  label: string;
  text: string;
}

/** 条の中で提案の対象にできる箇所(見出し・各項・各号)。 */
export function listSuggestionTargets(article: ArticleNode): SuggestionTarget[] {
  const out: SuggestionTarget[] = [];
  if (article.caption) {
    out.push({ targetType: 'caption', targetId: article.id, label: '見出し', text: article.caption });
  }
  article.paragraphs.forEach((p, pi) => {
    if (p.isDeleted) return;
    out.push({ targetType: 'paragraph', targetId: p.id, label: `第${pi + 1}項`, text: p.content });
    const walk = (items: ItemNode[], prefix: string) =>
      items.forEach((it, ii) => {
        if (!it.isDeleted) {
          const label = `${prefix}号${ii + 1}`;
          out.push({ targetType: 'item', targetId: it.id, label, text: it.content });
          walk(it.children, `${label}・`);
        }
      });
    walk(p.items, `第${pi + 1}項 `);
  });
  return out;
}

export type ApplySuggestionResult =
  | { ok: true; doc: LegalDocument }
  | { ok: false; reason: 'target_missing' | 'text_changed' };

function currentText(article: ArticleNode, s: NonNullable<Annotation['suggestion']>): string | null {
  if (s.targetType === 'caption') return article.caption;
  for (const p of article.paragraphs) {
    if (s.targetType === 'paragraph' && p.id === s.targetId) return p.content;
    if (s.targetType === 'item') {
      let found: string | null = null;
      mutateItemsTree(p.items, (list) => {
        const it = list.find((x) => x.id === s.targetId);
        if (it) found = it.content;
        return list;
      });
      if (found !== null) return found;
    }
  }
  return null;
}

/**
 * 提案を本文へ反映する(受け入れ)。提案時点の本文と現在の本文が違うときは、
 * force でなければ反映せず text_changed を返す(他の編集との衝突を黙って上書きしない)。
 */
export function applySuggestion(
  doc: LegalDocument,
  annotation: Annotation,
  force = false
): ApplySuggestionResult {
  const s = annotation.suggestion;
  if (!s) return { ok: false, reason: 'target_missing' };
  const article = flattenArticles(doc.provisions).find((a) => a.id === annotation.nodeId);
  if (!article) return { ok: false, reason: 'target_missing' };
  const cur = currentText(article, s);
  if (cur === null) return { ok: false, reason: 'target_missing' };
  if (!force && cur !== s.originalText) return { ok: false, reason: 'text_changed' };

  const next = updateArticleInDoc(doc, article.id, (a) => {
    if (s.targetType === 'caption') return { ...a, caption: s.suggestedText };
    return {
      ...a,
      paragraphs: a.paragraphs.map((p) => {
        if (s.targetType === 'paragraph') {
          return p.id === s.targetId ? { ...p, content: s.suggestedText } : p;
        }
        return {
          ...p,
          items: mutateItemsTree(p.items, (list) =>
            list.map((it) => (it.id === s.targetId ? { ...it, content: s.suggestedText } : it))
          ),
        };
      }),
    };
  });
  return { ok: true, doc: { ...next, updatedAt: new Date().toISOString() } };
}

export function countOpenAnnotations(doc: LegalDocument): number {
  return (doc.annotations ?? []).filter((a) => a.status === 'open').length;
}
