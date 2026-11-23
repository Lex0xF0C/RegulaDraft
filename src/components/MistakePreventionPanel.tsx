import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  ListChecks,
  ShieldCheck,
  Wand2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { LegalDocument } from '../types/legal';
import {
  RELEASE_CHECKLIST_ITEMS,
  type PreventionIssue,
  type RelativeRefResolution,
  type XmlBuiltInProtection,
} from '../utils/mistakePrevention';
import { Button, Surface } from './ui';

interface MistakePreventionPanelProps {
  doc: LegalDocument;
  issues: PreventionIssue[];
  relativeRefs: RelativeRefResolution[];
  xmlProtections: XmlBuiltInProtection[];
  onSelectNode: (nodeId: string) => void;
  onApplyFix: (issue: PreventionIssue) => void;
  onBatchApply: (issues: PreventionIssue[]) => void;
  hideChecklist?: boolean;
  defaultExpandProtections?: boolean;
  defaultExpandRelativeMap?: boolean;
}

type PreventionFilter = 'all' | 'errors_warnings' | 'refs_mutatis' | 'typo_brackets' | 'structure_rev';

export function loadChecklistState(docId: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(`lexstudio_release_checklist_v1_${docId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function HumanReleaseChecklist({
  docId,
  onChangeCount,
}: {
  docId: string;
  onChangeCount?: (checkedCount: number) => void;
}) {
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() =>
    loadChecklistState(docId)
  );

  useEffect(() => {
    const loaded = loadChecklistState(docId);
    setCheckedMap(loaded);
    onChangeCount?.(RELEASE_CHECKLIST_ITEMS.filter((i) => Boolean(loaded[i.id])).length);
  }, [docId, onChangeCount]);

  const toggleChecklist = (itemId: string) => {
    setCheckedMap((prev) => {
      const next = { ...prev, [itemId]: !prev[itemId] };
      try {
        localStorage.setItem(`lexstudio_release_checklist_v1_${docId}`, JSON.stringify(next));
      } catch {
        // ignore storage error
      }
      onChangeCount?.(RELEASE_CHECKLIST_ITEMS.filter((i) => Boolean(next[i.id])).length);
      return next;
    });
  };

  const resetChecklist = () => {
    setCheckedMap({});
    try {
      localStorage.removeItem(`lexstudio_release_checklist_v1_${docId}`);
    } catch {
      // ignore
    }
    onChangeCount?.(0);
  };

  const checkedCount = useMemo(
    () => RELEASE_CHECKLIST_ITEMS.filter((item) => Boolean(checkedMap[item.id])).length,
    [checkedMap]
  );

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ListChecks className="w-4 h-4 text-primary shrink-0" />
          <span className="text-xs font-semibold text-foreground">
            公開・承認前 人手精査チェックリスト
          </span>
        </div>
        <div className="flex items-center gap-2 text-[11px] tabular-nums">
          <span
            className={
              checkedCount === RELEASE_CHECKLIST_ITEMS.length
                ? 'text-valid font-semibold'
                : 'text-muted'
            }
          >
            {checkedCount} / {RELEASE_CHECKLIST_ITEMS.length} 確認済み
          </span>
          {checkedCount > 0 && (
            <button
              type="button"
              onClick={resetChecklist}
              className="text-muted hover:text-accent underline cursor-pointer"
            >
              リセット
            </button>
          )}
        </div>
      </div>

      <p className="text-[11px] text-muted leading-relaxed">
        機械的な構文・参照整合チェックの限界を超える領域（実務要件・数値境界・外部法解釈・通読）を人の目で最終確認します。
      </p>

      <div className="space-y-1.5">
        {RELEASE_CHECKLIST_ITEMS.map((item) => {
          const isChecked = Boolean(checkedMap[item.id]);
          return (
            <label
              key={item.id}
              className={`flex items-start gap-2.5 p-2.5 rounded-control border cursor-pointer transition-colors ${
                isChecked
                  ? 'border-valid/40 bg-valid/5'
                  : 'border-border bg-background hover:bg-surface'
              }`}
            >
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => toggleChecklist(item.id)}
                className="mt-0.5 shrink-0"
              />
              <div className="space-y-0.5 text-xs">
                <div
                  className={`font-medium leading-snug ${
                    isChecked ? 'text-muted line-through' : 'text-foreground'
                  }`}
                >
                  {item.label}
                </div>
                <div className="text-[11px] text-muted leading-snug">{item.reason}</div>
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function MistakePreventionPanel({
  doc,
  issues,
  relativeRefs,
  xmlProtections,
  onSelectNode,
  onApplyFix,
  onBatchApply,
  hideChecklist = false,
  defaultExpandProtections = false,
  defaultExpandRelativeMap = false,
}: MistakePreventionPanelProps) {
  const [filter, setFilter] = useState<PreventionFilter>('all');
  const [showXmlProtections, setShowXmlProtections] = useState(defaultExpandProtections);
  const [showRelativeMap, setShowRelativeMap] = useState(defaultExpandRelativeMap);
  const [showChecklist, setShowChecklist] = useState(false);
  const [checkedCount, setCheckedCount] = useState<number>(() => {
    const loaded = loadChecklistState(doc.id);
    return RELEASE_CHECKLIST_ITEMS.filter((item) => Boolean(loaded[item.id])).length;
  });

  useEffect(() => {
    const loaded = loadChecklistState(doc.id);
    setCheckedCount(RELEASE_CHECKLIST_ITEMS.filter((item) => Boolean(loaded[item.id])).length);
  }, [doc.id]);

  const errorCount = useMemo(() => issues.filter((i) => i.severity === 'error').length, [issues]);
  const warningCount = useMemo(() => issues.filter((i) => i.severity === 'warning').length, [issues]);
  const fixableIssues = useMemo(() => issues.filter((i) => i.canQuickFix), [issues]);
  const brokenRelCount = useMemo(
    () => relativeRefs.filter((r) => r.isBroken || Boolean(r.shiftedFromBaseline)).length,
    [relativeRefs]
  );

  const filteredIssues = useMemo(() => {
    switch (filter) {
      case 'errors_warnings':
        return issues.filter((i) => i.severity === 'error' || i.severity === 'warning');
      case 'refs_mutatis':
        return issues.filter(
          (i) =>
            i.category === 'relative_ref' ||
            i.category === 'ref_granularity' ||
            i.category === 'mutatis_mutandis'
        );
      case 'typo_brackets':
        return issues.filter((i) => i.category === 'typo_guard' || i.category === 'bracket_balance');
      case 'structure_rev':
        return issues.filter(
          (i) => i.category === 'structure_integrity' || i.category === 'revision_impact'
        );
      default:
        return issues;
    }
  }, [issues, filter]);

  const filterOptions: { id: PreventionFilter; label: string; count: number }[] = [
    { id: 'all', label: 'すべて', count: issues.length },
    { id: 'errors_warnings', label: 'エラー・警告', count: errorCount + warningCount },
    {
      id: 'refs_mutatis',
      label: '参照・準用',
      count: issues.filter(
        (i) =>
          i.category === 'relative_ref' ||
          i.category === 'ref_granularity' ||
          i.category === 'mutatis_mutandis'
      ).length,
    },
    {
      id: 'typo_brackets',
      label: '誤字・括弧',
      count: issues.filter((i) => i.category === 'typo_guard' || i.category === 'bracket_balance')
        .length,
    },
    {
      id: 'structure_rev',
      label: '構造・改版',
      count: issues.filter(
        (i) => i.category === 'structure_integrity' || i.category === 'revision_impact'
      ).length,
    },
  ];

  return (
    <Surface className="p-3.5 space-y-3.5">
      {/* Header & Summary Metrics */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
            <h4 className="text-xs font-semibold text-foreground">
              条文ミス防止支援（静的解析・改版ガード）
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted tabular-nums">
            <span className={errorCount > 0 ? 'text-accent font-semibold' : ''}>
              重大エラー {errorCount}件
            </span>
            <span aria-hidden="true">·</span>
            <span>要注意 {warningCount}件</span>
            <span aria-hidden="true">·</span>
            <span>相対参照追跡 {relativeRefs.length}件</span>
          </div>
        </div>

        {fixableIssues.length > 0 && (
          <Button size="sm" tone="primary" onClick={() => onBatchApply(fixableIssues)}>
            <Wand2 className="w-3 h-3" />
            誤字・脱字を一括修正 ({fixableIssues.length}件)
          </Button>
        )}
      </div>

      {/* Filter Segmented Tabs */}
      {issues.length > 0 && (
        <div className="flex flex-wrap gap-1 p-1 rounded-control bg-background border border-border text-[11px]">
          {filterOptions
            .filter((opt) => opt.id === 'all' || opt.count > 0)
            .map((opt) => {
              const isActive = filter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`px-2 py-1 rounded-control cursor-pointer transition-colors whitespace-nowrap tabular-nums ${
                    isActive
                      ? 'bg-primary text-primary-foreground font-medium'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {opt.label} ({opt.count})
                </button>
              );
            })}
        </div>
      )}

      {/* Issues List */}
      {filteredIssues.length === 0 ? (
        <div className="p-3 rounded-control border border-border bg-background text-xs text-valid flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            相対参照のズレ、項・号の存在不整合、準用・読替元の文言不一致、括弧閉じ忘れ、重複文字・脱字などのミスは検出されませんでした。
          </span>
        </div>
      ) : (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {filteredIssues.map((issue) => {
            const isErr = issue.severity === 'error';
            const isWarn = issue.severity === 'warning';
            return (
              <div
                key={issue.id}
                className={`p-2.5 rounded-control border text-xs space-y-1.5 bg-background ${
                  isErr ? 'border-accent/50' : 'border-border'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5 min-w-0">
                    {isErr ? (
                      <AlertCircle className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                    ) : isWarn ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-3.5 h-3.5 text-muted shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`font-semibold ${isErr ? 'text-accent' : 'text-foreground'}`}>
                          {issue.title}
                        </span>
                      </div>
                      <div className="text-[10px] text-muted flex flex-wrap items-center gap-1.5 mt-0.5 tabular-nums">
                        <span>{issue.articleLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{issue.categoryLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{issue.ruleCode}</span>
                      </div>
                    </div>
                  </div>

                  {issue.articleId && (
                    <button
                      type="button"
                      onClick={() => onSelectNode(issue.articleId!)}
                      className="text-[11px] text-primary hover:underline cursor-pointer flex items-center gap-0.5 shrink-0 whitespace-nowrap"
                    >
                      <span>該当箇所へ</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-muted leading-relaxed">{issue.description}</p>

                {issue.canQuickFix && issue.originalText && issue.suggestedText && (
                  <div className="p-2 rounded-control bg-surface border border-border font-mono text-[11px] space-y-1">
                    <div className="text-muted line-through truncate">原文: {issue.originalText}</div>
                    <div className="text-foreground font-medium truncate">
                      <span className="text-valid font-semibold mr-1">修正案:</span>
                      {issue.suggestedText}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] text-muted leading-snug flex-1 min-w-[180px]">
                    {issue.engineerTip}
                  </span>
                  {issue.canQuickFix && (
                    <Button size="sm" tone="quiet" onClick={() => onApplyFix(issue)}>
                      <Wand2 className="w-3 h-3" />
                      修正を適用
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Collapsible 1: XML構造化によって既に防止されているミス */}
      <div className="pt-2 border-t border-border/60">
        <button
          type="button"
          onClick={() => setShowXmlProtections((prev) => !prev)}
          className="w-full flex items-center justify-between text-xs font-medium text-foreground hover:text-primary cursor-pointer py-1"
        >
          <span className="flex items-center gap-1.5">
            {showXmlProtections ? (
              <ChevronDown className="w-3.5 h-3.5 text-muted" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-muted" />
            )}
            <span>XML構造編集により構造上すでに防げているミス ({xmlProtections.length}領域)</span>
          </span>
          <span className="text-[11px] text-valid font-medium">自動保証済み</span>
        </button>

        {showXmlProtections && (
          <div className="mt-2 space-y-1.5">
            {xmlProtections.map((prot) => (
              <div
                key={prot.id}
                className="p-2.5 rounded-control border border-border bg-background text-xs space-y-0.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-foreground flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-valid shrink-0" />
                    {prot.title}
                  </span>
                  <span className="text-[10px] text-muted font-mono tabular-nums">
                    {prot.liveMetric}
                  </span>
                </div>
                <p className="text-[11px] text-muted leading-relaxed pl-5">{prot.description}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Collapsible 2: 相対参照（前条・次条・前項・次項・同条）の解決マップ */}
      <div className="pt-2 border-t border-border/60">
        <button
          type="button"
          onClick={() => setShowRelativeMap((prev) => !prev)}
          className="w-full flex items-center justify-between text-xs font-medium text-foreground hover:text-primary cursor-pointer py-1"
        >
          <span className="flex items-center gap-1.5">
            {showRelativeMap ? (
              <ChevronDown className="w-3.5 h-3.5 text-muted" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-muted" />
            )}
            <span className="tabular-nums">
              相対参照ポインタ解決一覧（前条・次条・同条など {relativeRefs.length}件）
            </span>
          </span>
          <span
            className={`text-[11px] tabular-nums ${
              brokenRelCount > 0 ? 'text-accent font-semibold' : 'text-muted'
            }`}
          >
            {brokenRelCount > 0 ? `要注意 ${brokenRelCount}件` : 'すべて解決済み'}
          </span>
        </button>

        {showRelativeMap && (
          <div className="mt-2">
            {relativeRefs.length === 0 ? (
              <p className="text-[11px] text-muted py-1.5">
                この規程内では「前条」「次条」「前項」「次項」「同条」などの相対参照は使用されていません。
              </p>
            ) : (
              <div className="rounded-control border border-border overflow-x-auto bg-background">
                <table className="w-full border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-border bg-surface text-left text-muted">
                      <th className="px-2.5 py-1.5 font-medium">記述箇所</th>
                      <th className="px-2.5 py-1.5 font-medium">相対語</th>
                      <th className="px-2.5 py-1.5 font-medium">現在の解決先</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {relativeRefs.map((r) => (
                      <tr key={r.id} className="hover:bg-surface/60">
                        <td className="px-2.5 py-1.5 tabular-nums whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSelectNode(r.sourceArticleId)}
                            className="text-primary hover:underline cursor-pointer font-medium"
                          >
                            {r.sourceLabel}
                          </button>
                        </td>
                        <td className="px-2.5 py-1.5 font-mono font-semibold text-foreground whitespace-nowrap">
                          {r.token}
                        </td>
                        <td className="px-2.5 py-1.5">
                          <span
                            className={
                              r.isBroken
                                ? 'text-accent font-semibold'
                                : r.shiftedFromBaseline
                                ? 'text-primary font-medium'
                                : 'text-foreground'
                            }
                          >
                            {r.resolvedLabel}
                          </span>
                          {r.shiftedFromBaseline && (
                            <span className="block text-[10px] text-accent">
                              改版前と相違: {r.shiftedFromBaseline}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible 3: リリース前・改定確定チェックリスト（目視確認用） */}
      {!hideChecklist && (
        <div className="pt-2 border-t border-border/60">
          <button
            type="button"
            onClick={() => setShowChecklist((prev) => !prev)}
            className="w-full flex items-center justify-between text-xs font-medium text-foreground hover:text-primary cursor-pointer py-1"
          >
            <span className="flex items-center gap-1.5">
              {showChecklist ? (
                <ChevronDown className="w-3.5 h-3.5 text-muted" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-muted" />
              )}
              <ListChecks className="w-3.5 h-3.5 text-primary" />
              <span>リリース前・改定確定チェックリスト（目視確認項目）</span>
            </span>
            <span
              className={`text-[11px] tabular-nums ${
                checkedCount === RELEASE_CHECKLIST_ITEMS.length
                  ? 'text-valid font-semibold'
                  : 'text-muted'
              }`}
            >
              {checkedCount} / {RELEASE_CHECKLIST_ITEMS.length} 確認済み
            </span>
          </button>

          {showChecklist && (
            <div className="mt-2">
              <HumanReleaseChecklist docId={doc.id} onChangeCount={setCheckedCount} />
            </div>
          )}
        </div>
      )}
    </Surface>
  );
}
