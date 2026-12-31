import { lazy, Suspense, useState } from 'react';
import type { ReactNode } from 'react';
import type { ArticleNode, StyleConfig } from '../types/legal';

// ProseMirror は試験版を開いたときだけ読み込む(通常の編集画面の初期表示を重くしない)
const ProseArticleEditor = lazy(() => import('../editor/ProseArticleEditor'));

const STORAGE_KEY = 'reguladraft.proseEditor';

interface Props {
  article: ArticleNode;
  style: StyleConfig;
  articleLabel: string;
  onChangeBody: (next: Pick<ArticleNode, 'caption' | 'paragraphs'>) => void;
  /** 従来のフォーム(切り替えの戻り先。常に使える) */
  children: ReactNode;
}

/** 条の本文編集を「従来のフォーム」と「新エディタ(試験)」で切り替える。選択はこの端末に記憶する。 */
export function ArticleBodySwitch({ article, style, articleLabel, onChangeBody, children }: Props) {
  const [useProse, setUseProse] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const choose = (v: boolean) => {
    setUseProse(v);
    try {
      localStorage.setItem(STORAGE_KEY, v ? '1' : '0');
    } catch {
      /* 記憶できなくても動作には影響しない */
    }
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="text-muted">本文の編集方式:</span>
        <div role="group" aria-label="本文の編集方式" className="inline-flex rounded-control border border-border overflow-hidden">
          <button
            type="button"
            aria-pressed={!useProse}
            onClick={() => choose(false)}
            className={`px-2 py-1 cursor-pointer ${!useProse ? 'bg-primary text-white' : 'bg-surface text-foreground'}`}
          >
            従来のフォーム
          </button>
          <button
            type="button"
            aria-pressed={useProse}
            onClick={() => choose(true)}
            className={`px-2 py-1 cursor-pointer ${useProse ? 'bg-primary text-white' : 'bg-surface text-foreground'}`}
          >
            新エディタ(試験)
          </button>
        </div>
        {useProse && <span className="text-muted">Enter=次の項/号 ・ Tab=一段下げ ・ Shift+Tab=一段上げ</span>}
      </div>
      {useProse ? (
        <Suspense fallback={<p className="text-sm text-muted">エディタを読み込み中…</p>}>
          <div className="rounded-control border border-border bg-surface px-2">
            <ProseArticleEditor article={article} style={style} articleLabel={articleLabel} onChange={onChangeBody} />
          </div>
        </Suspense>
      ) : (
        children
      )}
    </div>
  );
}
