import {
  AlertTriangle,
  CheckCircle2,
  FilePlus2,
  FileText,
  Globe,
  Loader2,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createBlankDocument } from '../data/seedDocuments';
import type { LegalDocument, StyleConfig, XmlImportReport } from '../types/legal';
import {
  type EGovLawListItem,
  fetchEGovLawList,
  fetchEGovLawXml,
} from '../utils/egovApi';
import { parseJsonImportPayload } from '../utils/migration';
import { STYLE_PRESETS } from '../utils/numbering';
import {
  DOCUMENT_CATEGORY_PRESETS,
  REGULATION_SYSTEM_PRESETS,
  inferDocumentCategory,
  inferRegulationSystem,
} from '../utils/suiteGraph';
import {
  SAMPLE_LEGACY_REGULATION_TEXT,
  parseRegulationTextToDocument,
} from '../utils/textRegulationParser';
import { isAkomaNtosoXml, parseAkomaNtosoXmlToDocument } from '../utils/xmlAkomaNtosoImport';
import { parseEGovXmlToDocument } from '../utils/xmlEGov';
import { Button, Field, inputClassName, selectClassName } from './ui';

export type AddDocumentMode = 'text_import' | 'new_draft' | 'xml_egov';

interface DocumentAddDialogProps {
  open: boolean;
  existingDocs: LegalDocument[];
  initialMode?: AddDocumentMode;
  onClose: () => void;
  onAddDocument: (doc: LegalDocument, initialMessage?: string) => void;
  onRestoreSuiteBackup?: (docs: LegalDocument[], message?: string) => void;
}

