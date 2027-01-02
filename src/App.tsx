import {
  BookOpen,
  CheckCircle2,
  ChevronRight,
  FilePlus2,
  GitCompare,
  HelpCircle,
  Layers,
  Link2,
  PenLine,
  RotateCcw,
  Scale,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CitationLinkDialog } from './components/CitationLinkDialog';
import { ClbKnowledgeDialog } from './components/ClbKnowledgeDialog';
import { type AddDocumentMode, DocumentAddDialog } from './components/DocumentAddDialog';
import { saveJsonToFile, supportsFileSave } from './utils/fileSave';
import { RevisionDiffDialog } from './components/RevisionDiffDialog';
import { HelpSyntaxDialog } from './components/HelpSyntaxDialog';
import { OutlineTree } from './components/OutlineTree';
import { PublishStudioView } from './components/PublishStudioView';
import { ReviewGateView } from './components/ReviewGateView';
import { RightInspector } from './components/RightInspector';
import { StructuredEditor } from './components/StructuredEditor';
import { SuitePortalView } from './components/SuitePortalView';
import { Button, selectClassName } from './components/ui';
import { loadStoredRaw } from './utils/docStorage';
import { createSeedDocuments } from './data/seedDocuments';
import {
  buildInitialState,
  type InitialLoadResult,
  legacyBackend,
  primaryBackend,
  STORAGE_KEY,
  useDocumentStore,
} from './store/useDocumentStore';
import { makeId } from './utils/provisionOps';
import type {
  ContainerLevel,
  ProvisionNode,
} from './types/legal';
import { useSettledValue } from './utils/useSettledValue';
import { runAllAudits, summarizeDocumentIssues } from './utils/articleIssues';
import { computeDocumentNumbers } from './utils/numbering';
import { buildSuiteBackupPayload, migrateDocument, migrateDocumentCollection } from './utils/migration';

type AppScreen = 'suite' | 'edit';
/** 精査・確定(旧③)と出力(旧④)は画面遷移ではなく、重ねて開く作業ダイアログ。 */
type WorkOverlay = 'review' | 'publish' | null;

