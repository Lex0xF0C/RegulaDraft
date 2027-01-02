import { useEffect, useMemo, useState } from 'react';
import type { LegalDocument } from '../types/legal';
import { revisionMark } from '../utils/revisions';
import { Button } from './ui';

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

/** 保存済みの版の容量の目安と、本人の操作による削除。自動では消さない。 */
export function RevisionStoragePanel({ doc, onDelete }: { doc: LegalDocument; onDelete: (id: string) => void }) {
  const revisions = doc.revisions ?? [];
  const sizes = useMemo(() => revisions.map((r) => ({ id: r.id, bytes: JSON.stringify(r.snapshot).length * 2 })), [revisions]);
  const total = sizes.reduce((s, x) => s + x.bytes, 0);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => {
      if (e.usage !== undefined && e.quota !== undefined) setUsage({ usage: e.usage, quota: e.quota });
    }).catch(() => {});
  }, [revisions.length]);
  if (revisions.length === 0) return null;
  const approved = new Set((doc.approvals ?? []).map((a) => a.revisionId));
  return (
    <details className="mb-4 rounded-control border border-border px-3 py-2 text-xs">
      <summary className="cursor-pointer font-medium">
        保存済みの版の容量: {revisions.length}件・約{kb(total)}
        {usage && <span className="text-muted">(このブラウザの保存領域 {kb(usage.usage)} / {kb(usage.quota)})</span>}
      </summary>
      <p className="py-2 text-muted">版は自動では削除されません(自動版は最大8件まで自動で入れ替わります)。不要な版は個別に削除できます。サイズは目安です。</p>
      <ul className="space-y-1">
        {revisions.map((r) => {
          const bytes = sizes.find((x) => x.id === r.id)?.bytes ?? 0;
          const locked = approved.has(r.id);
          return (
            <li key={r.id} className="flex items-center justify-between gap-2 rounded-control bg-background px-2 py-1">
              <span className="min-w-0 truncate">
                {revisionMark(r)}{r.revisionName}
                <span className="text-muted"> · {r.createdAt.slice(0, 16).replace('T', ' ')} · {kb(bytes)}{r.kind === 'auto' ? ' · 自動' : ''}</span>
              </span>
              {locked ? (
                <span className="shrink-0 text-muted">承認記録あり(削除不可)</span>
              ) : confirmId === r.id ? (
                <span className="shrink-0 flex gap-1">
                  <Button size="sm" tone="quiet" onClick={() => { onDelete(r.id); setConfirmId(null); }}>本当に削除</Button>
                  <Button size="sm" tone="quiet" onClick={() => setConfirmId(null)}>やめる</Button>
                </span>
              ) : (
                <Button size="sm" tone="quiet" onClick={() => setConfirmId(r.id)}>削除</Button>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
