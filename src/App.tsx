import { GitCompare, ShieldAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CitationLinkDialog } from './components/CitationLinkDialog';
import { ClbKnowledgeDialog } from './components/ClbKnowledgeDialog';
import { type AddDocumentMode, DocumentAddDialog } from './components/DocumentAddDialog';
import { saveJsonToFile, supportsFileSave } from './utils/fileSave';
import { RevisionDiffDialog } from './components/RevisionDiffDialog';
import { HelpSyntaxDialog } from './components/HelpSyntaxDialog';
import { editorBridge, editorMenuItems, useEditorBridge } from './editor/editorBridge';
import { revisionMark } from './utils/revisions';
import { MenuBar, type MenuDef } from './components/MenuBar';
import { RegulationSuiteDashboard } from './components/RegulationSuiteDashboard';
import { PaneSplitter } from './components/PaneSplitter';
import { StatusBar } from './components/StatusBar';
import { ToolBar } from './components/ToolBar';
import { OutlineTree } from './components/OutlineTree';
import { PublishStudioView } from './components/PublishStudioView';
import { ReviewGateView } from './components/ReviewGateView';
import { RightInspector } from './components/RightInspector';
import { StructuredEditor } from './components/StructuredEditor';
import { SuitePortalView } from './components/SuitePortalView';
import { Button } from './components/ui';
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
import { analyzeRegulationSuite } from './utils/suiteGraph';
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
  const [openMetaSignal, setOpenMetaSignal] = useState(0);
  const [styleDialogOpen, setStyleDialogOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const suiteSummary = useMemo(() => analyzeRegulationSuite(documents).stats, [documents]);
  // ペイン幅(左のアウトライン・右のインスペクタ)。境をドラッグして変え、この端末に保存する
  const [paneW, setPaneW] = useState<{ outline: number; inspector: number }>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('reguladraft_pane_widths') ?? '');
      if (typeof v.outline === 'number' && typeof v.inspector === 'number') return v;
    } catch {
      // 既定値を使う
    }
    return { outline: 256, inspector: 400 };
  });
  useEffect(() => {
    try {
      localStorage.setItem('reguladraft_pane_widths', JSON.stringify(paneW));
    } catch {
      // 保存できなくても動作には影響しない
    }
  }, [paneW]);
  const bridge = useEditorBridge();
  // 規程を切り替えたら、変更マークの基準の版の選択を外す
  useEffect(() => editorBridge.setBaseline(''), [activeDoc.id]);
  const editorItems = editorMenuItems(activeScreen === 'edit' ? bridge.commands : null, activeScreen === 'edit' ? bridge.caps : null);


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

  const openAddDialog = (mode: AddDocumentMode) => {
    setAddDialogMode(mode);
    setAddDialogOpen(true);
  };
  const confirmResetSeed = () => {
    if (window.confirm('全データを初期の規程体系(セキュリティ6規程+就業規則)に置き換えます。いまの文書はすべて失われます。よろしいですか?')) {
      handleResetSeed();
    }
  };
  const menus: MenuDef[] = [
    {
      id: 'file',
      label: 'ファイル',
      items: [
        { label: '新規・取込…', onSelect: () => openAddDialog('new_draft') },
        { label: '規程情報…', onSelect: () => { setActiveScreen('edit'); setMobilePane('editor'); setOpenMetaSignal((n) => n + 1); } },
        { type: 'separator' },
        { label: 'JSONバックアップ(この規程)', onSelect: handleExportJson },
        { label: '全件バックアップ', onSelect: handleExportSuiteBackup },
        { type: 'separator' },
        { label: '書き出し・印刷…', onSelect: () => setOverlay('publish') },
        { type: 'separator' },
        { label: '初期セットに戻す…', onSelect: confirmResetSeed },
      ],
    },
    { id: 'edit', label: '編集', items: editorItems.edit },
    {
      id: 'insert',
      label: '挿入',
      items: [
        ...editorItems.insert,
        { type: 'separator' },
        { label: '条を末尾に追加', onSelect: () => { setActiveScreen('edit'); handleAddArticleAtEnd(); } },
        { label: '章を追加', onSelect: () => { setActiveScreen('edit'); handleAddContainer('chapter'); } },
        { label: '節を追加', onSelect: () => { setActiveScreen('edit'); handleAddContainer('section'); } },
        { label: '附則を追加', onSelect: () => { setActiveScreen('edit'); handleAddSupplProvision(); } },
        { label: '別表を追加', onSelect: () => { setActiveScreen('edit'); handleAddAppendix(); } },
        { type: 'separator' },
        { label: '引用リンク…', onSelect: () => { setCitationActiveArticleId(undefined); setCitationDialogOpen(true); } },
      ],
    },
    {
      id: 'format',
      label: '書式',
      items: [{ label: '番号と字下げ…', disabled: activeScreen !== 'edit', onSelect: () => setStyleDialogOpen(true) }],
    },
    {
      id: 'view',
      label: '表示',
      items: [
        { label: '文書一覧', checked: activeScreen === 'suite', onSelect: () => { setOverlay(null); setActiveScreen('suite'); } },
        { label: '執筆', checked: activeScreen === 'edit', onSelect: () => { setOverlay(null); setActiveScreen('edit'); } },
        { label: '依存関係グラフ…', onSelect: () => { setOverlay(null); setActiveScreen('suite'); setGraphOpen(true); } },
        { type: 'separator' },
        { label: '変更箇所を表示しない', disabled: (activeDoc.revisions?.length ?? 0) === 0, checked: bridge.baselineRevId === '', onSelect: () => editorBridge.setBaseline('') },
        ...(activeDoc.revisions ?? []).map((r) => ({
          label: `変更箇所を表示: ${revisionMark(r)} ${r.revisionName}`,
          checked: bridge.baselineRevId === r.id,
          onSelect: () => { setActiveScreen('edit'); editorBridge.setBaseline(r.id); },
        })),
      ],
    },
    {
      id: 'tools',
      label: 'ツール',
      items: [
        { label: '精査・確定…', onSelect: () => setOverlay('review') },
        { label: '版の履歴と比較…', onSelect: () => setDiffDialogOpen(true) },
        { label: '改正を開始…', disabled: (activeDoc.status || 'active') !== 'active', onSelect: () => { handleStartRevision(); setActiveScreen('edit'); } },
      ],
    },
    {
      id: 'help',
      label: 'ヘルプ',
      items: [
        { label: '条文作成ガイド', onSelect: () => setClbKnowledgeOpen(true) },
        { label: '実務フローとXML仕様', onSelect: () => setHelpOpen(true) },
      ],
    },
  ];

  return (
    <div className="h-dvh flex flex-col bg-background text-foreground">
      <MenuBar menus={menus} />
      <ToolBar
        documents={documents}
        activeDocId={activeDoc.id}
        screen={activeScreen}
        reviewOpen={overlay === 'review'}
        publishOpen={overlay === 'publish'}
        onSelectDoc={(id) => {
          setActiveDocId(id);
          setSelectedNodeId(null);
        }}
        onSetScreen={(sc) => {
          setOverlay(null);
          setActiveScreen(sc);
        }}
        onNewDoc={() => openAddDialog('new_draft')}
        editor={activeScreen === 'edit' ? { commands: bridge.commands, caps: bridge.caps } : null}
        onAddArticle={() => {
          setActiveScreen('edit');
          handleAddArticleAtEnd();
        }}
        onOpenReview={() => setOverlay('review')}
        onOpenPublish={() => setOverlay('publish')}
      />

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
          onOpenGraph={() => setGraphOpen(true)}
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
                { id: 'inspector', label: '右パネル' },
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
              } lg:flex lg:w-[var(--outline-w)] shrink-0 min-h-0 flex-col`}
              style={{ ['--outline-w' as string]: `${paneW.outline}px` }}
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

            <PaneSplitter label="条文構成の幅" width={paneW.outline} min={180} max={480} side="left" onChange={(w) => setPaneW((p) => ({ ...p, outline: w }))} />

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
                onStatus={announce}
                openMetaSignal={openMetaSignal}
              />
            </div>

            <PaneSplitter label="右パネルの幅" width={paneW.inspector} min={300} max={720} side="right" onChange={(w) => setPaneW((p) => ({ ...p, inspector: w }))} />

            <div
              className={`${
                mobilePane === 'inspector' ? 'flex w-full' : 'hidden'
              } lg:flex lg:w-[var(--inspector-w)] shrink-0 min-h-0 flex-col`}
              style={{ ['--inspector-w' as string]: `${paneW.inspector}px` }}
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
                styleDialogOpen={styleDialogOpen}
                onCloseStyleDialog={() => setStyleDialogOpen(false)}
              />
            </div>
          </div>
        </>
      )}

      {/* 作業ダイアログ: 精査・確定(旧③) / 出力(旧④)。タイトルバー付き。左に項目、右に中身 */}
      {overlay && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-foreground/30 p-3 sm:p-6" onClick={() => setOverlay(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={overlay === 'review' ? '精査・確定' : '出力'}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !(e.target as HTMLElement).closest?.('[role=dialog][aria-modal] [role=dialog][aria-modal]')) setOverlay(null);
            }}
            className="flex flex-col w-full max-w-7xl h-full max-h-[94vh] bg-background border border-border shadow-xl"
          >
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-border bg-surface px-3 h-9">
              <div className="flex items-center gap-2 min-w-0 text-sm">
                <span className="font-semibold">{overlay === 'review' ? '精査・確定' : '出力'}</span>
                <span className="text-muted truncate">— {activeDoc.meta.title}</span>
              </div>
              <Button size="sm" tone="ghost" aria-label="閉じる" onClick={() => setOverlay(null)}>
                ✕
              </Button>
            </div>
            <div className="flex-1 min-h-0 flex">
              <nav aria-label="作業の項目" className="w-36 shrink-0 bg-surface border-r border-border py-2 text-sm">
                {([
                  { id: 'review' as const, label: '精査・確定', icon: ShieldAlert },
                  { id: 'publish' as const, label: '出力', icon: GitCompare },
                ]).map((it) => {
                  const Icon = it.icon;
                  const on = overlay === it.id;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      aria-current={on ? 'page' : undefined}
                      onClick={() => setOverlay(it.id)}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer ${on ? 'bg-selected font-semibold' : 'hover:bg-background'}`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {it.label}
                    </button>
                  );
                })}
              </nav>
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

      {graphOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-foreground/30 p-4" onClick={() => setGraphOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="依存関係グラフ" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') setGraphOpen(false); }} className="flex flex-col w-full max-w-6xl h-[90vh] bg-surface border border-border shadow-xl">
            <div className="shrink-0 flex items-center justify-between px-4 py-2 border-b border-border bg-background">
              <h2 className="text-sm font-semibold">依存関係グラフ・系統別の階層</h2>
              <Button size="sm" tone="quiet" onClick={() => setGraphOpen(false)}>閉じる</Button>
            </div>
            <div className="flex-1 min-h-0 overflow-auto p-4">
              <RegulationSuiteDashboard
                activeDoc={activeDoc}
                allDocs={documents}
                onSelectDocument={(docId, articleId) => {
                  setActiveDocId(docId);
                  setSelectedNodeId(articleId ?? null);
                  setGraphOpen(false);
                  if (articleId) setActiveScreen('edit');
                }}
                onOpenCitationForDoc={(docId) => {
                  setActiveDocId(docId);
                  setCitationActiveArticleId(undefined);
                  setCitationDialogOpen(true);
                }}
              />
            </div>
          </div>
        </div>
      )}

      <HelpSyntaxDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

      <ClbKnowledgeDialog
        open={clbKnowledgeOpen}
        onClose={() => setClbKnowledgeOpen(false)}
      />

      <StatusBar
        doc={activeDoc}
        positionLabel={activeScreen === 'edit' ? (bridge.caps?.positionLabel ?? (selectedNodeId ? (numbers.get(selectedNodeId)?.displayLabel ?? null) : null)) : null}
        errors={issueSummary.errors}
        warnings={issueSummary.warnings}
        message={statusMessage}
        suiteSummary={activeScreen === 'suite' ? `文書${documents.length}件・系統${suiteSummary.systemCount}・委任${suiteSummary.delegationCount}・引用${suiteSummary.citationCount}` : undefined}
        storageError={!!storageError}
        onOpenReview={() => setOverlay('review')}
      />
    </div>
  );
}
