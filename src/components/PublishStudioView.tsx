import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileEdit,
  FileText,
  GitCompare,
  Printer,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  ArticleNode,
  ComputedNumberInfo,
  DocumentRevision,
  ItemNode,
  LegalDocument,
  ProvisionNode,
} from '../types/legal';
import {
  STYLE_PRESETS,
  computeItemNumbers,
  formatItemPrefix,
  formatNumberByStyle,
} from '../utils/numbering';
import {
  type AkomaNtosoVersion,
  getAkomaNtosoPreservationDisposition,
  serializeToAkomaNtoso,
  validateAkomaNtosoDetailed,
} from '../utils/xmlAkomaNtoso';
import { RevisionDiffWorkspace } from './RevisionDiffWorkspace';
import { Button, Surface } from './ui';

interface PublishStudioViewProps {
  doc: LegalDocument;
  numbers: Map<string, ComputedNumberInfo>;
  onBackToReview: () => void;
  onStartRevision: () => void;
  onFinalizeRevision: () => void;
  onCreateSnapshot: (name: string, note?: string) => void;
  onRestoreRevision: (revision: DocumentRevision) => void;
  onExportJson: () => void;
  /** 対応ブラウザのみ: 保存先を指定して保存(reuse=true で前回の保存先へ上書き) */
  onSaveJsonToFile?: (reuse: boolean) => Promise<string | null>;
  onExportSuiteBackup?: () => void;
  onStatus: (msg: string) => void;
}

type PublishTab = 'diff' | 'preview' | 'akn';

function downloadBlob(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function buildPlainTextDocument(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>
): string {
  const lines: string[] = [];
  if (doc.meta.lawNum) lines.push(doc.meta.lawNum);
  lines.push(doc.meta.title);
  lines.push('');
  if (doc.meta.enactingFormula) lines.push(doc.meta.enactingFormula, '');
  if (doc.preamble) lines.push(doc.preamble, '');

  const walkItems = (items: ItemNode[], depth: number) => {
    const branches = computeItemNumbers(items, doc.style.branchStartFrom);
    items.forEach((it, idx) => {
      const prefix = formatItemPrefix(it, idx, depth, doc.style, branches.get(it.id));
      const pad = '　'.repeat(
        Math.max(0, Math.round(doc.style.itemLevels[Math.min(depth, 3)].indentEm))
      );
      lines.push(`${pad}${prefix}　${it.isDeleted ? '削除' : it.content}`);
      if (it.children.length > 0) walkItems(it.children, depth + 1);
    });
  };

  const walkArticle = (art: ArticleNode) => {
    const info = numbers.get(art.id);
    const label = info?.displayLabel ?? '条';
    if (art.caption && doc.style.captionPosition === 'above') {
      lines.push(
        `${'　'.repeat(Math.max(0, Math.round(doc.style.captionIndentEm)))}（${art.caption}）`
      );
    }
    if (art.isDeleted) {
      lines.push(`${label}　削除`);
      lines.push('');
      return;
    }
    art.paragraphs.forEach((p, pIdx) => {
      const numStr =
        pIdx === 0 && doc.style.omitFirstParagraphNum
          ? ''
          : `${formatNumberByStyle(pIdx + 1, doc.style.paragraphFormat)}　`;
      if (pIdx === 0) {
        const inlineCap =
          art.caption && doc.style.captionPosition === 'inline' ? `（${art.caption}）` : '';
        lines.push(`${label}${inlineCap}　${numStr}${p.content}`);
      } else {
        lines.push(`${numStr}${p.content}`);
      }
      if (p.items.length > 0) walkItems(p.items, 0);
    });
    lines.push('');
  };

  const walkProvisions = (nodes: ProvisionNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'container') {
        const info = numbers.get(node.id);
        lines.push(`${info?.displayLabel ?? ''}　${node.title}`);
        lines.push('');
        walkProvisions(node.children);
      } else {
        walkArticle(node);
      }
    }
  };

  walkProvisions(doc.provisions);

  for (const suppl of doc.supplProvisions) {
    lines.push(suppl.title);
    suppl.articles.forEach(walkArticle);
    suppl.paragraphs.forEach((p, idx) => {
      const n = idx === 0 && doc.style.omitFirstParagraphNum ? '' : `${idx + 1}　`;
      lines.push(`${n}${p.content}`);
    });
    lines.push('');
  }

  return lines.join('\n');
}

