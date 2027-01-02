import { Menu as MenuIcon } from 'lucide-react';
import { createMenuKeyGuard } from '../utils/menuKeyGuard';
import { useCallback, useEffect, useRef, useState } from 'react';

export type MenuEntry =
  | { type?: 'item'; label: string; shortcut?: string; disabled?: boolean; checked?: boolean; onSelect: () => void }
  | { type: 'separator' };

export interface MenuDef {
  id: string;
  label: string;
  items: MenuEntry[];
}

/** 幅1024px未満かどうか(メニューバーを「≡」にたたむ判定) */
function useCompact(): boolean {
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 1023px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const on = () => setCompact(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return compact;
}

const actionable = (items: MenuEntry[]) =>
  items.map((e, i) => (e.type === 'separator' || e.disabled ? -1 : i)).filter((i) => i >= 0);

/**
 * WAI-ARIA の menubar パターンで作ったメニューバー。
 * 操作: Alt または F10 でメニューバーへ、←→で隣のメニュー、↓/Enter で開く、↑↓で項目、Enter で実行、Esc で閉じる。
 */
export function MenuBar({ menus }: { menus: MenuDef[] }) {
  const compact = useCompact();
  const [openId, setOpenId] = useState<string | null>(null);
  const [activeItem, setActiveItem] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);
  const topRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // compact 時は全メニューを1つの「≡」メニューにまとめる
  const tops: MenuDef[] = compact
    ? [
        {
          id: '__all',
          label: 'メニュー',
          items: menus.flatMap((m, i) => [
            ...(i > 0 ? [{ type: 'separator' } as MenuEntry] : []),
            { label: `── ${m.label} ──`, disabled: true, onSelect: () => {} } as MenuEntry,
            ...m.items,
          ]),
        },
      ]
    : menus;

  const openMenu = useCallback(
    (id: string, focusFirst = true) => {
      const def = tops.find((m) => m.id === id);
      if (!def) return;
      const first = actionable(def.items)[0] ?? 0;
      setOpenId(id);
      setActiveItem(focusFirst ? first : -1);
    },
    [tops]
  );
  const close = useCallback((returnFocus = true) => {
    setOpenId((cur) => {
      if (cur && returnFocus) topRefs.current[cur]?.focus();
      return null;
    });
  }, []);

  useEffect(() => {
    if (openId && activeItem >= 0) itemRefs.current[`${openId}:${activeItem}`]?.focus();
  }, [openId, activeItem]);

  // メニュー外クリックで閉じる
  useEffect(() => {
    if (!openId) return;
    const onDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpenId(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [openId]);

  // Alt / F10 でメニューバーへ(入力中の Alt+↑↓ などの既存ショートカットとは衝突しない: Alt単独のみ)
  useEffect(() => {
    const guard = createMenuKeyGuard();
    const onKeyDown = (e: KeyboardEvent) => {
      if (guard.keyDown(e)) {
        e.preventDefault();
        topRefs.current[tops[0].id]?.focus();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (guard.keyUp(e)) topRefs.current[tops[0].id]?.focus();
    };
    // 日本語入力の変換中・直後は、メニューへ移らない(未確定の文字が捨てられるため)
    const onCompStart = () => guard.compositionStart();
    const onCompEnd = () => guard.compositionEnd();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('compositionstart', onCompStart, true);
    document.addEventListener('compositionend', onCompEnd, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('compositionstart', onCompStart, true);
      document.removeEventListener('compositionend', onCompEnd, true);
    };
  }, [tops]);

  const moveTop = (from: string, dir: 1 | -1, keepOpen: boolean) => {
    const idx = tops.findIndex((m) => m.id === from);
    const next = tops[(idx + dir + tops.length) % tops.length];
    if (keepOpen) openMenu(next.id);
    else topRefs.current[next.id]?.focus();
  };

  const onTopKey = (e: React.KeyboardEvent, m: MenuDef) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); moveTop(m.id, 1, openId !== null); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); moveTop(m.id, -1, openId !== null); }
    else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMenu(m.id); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); const a = actionable(m.items); setOpenId(m.id); setActiveItem(a[a.length - 1] ?? 0); }
    else if (e.key === 'Escape') setOpenId(null);
  };

  const onItemKey = (e: React.KeyboardEvent, m: MenuDef) => {
    const acts = actionable(m.items);
    const pos = acts.indexOf(activeItem);
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveItem(acts[(pos + 1) % acts.length]); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveItem(acts[(pos - 1 + acts.length) % acts.length]); }
    else if (e.key === 'Home') { e.preventDefault(); setActiveItem(acts[0]); }
    else if (e.key === 'End') { e.preventDefault(); setActiveItem(acts[acts.length - 1]); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); moveTop(m.id, 1, true); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); moveTop(m.id, -1, true); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') setOpenId(null);
  };

  const choose = (entry: MenuEntry) => {
    if (entry.type === 'separator' || entry.disabled) return;
    setOpenId(null);
    entry.onSelect();
  };

  return (
    <div ref={barRef} role="menubar" aria-label="メインメニュー" className="relative flex items-stretch h-6 bg-background border-b border-border text-sm select-none">
      {tops.map((m, ti) => (
        <div key={m.id} className="relative">
          <button
            ref={(el) => { topRefs.current[m.id] = el; }}
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openId === m.id}
            tabIndex={ti === 0 ? 0 : -1}
            onClick={() => (openId === m.id ? setOpenId(null) : openMenu(m.id, false))}
            onMouseEnter={() => openId && openId !== m.id && openMenu(m.id, false)}
            onKeyDown={(e) => onTopKey(e, m)}
            className={`h-full px-3 cursor-pointer flex items-center gap-1 ${openId === m.id ? 'bg-selected' : 'hover:bg-selected/60'}`}
            aria-label={compact ? 'メニュー' : undefined}
          >
            {compact ? <MenuIcon className="w-4 h-4" aria-hidden="true" /> : m.label}
          </button>
          {openId === m.id && (
            <div role="menu" aria-label={m.label} className="absolute left-0 top-full z-50 min-w-56 max-h-[80vh] overflow-auto bg-surface border border-border shadow-md py-1">
              {m.items.map((e, i) =>
                e.type === 'separator' ? (
                  <div key={i} role="separator" className="my-1 border-t border-border" />
                ) : (
                  <button
                    key={i}
                    ref={(el) => { itemRefs.current[`${m.id}:${i}`] = el; }}
                    type="button"
                    role={e.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
                    aria-checked={e.checked}
                    aria-disabled={e.disabled || undefined}
                    tabIndex={-1}
                    onClick={() => choose(e)}
                    onMouseEnter={() => !e.disabled && setActiveItem(i)}
                    onKeyDown={(ev) => onItemKey(ev, m)}
                    className={`w-full flex items-center gap-3 px-3 py-1 text-left whitespace-nowrap ${
                      e.disabled ? 'text-muted cursor-default' : 'cursor-pointer hover:bg-selected focus:bg-selected focus:outline-none'
                    }`}
                  >
                    <span className="w-4 shrink-0 text-xs">{e.checked ? '✓' : ''}</span>
                    <span className="flex-1">{e.label}</span>
                    {e.shortcut && <span className="text-xs text-muted">{e.shortcut}</span>}
                  </button>
                )
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
