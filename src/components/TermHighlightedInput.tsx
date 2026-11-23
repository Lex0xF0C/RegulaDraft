import { BookOpen, Pencil } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ResolvedTermDefinition } from '../utils/termDefinitions';
import { segmentTextByTerms } from '../utils/termDefinitions';
import { inputClassName } from './ui';

interface TermHighlightedInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  rows?: number;
  articleId: string;
  paragraphId: string;
  itemId?: string;
  definitions: ResolvedTermDefinition[];
  onSelectTerm: (def: ResolvedTermDefinition) => void;
}

export function TermHighlightedInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  rows = 3,
  articleId,
  paragraphId,
  itemId,
  definitions,
  onSelectTerm,
}: TermHighlightedInputProps) {
  const [isEditing, setIsEditing] = useState(false);

  const segments = useMemo(
    () =>
      segmentTextByTerms(value, definitions, {
        articleId,
        paragraphId,
        itemId,
      }),
    [value, definitions, articleId, paragraphId, itemId]
  );

  const matchedDefs = useMemo(() => {
    const seen = new Set<string>();
    const list: { def: ResolvedTermDefinition; isDefSite: boolean }[] = [];
    for (const seg of segments) {
      if (seg.def && !seen.has(seg.def.id)) {
        seen.add(seg.def.id);
        list.push({ def: seg.def, isDefSite: Boolean(seg.isDefinitionSite) });
      }
    }
    return list;
  }, [segments]);

  const showEditor = isEditing || value.trim().length === 0;
  const minHeightClass = rows <= 2 ? 'min-h-[3.25rem]' : 'min-h-[4.75rem]';

  if (showEditor) {
    return (
      <div className="space-y-1">
        <textarea
          rows={rows}
          aria-label={ariaLabel}
          autoFocus={isEditing}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setIsEditing(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && value.trim().length > 0) {
              e.currentTarget.blur();
              setIsEditing(false);
            }
          }}
          placeholder={placeholder}
          className={`${inputClassName} resize-y leading-relaxed`}
        />
        {matchedDefs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1">
              <BookOpen className="w-3 h-3 text-primary" />
              検出用語:
            </span>
            {matchedDefs.map(({ def, isDefSite }) => (
              <button
                key={def.id}
                type="button"
                onMouseDown={(e) => {
                  // Prevent textarea blur before click executes
                  e.preventDefault();
                }}
                onClick={() => onSelectTerm(def)}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-control border text-[11px] cursor-pointer transition-colors ${
                  isDefSite
                    ? 'bg-valid/10 border-valid/40 text-valid font-semibold hover:bg-valid/20'
                    : 'bg-primary/10 border-primary/30 text-primary font-medium hover:bg-primary/20'
                }`}
              >
                <span>{def.name}</span>
                {isDefSite && <span className="text-[10px]">[定義]</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={`${ariaLabel}（用語ハイライト表示・クリックで本文編集）`}
      onClick={() => setIsEditing(true)}
      className={`group relative w-full rounded-control border border-border bg-surface px-2.5 py-1.5 pr-14 text-sm text-foreground leading-relaxed whitespace-pre-wrap break-words cursor-text transition-colors hover:border-primary/50 ${minHeightClass}`}
    >
      {segments.map((seg, idx) => {
        if (!seg.def) {
          return <span key={idx}>{seg.text}</span>;
        }
        const def = seg.def;
        const isDefSite = Boolean(seg.isDefinitionSite);
        return (
          <button
            key={`${def.id}_${idx}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectTerm(def);
            }}
            title={
              isDefSite
                ? `【定義箇所】${def.name} — クリックで定義詳細・全出現箇所を表示`
                : `【定義参照】${def.name}（定義元: ${def.definedArticleLabel || '本文定義'}）— クリックで定義を確認`
            }
            className={`inline align-baseline rounded-[2px] px-0.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary ${
              isDefSite
                ? 'bg-valid/12 text-foreground border-b-2 border-valid font-semibold hover:bg-valid/22'
                : 'bg-primary/10 text-primary border-b border-dashed border-primary font-medium hover:bg-primary/20'
            }`}
          >
            {seg.text}
            {isDefSite && (
              <span className="ml-0.5 text-[10px] font-medium text-valid select-none">
                [定義]
              </span>
            )}
          </button>
        );
      })}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsEditing(true);
        }}
        aria-label={`${ariaLabel}を編集`}
        className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-control border border-border bg-background/90 text-[11px] text-muted hover:text-foreground hover:border-primary/50 cursor-pointer opacity-75 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
      >
        <Pencil className="w-2.5 h-2.5" />
        <span>編集</span>
      </button>
    </div>
  );
}
