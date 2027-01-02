import { useState } from 'react';
import type { ArticleNode, DefinedEntity, EntityKind, LegalDocument } from '../types/legal';
import type { DocumentAudits } from '../utils/articleIssues';
import { applyClbFixToDocument } from '../utils/clbAdvisor';
import { applyPreventionFixToDocument } from '../utils/mistakePrevention';
import { detectSentenceCues, updateArticleInDoc } from '../utils/provisionOps';
import { findSectionForCaption } from '../utils/structureProfile';
import type { StructureProfile } from '../types/legal';

/**
 * 全文エディタ(試験)の「この条の詳細」: 旧カードにあった、確認事項とワンクリック修正、用語・役職の登録、
 * 引用リンク・他規程からの参照、文末表現の検出を、カーソルのある条について表示する。
 */
interface Props {
  doc: LegalDocument;
  allDocs: LegalDocument[];
  article: ArticleNode;
  label: string;
  /** カーソルのある項・号のID */
  elementId: string | null;
  /** 選択中の文字列(用語登録の名前の初期値) */
  selectedText: string;
  audits: Pick<DocumentAudits, 'clbItems' | 'preventionAudit'>;
  /** 構造プロファイル(記入ガイド・標準文案の出どころ) */
  profile?: StructureProfile;
  onChangeDoc: (updater: (prev: LegalDocument) => LegalDocument) => void;
  onOpenCitationLink?: (articleId: string) => void;
  onSelectDocument?: (docId: string, articleId?: string) => void;
}

function textOf(article: ArticleNode, id: string | null): string {
  if (!id) return '';
  for (const p of article.paragraphs) {
    if (p.id === id) return p.content;
    const walk = (items: ArticleNode['paragraphs'][number]['items']): string | null => {
      for (const it of items) {
        if (it.id === id) return it.content;
        const r = walk(it.children);
        if (r !== null) return r;
      }
      return null;
    };
    const r = walk(p.items);
    if (r !== null) return r;
  }
  return '';
}

