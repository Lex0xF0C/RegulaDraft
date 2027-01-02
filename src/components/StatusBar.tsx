import { AlertTriangle, CircleAlert } from 'lucide-react';
import type { LegalDocument } from '../types/legal';

interface StatusBarProps {
  doc: LegalDocument;
  /** 選択中の位置(例: 第3条) */
  positionLabel: string | null;
  errors: number;
  warnings: number;
  message: string;
  /** 文書一覧のとき、件数のまとめ(文書・系統・委任・引用) */
  suiteSummary?: string;
  storageError: boolean;
  onOpenReview: () => void;
}

/** ステータスバー。状態・位置・重大/要注意の件数(クリックで精査)・保存の状態。 */
export function StatusBar({ doc, positionLabel, errors, warnings, message, suiteSummary, storageError, onOpenReview }: StatusBarProps) {
  const st = doc.status === 'under_revision' ? '改正中' : doc.status === 'repealed' ? '廃止' : '現行';
  return (
    <footer className="shrink-0 h-[22px] flex items-center gap-4 px-3 bg-background border-t border-border text-xs text-muted">
      <span className={doc.status === 'under_revision' ? 'text-accent font-semibold' : ''} title="この規程の状態(改正を開始すると「改正中」、確定すると「現行」に戻ります)">
        {st}
      </span>
      <span className="truncate max-w-[30%]">{doc.meta.title || '無題'}</span>
      {positionLabel && <span>{positionLabel}</span>}
      {suiteSummary && <span>{suiteSummary}</span>}
      <span role="status" className="flex-1 min-w-0 truncate text-foreground">{message}</span>
      <button type="button" onClick={onOpenReview} className="flex items-center gap-2 cursor-pointer hover:text-foreground tabular-nums" title="精査・確定を開く" aria-label={`重大 ${errors}件、要注意 ${warnings}件。精査・確定を開く`}>
        <span className={`flex items-center gap-1 ${errors > 0 ? 'text-accent font-semibold' : ''}`}>
          <CircleAlert className="w-3 h-3" aria-hidden="true" />重大 {errors}
        </span>
        <span className="flex items-center gap-1">
          <AlertTriangle className="w-3 h-3" aria-hidden="true" />要注意 {warnings}
        </span>
      </button>
      <span className={storageError ? 'text-accent font-semibold' : ''}>{storageError ? '保存エラー' : 'ブラウザに自動保存'}</span>
    </footer>
  );
}
