import { GitCompare, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { DocumentRevision, LegalDocument } from '../types/legal';
import { RevisionDiffWorkspace } from './RevisionDiffWorkspace';
import { Button } from './ui';
import { RevisionStoragePanel } from './RevisionStoragePanel';

interface RevisionDiffDialogProps {
  open: boolean;
  onClose: () => void;
  currentDoc: LegalDocument;
  onRestoreRevision: (revision: DocumentRevision) => void;
  onCreateSnapshot: (name: string, note?: string) => void;
  onDeleteRevision: (revisionId: string) => void;
}

export function RevisionDiffDialog({
  open,
  onClose,
  currentDoc,
  onRestoreRevision,
  onCreateSnapshot,
  onDeleteRevision,
}: RevisionDiffDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="revision-dialog-title"
      className="m-auto w-[min(68rem,calc(100vw-2rem))] rounded-card border border-border bg-surface p-0 text-foreground backdrop:bg-foreground/30 shadow-2xl"
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-border bg-surface">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-control bg-primary/10 text-primary">
            <GitCompare className="w-5 h-5" />
          </div>
          <div>
            <h2 id="revision-dialog-title" className="text-base font-semibold">
              新旧対照表・改版差分ビューア
            </h2>
            <p className="text-xs text-muted">
              条文の挿入に伴う条番号の繰下げ（ズレ）と本文改定を並行認識し、正しく横並びで比較します
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="閉じる"
          className="p-1.5 rounded-control text-muted hover:text-foreground hover:bg-background cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-4 sm:p-5 max-h-[82vh] overflow-y-auto">
        {/* 閉じている間は差分計算をしない(入力のたびに全条の差分が走るのを避ける) */}
        {open && <RevisionStoragePanel doc={currentDoc} onDelete={onDeleteRevision} />}
        {open && (
          <RevisionDiffWorkspace
            currentDoc={currentDoc}
            onRestoreRevision={onRestoreRevision}
            onCreateSnapshot={onCreateSnapshot}
            onAfterRestore={onClose}
          />
        )}
      </div>

      <div className="px-5 py-3 border-t border-border bg-surface flex items-center justify-between text-xs text-muted">
        <span>
          繰下げ（シフト）補正を有効にすると、番号のズレに起因する不要な全差分が解消されます
        </span>
        <Button tone="primary" onClick={onClose}>
          閉じる
        </Button>
      </div>
    </dialog>
  );
}