export function DocumentAddDialog({
  open,
  existingDocs,
  initialMode = 'text_import',
  onClose,
  onAddDocument,
  onRestoreSuiteBackup,
}: DocumentAddDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<AddDocumentMode>(initialMode);

  // --- Mode 1: Text-to-XML Structuring ---
  const [rawTitle, setRawTitle] = useState('');
  const [rawText, setRawText] = useState('');
  const [rawPreset, setRawPreset] = useState<StyleConfig['presetId']>('corporate_standard');
  const [rawSystem, setRawSystem] = useState<string>('情報セキュリティ（ISMS）');
  const [rawCustomSystem, setRawCustomSystem] = useState('');
  const [rawCategory, setRawCategory] = useState<string>('個別規程');
  const [rawCustomCategory, setRawCustomCategory] = useState('');
  const [rawParentId, setRawParentId] = useState<string>('');

  // --- Mode 2: New Draft (Subordinate / Parallel / Standalone) ---
  const [newTitle, setNewTitle] = useState('');
  const [newPreset, setNewPreset] = useState<StyleConfig['presetId']>('corporate_standard');
  const [newSystem, setNewSystem] = useState<string>('情報セキュリティ（ISMS）');
  const [newCustomSystem, setNewCustomSystem] = useState('');
  const [newCategory, setNewCategory] = useState<string>('要綱・要領');
  const [newCustomCategory, setNewCustomCategory] = useState('');
  const [newParentId, setNewParentId] = useState<string>('');
  const [includeSkeleton, setIncludeSkeleton] = useState(true);

  const systemOptions = useMemo(() => {
    const set = new Set<string>(REGULATION_SYSTEM_PRESETS);
    for (const d of existingDocs) {
      set.add(inferRegulationSystem(d));
    }
    return Array.from(set);
  }, [existingDocs]);

  const resolvedRawSystem =
    rawSystem === '__custom__' ? rawCustomSystem.trim() || '未分類・独立' : rawSystem;
  const resolvedRawCategory =
    rawCategory === '__custom__' ? rawCustomCategory.trim() || '個別規程' : rawCategory;
  const resolvedNewSystem =
    newSystem === '__custom__' ? newCustomSystem.trim() || '未分類・独立' : newSystem;
  const resolvedNewCategory =
    newCategory === '__custom__' ? newCustomCategory.trim() || '個別規程' : newCategory;

  // --- Mode 3: e-Gov / Akoma Ntoso XML / JSON ---
  const [xmlSubMode, setXmlSubMode] = useState<'file' | 'api'>('file');
  const [egovCategory, setEgovCategory] = useState<'1' | '2' | '3' | '4'>('2');
  const [egovQuery, setEgovQuery] = useState('');
  const [lawList, setLawList] = useState<EGovLawListItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingLawId, setLoadingLawId] = useState<string | null>(null);
  const [pasteXml, setPasteXml] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [aknPendingImport, setAknPendingImport] = useState<{
    doc: LegalDocument;
    report: XmlImportReport;
  } | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setMode(initialMode);
      dialog.showModal();
      setErrorMsg(null);
      setAknPendingImport(null);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, initialMode]);

  const parsedPreview = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseRegulationTextToDocument(rawText, {
      title: rawTitle,
      presetId: rawPreset,
      regulationSystem: resolvedRawSystem,
      documentCategory: resolvedRawCategory,
      delegatedFromDocId: rawParentId || undefined,
    });
  }, [rawText, rawTitle, rawPreset, resolvedRawSystem, resolvedRawCategory, rawParentId]);

  const handleConfirmTextImport = () => {
    if (!parsedPreview) return;
    onAddDocument(
      parsedPreview.doc,
      `既存テキストから「${parsedPreview.doc.meta.title}」（${parsedPreview.stats.articleCount}条）を構造化取込しました。`
    );
    setRawTitle('');
    setRawText('');
    onClose();
  };

  const handleConfirmNewDraft = () => {
    const fallbackTitle =
      newPreset === 'corporate_workrules'
        ? '新規就業規則'
        : newPreset === 'guideline_circular'
        ? '新規運用要領・ガイドライン'
        : newPreset === 'egov_standard'
        ? '新規条例案'
        : '新規情報管理規程';

    const doc = createBlankDocument(newPreset, newTitle.trim() || fallbackTitle);
    doc.regulationSystem = resolvedNewSystem;
    doc.documentCategory = resolvedNewCategory;
    if (newParentId) {
      doc.delegatedFromDocId = newParentId;
      const parentDoc = existingDocs.find((d) => d.id === newParentId);
      if (parentDoc) {
        doc.preamble = `${parentDoc.meta.title}の規定に基づき、本規程を定める。`;
      }
    }

    if (includeSkeleton && doc.provisions[0]?.kind === 'container') {
      const rand = () => Math.random().toString(36).slice(2, 8);
      doc.provisions[0].children = [
        {
          kind: 'article',
          id: `art_${rand()}`,
          caption: '目的',
          paragraphs: [
            {
              id: `para_${rand()}`,
              content: newParentId
                ? `${existingDocs.find((d) => d.id === newParentId)?.meta.title || '基本規程'}の委任に基づき、必要な基準及び運用手続を定めることを目的とする。`
                : 'この規程は、業務に関する基本事項及び遵守基準を定めることを目的とする。',
              items: [],
            },
          ],
        },
        {
          kind: 'article',
          id: `art_${rand()}`,
          caption: '適用範囲',
          paragraphs: [
            {
              id: `para_${rand()}`,
              content: 'この規程は、当社の役員、従業員及び業務委託先に適用する。',
              items: [],
            },
          ],
        },
        {
          kind: 'article',
          id: `art_${rand()}`,
          caption: '定義',
          semanticRole: 'definition',
          paragraphs: [
            {
              id: `para_${rand()}`,
              content: 'この規程において、次の各号に掲げる用語の意義は、当該各号に定めるところによる。',
              items: [
                {
                  id: `item_${rand()}`,
                  content: '対象情報　この規程により保護又は管理の対象とする情報資産をいう。',
                  children: [],
                },
              ],
            },
          ],
        },
      ];
    }

    onAddDocument(doc, `「${doc.meta.title}」を新規作成しました。`);
    setNewTitle('');
    onClose();
  };

  const handleFetchList = async () => {
    setLoadingList(true);
    setErrorMsg(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      const items = await fetchEGovLawList(egovCategory, controller.signal);
      setLawList(items);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'e-Gov API への接続に失敗しました。';
      setErrorMsg(
        `${msg}（ネットワーク環境やCORS制限で取得できない場合は、左側の「ローカルXML / JSONファイル」から読み込めます）`
      );
    } finally {
      window.clearTimeout(timer);
      setLoadingList(false);
    }
  };

  const filteredLaws = useMemo(() => {
    const q = egovQuery.trim().toLowerCase();
    if (!q) return lawList.slice(0, 60);
    return lawList
      .filter(
        (l) =>
          l.lawName.toLowerCase().includes(q) ||
          l.lawNo.toLowerCase().includes(q) ||
          l.lawId.toLowerCase().includes(q)
      )
      .slice(0, 80);
  }, [lawList, egovQuery]);

  const handleImportLawFromApi = async (lawId: string) => {
    setLoadingLawId(lawId);
    setErrorMsg(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    try {
      const xml = await fetchEGovLawXml(lawId, controller.signal);
      const parsedDoc = parseEGovXmlToDocument(xml);
      onAddDocument(parsedDoc, `e-Gov APIから「${parsedDoc.meta.title}」を取り込みました。`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '法令データの読み込みに失敗しました。');
    } finally {
      window.clearTimeout(timer);
      setLoadingLawId(null);
    }
  };

  const processXmlTextImport = (xmlText: string) => {
    if (isAkomaNtosoXml(xmlText)) {
      const result = parseAkomaNtosoXmlToDocument(xmlText);
      setAknPendingImport(result);
      return;
    }
    const parsedDoc = parseEGovXmlToDocument(xmlText);
    onAddDocument(parsedDoc, `XMLから「${parsedDoc.meta.title}」を取り込みました。`);
    setPasteXml('');
    onClose();
  };

  const handleConfirmAknImport = () => {
    if (!aknPendingImport) return;
    const { doc, report } = aknPendingImport;
    const fragMsg =
      report.preservedFragmentsCount > 0
        ? `（未対応XML断片 ${report.preservedFragmentsCount}件保持）`
        : '';
    onAddDocument(
      doc,
      `Akoma Ntoso XMLから「${doc.meta.title}」（${report.importedArticlesCount}条${fragMsg}）を取り込みました。`
    );
    setAknPendingImport(null);
    setPasteXml('');
    onClose();
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setAknPendingImport(null);
    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.json')) {
        const res = parseJsonImportPayload(text);
        if (!res.ok) {
          throw new Error(res.error);
        }
        if (res.kind === 'suite' && onRestoreSuiteBackup) {
          onRestoreSuiteBackup(
            res.documents,
            `全件バックアップJSONから ${res.documents.length}件の文書を追加復元しました。`
          );
          onClose();
          return;
        }
        const firstDoc = res.documents[0];
        onAddDocument(
          {
            ...firstDoc,
            id: `doc_${Math.random().toString(36).slice(2, 10)}`,
            updatedAt: new Date().toISOString(),
          },
          `JSONから「${firstDoc.meta.title}」を取り込みました。`
        );
        onClose();
        return;
      }
      processXmlTextImport(text);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ファイルの読み込みに失敗しました。');
    }
  };

  const handleImportPastedXml = () => {
    setErrorMsg(null);
    setAknPendingImport(null);
    try {
      processXmlTextImport(pasteXml);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'XMLの解析に失敗しました。');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="doc-add-dialog-title"
      className="m-auto w-[min(52rem,calc(100vw-2rem))] rounded-card border border-border bg-surface p-0 text-foreground backdrop:bg-foreground/30"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2">
          <FilePlus2 className="w-4 h-4 text-primary" />
          <h2 id="doc-add-dialog-title" className="text-base font-semibold">
            規程・文書の追加 / 構造化取込
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="閉じる"
          className="p-1.5 rounded-control text-muted hover:text-foreground hover:bg-background cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="px-4 py-2.5 border-b border-border bg-background/60 flex flex-wrap gap-1.5">
        <Button
          size="sm"
          tone={mode === 'text_import' ? 'primary' : 'quiet'}
          onClick={() => setMode('text_import')}
        >
          <FileText className="w-3.5 h-3.5" />
          既存テキストからXML化（Word・PDF）
        </Button>
        <Button
          size="sm"
          tone={mode === 'new_draft' ? 'primary' : 'quiet'}
          onClick={() => setMode('new_draft')}
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          新規策定（下位規程・独自規程）
        </Button>
        <Button
          size="sm"
          tone={mode === 'xml_egov' ? 'primary' : 'quiet'}
          onClick={() => setMode('xml_egov')}
        >
          <Globe className="w-3.5 h-3.5" />
          AKN XML / e-Gov / JSON読込
        </Button>
      </div>

      <div className="p-4 space-y-4 max-h-[76vh] overflow-y-auto">
        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded-control border border-accent/40 bg-accent/5 text-xs text-accent leading-relaxed"
          >
            {errorMsg}
          </div>
        )}

        {/* 1. Text to XML Import */}
        {mode === 'text_import' && (
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-control bg-background border border-border text-xs">
              <span className="text-muted">
                Word・PDF・社内ポータル等から既存の規程全文をコピー＆ペーストすると、章・条・項・号・附則を自動解析してXML構造データに変換します。
              </span>
              <Button
                size="sm"
                tone="quiet"
                onClick={() => {
                  setRawText(SAMPLE_LEGACY_REGULATION_TEXT);
                  if (!rawTitle) setRawTitle('テレワーク及びリモートアクセス管理要領');
                  setRawSystem('情報セキュリティ（ISMS）');
                  setRawCategory('要綱・要領');
                  setRawParentId('doc_sec_mgmt');
                }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                サンプル原文を試す
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Field label="規程名（空欄時は1行目から自動抽出）">
                <input
                  type="text"
                  value={rawTitle}
                  onChange={(e) => setRawTitle(e.target.value)}
                  placeholder="例: クラウドサービス利用要領"
                  className={inputClassName}
                />
              </Field>
              <Field label="委任元規程（設定すると階層位置を自動算出）">
                <select
                  value={rawParentId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setRawParentId(pid);
                    const pDoc = existingDocs.find((d) => d.id === pid);
                    if (pDoc) setRawSystem(inferRegulationSystem(pDoc));
                  }}
                  className={selectClassName}
                >
                  <option value="">なし（起点・独立規程）</option>
                  {existingDocs.map((d) => (
                    <option key={d.id} value={d.id}>
                      [{inferRegulationSystem(d)}] {d.meta.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="規程系統（システム系）">
                <div className="space-y-1.5">
                  <select
                    value={rawSystem}
                    onChange={(e) => setRawSystem(e.target.value)}
                    className={selectClassName}
                  >
                    {systemOptions.map((sys) => (
                      <option key={sys} value={sys}>
                        {sys}
                      </option>
                    ))}
                    <option value="__custom__">新しい系統名を入力...</option>
                  </select>
                  {rawSystem === '__custom__' && (
                    <input
                      type="text"
                      value={rawCustomSystem}
                      onChange={(e) => setRawCustomSystem(e.target.value)}
                      placeholder="例: 財務・経理 / 品質マネジメント"
                      className={inputClassName}
                    />
                  )}
                </div>
              </Field>
              <Field label="文書種別（カテゴリ）">
                <div className="space-y-1.5">
                  <select
                    value={rawCategory}
                    onChange={(e) => setRawCategory(e.target.value)}
                    className={selectClassName}
                  >
                    {DOCUMENT_CATEGORY_PRESETS.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                    <option value="__custom__">その他（自由入力）...</option>
                  </select>
                  {rawCategory === '__custom__' && (
                    <input
                      type="text"
                      value={rawCustomCategory}
                      onChange={(e) => setRawCustomCategory(e.target.value)}
                      placeholder="例: 取扱要領 / 運用チェックリスト"
                      className={inputClassName}
                    />
                  )}
                </div>
              </Field>
            </div>

            <Field label="既存規程テキスト（第1章 / （見出し） / 第1条 / 2 / (1) / 附則 を認識）">
              <textarea
                rows={9}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="ここに既存の規程テキストを貼り付けてください..."
                className={`${inputClassName} font-mono text-xs leading-relaxed`}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted">書式スタイル:</span>
                <select
                  value={rawPreset}
                  onChange={(e) => setRawPreset(e.target.value as StyleConfig['presetId'])}
                  className={`${selectClassName} text-xs`}
                >
                  {(
                    Object.entries(STYLE_PRESETS) as Array<
                      [StyleConfig['presetId'], { label: string }]
                    >
                  )
                    .filter(([key]) => key !== 'custom')
                    .map(([key, p]) => (
                      <option key={key} value={key}>
                        {p.label}
                      </option>
                    ))}
                </select>
              </div>

              {parsedPreview && (
                <div className="flex items-center gap-2 text-xs text-valid font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    解析結果: {parsedPreview.stats.chapterCount}章 ·{' '}
                    {parsedPreview.stats.articleCount}条 · {parsedPreview.stats.paragraphCount}項 ·{' '}
                    {parsedPreview.stats.itemCount}号
                    {parsedPreview.stats.supplCount > 0 ? ' · 附則あり' : ''}
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button tone="quiet" onClick={onClose}>
                キャンセル
              </Button>
              <Button
                tone="primary"
                disabled={!parsedPreview}
                onClick={handleConfirmTextImport}
              >
                <FileText className="w-4 h-4" />
                XML構造化データとして取り込む
              </Button>
            </div>
          </div>
        )}

        {/* 2. New Draft (Subordinate / Standalone) */}
        {mode === 'new_draft' && (
          <div className="space-y-4">
            <p className="text-xs text-muted leading-relaxed">
              既存規程体系から委任を受ける<strong>下位規程・運用要領</strong>や、新たな<strong>並列・独自規程</strong>を新規策定します。
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="新しい規程・文書の名称" className="sm:col-span-2">
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="例: 生成AI利用ガイドライン / 下請取引適正化規程"
                  className={inputClassName}
                />
              </Field>

              <Field label="体裁・番号スタイル">
                <select
                  value={newPreset}
                  onChange={(e) => setNewPreset(e.target.value as StyleConfig['presetId'])}
                  className={selectClassName}
                >
                  <option value="corporate_standard">社内規程標準（第1条 / (1) / ア）</option>
                  <option value="guideline_circular">ガイドライン・要領（1. / 1-2.）</option>
                  <option value="corporate_workrules">就業規則（漢数字標準）</option>
                  <option value="egov_standard">法令・自治体条例（e-Gov標準）</option>
                </select>
              </Field>

              <Field label="文書種別（カテゴリ）">
                <div className="space-y-1.5">
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className={selectClassName}
                  >
                    {DOCUMENT_CATEGORY_PRESETS.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                    <option value="__custom__">その他（自由入力）...</option>
                  </select>
                  {newCategory === '__custom__' && (
                    <input
                      type="text"
                      value={newCustomCategory}
                      onChange={(e) => setNewCustomCategory(e.target.value)}
                      placeholder="例: 運用基準 / チェックリスト"
                      className={inputClassName}
                    />
                  )}
                </div>
              </Field>

              <Field label="規程系統（システム系）">
                <div className="space-y-1.5">
                  <select
                    value={newSystem}
                    onChange={(e) => setNewSystem(e.target.value)}
                    className={selectClassName}
                  >
                    {systemOptions.map((sys) => (
                      <option key={sys} value={sys}>
                        {sys}
                      </option>
                    ))}
                    <option value="__custom__">新しい系統名を入力...</option>
                  </select>
                  {newSystem === '__custom__' && (
                    <input
                      type="text"
                      value={newCustomSystem}
                      onChange={(e) => setNewCustomSystem(e.target.value)}
                      placeholder="例: 法務・コンプライアンス"
                      className={inputClassName}
                    />
                  )}
                </div>
              </Field>

              <Field label="上位規程からの委任（階層はリンクから自動算出）">
                <select
                  value={newParentId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setNewParentId(pid);
                    const pDoc = existingDocs.find((d) => d.id === pid);
                    if (pDoc) setNewSystem(inferRegulationSystem(pDoc));
                  }}
                  className={selectClassName}
                >
                  <option value="">なし（独自体系・起点文書として作成）</option>
                  {existingDocs.map((d) => (
                    <option key={d.id} value={d.id}>
                      [{inferRegulationSystem(d)} / {inferDocumentCategory(d)}] {d.meta.title}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={includeSkeleton}
                onChange={(e) => setIncludeSkeleton(e.target.checked)}
              />
              <span>標準骨子（第1条 目的・第2条 適用範囲・第3条 定義・附則）を含めて作成する</span>
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button tone="quiet" onClick={onClose}>
                キャンセル
              </Button>
              <Button tone="primary" onClick={handleConfirmNewDraft}>
                <FilePlus2 className="w-4 h-4" />
                新規文書を作成して編集開始
              </Button>
            </div>
          </div>
        )}

        {/* 3. XML / JSON / e-Gov Import */}
        {mode === 'xml_egov' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                tone={xmlSubMode === 'file' ? 'primary' : 'quiet'}
                onClick={() => setXmlSubMode('file')}
              >
                ローカル XML / JSON 読込
              </Button>
              <Button
                size="sm"
                tone={xmlSubMode === 'api' ? 'primary' : 'quiet'}
                onClick={() => setXmlSubMode('api')}
              >
                e-Gov 法令API v1 から取得
              </Button>
            </div>

            {xmlSubMode === 'file' ? (
              <div className="space-y-4">
                {aknPendingImport ? (
                  <div className="p-3.5 rounded-control border border-primary/40 bg-primary/5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-foreground">
                        <CheckCircle2 className="w-4 h-4 text-valid" />
                        <span>Akoma Ntoso XML 解析・検証プレビュー: {aknPendingImport.doc.meta.title}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-control bg-background border border-border font-mono text-xs">
                          {aknPendingImport.report.sourceFormat === 'akn_3_1'
                            ? 'AKN 3.1 (Core v2.0 互換プロファイル)'
                            : 'AKN 3.0 (Core v1.0)'}
                        </span>
                        {aknPendingImport.report.detectedVersionAttr && (
                          <span className="px-2 py-0.5 rounded-control bg-background border border-border font-mono text-xs text-muted">
                            version=&quot;{aknPendingImport.report.detectedVersionAttr}&quot;
                          </span>
                        )}
                      </div>
                    </div>

                    {aknPendingImport.report.detectedNamespaceUri && (
                      <div className="text-xs text-muted font-mono bg-background border border-border rounded-control px-2 py-1 break-all">
                        検出名前空間: {aknPendingImport.report.detectedNamespaceUri}
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <div className="p-2 rounded-control bg-background border border-border">
                        <div className="text-xs text-muted">取込条文数</div>
                        <div className="text-sm font-semibold tabular-nums">
                          {aknPendingImport.report.importedArticlesCount}条
                        </div>
                      </div>
                      <div className="p-2 rounded-control bg-background border border-border">
                        <div className="text-xs text-muted">章・節等</div>
                        <div className="text-sm font-semibold tabular-nums">
                          {aknPendingImport.report.importedContainersCount}区分
                        </div>
                      </div>
                      <div className="p-2 rounded-control bg-background border border-border">
                        <div className="text-xs text-muted">主体・用語定義</div>
                        <div className="text-sm font-semibold tabular-nums">
                          {aknPendingImport.report.importedEntitiesCount}件
                        </div>
                      </div>
                      <div className="p-2 rounded-control bg-background border border-border">
                        <div className="text-xs text-muted">インライン保持</div>
                        <div className="text-sm font-semibold tabular-nums">
                          {aknPendingImport.report.preservedInlineCount ?? 0}箇所
                        </div>
                      </div>
                      <div className="p-2 rounded-control bg-background border border-border">
                        <div className="text-xs text-muted">未対応XML保持</div>
                        <div className="text-sm font-semibold tabular-nums">
                          {aknPendingImport.report.preservedFragmentsCount}断片
                        </div>
                        {aknPendingImport.report.preservedFragmentsCount > 0 && (
                          <div className="text-xs text-muted tabular-nums">
                            復元 {aknPendingImport.report.restorableFragmentsCount ?? 0} / 退避{' '}
                            {aknPendingImport.report.metadataFallbackFragmentsCount ?? 0}
                          </div>
                        )}
                      </div>
                    </div>

                    {aknPendingImport.report.warnings.length > 0 && (
                      <div className="p-2.5 rounded-control bg-background border border-border space-y-1">
                        <div className="font-semibold text-accent flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          変換・保持に関する確認事項 ({aknPendingImport.report.warnings.length}件)
                        </div>
                        <ul className="list-disc pl-5 space-y-0.5 text-xs text-muted max-h-28 overflow-y-auto">
                          {aknPendingImport.report.warnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="space-y-1 text-xs text-muted">
                      <p>
                        <code>&lt;conclusions&gt;</code> や <code>&lt;body&gt;</code> 内の未対応構造は元位置復元候補として、それ以外は{' '}
                        <code>&lt;proprietary&gt;</code> 配下へ退避保持します（公式 XSD 照合は未実施、内蔵規則による抜粋検査のみ実施）。
                      </p>
                      {(aknPendingImport.report.preservedInlineCount ?? 0) > 0 && (
                        <p className="text-foreground/80">
                          ※ インラインタグを保持した項・号は、本文テキストを編集しない限り元のタグ・属性をそのまま再出力します（本文を書き換えた場合は定義語自動マークアップへ切り替わります）。
                        </p>
                      )}
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <Button size="sm" tone="quiet" onClick={() => setAknPendingImport(null)}>
                        別のXMLを選び直す
                      </Button>
                      <Button size="sm" tone="primary" onClick={handleConfirmAknImport}>
                        この Akoma Ntoso 文書を取り込む
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <Field label="Akoma Ntoso XML（.xml）・e-Gov 法令XML（.xml）・RegulaDraft JSON（単体／全件バックアップ .json）を選択">
                      <label className="flex items-center justify-center gap-2 border border-dashed border-border rounded-control p-4 bg-background hover:border-primary cursor-pointer text-xs text-muted">
                        <Upload className="w-4 h-4 text-primary" />
                        <span>ファイルを選択してブラウザ内で読み込み</span>
                        <input
                          type="file"
                          accept=".xml,.json,application/xml,application/json"
                          className="sr-only"
                          onChange={(e) => {
                            void handleFileUpload(e.target.files?.[0]);
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>
                    </Field>

                    <Field label="または Akoma Ntoso XML（<akomaNtoso>...</akomaNtoso>） / 日本法令XML（<Law>...</Law>）を直接貼り付け">
                      <textarea
                        rows={6}
                        value={pasteXml}
                        onChange={(e) => setPasteXml(e.target.value)}
                        placeholder="<?xml version='1.0' encoding='UTF-8'?><akomaNtoso ...> または <Law ...>"
                        className={`${inputClassName} font-mono text-xs`}
                      />
                    </Field>

                    <div className="flex justify-end gap-2">
                      <Button tone="quiet" onClick={onClose}>
                        キャンセル
                      </Button>
                      <Button disabled={!pasteXml.trim()} onClick={handleImportPastedXml}>
                        貼り付けたXMLを解析・取込
                      </Button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-muted leading-relaxed">
                  社内規程から引用・参照する日本法令（個人情報保護法、労働基準法等）を e-Gov 法令API v1（<code>laws.e-gov.go.jp/api/1/</code>）からブラウザ内へ参照取込します。社内の編集データは外部送信されません。（個別条文の引用設定だけを行いたい場合は、上部「引用リンク」ダイアログからも直接検索できます）
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                  <Field label="法令種別">
                    <select
                      value={egovCategory}
                      onChange={(e) =>
                        setEgovCategory(e.target.value as '1' | '2' | '3' | '4')
                      }
                      className={selectClassName}
                    >
                      <option value="2">憲法・法律</option>
                      <option value="3">政令・勅令</option>
                      <option value="4">府省令・規則</option>
                      <option value="1">全法令</option>
                    </select>
                  </Field>
                  <Field label="法令名フィルタ">
                    <input
                      type="text"
                      value={egovQuery}
                      onChange={(e) => setEgovQuery(e.target.value)}
                      placeholder="例: 個人情報保護 / 労働基準"
                      className={inputClassName}
                    />
                  </Field>
                  <Button onClick={handleFetchList} disabled={loadingList}>
                    {loadingList ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    一覧を取得
                  </Button>
                </div>

                {lawList.length > 0 && (
                  <div className="border border-border rounded-control divide-y divide-border/50 max-h-60 overflow-y-auto">
                    {filteredLaws.length === 0 ? (
                      <p className="p-3 text-xs text-muted">
                        一致する法令が見つかりませんでした。
                      </p>
                    ) : (
                      filteredLaws.map((item) => (
                        <div
                          key={item.lawId}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-background"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-foreground truncate">
                              {item.lawName}
                            </div>
                            <div className="text-xs text-muted">{item.lawNo}</div>
                          </div>
                          <Button
                            size="sm"
                            tone="quiet"
                            disabled={loadingLawId !== null}
                            onClick={() => handleImportLawFromApi(item.lawId)}
                          >
                            {loadingLawId === item.lawId ? '取込中...' : '取込'}
                          </Button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
