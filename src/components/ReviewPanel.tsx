import { Check, Download, MessageSquare, Upload, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type {
  Annotation,
  AnnotationStatus,
  ApprovalRecord,
  ComputedNumberInfo,
  DocumentRevision,
  LegalDocument,
  ReviewRole,
} from '../types/legal';
import {
  applySuggestion,
  buildAnnotationFile,
  countOpenAnnotations,
  createAnnotationId,
  listSuggestionTargets,
  mergeAnnotations,
  parseAnnotationFile,
} from '../utils/annotations';
import { flattenArticles } from '../utils/numbering';
import { makeId } from '../utils/provisionOps';
import { RELEASE_CHECKLIST_ITEMS } from '../utils/mistakePrevention';
import { HumanReleaseChecklist } from './MistakePreventionPanel';
import { Button, Field, inputClassName, selectClassName } from './ui';

interface ReviewPanelProps {
  doc: LegalDocument;
  numbers: Map<string, ComputedNumberInfo>;
  selectedNodeId: string | null;
  onChangeDoc: (updater: (prev: LegalDocument) => LegalDocument) => void;
  onSelectNode: (id: string) => void;
  onStatus: (message: string) => void;
}

const ROLE_LABEL: Record<ReviewRole, string> = { drafter: '起草者', reviewer: '査読者' };
const STATUS_LABEL: Record<AnnotationStatus, string> = {
  open: '未解決',
  resolved: '解決済み',
  accepted: '受け入れ済み',
  rejected: '却下',
};
const ROLE_KEY = 'reguladraft_review_role';
const NAME_KEY = 'reguladraft_review_name';

function readLocal(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

function download(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * 右ペイン「レビュー」タブ。コメント・提案(本文の外の層)、ファイル交換、承認記録。
 * 役割(起草者/査読者)は自己申告のラベルで、認証や強制ではなく、操作の表示とゲートのためのもの。
 */
export function ReviewPanel({ doc, numbers, selectedNodeId, onChangeDoc, onSelectNode, onStatus }: ReviewPanelProps) {
  const [role, setRole] = useState<ReviewRole>(() => (readLocal(ROLE_KEY, 'drafter') === 'reviewer' ? 'reviewer' : 'drafter'));
  const [name, setName] = useState(() => readLocal(NAME_KEY, ''));
  const [kind, setKind] = useState<'comment' | 'suggestion'>('comment');
  const articles = useMemo(() => flattenArticles(doc.provisions), [doc.provisions]);
  const [articleId, setArticleId] = useState<string>('');
  const effectiveArticleId =
    (selectedNodeId && articles.some((a) => a.id === selectedNodeId) ? selectedNodeId : '') ||
    (articles.some((a) => a.id === articleId) ? articleId : articles[0]?.id) ||
    '';
  const article = articles.find((a) => a.id === effectiveArticleId);
  const targets = useMemo(() => (article ? listSuggestionTargets(article) : []), [article]);
  const [targetId, setTargetId] = useState('');
  // 既定は最初の項(見出しは明示的に選んだときだけ)
  const target =
    targets.find((t) => t.targetId === targetId) ?? targets.find((t) => t.targetType === 'paragraph') ?? targets[0];
  const [body, setBody] = useState('');
  const [suggestedText, setSuggestedText] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const [conflictIds, setConflictIds] = useState<Set<string>>(new Set());
  const [approveNote, setApproveNote] = useState('');
  const [checkedCount, setCheckedCount] = useState(0);
  const checklistTotal = RELEASE_CHECKLIST_ITEMS.length;
  const fileRef = useRef<HTMLInputElement>(null);

  const isDrafter = role === 'drafter';
  const annotations = doc.annotations ?? [];
  const openCount = countOpenAnnotations(doc);
  const visible = annotations.filter((a) => showClosed || a.status === 'open');
  const author = name.trim() || (isDrafter ? '起草者' : '査読者');

  const setAnnotations = (updater: (list: Annotation[]) => Annotation[]) =>
    onChangeDoc((prev) => ({ ...prev, annotations: updater(prev.annotations ?? []) }));

  const labelOf = (id: string) => numbers.get(id)?.displayLabel ?? '条';

  const canSubmit =
    Boolean(article) && (kind === 'comment' ? body.trim() !== '' : Boolean(target) && suggestedText !== target?.text);

  const addAnnotation = () => {
    if (!article || !canSubmit) return;
    const ann: Annotation = {
      id: createAnnotationId(),
      nodeId: article.id,
      nodeLabel: labelOf(article.id),
      kind,
      body: body.trim(),
      authorName: author,
      authorRole: role,
      status: 'open',
      createdAt: new Date().toISOString(),
      ...(kind === 'suggestion' && target
        ? {
            suggestion: {
              targetType: target.targetType,
              targetId: target.targetId,
              originalText: target.text,
              suggestedText,
            },
          }
        : {}),
    };
    setAnnotations((list) => [...list, ann]);
    setBody('');
    setSuggestedText('');
    onStatus(kind === 'comment' ? 'コメントを追加しました。' : '提案を追加しました(本文は変わりません)。');
  };

  const setStatus = (id: string, status: AnnotationStatus) =>
    setAnnotations((list) =>
      list.map((a) =>
        a.id === id
          ? {
              ...a,
              status,
              resolvedAt: status === 'open' ? undefined : new Date().toISOString(),
              resolvedBy: status === 'open' ? undefined : author,
            }
          : a
      )
    );

  const acceptSuggestion = (a: Annotation, force: boolean) => {
    const check = applySuggestion(doc, a, force);
    if (!check.ok) {
      if (check.reason === 'text_changed') {
        setConflictIds((s) => new Set(s).add(a.id));
        onStatus('現在の本文が提案時点と異なります。内容を確認し、必要なら「それでも置き換える」を押してください。');
      } else {
        onStatus('提案の対象が見つかりません(条や項が削除された可能性があります)。');
      }
      return;
    }
    onChangeDoc((prev) => {
      const res = applySuggestion(prev, a, true);
      if (!res.ok) return prev;
      return {
        ...res.doc,
        annotations: (prev.annotations ?? []).map((x) =>
          x.id === a.id
            ? { ...x, status: 'accepted' as const, resolvedAt: new Date().toISOString(), resolvedBy: author }
            : x
        ),
      };
    });
    setConflictIds((s) => {
      const n = new Set(s);
      n.delete(a.id);
      return n;
    });
    onStatus('提案を本文へ反映しました。');
  };

  const importFile = async (file: File) => {
    const text = await file.text();
    const res = parseAnnotationFile(text);
    if (!res.ok) {
      onStatus(`注釈ファイルを読み込めませんでした: ${res.error}`);
      return;
    }
    if (res.file.docId && res.file.docId !== doc.id && res.file.docTitle !== doc.meta.title) {
      onStatus(`この注釈ファイルは別の規程(${res.file.docTitle || '不明'})のものです。取り込みを中止しました。`);
      return;
    }
    const r = mergeAnnotations(doc.annotations ?? [], res.file.annotations);
    onChangeDoc((prev) => ({
      ...prev,
      annotations: mergeAnnotations(prev.annotations ?? [], res.file.annotations).merged,
    }));
    onStatus(`注釈を取り込みました(追加 ${r.added}件・状態更新 ${r.updated}件・変更なし ${r.unchanged}件)。`);
  };

  const approve = () => {
    const at = new Date().toISOString();
    const rev: DocumentRevision = {
      id: makeId('rev'),
      revisionName: `承認 (${author} ${at.slice(0, 10)})`,
      createdAt: at,
      note: approveNote.trim() || '承認時点の版',
      kind: 'milestone',
      snapshot: {} as LegalDocument,
    };
    onChangeDoc((prev) => {
      const snap = JSON.parse(JSON.stringify(prev)) as LegalDocument;
      delete snap.revisions;
      delete snap.annotations;
      delete snap.approvals;
      const record: ApprovalRecord = {
        id: makeId('appr'),
        approverName: author,
        approverRole: role,
        at,
        note: approveNote.trim() || undefined,
        revisionId: rev.id,
        openAnnotationsAtApproval: countOpenAnnotations(prev),
        checklistAtApproval: { checked: checkedCount, total: checklistTotal },
      };
      return {
        ...prev,
        revisions: [{ ...rev, snapshot: snap }, ...(prev.revisions ?? [])],
        approvals: [record, ...(prev.approvals ?? [])],
      };
    });
    setApproveNote('');
    onStatus('承認を記録し、その時点の版を節目として保存しました。');
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <Field label="あなたの役割(自己申告)">
          <select
            value={role}
            onChange={(e) => {
              const v = e.target.value as ReviewRole;
              setRole(v);
              writeLocal(ROLE_KEY, v);
            }}
            className={selectClassName}
          >
            <option value="drafter">起草者(提案の受け入れ・却下ができる)</option>
            <option value="reviewer">査読者(コメント・提案のみ)</option>
          </select>
        </Field>
        <Field label="お名前">
          <input
            type="text"
            value={name}
            placeholder={ROLE_LABEL[role]}
            onChange={(e) => {
              setName(e.target.value);
              writeLocal(NAME_KEY, e.target.value);
            }}
            className={inputClassName}
          />
        </Field>
      </div>
      <p className="text-xs text-muted">
        役割と名前は自己申告の記録です。認証や権限の強制ではありません。提案は本文を変えず、起草者が受け入れたときだけ本文へ反映されます。
      </p>

      <section aria-label="コメント・提案の追加" className="space-y-2 rounded-control border border-border p-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-primary" />
          <h3 className="font-semibold text-foreground">コメント・提案を追加</h3>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="対象の条">
            <select
              value={effectiveArticleId}
              onChange={(e) => {
                setArticleId(e.target.value);
                setTargetId('');
                onSelectNode(e.target.value);
              }}
              className={selectClassName}
            >
              {articles.map((a) => (
                <option key={a.id} value={a.id}>
                  {labelOf(a.id)} {a.caption}
                </option>
              ))}
            </select>
          </Field>
          <Field label="種類">
            <select value={kind} onChange={(e) => setKind(e.target.value as 'comment' | 'suggestion')} className={selectClassName}>
              <option value="comment">コメント</option>
              <option value="suggestion">提案(本文の差し替え案)</option>
            </select>
          </Field>
        </div>
        {kind === 'suggestion' && target && (
          <>
            <Field label="差し替える箇所">
              <select
                value={target.targetId}
                onChange={(e) => {
                  setTargetId(e.target.value);
                  setSuggestedText('');
                }}
                className={selectClassName}
              >
                {targets.map((t) => (
                  <option key={t.targetId} value={t.targetId}>
                    {t.label}: {t.text.slice(0, 24)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="提案する本文">
              <textarea
                rows={4}
                value={suggestedText || target.text}
                onChange={(e) => setSuggestedText(e.target.value)}
                className={`${inputClassName} min-h-20`}
              />
            </Field>
          </>
        )}
        <Field label={kind === 'comment' ? 'コメント' : '提案の理由(任意)'}>
          <textarea
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className={`${inputClassName} min-h-14`}
          />
        </Field>
        <div className="flex justify-end">
          <Button size="sm" tone="primary" disabled={!canSubmit} onClick={addAnnotation}>
            追加する
          </Button>
        </div>
      </section>

      <section aria-label="注釈一覧" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-foreground">
            コメント・提案 <span className="text-xs text-muted tabular-nums">(未解決 {openCount}件)</span>
          </h3>
          <label className="text-xs text-muted inline-flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
            処理済みも表示
          </label>
        </div>
        {visible.length === 0 && <p className="text-xs text-muted">表示するコメント・提案はありません。</p>}
        {visible.map((a) => {
          const canDecide = isDrafter && a.status === 'open';
          const own = a.authorName === author && a.authorRole === role;
          return (
            <article key={a.id} className="rounded-control border border-border p-2.5 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <button type="button" className="font-semibold text-primary hover:underline cursor-pointer" onClick={() => onSelectNode(a.nodeId)}>
                  {numbers.get(a.nodeId)?.displayLabel ?? a.nodeLabel ?? '条'}
                </button>
                <span className="px-1.5 rounded-control border border-border">{a.kind === 'comment' ? 'コメント' : '提案'}</span>
                <span className="text-muted">
                  {a.authorName}({ROLE_LABEL[a.authorRole]}) · {a.createdAt.slice(0, 10)}
                </span>
                <span className={`ml-auto font-medium ${a.status === 'open' ? 'text-accent' : 'text-muted'}`}>{STATUS_LABEL[a.status]}</span>
              </div>
              {a.body && <p className="whitespace-pre-wrap">{a.body}</p>}
              {a.suggestion && (
                <div className="text-xs space-y-1 rounded-control bg-background p-2">
                  <p className="text-muted line-through whitespace-pre-wrap">{a.suggestion.originalText}</p>
                  <p className="text-foreground whitespace-pre-wrap">{a.suggestion.suggestedText}</p>
                </div>
              )}
              {conflictIds.has(a.id) && (
                <p className="text-xs text-accent">
                  現在の本文が提案時点と異なります(他の編集が先に入っています)。
                </p>
              )}
              {a.status === 'open' && (
                <div className="flex flex-wrap justify-end gap-1.5">
                  {a.kind === 'suggestion' && (
                    <>
                      <Button
                        size="sm"
                        tone="primary"
                        disabled={!canDecide}
                        title={canDecide ? '提案を本文へ反映する' : '受け入れは起草者のみ'}
                        onClick={() => acceptSuggestion(a, conflictIds.has(a.id))}
                      >
                        <Check className="w-3.5 h-3.5" />
                        {conflictIds.has(a.id) ? 'それでも置き換える' : '受け入れる'}
                      </Button>
                      <Button
                        size="sm"
                        tone="quiet"
                        disabled={!canDecide}
                        title={canDecide ? '本文は変えずに却下する' : '却下は起草者のみ'}
                        onClick={() => setStatus(a.id, 'rejected')}
                      >
                        <X className="w-3.5 h-3.5" />
                        却下
                      </Button>
                    </>
                  )}
                  {a.kind === 'comment' && (
                    <Button
                      size="sm"
                      tone="quiet"
                      disabled={!(isDrafter || own)}
                      title={isDrafter || own ? 'このコメントを解決済みにする' : '解決できるのは起草者か投稿者'}
                      onClick={() => setStatus(a.id, 'resolved')}
                    >
                      解決済みにする
                    </Button>
                  )}
                </div>
              )}
              {a.status !== 'open' && isDrafter && (
                <div className="flex justify-end">
                  {a.status !== 'accepted' && (
                    <Button size="sm" tone="ghost" onClick={() => setStatus(a.id, 'open')}>
                      未解決に戻す
                    </Button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>

      <section aria-label="ファイル交換" className="space-y-2 rounded-control border border-border p-3">
        <h3 className="font-semibold text-foreground">ファイルで交換する</h3>
        <p className="text-xs text-muted">
          レビュー依頼: 規程のJSON(出力ダイアログ)を査読者へ渡します。査読者は取り込んだ規程にコメント・提案を付け、下の「注釈を書き出す」で返送します。起草者は返送ファイルを取り込んで統合します。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            tone="quiet"
            onClick={() => {
              download(`${doc.meta.title || 'reguladraft'}.annotations.json`, buildAnnotationFile(doc));
              onStatus('注釈ファイルを書き出しました。');
            }}
          >
            <Download className="w-3.5 h-3.5" />
            注釈を書き出す
          </Button>
          <Button size="sm" tone="quiet" onClick={() => fileRef.current?.click()}>
            <Upload className="w-3.5 h-3.5" />
            注釈を取り込む
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-label="注釈ファイルを選択"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = '';
            }}
          />
        </div>
      </section>

      <section aria-label="承認記録" className="space-y-2 rounded-control border border-border p-3">
        <h3 className="font-semibold text-foreground">承認記録</h3>
        <p className="text-xs text-muted">
          承認すると、その時点の版を節目(◆)として保存し、誰が・いつ・未解決コメントが何件残っていたかを記録します。署名の真正性は保証しません。
        </p>
        <Field label="承認メモ(任意)">
          <input type="text" value={approveNote} onChange={(e) => setApproveNote(e.target.value)} className={inputClassName} />
        </Field>
        <details className="rounded-control border border-border px-2 py-1">
          <summary className="cursor-pointer text-xs font-medium">
            人手チェックリスト{' '}
            <span className={checkedCount === checklistTotal ? 'text-valid' : 'text-accent'}>
              {checkedCount} / {checklistTotal} 確認済み
            </span>
          </summary>
          <div className="pt-2">
            <HumanReleaseChecklist docId={doc.id} onChangeCount={setCheckedCount} />
          </div>
        </details>
        <div className="flex items-center justify-between gap-2">
          {openCount > 0 ? (
            <span className="text-xs text-accent">未解決のコメント・提案が {openCount}件あります</span>
          ) : (
            <span className="text-xs text-valid">未解決のコメント・提案はありません</span>
          )}
          {checkedCount < checklistTotal && (
            <span className="text-xs text-accent">人手チェックが {checklistTotal - checkedCount}件 未確認です</span>
          )}
          <Button size="sm" tone="primary" onClick={approve}>
            この版を承認する
          </Button>
        </div>
        {(doc.approvals ?? []).length > 0 && (
          <ul className="space-y-1 text-xs">
            {(doc.approvals ?? []).map((r) => (
              <li key={r.id} className="rounded-control bg-background px-2 py-1">
                <span className="font-medium">{r.approverName}({ROLE_LABEL[r.approverRole]})</span>
                <span className="text-muted"> · {r.at.slice(0, 16).replace('T', ' ')}</span>
                {r.openAnnotationsAtApproval > 0 && (
                  <span className="text-accent"> · 未解決{r.openAnnotationsAtApproval}件を残して承認</span>
                )}
                {r.checklistAtApproval && (
                  <span className={r.checklistAtApproval.checked === r.checklistAtApproval.total ? 'text-valid' : 'text-accent'}>
                    {' '}· チェック {r.checklistAtApproval.checked}/{r.checklistAtApproval.total}
                  </span>
                )}
                {r.note && <span className="text-muted"> · {r.note}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
