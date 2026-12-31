import { CheckCircle2, FileEdit, GitCompare, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { DocumentLifecycleStatus, DocumentMeta, LegalDocument } from '../types/legal';
import {
  DOCUMENT_CATEGORY_PRESETS,
  REGULATION_SYSTEM_PRESETS,
  analyzeRegulationSuite,
  inferDocumentCategory,
  inferRegulationSystem,
} from '../utils/suiteGraph';
import { DEFAULT_STRUCTURE_PROFILE_ID, STRUCTURE_PROFILE_LIST } from '../data/structureProfiles';
import { getStructureProfile } from '../utils/structureProfile';
import { Button, Field, Surface, inputClassName, selectClassName } from './ui';

interface DocumentMetaPanelProps {
  doc: LegalDocument;
  allDocs: LegalDocument[];
  onChangeDoc: (updater: (prev: LegalDocument) => LegalDocument) => void;
  onStartRevision?: () => void;
  onFinalizeRevision?: () => void;
  onOpenRevisionDiff?: () => void;
  /** 親が条文ジャンプ用に DOM 参照を保持するためのコールバック */
  registerRef?: (el: HTMLElement | null) => void;
}

/** 規程のヘッダ(題名・状態)・改正バナー・基本情報フォーム。StructuredEditor から切り出し(挙動不変)。 */
export function DocumentMetaPanel({
  doc,
  allDocs,
  onChangeDoc,
  onStartRevision,
  onFinalizeRevision,
  onOpenRevisionDiff,
  registerRef = () => {},
}: DocumentMetaPanelProps) {
  const [metaOpen, setMetaOpen] = useState(false);
  const [customSysOpen, setCustomSysOpen] = useState(false);
  const [customSysDraft, setCustomSysDraft] = useState('');
  const [customCatOpen, setCustomCatOpen] = useState(false);
  const [customCatDraft, setCustomCatDraft] = useState('');

  const suiteNodeInfo = useMemo(() => {
    const suiteList = allDocs.some((d) => d.id === doc.id) ? allDocs : [doc, ...allDocs];
    return analyzeRegulationSuite(suiteList).nodeMap.get(doc.id);
  }, [allDocs, doc]);
  const currentSystem = suiteNodeInfo?.systemName || inferRegulationSystem(doc);
  const currentCategory = suiteNodeInfo?.documentCategory || inferDocumentCategory(doc);
  const systemSelectOptions = useMemo(() => {
    const set = new Set<string>(REGULATION_SYSTEM_PRESETS);
    for (const d of allDocs) {
      set.add(inferRegulationSystem(d));
    }
    set.add(currentSystem);
    return Array.from(set);
  }, [allDocs, currentSystem]);
  const categorySelectOptions = useMemo(() => {
    const set = new Set<string>(DOCUMENT_CATEGORY_PRESETS);
    set.add(currentCategory);
    return Array.from(set);
  }, [currentCategory]);

  const updateMeta = <K extends keyof DocumentMeta>(key: K, value: DocumentMeta[K]) => {
    onChangeDoc((prev) => ({
      ...prev,
      meta: { ...prev.meta, [key]: value },
      updatedAt: new Date().toISOString(),
    }));
  };

  return (
    <Surface
      ref={(el) => {
        registerRef(el);
      }}
      className="p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold text-foreground truncate">
              {doc.meta.title || '無題の法令・規程'}
            </h1>
            <span
              className={`text-xs font-medium ${
                doc.status === 'under_revision'
                  ? 'text-accent'
                  : doc.status === 'repealed'
                  ? 'text-muted line-through'
                  : 'text-valid'
              }`}
            >
              {doc.status === 'under_revision'
                ? '一部改正案 審議中'
                : doc.status === 'repealed'
                ? '廃止（旧規程）'
                : '現行規程'}
            </span>
          </div>
          <p className="text-xs text-muted flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
            <span className="font-medium text-primary">{currentSystem}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-foreground">{currentCategory}</span>
            <span aria-hidden="true">·</span>
            <span>{suiteNodeInfo?.hierarchyDepthLabel || '単体'}</span>
            <span aria-hidden="true">·</span>
            <span>{doc.meta.lawNum || '番号未設定'}</span>
            <span aria-hidden="true">·</span>
            <span>{doc.meta.department || '所管未設定'}</span>
            <span aria-hidden="true">·</span>
            <span>施行日 {doc.meta.effectiveDate}</span>
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {(doc.status || 'active') === 'active' && onStartRevision && (
            <Button
              size="sm"
              tone="quiet"
              onClick={onStartRevision}
              title="現在の現行版を履歴スナップショットとして自動保存し、「一部改正案」の編集に入ります"
            >
              <FileEdit className="w-3.5 h-3.5 text-primary" />
              <span>改正を開始</span>
            </Button>
          )}
          <Button
            size="sm"
            tone="quiet"
            onClick={() => setMetaOpen((v) => !v)}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            規程情報
          </Button>
        </div>
      </div>

      {doc.status === 'under_revision' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-control border border-accent/30 bg-accent/5 text-xs">
          <div className="text-foreground">
            <span className="font-semibold text-accent">改正作業中</span>
            <span className="text-muted ml-2">
              改正前の現行版はスナップショットに保持されています。条文編集後、新旧対照表で差分を確認できます。
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenRevisionDiff && (
              <Button size="sm" tone="quiet" onClick={onOpenRevisionDiff}>
                <GitCompare className="w-3.5 h-3.5" />
                新旧対照表を確認
              </Button>
            )}
            {onFinalizeRevision && (
              <Button size="sm" tone="primary" onClick={onFinalizeRevision}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                改正を確定（現行化）
              </Button>
            )}
          </div>
        </div>
      )}

      {metaOpen && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-foreground/20"
          onClick={() => setMetaOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="規程情報"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setMetaOpen(false);
            }}
            className="h-full w-full max-w-2xl overflow-y-auto bg-surface border-l border-border shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">規程情報 — {doc.meta.title || '無題'}</h2>
              <Button size="sm" tone="quiet" autoFocus onClick={() => setMetaOpen(false)}>
                閉じる（Esc）
              </Button>
            </div>
            <div className="space-y-3">
              <Field label="構造プロファイル(区分の入れ子・必須節の規則)">
                <select
                  value={doc.profileId ?? DEFAULT_STRUCTURE_PROFILE_ID}
                  onChange={(e) =>
                    onChangeDoc((prev) => ({
                      ...prev,
                      profileId: e.target.value === DEFAULT_STRUCTURE_PROFILE_ID ? undefined : e.target.value,
                      updatedAt: new Date().toISOString(),
                    }))
                  }
                  className={selectClassName}
                >
                  {STRUCTURE_PROFILE_LIST.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted mt-1">
                  {getStructureProfile(doc.profileId).description}
                  プロファイルを変えても本文は変わりません。規則に合わない箇所は「精査・確定」に表示されます。
                </p>
              </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="ライフサイクル改廃状態">
              <select
                value={doc.status || 'active'}
                onChange={(e) =>
                  onChangeDoc((prev) => ({
                    ...prev,
                    status: e.target.value as DocumentLifecycleStatus,
                    updatedAt: new Date().toISOString(),
                  }))
                }
                className={selectClassName}
              >
                <option value="active">現行規程 (Active)</option>
                <option value="under_revision">一部改正案 審議中 (Under Revision)</option>
                <option value="repealed">廃止 (Repealed)</option>
              </select>
            </Field>
            <Field label="規程系統（システム系）">
              <div className="space-y-1.5">
                <select
                  value={customSysOpen ? '__custom__' : currentSystem}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__custom__') {
                      setCustomSysDraft('');
                      setCustomSysOpen(true);
                    } else {
                      setCustomSysOpen(false);
                      onChangeDoc((prev) => ({
                        ...prev,
                        regulationSystem: val,
                        updatedAt: new Date().toISOString(),
                      }));
                    }
                  }}
                  className={selectClassName}
                >
                  {systemSelectOptions.map((sys) => (
                    <option key={sys} value={sys}>
                      {sys}
                    </option>
                  ))}
                  <option value="__custom__">新しい系統を追加...</option>
                </select>
                {customSysOpen && (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={customSysDraft}
                      onChange={(e) => setCustomSysDraft(e.target.value)}
                      placeholder="例: 財務・経理"
                      className={inputClassName}
                    />
                    <Button
                      size="sm"
                      tone="primary"
                      onClick={() => {
                        if (!customSysDraft.trim()) return;
                        onChangeDoc((prev) => ({
                          ...prev,
                          regulationSystem: customSysDraft.trim(),
                          updatedAt: new Date().toISOString(),
                        }));
                        setCustomSysOpen(false);
                      }}
                    >
                      反映
                    </Button>
                  </div>
                )}
              </div>
            </Field>
            <Field label="文書種別（カテゴリ）">
              <div className="space-y-1.5">
                <select
                  value={customCatOpen ? '__custom__' : currentCategory}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__custom__') {
                      setCustomCatDraft('');
                      setCustomCatOpen(true);
                    } else {
                      setCustomCatOpen(false);
                      onChangeDoc((prev) => ({
                        ...prev,
                        documentCategory: val,
                        updatedAt: new Date().toISOString(),
                      }));
                    }
                  }}
                  className={selectClassName}
                >
                  {categorySelectOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  <option value="__custom__">その他（自由入力）...</option>
                </select>
                {customCatOpen && (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={customCatDraft}
                      onChange={(e) => setCustomCatDraft(e.target.value)}
                      placeholder="例: 取扱基準 / 運用チェック"
                      className={inputClassName}
                    />
                    <Button
                      size="sm"
                      tone="primary"
                      onClick={() => {
                        if (!customCatDraft.trim()) return;
                        onChangeDoc((prev) => ({
                          ...prev,
                          documentCategory: customCatDraft.trim(),
                          updatedAt: new Date().toISOString(),
                        }));
                        setCustomCatOpen(false);
                      }}
                    >
                      反映
                    </Button>
                  </div>
                )}
              </div>
            </Field>
            <Field
              label="委任元規程（階層位置を自動算出）"
              hint={suiteNodeInfo?.hierarchyDepthLabel}
            >
              <select
                value={doc.delegatedFromDocId || ''}
                onChange={(e) =>
                  onChangeDoc((prev) => ({
                    ...prev,
                    delegatedFromDocId: e.target.value || undefined,
                    updatedAt: new Date().toISOString(),
                  }))
                }
                className={selectClassName}
              >
                <option value="">なし（起点・独立規程）</option>
                {allDocs
                  .filter((d) => d.id !== doc.id)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      [{inferRegulationSystem(d)} / {inferDocumentCategory(d)}] {d.meta.title}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="法令名・規程名" className="sm:col-span-2">
              <input
                type="text"
                value={doc.meta.title}
                onChange={(e) => updateMeta('title', e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="種別">
              <select
                value={doc.meta.kind}
                onChange={(e) => {
                  const kind = e.target.value as DocumentMeta['kind'];
                  updateMeta('kind', kind);
                  if (kind === 'regulation') {
                    updateMeta('lawType', 'CorporateRegulation');
                  } else if (kind === 'guideline') {
                    updateMeta('lawType', 'Guideline');
                  } else if (kind === 'circular') {
                    updateMeta('lawType', 'Circular');
                  } else if (kind === 'law') {
                    updateMeta('lawType', 'Act');
                  } else {
                    updateMeta('lawType', 'Rule');
                  }
                }}
                className={selectClassName}
              >
                <option value="regulation">社内規程・就業規則</option>
                <option value="guideline">運用ガイドライン</option>
                <option value="circular">社内通達・要綱</option>
                <option value="ordinance">自治体条例</option>
                <option value="law">法律・政省令</option>
              </select>
            </Field>
            <Field label="法令番号・規程番号">
              <input
                type="text"
                value={doc.meta.lawNum}
                onChange={(e) => updateMeta('lawNum', e.target.value)}
                placeholder="例: 規程第12号 / 令和7年条例第18号"
                className={inputClassName}
              />
            </Field>
            <Field label="制定機関・所管部署">
              <input
                type="text"
                value={doc.meta.department}
                onChange={(e) => updateMeta('department', e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="施行年月日">
              <input
                type="date"
                value={doc.meta.effectiveDate}
                onChange={(e) => updateMeta('effectiveDate', e.target.value)}
                className={inputClassName}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="公布文・制定文（任意）">
              <input
                type="text"
                value={doc.meta.enactingFormula}
                onChange={(e) => updateMeta('enactingFormula', e.target.value)}
                placeholder="例: 〇〇条例をここに公布する。"
                className={inputClassName}
              />
            </Field>
            <Field label="前文（任意）">
              <input
                type="text"
                value={doc.preamble}
                onChange={(e) =>
                  onChangeDoc((prev) => ({
                    ...prev,
                    preamble: e.target.value,
                    updatedAt: new Date().toISOString(),
                  }))
                }
                placeholder="前文を置く場合に入力"
                className={inputClassName}
              />
            </Field>
          </div>
            </div>
          </aside>
        </div>
      )}
    </Surface>
  );
}
