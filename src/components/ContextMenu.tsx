import { useEffect, useRef } from 'react';
import type { MenuEntry } from './MenuBar';

/** 右クリックメニュー(位置固定の role=menu)。↑↓/Enter/Esc で操作できる。 */
export function ContextMenu({ x, y, items, label, onClose }: { x: number; y: number; items: MenuEntry[]; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const idx = useRef(-1);
  const buttons = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not([aria-disabled=true])') ?? []);
  useEffect(() => {
    buttons()[0]?.focus();
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [onClose]);
  const onKey = (e: React.KeyboardEvent) => {
    const bs = buttons();
    const cur = bs.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); bs[(cur + 1) % bs.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); bs[(cur - 1 + bs.length) % bs.length]?.focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); }
    idx.current = cur;
  };
  const left = Math.min(x, window.innerWidth - 260);
  const top = Math.min(y, window.innerHeight - 20 - items.length * 26);
  return (
    <div ref={ref} role="menu" aria-label={label} onKeyDown={onKey} style={{ left, top }} className="fixed z-50 min-w-56 bg-surface border border-border shadow-md py-1 text-sm">
      {items.map((e, i) =>
        e.type === 'separator' ? (
          <div key={i} role="separator" className="my-1 border-t border-border" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            aria-disabled={e.disabled || undefined}
            onClick={() => {
              if (e.disabled) return;
              onClose();
              e.onSelect();
            }}
            className={`w-full flex items-center gap-3 px-3 py-1 text-left whitespace-nowrap ${e.disabled ? 'text-muted cursor-default' : 'cursor-pointer hover:bg-selected focus:bg-selected focus:outline-none'}`}
          >
            <span className="flex-1">{e.label}</span>
            {e.shortcut && <span className="text-xs text-muted">{e.shortcut}</span>}
          </button>
        )
      )}
    </div>
  );
}
