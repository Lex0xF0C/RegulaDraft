import { ArrowDown, ArrowUp, FilePlus2, GitCompare, Layers, PenLine, Plus, Scissors, ShieldAlert } from 'lucide-react';
import type { EditorCaps, EditorCommands } from '../editor/editorBridge';
import type { LegalDocument } from '../types/legal';
import { Button, selectClassName } from './ui';

export type ToolBarScreen = 'suite' | 'edit';

interface ToolBarProps {
  documents: LegalDocument[];
  activeDocId: string;
  screen: ToolBarScreen;
  reviewOpen: boolean;
  publishOpen: boolean;
  onSelectDoc: (id: string) => void;
  onSetScreen: (s: ToolBarScreen) => void;
  onNewDoc: () => void;
  onAddArticle: () => void;
  /** 執筆画面のとき、本文エディタの命令と状態 */
  editor: { commands: EditorCommands | null; caps: EditorCaps | null } | null;
  onOpenReview: () => void;
  onOpenPublish: () => void;
}

/** ツールバー(1段)。よく使う命令だけ。全部の命令はメニューバーにある。 */
export function ToolBar(p: ToolBarProps) {
  const hasArt = !!p.editor?.commands && !!p.editor.caps?.hasArticle;
  return (
    <div role="toolbar" aria-label="ツールバー" className="shrink-0 h-9 flex items-center gap-1.5 px-2 bg-background border-b border-border">
      <select
        aria-label="作業中ドキュメントの選択"
        value={p.activeDocId}
        onChange={(e) => p.onSelectDoc(e.target.value)}
        className={`${selectClassName} !min-h-7 !py-0.5 max-w-40 min-[1100px]:max-w-80`}
      >
        {p.documents.map((doc) => {
          const catLabel = doc.documentCategory || (doc.meta.kind === 'guideline' ? 'ガイドライン' : '規程');
          const sysLabel = doc.regulationSystem ? `${doc.regulationSystem} · ` : '';
          const st = doc.status === 'under_revision' ? '【改正中】' : doc.status === 'repealed' ? '【廃止】' : '';
          return (
            <option key={doc.id} value={doc.id}>
              {st}[{sysLabel}{catLabel}] {doc.meta.title || '無題'}
            </option>
          );
        })}
      </select>
      <Button size="sm" tone="quiet" onClick={p.onNewDoc} title="Word/PDFテキストからのXML化・下位規程の新規策定・e-Gov/XML取込">
        <FilePlus2 className="w-3.5 h-3.5" />
        <span className="hidden min-[1100px]:inline">新規・取込</span>
      </Button>
      <span className="w-px h-5 bg-border mx-1" aria-hidden="true" />
      <nav aria-label="作業モード切替" className="flex items-center gap-1">
        {([
          { id: 'suite', label: '文書一覧', icon: Layers },
          { id: 'edit', label: '執筆', icon: PenLine },
        ] as const).map((m) => {
          const Icon = m.icon;
          const on = p.screen === m.id;
          return (
            <Button
              key={m.id}
              size="sm"
              tone="quiet"
              aria-current={on ? 'page' : undefined}
              onClick={() => p.onSetScreen(m.id)}
              className={on ? '!bg-selected !border-primary font-semibold' : ''}
            >
              <Icon className="w-3.5 h-3.5" />
              {m.label}
            </Button>
          );
        })}
      </nav>
      {p.screen === 'edit' && (
        <>
          <span className="w-px h-5 bg-border mx-1" aria-hidden="true" />
          <Button size="sm" tone="quiet" onClick={() => (p.editor?.commands && p.editor.caps?.hasArticle ? p.editor.commands.addArticle() : p.onAddArticle())} title="カーソルのある条の後ろに条を追加(条にカーソルがないときは末尾)">
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden min-[1100px]:inline">条を追加</span>
          </Button>
          <Button size="sm" tone="quiet" disabled={!hasArt} onClick={() => p.editor?.commands?.split()} title="カーソルのある項から条を分ける">
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden min-[1100px]:inline">分割</span>
          </Button>
          <Button size="sm" tone="quiet" disabled={!hasArt} onClick={() => p.editor?.commands?.moveArticle(-1)} title="条を上へ(Alt+↑)">
            <ArrowUp className="w-3.5 h-3.5" />
            <span className="hidden min-[1100px]:inline">上へ</span>
          </Button>
          <Button size="sm" tone="quiet" disabled={!hasArt} onClick={() => p.editor?.commands?.moveArticle(1)} title="条を下へ(Alt+↓)">
            <ArrowDown className="w-3.5 h-3.5" />
            <span className="hidden min-[1100px]:inline">下へ</span>
          </Button>
        </>
      )}
      <div className="ml-auto flex items-center gap-1.5">
        <Button size="sm" tone="quiet" onClick={p.onOpenReview} className={p.reviewOpen ? '!bg-selected !border-primary' : ''} title="機械検証と人の判断チェック">
          <ShieldAlert className="w-3.5 h-3.5" />
          精査・確定
        </Button>
        <Button size="sm" tone="quiet" onClick={p.onOpenPublish} className={p.publishOpen ? '!bg-selected !border-primary' : ''} title="新旧対照表・清書印刷・AKN XML・JSONバックアップ">
          <GitCompare className="w-3.5 h-3.5" />
          出力
        </Button>
      </div>
    </div>
  );
}