export function WholeEditorPanel({ doc, allDocs, article, label, elementId, selectedText, audits, profile, onChangeDoc, onOpenCitationLink, onSelectDocument }: Props) {
  const [defineOpen, setDefineOpen] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<EntityKind>('role');
  const [desc, setDesc] = useState('');

  const clb = audits.clbItems.filter((i) => i.articleId === article.id && i.severity === 'warning');
  const prevention = audits.preventionAudit.issues.filter((i) => i.articleId === article.id && (i.severity === 'error' || i.severity === 'warning'));
  const cites = (doc.citations ?? []).filter((c) => c.sourceArticleId === article.id);
  const incoming = allDocs
    .filter((d) => d.id !== doc.id)
    .flatMap((d) => (d.citations ?? []).filter((c) => c.targetDocId === doc.id && (c.targetArticleId === article.id || (c.targetArticleRef && c.targetArticleRef.includes(label)))).map((c) => ({ from: d, c })));
  const section = profile ? findSectionForCaption(profile, article.caption) : undefined;
  const firstEmpty = article.paragraphs.length > 0 && article.paragraphs[0].content.trim() === '';
  const insertAlternative = (text: string) =>
    onChangeDoc((prev) => updateArticleInDoc(prev, article.id, (a) => ({ ...a, paragraphs: a.paragraphs.map((p, i) => (i === 0 ? { ...p, content: text } : p)) })));
  const cues = detectSentenceCues(textOf(article, elementId));

  const openDefine = () => {
    setName(selectedText.trim());
    setDesc('');
    setDefineOpen(true);
  };
  const register = () => {
    if (!name.trim()) return;
    const ent: DefinedEntity = {
      id: `ent_${Date.now()}`,
      name: name.trim(),
      kind,
      definedArticleId: article.id,
      definedArticleLabel: label,
      definitionText: desc.trim(),
    };
    onChangeDoc((prev) => ({ ...prev, entities: [...(prev.entities ?? []), ent], updatedAt: new Date().toISOString() }));
    setDefineOpen(false);
  };

  const box = 'text-xs rounded-control border border-border bg-background px-2 py-1.5 space-y-1';
  const btn = 'px-2 py-0.5 rounded-control border border-border bg-surface cursor-pointer';
  return (
    <div className="space-y-2" aria-label="この条の詳細" role="group">
      {section && (
        <div className={box}>
          <div className="font-medium text-primary">記入ガイド({section.label}): <span className="font-normal text-foreground">{section.guidance}</span></div>
          {firstEmpty && section.alternatives && section.alternatives.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted">標準文案:</span>
              {section.alternatives.map((alt, i) => (
                <button key={i} type="button" className={btn} title={alt} onClick={() => insertAlternative(alt)}>{`案${i + 1}を入れる`}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {(prevention.length > 0 || clb.length > 0) && (
        <div className={box}>
          <div className="font-medium text-accent">この条の確認事項({prevention.length + clb.length}件)</div>
          <ul className="space-y-1">
            {prevention.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2">
                <span title={`${i.description}\n${i.engineerTip}`}>[{i.categoryLabel}] {i.title}</span>
                {i.canQuickFix && <button type="button" className={`${btn} text-primary`} onClick={() => onChangeDoc((prev) => applyPreventionFixToDocument(prev, i))}>修正</button>}
              </li>
            ))}
            {clb.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2">
                <span title={i.explanation}>{i.title}</span>
                {i.canQuickFix && <button type="button" className={`${btn} text-primary`} onClick={() => onChangeDoc((prev) => applyClbFixToDocument(prev, i))}>ワンクリック修正</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className={`${box} flex flex-wrap items-center gap-2`}>
        <button type="button" className={btn} onClick={openDefine}>選択した語を用語・役職として登録</button>
        <button type="button" className={btn} onClick={() => onOpenCitationLink?.(article.id)}>引用リンクを設定</button>
        {cues.length > 0 && <span className="text-muted">この項・号の文末表現: {cues.join('・')}</span>}
      </div>
      {defineOpen && (
        <div className={`${box} flex flex-wrap items-end gap-2`} role="group" aria-label="用語・役職の登録">
          <label className="flex flex-col gap-0.5">名前<input value={name} onChange={(e) => setName(e.target.value)} className="rounded-control border border-border bg-surface px-2 py-0.5" /></label>
          <label className="flex flex-col gap-0.5">種類
            <select value={kind} onChange={(e) => setKind(e.target.value as EntityKind)} className="rounded-control border border-border bg-surface px-1 py-0.5">
              <option value="role">役職・機関長</option>
              <option value="organization">組織・委員会</option>
              <option value="term">専門定義語</option>
              <option value="concept">法概念・原則</option>
            </select>
          </label>
          <label className="flex flex-col gap-0.5 grow">定義内容<input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="定義・意義を入力..." className="rounded-control border border-border bg-surface px-2 py-0.5" /></label>
          <button type="button" className={`${btn} text-primary`} onClick={register}>登録</button>
          <button type="button" className={btn} onClick={() => setDefineOpen(false)}>キャンセル</button>
        </div>
      )}
      {cites.length > 0 && (
        <div className={`${box} flex flex-wrap items-center gap-1.5`}>
          <span className="font-medium text-primary">引用リンク:</span>
          {cites.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-control border border-border bg-surface">
              <button type="button" className="text-primary hover:underline cursor-pointer" title={c.note || '引用設定を編集'} onClick={() => onOpenCitationLink?.(article.id)}>
                {c.phrase} → {c.targetType === 'internal' ? '内部条項' : c.targetDocTitle}{c.targetArticleRef ? ` (${c.targetArticleRef})` : ''}
              </button>
              {c.targetDocId && onSelectDocument && (
                <button type="button" className="px-1 rounded-control bg-primary/10 text-primary cursor-pointer" onClick={() => onSelectDocument(c.targetDocId!, c.targetArticleId)}>規程を開く</button>
              )}
            </span>
          ))}
        </div>
      )}
      {incoming.length > 0 && (
        <div className={`${box} flex flex-wrap items-center gap-1.5`}>
          <span className="font-medium text-muted">他規程からの参照({incoming.length}件):</span>
          {incoming.map(({ from, c }) => (
            <button key={c.id} type="button" className="px-2 py-0.5 rounded-control border border-border bg-surface cursor-pointer" title={`「${from.meta.title}」へジャンプ`} onClick={() => onSelectDocument?.(from.id, c.sourceArticleId)}>
              {from.meta.title}({c.phrase})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