export function PublishStudioView({
  doc,
  numbers,
  onBackToReview,
  onStartRevision,
  onFinalizeRevision,
  onCreateSnapshot,
  onRestoreRevision,
  onExportJson,
  onSaveJsonToFile,
  onExportSuiteBackup,
  onStatus,
}: PublishStudioViewProps) {
  const [subTab, setSubTab] = useState<PublishTab>(() =>
    doc.status === 'under_revision' || (doc.revisions?.length ?? 0) > 0 ? 'diff' : 'preview'
  );
  const [aknVersion, setAknVersion] = useState<AkomaNtosoVersion>('3.1');
  const [savedName, setSavedName] = useState<string | null>(null);
  useEffect(() => setSavedName(null), [doc.id]);
  const [includeAnnotations, setIncludeAnnotations] = useState(false);

  useEffect(() => {
    setSubTab(
      doc.status === 'under_revision' || (doc.revisions?.length ?? 0) > 0 ? 'diff' : 'preview'
    );
  }, [doc.id]);

  const aknXml = useMemo(
    () => serializeToAkomaNtoso(doc, aknVersion, { includeAnnotations }),
    [doc, aknVersion, includeAnnotations]
  );
  const aknValidation = useMemo(
    () => validateAkomaNtosoDetailed(aknXml, doc, aknVersion),
    [aknXml, doc, aknVersion]
  );
  const preservationStats = useMemo(
    () => getAkomaNtosoPreservationDisposition(doc),
    [doc]
  );
  const xmlLines = useMemo(() => aknXml.split('\n'), [aknXml]);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onStatus(`${label}をクリップボードにコピーしました。`);
    } catch {
      onStatus('クリップボードへのコピーに失敗しました。');
    }
  };

  const renderPreviewItems = (items: ItemNode[], depth: number) => {
    const branches = computeItemNumbers(items, doc.style.branchStartFrom);
    const levelCfg = doc.style.itemLevels[Math.min(depth, doc.style.itemLevels.length - 1)];

    return items.map((item, idx) => {
      const prefix = formatItemPrefix(item, idx, depth, doc.style, branches.get(item.id));
      return (
        <div key={item.id} className="space-y-1">
          <div
            style={{
              paddingLeft: `${levelCfg.indentEm + levelCfg.hangingEm}em`,
              textIndent: `-${levelCfg.hangingEm}em`,
            }}
            className="leading-relaxed"
          >
            <span className="font-medium mr-1.5 tabular-nums">{prefix}</span>
            <span>{item.isDeleted ? '削除' : item.content}</span>
          </div>
          {item.children.length > 0 && renderPreviewItems(item.children, depth + 1)}
        </div>
      );
    });
  };

  const renderPreviewArticle = (art: ArticleNode) => {
    const info = numbers.get(art.id);
    const label = info?.displayLabel ?? '条';

    return (
      <div key={art.id} className="space-y-1.5 break-inside-avoid">
        {art.caption && doc.style.captionPosition === 'above' && (
          <div
            style={{ marginLeft: `${doc.style.captionIndentEm}em` }}
            className="font-medium text-muted"
          >
            （{art.caption}）
          </div>
        )}
        {art.isDeleted ? (
          <div style={{ marginLeft: `${doc.style.articleIndentEm}em` }}>
            <span className="font-semibold">{label}</span>　<span className="text-muted">削除</span>
          </div>
        ) : (
          art.paragraphs.map((para, pIdx) => {
            const pNum = pIdx + 1;
            const showPNum = !(pNum === 1 && doc.style.omitFirstParagraphNum);
            const pNumLabel = showPNum
              ? formatNumberByStyle(pNum, doc.style.paragraphFormat)
              : '';

            return (
              <div
                key={para.id}
                style={{
                  marginLeft: `${pIdx === 0 ? doc.style.articleIndentEm : doc.style.paragraphIndentEm}em`,
                }}
                className="leading-relaxed"
              >
                <p>
                  {pIdx === 0 && (
                    <>
                      <span className="font-semibold">{label}</span>
                      {art.caption && doc.style.captionPosition === 'inline' && (
                        <span className="font-medium">（{art.caption}）</span>
                      )}
                      <span>　</span>
                    </>
                  )}
                  {pNumLabel && <span className="font-semibold mr-2 tabular-nums">{pNumLabel}</span>}
                  <span>{para.content}</span>
                </p>
                {para.items.length > 0 && renderPreviewItems(para.items, 0)}
              </div>
            );
          })
        )}
      </div>
    );
  };

  const renderPreviewProvisions = (nodes: ProvisionNode[]) =>
    nodes.map((node) => {
      if (node.kind === 'article') return renderPreviewArticle(node);
      const info = numbers.get(node.id);
      return (
        <div key={node.id} className="space-y-3">
          <div className="pt-2 font-semibold text-base text-foreground border-b border-border/40 pb-1">
            <span className="mr-3">{info?.displayLabel ?? ''}</span>
            <span>{node.title}</span>
          </div>
          <div className="space-y-3">{renderPreviewProvisions(node.children)}</div>
        </div>
      );
    });

  return (
    <main className="flex-1 min-h-0 overflow-y-auto bg-background">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
        {/* 上部決裁・出力ヘッダー */}
        <Surface className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <GitCompare className="w-4 h-4 text-primary" />
                <h1 className="text-base sm:text-lg font-semibold text-foreground">
                  新旧対照・公開出力
                </h1>
                <span
                  className={`text-xs px-2 py-0.5 rounded-control font-medium border ${
                    doc.status === 'under_revision'
                      ? 'bg-accent/10 text-accent border-accent/30'
                      : doc.status === 'repealed'
                      ? 'bg-muted/10 text-muted border-border line-through'
                      : 'bg-valid/10 text-valid border-valid/30'
                  }`}
                >
                  {doc.status === 'under_revision'
                    ? '一部改正案 審議中'
                    : doc.status === 'repealed'
                    ? '廃止（旧規程）'
                    : '現行規程'}
                </span>
              </div>
              <details className="text-xs text-muted">
                <summary className="cursor-pointer">この画面でできること</summary>
                <p className="mt-1">社内稟議・社長報告向けの新旧対照表、社員周知用の公布清書、システム連携用の標準XML（Akoma Ntoso）を出力します。</p>
              </details>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" tone="quiet" onClick={onBackToReview}>
                <ArrowLeft className="w-3.5 h-3.5" />
                精査・確定に戻る
              </Button>
              {doc.status === 'under_revision' ? (
                <Button size="sm" tone="primary" onClick={onFinalizeRevision}>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  改正を確定（現行規程化）
                </Button>
              ) : (
                (doc.status || 'active') === 'active' && (
                  <Button size="sm" tone="quiet" onClick={onStartRevision}>
                    <FileEdit className="w-3.5 h-3.5 text-primary" />
                    次の改正作業を開始
                  </Button>
                )
              )}
              <Button size="sm" tone="quiet" onClick={onExportJson}>
                <Download className="w-3.5 h-3.5" />
                JSONバックアップ保存
              </Button>
              {onSaveJsonToFile && (
                <>
                  <Button size="sm" tone="quiet" onClick={async () => { const n = await onSaveJsonToFile(false); if (n) setSavedName(n); }}>
                    <Download className="w-3.5 h-3.5" />
                    保存先を指定して保存
                  </Button>
                  {savedName && (
                    <Button size="sm" tone="quiet" onClick={() => void onSaveJsonToFile(true)}>
                      「{savedName}」へ上書き保存
                    </Button>
                  )}
                </>
              )}
              {onExportSuiteBackup && (
                <Button size="sm" tone="quiet" onClick={onExportSuiteBackup}>
                  <Download className="w-3.5 h-3.5" />
                  全件バックアップ保存
                </Button>
              )}
            </div>
          </div>

          {/* 出力ビュー切替 */}
          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-border/60">
            <button
              type="button"
              onClick={() => setSubTab('diff')}
              className={`px-3 py-1.5 rounded-control text-xs font-medium cursor-pointer flex items-center gap-1.5 transition-colors ${
                subTab === 'diff'
                  ? 'bg-selected text-foreground border-primary'
                  : 'bg-background text-muted hover:text-foreground border border-border'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>新旧対照表・改版履歴 ({doc.revisions?.length ?? 0})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('preview')}
              className={`px-3 py-1.5 rounded-control text-xs font-medium cursor-pointer flex items-center gap-1.5 transition-colors ${
                subTab === 'preview'
                  ? 'bg-selected text-foreground border-primary'
                  : 'bg-background text-muted hover:text-foreground border border-border'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>公布プレビュー・清書印刷</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('akn')}
              className={`px-3 py-1.5 rounded-control text-xs font-medium cursor-pointer flex items-center gap-1.5 transition-colors ${
                subTab === 'akn'
                  ? 'bg-selected text-foreground border-primary'
                  : 'bg-background text-muted hover:text-foreground border border-border'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Akoma Ntoso XML (標準出力)</span>
            </button>
          </div>
        </Surface>

        {/* Subview 1: 新旧対照表 */}
        {subTab === 'diff' && (
          <RevisionDiffWorkspace
            currentDoc={doc}
            onRestoreRevision={onRestoreRevision}
            onCreateSnapshot={onCreateSnapshot}
          />
        )}

        {/* Subview 2: 公布プレビュー・清書印刷 */}
        {subTab === 'preview' && (
          <Surface className="overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border bg-surface flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted">
                適用スタイル: {STYLE_PRESETS[doc.style.presetId]?.label ?? 'カスタム設定'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  tone="quiet"
                  onClick={() =>
                    downloadBlob(
                      `${doc.meta.title || 'regulation'}.txt`,
                      buildPlainTextDocument(doc, numbers),
                      'text/plain;charset=utf-8'
                    )
                  }
                >
                  <Download className="w-3.5 h-3.5" />
                  清書TXT保存
                </Button>
                <Button size="sm" tone="primary" onClick={() => window.print()}>
                  <Printer className="w-3.5 h-3.5" />
                  印刷 / PDF保存
                </Button>
              </div>
            </div>

            <div
              className={`p-6 sm:p-10 max-w-4xl mx-auto text-sm text-foreground space-y-5 ${
                doc.style.fontFamily === 'serif' ? 'font-serif' : 'font-sans'
              }`}
            >
              <header className="space-y-1 pb-3 border-b border-border">
                {doc.meta.lawNum && <p className="text-xs text-muted">{doc.meta.lawNum}</p>}
                <h2 className="text-xl font-semibold tracking-tight">{doc.meta.title}</h2>
                <p className="text-xs text-muted">
                  {doc.meta.department} · 施行 {doc.meta.effectiveDate}
                </p>
              </header>

              {doc.meta.enactingFormula && (
                <p className="leading-relaxed indent-4">{doc.meta.enactingFormula}</p>
              )}
              {doc.preamble && (
                <p className="leading-relaxed indent-4 whitespace-pre-wrap">{doc.preamble}</p>
              )}

              <div className="space-y-4">{renderPreviewProvisions(doc.provisions)}</div>

              {doc.supplProvisions.map((suppl) => (
                <div key={suppl.id} className="pt-4 border-t border-border space-y-3">
                  <h3 className="font-semibold text-base">{suppl.title}</h3>
                  {suppl.articles.map(renderPreviewArticle)}
                  {suppl.paragraphs.map((p, idx) => (
                    <p key={p.id} className="leading-relaxed">
                      {!(idx === 0 && doc.style.omitFirstParagraphNum) && (
                        <span className="font-semibold mr-2">{idx + 1}</span>
                      )}
                      {p.content}
                    </p>
                  ))}
                </div>
              ))}

              {doc.appendices.map((appdx) => (
                <div key={appdx.id} className="pt-4 border-t border-border space-y-2">
                  <h3 className="font-semibold text-sm">{appdx.title}</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr>
                          {appdx.headers.map((h, i) => (
                            <th
                              key={i}
                              className="border border-border bg-background px-2 py-1.5 text-left font-semibold"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {appdx.rows.map((r, ri) => (
                          <tr key={ri}>
                            {r.map((c, ci) => (
                              <td key={ci} className="border border-border px-2 py-1.5">
                                {c}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </Surface>
        )}

        {/* Subview 3: Akoma Ntoso XML */}
        {subTab === 'akn' && (
          <Surface className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    OASIS Akoma Ntoso XML（プロトタイプ出力）
                  </span>
                  <div className="inline-flex items-center rounded-control border border-border bg-background p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setAknVersion('3.1')}
                      className={`px-2 py-0.5 rounded-control cursor-pointer transition-colors ${
                        aknVersion === '3.1'
                          ? 'bg-selected text-foreground border-primary font-semibold'
                          : 'text-muted hover:text-foreground'
                      }`}
                    >
                      AKN 3.1 (Core v2.0 互換プロファイル・3.0 名前空間)
                    </button>
                    <button
                      type="button"
                      onClick={() => setAknVersion('3.0')}
                      className={`px-2 py-0.5 rounded-control cursor-pointer transition-colors ${
                        aknVersion === '3.0'
                          ? 'bg-selected text-foreground border-primary font-semibold'
                          : 'text-muted hover:text-foreground'
                      }`}
                    >
                      AKN 3.0 (Core v1.0)
                    </button>
                  </div>
                  {(doc.annotations?.length ?? 0) > 0 && (
                    <label className="inline-flex items-center gap-1 text-xs text-muted cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeAnnotations}
                        onChange={(e) => setIncludeAnnotations(e.target.checked)}
                      />
                      レビュー注釈({doc.annotations?.length}件)を含める
                    </label>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                  <div className="px-2.5 py-1.5 rounded-control border border-border bg-background">
                    <div className="text-xs text-muted">① XML構文（DOMParser）</div>
                    <div className={aknValidation.syntaxPassed ? 'text-valid font-semibold' : 'text-accent font-semibold'}>
                      {aknValidation.syntaxPassed ? '整形式 OK' : '構文エラー'}
                    </div>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-control border border-border bg-background">
                    <div className="text-xs text-muted">② 内蔵構造規則（独自抜粋）</div>
                    <div
                      className={
                        aknValidation.schemaRuleErrors === 0
                          ? 'text-valid font-semibold'
                          : 'text-accent font-semibold'
                      }
                    >
                      {aknValidation.schemaRuleErrors === 0
                        ? '抜粋検査 OK'
                        : `エラー ${aknValidation.schemaRuleErrors}件`}
                    </div>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-control border border-accent/40 bg-accent/5">
                    <div className="text-xs text-muted">③ 公式 XSD スキーマ照合</div>
                    <div className="text-accent font-semibold">
                      未検証（XSD 照合なし）
                    </div>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-control border border-border bg-background">
                    <div className="text-xs text-muted">④ 意味・参照整合</div>
                    <div
                      className={
                        aknValidation.semanticErrors === 0 && aknValidation.warnings === 0
                          ? 'text-valid font-semibold'
                          : 'text-accent font-semibold'
                      }
                    >
                      {aknValidation.semanticErrors === 0 && aknValidation.warnings === 0
                        ? 'OK'
                        : `エラー ${aknValidation.semanticErrors} / 警告 ${aknValidation.warnings}`}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  tone="quiet"
                  onClick={() =>
                    handleCopy(
                      aknXml,
                      `Akoma Ntoso ${aknVersion === '3.1' ? '3.1 (Core v2.0 互換プロファイル・3.0 名前空間)' : '3.0 (Core v1.0)'} XML`
                    )
                  }
                >
                  <Copy className="w-3.5 h-3.5" />
                  XMLコピー
                </Button>
                <Button
                  size="sm"
                  tone="primary"
                  onClick={() =>
                    downloadBlob(
                      `${doc.meta.title || 'document'}.akn.v${aknVersion}.xml`,
                      aknXml,
                      'application/xml;charset=utf-8'
                    )
                  }
                >
                  <Download className="w-3.5 h-3.5" />
                  XML保存
                </Button>
              </div>
            </div>

            <div className="p-2.5 rounded-control border border-border bg-background text-xs space-y-1.5">
              <div className="flex items-start gap-1.5 text-foreground/90 font-medium">
                {aknValidation.schemaRuleErrors === 0 && aknValidation.syntaxPassed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-valid shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                )}
                <span>{aknValidation.xsdNotice}</span>
              </div>
              <p className="text-xs text-muted pl-5 leading-relaxed">
                {aknValidation.schemaRuleScopeNote}
              </p>

              {aknValidation.issues.length > 0 && (
                <ul className="space-y-1 pl-5 list-disc text-foreground pt-1 border-t border-border/60">
                  {aknValidation.issues.map((issue, idx) => (
                    <li key={`${issue.code}-${idx}`} className={issue.severity === 'error' ? 'text-accent' : 'text-muted'}>
                      <span className="font-mono text-xs mr-1.5">
                        [{issue.stage === 'syntax' ? '構文' : issue.stage === 'schema' ? '内蔵構造規則' : '意味・参照'} / {issue.code}]
                      </span>
                      {issue.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {(aknVersion === '3.1' ||
              preservationStats.totalFragments > 0 ||
              preservationStats.preservedInlineCount > 0) && (
              <div className="p-2.5 rounded-control border border-primary/20 bg-primary/5 text-xs flex flex-wrap items-center gap-2 text-muted">
                {aknVersion === '3.1' && (
                  <>
                    <span className="font-semibold text-primary flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      AKN 3.1 (Core v2.0 互換プロファイル・3.0 名前空間 / 正式 3.1 XSD 未照合):
                    </span>
                    <span className="px-1.5 py-0.5 rounded-control bg-background border border-border text-foreground font-mono">
                      xmlns=&quot;.../ns/akn/3.0&quot; + version=&quot;3.1&quot;
                    </span>
                    <span className="px-1.5 py-0.5 rounded-control bg-background border border-border text-foreground font-mono">
                      &lt;act name=&quot;corporate_regulation&quot;&gt;
                    </span>
                    <span className="px-1.5 py-0.5 rounded-control bg-background border border-border text-foreground font-mono">
                      calName=&quot;Japanese Imperial&quot;
                    </span>
                    <span className="px-1.5 py-0.5 rounded-control bg-background border border-border text-foreground font-mono">
                      &lt;analysis&gt;&lt;definitions&gt;
                    </span>
                    <span className="px-1.5 py-0.5 rounded-control bg-background border border-border text-foreground font-mono">
                      &lt;schedule&gt;
                    </span>
                  </>
                )}
                {preservationStats.totalFragments > 0 && (
                  <span className="px-1.5 py-0.5 rounded-control bg-background border border-border text-primary font-medium tabular-nums">
                    未対応XML: 元位置復元 {preservationStats.restorableToPositionCount}件 / メタデータ退避{' '}
                    {preservationStats.metadataFallbackCount}件
                  </span>
                )}
                {preservationStats.preservedInlineCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-control bg-background border border-border text-primary font-medium tabular-nums">
                    インライン保持 {preservationStats.preservedInlineCount}箇所
                  </span>
                )}
                {preservationStats.unrestorableDueToDeletedParentCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-control bg-accent/10 border border-accent/40 text-accent font-medium tabular-nums">
                    親要素削除により退避へ切替 {preservationStats.unrestorableDueToDeletedParentCount}件
                  </span>
                )}
              </div>
            )}

            <div className="max-h-[62vh] overflow-auto rounded-control border border-border bg-background font-mono text-xs leading-5">
              <table className="w-full border-collapse">
                <tbody>
                  {xmlLines.map((line, idx) => (
                    <tr key={idx} className="hover:bg-surface/80">
                      <td className="select-none px-2 py-0 text-right text-xs text-muted/70 tabular-nums border-r border-border/50 w-10 align-top">
                        {idx + 1}
                      </td>
                      <td className="px-2.5 py-0 whitespace-pre text-foreground">{line}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Surface>
        )}
      </div>
    </main>
  );
}
