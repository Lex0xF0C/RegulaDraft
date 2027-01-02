import { useRef } from 'react';

/** ペインの境。ドラッグまたは←→キーで幅を変える(role=separator)。 */
export function PaneSplitter({ label, width, min, max, side, onChange }: { label: string; width: number; min: number; max: number; /** 幅を変えるペインが境の左('left')か右('right')か */ side: 'left' | 'right'; onChange: (w: number) => void }) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const clamp = (w: number) => Math.max(min, Math.min(max, Math.round(w)));
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, w: width };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const dx = e.clientX - start.current.x;
        onChange(clamp(start.current.w + (side === 'left' ? dx : -dx)));
      }}
      onPointerUp={() => (start.current = null)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 10;
        if (e.key === 'ArrowLeft') { e.preventDefault(); onChange(clamp(width + (side === 'left' ? -step : step))); }
        if (e.key === 'ArrowRight') { e.preventDefault(); onChange(clamp(width + (side === 'left' ? step : -step))); }
      }}
      className="hidden lg:block w-1 shrink-0 cursor-col-resize bg-border hover:bg-primary focus-visible:bg-primary focus-visible:outline-none"
    />
  );
}
