/**
 * Alt 単独 / F10 でメニューバーへ移る操作が、日本語入力の変換を壊さないようにするための判定(純関数+小さな状態)。
 * 変換中や、変換が終わった直後(確定キーの Alt/F10 が続くことがある)にフォーカスを動かすと、未確定の文字が捨てられる。
 */
export interface KeyLike {
  key: string;
  isComposing?: boolean;
  keyCode?: number;
  shiftKey?: boolean;
}

export const RECENT_COMPOSITION_MS = 400;

export function createMenuKeyGuard(now: () => number = () => Date.now()) {
  let composing = false;
  let endedAt = -Infinity;
  let altAlone = false;
  const busy = () => composing || now() - endedAt < RECENT_COMPOSITION_MS;
  const imeKey = (e: KeyLike) => e.isComposing === true || e.keyCode === 229 || e.key === 'Process' || e.key === 'Unidentified';
  return {
    compositionStart() {
      composing = true;
      altAlone = false; // Alt を押している間に変換が始まったら、離してもメニューへ移らない
    },
    compositionEnd() {
      composing = false;
      endedAt = now();
      altAlone = false;
    },
    /** keydown。F10 でメニューへ移ってよいとき true を返す */
    keyDown(e: KeyLike): boolean {
      if (imeKey(e) || busy()) {
        altAlone = false;
        return false;
      }
      if (e.key === 'Alt') {
        altAlone = true;
        return false;
      }
      altAlone = false;
      return e.key === 'F10' && !e.shiftKey;
    },
    /** keyup。Alt 単独でメニューへ移ってよいとき true を返す */
    keyUp(e: KeyLike): boolean {
      const go = e.key === 'Alt' && altAlone && !imeKey(e) && !busy();
      if (e.key === 'Alt') altAlone = false;
      return go;
    },
    isBusy: busy,
  };
}