export default function App() {
  const [initialState, setInitialState] = useState<InitialLoadResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadStoredRaw(primaryBackend, legacyBackend, STORAGE_KEY).then(({ raw }) => {
      if (!cancelled) setInitialState(buildInitialState(raw));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!initialState) {
    return (
      <div className="h-dvh flex items-center justify-center bg-background text-sm text-muted" role="status">
        保存データを読み込み中…
      </div>
    );
  }
  return <AppInner initialState={initialState} />;
}

function AppInner({ initialState }: { initialState: InitialLoadResult }) {
  const {
    documents,
    setDocuments,
    storageError,
    setStorageError,
    setActiveDocId,
    activeDoc,
    statusMessage,
    announce,
    updateActiveDoc,
    handleSaveCitation,
    handleDeleteCitation,
    handleCreateSnapshot,
    handleRestoreRevision,
    handleDeleteRevision,
    handleStartRevision,
    handleFinalizeRevision,
  } = useDocumentStore(initialState);
  const [activeScreen, setActiveScreen] = useState<AppScreen>('suite');
  const [overlay, setOverlay] = useState<WorkOverlay>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<'outline' | 'editor' | 'inspector'>('editor');
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [addDialogMode, setAddDialogMode] = useState<AddDocumentMode>('text_import');
  const [helpOpen, setHelpOpen] = useState(false);
  const [diffDialogOpen, setDiffDialogOpen] = useState(false);
  const [citationDialogOpen, setCitationDialogOpen] = useState(false);
  const [citationActiveArticleId, setCitationActiveArticleId] = useState<string | undefined>(undefined);
  const [clbKnowledgeOpen, setClbKnowledgeOpen] = useState(false);


  const numbers = useMemo(() => computeDocumentNumbers(activeDoc), [activeDoc]);

  // 検査は重いので、入力が止まってから(350ms後)計算する(3系統を1回だけ実行し、各画面で共有する)
  const liveInputs = useMemo(() => ({ doc: activeDoc, numbers, documents }), [activeDoc, numbers, documents]);
  const settledRaw = useSettledValue(liveInputs, 350);
  // 別の規程に切り替えた直後は、前の規程の検査結果を出さず、すぐ計算し直す
  const settled = settledRaw.doc.id === activeDoc.id ? settledRaw : liveInputs;
  const deferredDoc = settled.doc;
  const deferredNumbers = settled.numbers;
  const deferredDocuments = settled.documents;
  const audits = useMemo(
    () => runAllAudits(deferredDoc, deferredNumbers, deferredDocuments),
    [deferredDoc, deferredNumbers, deferredDocuments]
  );
  const issueSummary = useMemo(
    () => summarizeDocumentIssues(deferredDoc, deferredNumbers, deferredDocuments, audits),
    [deferredDoc, deferredNumbers, deferredDocuments, audits]
  );
  const reviewAlertCount = issueSummary.total;
  const handleResetSeed = () => {
    const seeded = createSeedDocuments();
    const migrated = migrateDocumentCollection(seeded);
    const nextDocs = migrated.ok ? migrated.docs : seeded;
    setStorageError(null);
    setDocuments(nextDocs);
    setActiveDocId(nextDocs[0].id);
    setSelectedNodeId(null);
    announce('就業規則・セキュリティ規程などの初期モデル文書を復元しました。');
  };

  const handleDownloadCorruptedBackup = () => {
    try {
      const raw = initialState.rawText;
      const blob = new Blob([raw], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `reguladraft-corrupted-storage-${new Date().toISOString().slice(0, 10)}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      announce('既存の生保存データをローカル保存しました。');
    } catch {
      announce('既存保存データの抽出に失敗しました。');
    }
  };

  const handleExportJson = () => {
    const migrated = migrateDocument(activeDoc);
    const payloadDoc = migrated.ok ? migrated.doc : activeDoc;
    const blob = new Blob([JSON.stringify(payloadDoc, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDoc.meta.title || 'reguladraft-document'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    announce('作業データをJSONとしてローカル保存しました。');
  };

  /** 任意: 保存先を指定して書き込む(対応ブラウザのみ)。同じ保存先への上書きもできる。 */
  const handleSaveJsonToFile = async (reuse: boolean): Promise<string | null> => {
    const migrated = migrateDocument(activeDoc);
    const payloadDoc = migrated.ok ? migrated.doc : activeDoc;
    try {
      const name = await saveJsonToFile(activeDoc.id, `${activeDoc.meta.title || 'reguladraft-document'}.json`, JSON.stringify(payloadDoc, null, 2), reuse);
      if (name) announce(`「${name}」に保存しました。`);
      return name;
    } catch {
      announce('ファイルへの保存に失敗しました。「JSONバックアップ保存」(ダウンロード)をお使いください。');
      return null;
    }
  };

  const handleExportSuiteBackup = () => {
    const payload = buildSuiteBackupPayload(documents);
    const blob = new Blob([payload], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reguladraft-suite-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    announce(`全規程（${documents.length}件）の一括バックアップJSONを保存しました。`);
  };

  const handleAddContainer = (level: ContainerLevel) => {
    const newContainer: ProvisionNode = {
      kind: 'container',
      id: makeId(level),
      level,
      title: level === 'chapter' ? '新規章' : '新規節',
      children: [
        {
          kind: 'article',
          id: makeId('art'),
          caption: '',
          paragraphs: [{ id: makeId('para'), content: '', items: [] }],
        },
      ],
    };
    updateActiveDoc((prev) => ({
      ...prev,
      provisions: [...prev.provisions, newContainer],
      updatedAt: new Date().toISOString(),
    }));
    setSelectedNodeId(newContainer.id);
    setMobilePane('editor');
  };

  const handleAddArticleAtEnd = () => {
    const newArt: ProvisionNode = {
      kind: 'article',
      id: makeId('art'),
      caption: '',
      paragraphs: [{ id: makeId('para'), content: '', items: [] }],
    };

    updateActiveDoc((prev) => {
      const provisions = [...prev.provisions];
      const last = provisions[provisions.length - 1];
      if (last && last.kind === 'container') {
        provisions[provisions.length - 1] = {
          ...last,
          children: [...last.children, newArt],
        };
      } else {
        provisions.push(newArt);
      }
      return { ...prev, provisions, updatedAt: new Date().toISOString() };
    });
    setSelectedNodeId(newArt.id);
    setMobilePane('editor');
  };

  const handleInsertBranchAfter = (targetArticleId: string) => {
    const branchArt: ProvisionNode = {
      kind: 'article',
      id: makeId('art'),
      caption: '特則',
      isBranch: true,
      manualBranch: String(activeDoc.style.branchStartFrom),
      paragraphs: [{ id: makeId('para'), content: '', items: [] }],
    };

    const insertInList = (nodes: ProvisionNode[]): ProvisionNode[] => {
      const idx = nodes.findIndex((n) => n.id === targetArticleId);
      if (idx !== -1) {
        const copy = [...nodes];
        copy.splice(idx + 1, 0, branchArt);
        return copy;
      }
      return nodes.map((n) =>
        n.kind === 'container' ? { ...n, children: insertInList(n.children) } : n
      );
    };

    updateActiveDoc((prev) => ({
      ...prev,
      provisions: insertInList(prev.provisions),
      updatedAt: new Date().toISOString(),
    }));
    setSelectedNodeId(branchArt.id);
    setMobilePane('editor');
    announce('改正枝番条項（第○条の2等）を挿入しました。');
  };

  const handleAddSupplProvision = () => {
    const newSupplId = makeId('suppl');
    updateActiveDoc((prev) => ({
      ...prev,
      supplProvisions: [
        ...prev.supplProvisions,
        {
          id: newSupplId,
          title: '附則',
          articles: [],
          paragraphs: [
            { id: makeId('sp'), content: 'この規程は、制定の日から施行する。', items: [] },
          ],
        },
      ],
      updatedAt: new Date().toISOString(),
    }));
    setSelectedNodeId(newSupplId);
    setMobilePane('editor');
  };

  const handleAddAppendix = () => {
    const newId = makeId('appdx');
    updateActiveDoc((prev) => ({
      ...prev,
      appendices: [
        ...prev.appendices,
        {
          id: newId,
          title: `別表第${prev.appendices.length + 1}`,
          headers: ['項目', '基準・内容', '備考'],
          rows: [['基準A', '', '']],
        },
      ],
      updatedAt: new Date().toISOString(),
    }));
    setSelectedNodeId(newId);
    setMobilePane('editor');
  };

  return (
    <div className="h-dvh flex flex-col bg-background text-foreground">
      {/* Top Bar */}
      <header className="shrink-0 border-b border-border bg-surface px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setActiveScreen('suite')}
            className="flex items-center gap-2 shrink-0 cursor-pointer text-left hover:opacity-85 transition-opacity"
            title="文書一覧へ戻る"
          >
            <Scale className="w-5 h-5 text-primary" />
            <span className="text-base font-semibold tracking-tight text-foreground">
              RegulaDraft
            </span>
            <span className="text-xs font-normal text-muted hidden sm:inline">
              ルール文書整備
            </span>
          </button>

          <div className="flex items-center gap-1.5 min-w-0">
            <select
              aria-label="作業中ドキュメントの選択"
              value={activeDoc.id}
              onChange={(e) => {
                setActiveDocId(e.target.value);
                setSelectedNodeId(null);
              }}
              className={`${selectClassName} max-w-56 sm:max-w-72 text-xs font-medium`}
            >
              {documents.map((doc) => {
                const catLabel = doc.documentCategory || (doc.meta.kind === 'guideline' ? 'ガイドライン' : '規程');
                const sysLabel = doc.regulationSystem ? `${doc.regulationSystem} · ` : '';
                const statusPrefix =
                  doc.status === 'under_revision'
                    ? '【改正中】'
                    : doc.status === 'repealed'
                    ? '【廃止】'
                    : '';
                return (
                  <option key={doc.id} value={doc.id}>
                    {statusPrefix}[{sysLabel}{catLabel}] {doc.meta.title || '無題'}
                  </option>
                );
              })}
            </select>
            <Button
              size="sm"
              tone="quiet"
              onClick={() => {
                setAddDialogMode('new_draft');
                setAddDialogOpen(true);
              }}
              title="既存のWord/PDFテキストからXML化・下位規程の新規策定・e-Gov/XML取込"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-primary" />
              <span>規程を追加・取込</span>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {statusMessage && (
            <span
              role="status"
              className="text-xs text-primary font-medium px-2 hidden xl:inline"
            >
              {statusMessage}
            </span>
          )}
          {(activeScreen === 'edit' || overlay === 'review') && (
            <Button
              size="sm"
              tone="quiet"
              onClick={() => setDiffDialogOpen(true)}
              title="版の履歴と、任意の版との新旧対照（差分）を開く"
            >
              <GitCompare className="w-3.5 h-3.5 text-primary" />
              版・比較
              {(activeDoc.revisions?.length ?? 0) > 0 && (
                <span className="ml-1 text-xs px-1.5 py-0.2 rounded-control bg-primary/10 text-primary font-mono tabular-nums">
                  {activeDoc.revisions?.length}
                </span>
              )}
            </Button>
          )}
          <Button
            size="sm"
            tone="quiet"
            onClick={() => {
              setCitationActiveArticleId(undefined);
              setCitationDialogOpen(true);
            }}
            title="条文・他規程の引用リンク管理"
          >
            <Link2 className="w-3.5 h-3.5" />
            引用リンク
            {activeDoc.citations && activeDoc.citations.length > 0 && (
              <span className="ml-1 text-xs px-1.5 py-0.2 rounded-control bg-primary/10 text-primary font-mono tabular-nums">
                {activeDoc.citations.length}
              </span>
            )}
          </Button>
          <Button
            size="sm"
            tone="quiet"
            onClick={() => setClbKnowledgeOpen(true)}
            title="接続詞・句点・用字・改正方式の実務ルール（条文作成ガイド）"
          >
            <BookOpen className="w-3.5 h-3.5 text-primary" />
            条文作成ガイド
          </Button>

          <span className="hidden sm:inline-block w-px h-4 bg-border mx-0.5" aria-hidden="true" />

          <Button
            size="sm"
            tone="ghost"
            title="初期プリセット規程体系（セキュリティ6規程＋就業規則）へ戻す"
            onClick={handleResetSeed}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            初期セット
          </Button>
          <Button
            size="sm"
            tone="ghost"
            aria-label="実務フローとXML仕様"
            title="実務ワークフローとXML仕様"
            onClick={() => setHelpOpen(true)}
          >
            <HelpCircle className="w-4 h-4" />
          </Button>
        </div>
      </header>

      {/* 2モード + 状態表示 + 作業ダイアログ(精査・確定 / 出力) */}
      <nav
        aria-label="作業モード切替"
        className="shrink-0 border-b border-border bg-surface/80 px-3 sm:px-4 py-1.5 flex flex-wrap items-center gap-2"
      >
        {(
          [
            { id: 'suite' as const, label: '文書一覧', icon: Layers },
            { id: 'edit' as const, label: '執筆', icon: PenLine },
          ]
        ).map((item) => {
          const Icon = item.icon;
          const isActive = activeScreen === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                setOverlay(null);
                setActiveScreen(item.id);
              }}
              className={`px-3 py-1.5 rounded-control text-sm transition-colors cursor-pointer flex items-center gap-1.5 border ${
                isActive
                  ? 'bg-selected text-foreground border-primary border-primary font-semibold'
                  : 'bg-background/60 text-muted border-transparent hover:text-foreground hover:border-border'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {item.label}
            </button>
          );
        })}

        <span
          className={`ml-2 text-xs px-2 py-1 rounded-control font-semibold border ${
            activeDoc.status === 'under_revision'
              ? 'bg-accent/15 text-accent border-accent/30'
              : activeDoc.status === 'repealed'
                ? 'bg-background text-muted border-border'
                : 'bg-valid/10 text-valid border-valid/30'
          }`}
          title="この規程の状態(改正を開始すると「改正中」、確定すると「現行」に戻ります)"
        >
          {activeDoc.status === 'under_revision' ? '改正中' : activeDoc.status === 'repealed' ? '廃止' : '現行'}
        </span>

        <div className="ml-auto flex items-center gap-2">
          <Button
            size="sm"
            tone={overlay === 'review' ? 'primary' : 'quiet'}
            onClick={() => setOverlay('review')}
            title="機械検証と人の判断チェック(旧③ ミス防止・精査)"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            精査・確定
            {reviewAlertCount > 0 ? (
              <span className="text-xs px-1.5 rounded-control font-semibold tabular-nums bg-accent text-primary-foreground">
                {reviewAlertCount}
              </span>
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-valid" />
            )}
          </Button>
          <Button
            size="sm"
            tone={overlay === 'publish' ? 'primary' : 'quiet'}
            onClick={() => setOverlay('publish')}
            title="新旧対照表・清書印刷・AKN XML・JSONバックアップ(旧④ 新旧対照・出力)"
          >
            <GitCompare className="w-3.5 h-3.5" />
            出力
          </Button>
        </div>
      </nav>

      {storageError && (
        <div
          role="alert"
          className="shrink-0 border-b border-accent/40 bg-accent/10 px-4 py-2 text-xs text-foreground flex flex-wrap items-center justify-between gap-2"
        >
          <span className="font-medium text-accent">{storageError}</span>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" tone="quiet" onClick={handleDownloadCorruptedBackup}>
              生データを退避保存
            </Button>
            <Button size="sm" tone="primary" onClick={handleResetSeed}>
              初期セットで上書き復旧
            </Button>
          </div>
        </div>
      )}

      {/* モード: 文書一覧 */}
      {activeScreen === 'suite' && (
        <SuitePortalView
          activeDoc={activeDoc}
          allDocs={documents}
          onSelectDocument={(docId, articleId) => {
            setActiveDocId(docId);
            setSelectedNodeId(articleId ?? null);
          }}
          onOpenAddDialog={(mode) => {
            setAddDialogMode(mode);
            setAddDialogOpen(true);
          }}
          onGoToEdit={() => setActiveScreen('edit')}
          onStartRevisionAndEdit={() => {
            handleStartRevision();
            setActiveScreen('edit');
          }}
          onGoToReview={() => setOverlay('review')}
          onGoToPublish={() => setOverlay('publish')}
          onOpenCitationForDoc={(docId) => {
            setActiveDocId(docId);
            setCitationActiveArticleId(undefined);
            setCitationDialogOpen(true);
          }}
        />
      )}

      {/* Stage 2: 条文執筆・改定ワークスペース (3ペイン) */}
      {activeScreen === 'edit' && (
        <>
          {/* Mobile / Tablet Pane Switcher */}
          <div className="lg:hidden shrink-0 border-b border-border bg-surface px-3 py-1.5 flex gap-1.5">
            {(
              [
                { id: 'outline', label: '条文構成' },
                { id: 'editor', label: '条文エディタ' },
                { id: 'inspector', label: 'プレビュー / 定義 / 体裁' },
              ] as const
            ).map((pane) => (
              <button
                key={pane.id}
                type="button"
                onClick={() => setMobilePane(pane.id)}
                className={`flex-1 py-1.5 text-xs font-medium rounded-control whitespace-nowrap cursor-pointer ${
                  mobilePane === pane.id
                    ? 'bg-selected text-foreground border-primary'
                    : 'text-muted hover:bg-background'
                }`}
              >
                {pane.label}
              </button>
            ))}
          </div>

          {/* Main 3-Pane Stage */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <div
              className={`${
                mobilePane === 'outline' ? 'flex w-full' : 'hidden'
              } lg:flex lg:w-64 xl:w-72 shrink-0 min-h-0 flex-col`}
            >
              <OutlineTree
                doc={activeDoc}
                numbers={numbers}
                issueCounts={issueSummary.byArticle}
                selectedId={selectedNodeId}
                onSelect={(id) => {
                  setSelectedNodeId(id);
                  setMobilePane('editor');
                }}
                onAddContainer={handleAddContainer}
                onAddArticleAtEnd={handleAddArticleAtEnd}
                onInsertBranchAfter={handleInsertBranchAfter}
                onAddSupplProvision={handleAddSupplProvision}
                onAddAppendix={handleAddAppendix}
              />
            </div>

            <div
              className={`${
                mobilePane === 'editor' ? 'flex flex-1' : 'hidden'
              } lg:flex lg:flex-1 min-w-0 min-h-0 flex-col`}
            >
              <StructuredEditor
                doc={activeDoc}
                allDocs={documents}
                numbers={numbers}
                audits={audits}
                selectedId={selectedNodeId}
                onChangeDoc={updateActiveDoc}
                onOpenCitationLink={(artId) => {
                  setCitationActiveArticleId(artId);
                  setCitationDialogOpen(true);
                }}
                onSelectDocument={(docId, articleId) => {
                  setActiveDocId(docId);
                  if (articleId) setSelectedNodeId(articleId);
                }}
                onStartRevision={handleStartRevision}
                onFinalizeRevision={handleFinalizeRevision}
                onOpenRevisionDiff={() => setDiffDialogOpen(true)}
              />
            </div>

            <div
              className={`${
                mobilePane === 'inspector' ? 'flex w-full' : 'hidden'
              } lg:flex lg:w-[430px] xl:w-[490px] shrink-0 min-h-0 flex-col`}
            >
              <RightInspector
                doc={activeDoc}
                allDocs={documents}
                numbers={numbers}
                audits={audits}
                onSelectNode={(nodeId) => {
                  setSelectedNodeId(nodeId);
                  setMobilePane('editor');
                }}
                onChangeDoc={updateActiveDoc}
                onStatus={announce}
                onGoToReview={() => setOverlay('review')}
                selectedNodeId={selectedNodeId}
              />
            </div>
          </div>
        </>
      )}

      {/* 作業ダイアログ: 精査・確定(旧③) / 出力(旧④)。現在の画面の上に重ねて開く */}
      {overlay && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={overlay === 'review' ? '精査・確定' : '出力'}
          className="fixed inset-0 z-40 flex flex-col bg-background"
        >
          <div className="shrink-0 flex items-center justify-between gap-2 border-b border-border bg-surface px-4 py-2">
            <div className="flex items-center gap-1.5">
              <Button size="sm" tone={overlay === 'review' ? 'primary' : 'quiet'} onClick={() => setOverlay('review')}>
                <ShieldAlert className="w-3.5 h-3.5" />
                精査・確定
              </Button>
              <Button size="sm" tone={overlay === 'publish' ? 'primary' : 'quiet'} onClick={() => setOverlay('publish')}>
                <GitCompare className="w-3.5 h-3.5" />
                出力
              </Button>
              <span className="ml-2 text-xs text-muted truncate">{activeDoc.meta.title}</span>
            </div>
            <Button size="sm" tone="quiet" onClick={() => setOverlay(null)}>
              閉じる
            </Button>
          </div>
          <div className="flex-1 min-h-0 overflow-auto flex flex-col">
      {overlay === 'review' && (
        <ReviewGateView
          doc={activeDoc}
          allDocs={documents}
          numbers={numbers}
          onChangeDoc={updateActiveDoc}
          onJumpToArticleInEdit={(articleId) => {
            setSelectedNodeId(articleId);
            setMobilePane('editor');
            setOverlay(null);
            setActiveScreen('edit');
          }}
          onSelectOtherDocumentAndEdit={(docId, articleId) => {
            setActiveDocId(docId);
            setSelectedNodeId(articleId ?? null);
            setMobilePane('editor');
            setOverlay(null);
            setActiveScreen('edit');
          }}
          onBackToEdit={() => setOverlay(null)}
          onProceedToPublish={() => setOverlay('publish')}
          onOpenClbKnowledge={() => setClbKnowledgeOpen(true)}
          onOpenCitationDialog={() => {
            setCitationActiveArticleId(undefined);
            setCitationDialogOpen(true);
          }}
          onStatus={announce}
        />
      )}

      {overlay === 'publish' && (
        <PublishStudioView
          doc={activeDoc}
          numbers={numbers}
          onBackToReview={() => setOverlay('review')}
          onStartRevision={handleStartRevision}
          onFinalizeRevision={handleFinalizeRevision}
          onCreateSnapshot={handleCreateSnapshot}
          onRestoreRevision={handleRestoreRevision}
          onExportJson={handleExportJson}
          onSaveJsonToFile={supportsFileSave() ? handleSaveJsonToFile : undefined}
          onExportSuiteBackup={handleExportSuiteBackup}
          onStatus={announce}
        />
      )}
          </div>
        </div>
      )}

      <DocumentAddDialog
        open={addDialogOpen}
        existingDocs={documents}
        initialMode={addDialogMode}
        onClose={() => setAddDialogOpen(false)}
        onAddDocument={(added, msg) => {
          const res = migrateDocument(added);
          if (!res.ok) {
            announce(res.error);
            return;
          }
          const migrated = res.doc;
          setStorageError(null);
          setDocuments((prev) => [migrated, ...prev]);
          setActiveDocId(migrated.id);
          setSelectedNodeId('doc-meta');
          setMobilePane('editor');
          setActiveScreen('edit');
          announce(msg || `「${migrated.meta.title}」を追加しました。`);
        }}
        onRestoreSuiteBackup={(restoredDocs, msg) => {
          const idMap = new Map<string, string>();
          for (const d of restoredDocs) {
            idMap.set(d.id, makeId('doc'));
          }
          const normalized = restoredDocs.map((d) => ({
            ...d,
            id: idMap.get(d.id) ?? makeId('doc'),
            delegatedFromDocId: d.delegatedFromDocId ? (idMap.get(d.delegatedFromDocId) ?? d.delegatedFromDocId) : undefined,
            delegatedToDocIds: d.delegatedToDocIds?.map((tid) => idMap.get(tid) ?? tid),
          }));
          setStorageError(null);
          setDocuments((prev) => [...normalized, ...prev]);
          if (normalized[0]) {
            setActiveDocId(normalized[0].id);
            setSelectedNodeId('doc-meta');
          }
          setActiveScreen('suite');
          announce(msg || `${normalized.length}件の文書を追加復元しました。`);
        }}
      />

      <CitationLinkDialog
        open={citationDialogOpen}
        onClose={() => setCitationDialogOpen(false)}
        doc={activeDoc}
        allDocs={documents}
        numbers={numbers}
        activeArticleId={citationActiveArticleId}
        onSaveCitation={handleSaveCitation}
        onDeleteCitation={handleDeleteCitation}
      />

      <RevisionDiffDialog
        open={diffDialogOpen}
        onClose={() => setDiffDialogOpen(false)}
        currentDoc={activeDoc}
        onRestoreRevision={handleRestoreRevision}
        onCreateSnapshot={handleCreateSnapshot}
        onDeleteRevision={handleDeleteRevision}
      />

      <HelpSyntaxDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

      <ClbKnowledgeDialog
        open={clbKnowledgeOpen}
        onClose={() => setClbKnowledgeOpen(false)}
      />
    </div>
  );
}
