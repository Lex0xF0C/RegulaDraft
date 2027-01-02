/**
 * 日本語入力の変換中に Alt を単独で押して離すと、Windows の Chrome がブラウザ側のメニューへフォーカスを移し、
 * 入力欄が focusout して未確定の文字が捨てられる(実機のログで確認: keyup 直後に focusout(related=外) → compositionend → deleteContentBackward)。
 * 変換中の Alt 単独に限り、keydown/keyup を preventDefault して、ブラウザの処理へ渡さないようにする。
 * 変換していないときの Alt、Alt+他のキー、Alt+Tab(OS の処理)は変えない。
 */
export type AltGuardMode = 'none' | 'keydown' | 'keyup' | 'both';

export interface AltKey {
  key: string;
  keyCode?: number;
  isComposing?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
}

export function createAltImeGuard(mode: AltGuardMode = 'both') {
  let composing = false;
  /** Alt を押した時点で変換中だった(その後に他のキーが押されていない) */
  let altDownWhileComposing = false;
  /** Alt を押している間に他のキーが押された(Alt+他のキー。単独ではない) */
  let combo = false;
  let altHeld = false;
  const isAlt = (e: AltKey) => e.key === 'Alt' && !e.ctrlKey && !e.shiftKey && !e.metaKey;
  return {
    compositionStart() {
      composing = true;
    },
    compositionEnd() {
      composing = false; // Alt を押したまま変換が終わっても、keyup の判定は altDownWhileComposing で続ける
    },
    /** keydown: preventDefault すべきなら true */
    keyDown(e: AltKey): boolean {
      if (isAlt(e)) {
        if (!altHeld) combo = false; // キーリピートでは初期化しない
        altHeld = true;
        if (composing || e.isComposing) {
          altDownWhileComposing = true;
          return mode === 'keydown' || mode === 'both';
        }
        altDownWhileComposing = false;
        return false;
      }
      if (altHeld) combo = true; // Alt+他のキー
      altDownWhileComposing = false;
      return false;
    },
    /** keyup: preventDefault すべきなら true */
    keyUp(e: AltKey): boolean {
      if (!isAlt(e)) return false;
      const go = !combo && (altDownWhileComposing || composing || e.isComposing === true);
      altDownWhileComposing = false;
      altHeld = false;
      combo = false;
      return go && (mode === 'keyup' || mode === 'both');
    },
  };
}

/** アプリ全体(document)に1か所で適用する。解除関数を返す。 */
export function installImeAltGuard(target: Document = document, mode: AltGuardMode = 'both'): () => void {
  const g = createAltImeGuard(mode);
  const kd = (e: KeyboardEvent) => g.keyDown(e) && e.preventDefault();
  const ku = (e: KeyboardEvent) => g.keyUp(e) && e.preventDefault();
  const cs = () => g.compositionStart();
  const ce = () => g.compositionEnd();
  target.addEventListener('keydown', kd, true);
  target.addEventListener('keyup', ku, true);
  target.addEventListener('compositionstart', cs, true);
  target.addEventListener('compositionend', ce, true);
  return () => {
    target.removeEventListener('keydown', kd, true);
    target.removeEventListener('keyup', ku, true);
    target.removeEventListener('compositionstart', cs, true);
    target.removeEventListener('compositionend', ce, true);
  };
}
