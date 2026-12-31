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
import { useEffect, useMemo, useRef, useState } from 'react';
import { CitationLinkDialog } from './components/CitationLinkDialog';
import { ClbKnowledgeDialog } from './components/ClbKnowledgeDialog';
import { type AddDocumentMode, DocumentAddDialog } from './components/DocumentAddDialog';
import { RevisionDiffDialog } from './components/RevisionDiffDialog';
import { HelpSyntaxDialog } from './components/HelpSyntaxDialog';
import { OutlineTree } from './components/OutlineTree';
import { PublishStudioView } from './components/PublishStudioView';
import { ReviewGateView } from './components/ReviewGateView';
import { RightInspector } from './components/RightInspector';
import { StructuredEditor } from './components/StructuredEditor';
import { SuitePortalView } from './components/SuitePortalView';
import { Button, selectClassName } from './components/ui';
import { applyAutoSnapshot } from './utils/revisions';
import {
  createIndexedDbBackend,
  createLocalStorageBackend,
  createSaver,
  loadStoredRaw,
} from './utils/docStorage';
import { createSeedDocuments } from './data/seedDocuments';
import type {
  ContainerLevel,
  CustomCitationLink,
  DocumentRevision,
  LegalDocument,
  ProvisionNode,
} from './types/legal';
import { runClbAudit } from './utils/clbAdvisor';
import { runMistakePreventionAudit } from './utils/mistakePrevention';
import { computeDocumentNumbers } from './utils/numbering';
import { buildSuiteBackupPayload, migrateDocument, migrateDocumentCollection } from './utils/migration';
import { runDocumentAudit } from './utils/xmlAudit';

type AppScreen = 'suite' | 'edit' | 'review' | 'publish';

const STORAGE_KEY = 'lexstudio_documents_v5';
const ACTIVE_DOC_KEY = 'lexstudio_active_doc_v5';

interface InitialLoadResult {
  docs: LegalDocument[];
  storageError: string | null;
  migratedCount: number;
  /** 破損時の退避ダウンロード用に、読み込んだ生の保存データを保持する */
  rawText: string;
}

const legacyBackend = createLocalStorageBackend();
const primaryBackend = createIndexedDbBackend();

function buildInitialState(raw: string | null): InitialLoadResult {
  const rawText = raw ?? '';
  try {
    if (!raw) {
      const seeds = createSeedDocuments();
      const res = migrateDocumentCollection(seeds);
      return {
        docs: res.ok ? res.docs : seeds,
        storageError: null,
        migratedCount: 0,
        rawText,
      };
    }
    const parsed: unknown = JSON.parse(raw);
    const res = migrateDocumentCollection(parsed);
    if (res.ok) {
      return {
        docs: res.docs,
        storageError: null,
        migratedCount: res.migratedCount,
        rawText,
      };
    }
    const seeds = createSeedDocuments();
    const seedRes = migrateDocumentCollection(seeds);
    return {
      docs: seedRes.ok ? seedRes.docs : seeds,
      storageError: res.error,
      migratedCount: 0,
      rawText,
    };
  } catch {
    const seeds = createSeedDocuments();
    const seedRes = migrateDocumentCollection(seeds);
    return {
      docs: seedRes.ok ? seedRes.docs : seeds,
      storageError:
        'ブラウザ保存データの JSON 読み込みに失敗しました。既存データ保護のため自動保存を一時停止しています。',
      migratedCount: 0,
      rawText,
    };
  }
}

function loadActiveDocId(docs: LegalDocument[]): string {
  try {
    const saved = localStorage.getItem(ACTIVE_DOC_KEY);
    if (saved && docs.some((d) => d.id === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return docs[0]?.id ?? '';
}

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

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
  const [documents, setDocuments] = useState<LegalDocument[]>(initialState.docs);
  const [storageError, setStorageError] = useState<string | null>(initialState.storageError);
  const [activeDocId, setActiveDocId] = useState<string>(() => loadActiveDocId(initialState.docs));
  const [activeScreen, setActiveScreen] = useState<AppScreen>('suite');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<'outline' | 'editor' | 'inspector'>('editor');
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [addDialogMode, setAddDialogMode] = useState<AddDocumentMode>('text_import');
  const [helpOpen, setHelpOpen] = useState(false);
  const [diffDialogOpen, setDiffDialogOpen] = useState(false);
  const [citationDialogOpen, setCitationDialogOpen] = useState(false);
  const [citationActiveArticleId, setCitationActiveArticleId] = useState<string | undefined>(undefined);
  const [clbKnowledgeOpen, setClbKnowledgeOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>(() =>
    initialState.migratedCount > 0
      ? `保存データを現行スキーマへ自動マイグレーションしました（${initialState.migratedCount}件）。`
      : ''
  );

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? documents[0],
    [documents, activeDocId]
  );

  const numbers = useMemo(() => computeDocumentNumbers(activeDoc), [activeDoc]);

  const reviewAlertCount = useMemo(() => {
    const prevIssues = runMistakePreventionAudit(activeDoc, numbers, documents).issues;
    const prevErrWarn = prevIssues.filter(
      (i) => i.severity === 'error' || i.severity === 'warning'
    ).length;
    const clbWarn = runClbAudit(activeDoc, numbers).filter(
      (i) => i.severity === 'warning'
    ).length;
    const auditErrWarn = runDocumentAudit(activeDoc, numbers).filter(
      (i) => i.severity === 'error' || i.severity === 'warning'
    ).length;
    return prevErrWarn + clbWarn + auditErrWarn;
  }, [activeDoc, numbers, documents]);

  const saverRef = useRef<ReturnType<typeof createSaver> | null>(null);
  if (!saverRef.current) {
    saverRef.current = createSaver(primaryBackend, legacyBackend, STORAGE_KEY, (r) => {
      if (!r.ok) {
        setStatusMessage('ブラウザ保存容量の上限により自動保存できませんでした。JSONバックアップを保存してください。');
      } else if (r.where === 'legacy' && r.error) {
        setStatusMessage('IndexedDB へ保存できなかったため、従来の保存領域(localStorage)へ退避保存しました。');
      }
    });
  }

  useEffect(() => {
    if (storageError) {
      // 破損データが残っている間は、復旧可能な既存データを上書きしない
      return;
    }
    void saverRef.current?.save(JSON.stringify(documents));
  }, [documents, storageError]);

  useEffect(() => {
    if (storageError) return;
    try {
      if (activeDoc?.id) {
        localStorage.setItem(ACTIVE_DOC_KEY, activeDoc.id);
      }
    } catch {
      // ignore
    }
  }, [activeDoc?.id, storageError]);

  const announce = (msg: string) => {
    setStatusMessage(msg);
  };

  const updateActiveDoc = (updater: (prev: LegalDocument) => LegalDocument) => {
    setDocuments((prevDocs) =>
      prevDocs.map((d) => (d.id === activeDoc.id ? applyAutoSnapshot(d, updater(d)) : d))
    );
  };

  const handleSaveCitation = (citation: CustomCitationLink) => {
    updateActiveDoc((prev) => {
      const existing = prev.citations || [];
      const idx = existing.findIndex((c) => c.id === citation.id);
      const updated =
        idx >= 0
          ? existing.map((c, i) => (i === idx ? citation : c))
          : [...existing, citation];
      return {
        ...prev,
        citations: updated,
        updatedAt: new Date().toISOString(),
      };
    });
    announce('条項・規程の引用リンクを登録しました。');
  };

  const handleDeleteCitation = (citationId: string) => {
    updateActiveDoc((prev) => ({
      ...prev,
      citations: (prev.citations || []).filter((c) => c.id !== citationId),
      updatedAt: new Date().toISOString(),
    }));
    announce('引用リンクを解除しました。');
  };

  const createDocumentSnapshot = (source: LegalDocument): LegalDocument => {
    const cloned = JSON.parse(JSON.stringify(source)) as LegalDocument;
    delete cloned.revisions;
    return cloned;
  };

  const handleCreateSnapshot = (name: string, note?: string) => {
    const newRev: DocumentRevision = {
      id: `rev_${Date.now()}`,
      revisionName: name,
      createdAt: new Date().toISOString(),
      note,
      snapshot: createDocumentSnapshot(activeDoc),
    };
    updateActiveDoc((prev) => ({
      ...prev,
      revisions: [newRev, ...(prev.revisions || [])],
      updatedAt: new Date().toISOString(),
    }));
    announce(`新版スナップショット「${name}」を履歴に記録しました。`);
  };

  const handleRestoreRevision = (revision: DocumentRevision) => {
    const res = migrateDocument(revision.snapshot);
    if (!res.ok) {
      announce(`履歴の復元に失敗しました: ${res.error}`);
      return;
    }
    const restoredDoc = res.doc;
    updateActiveDoc((prev) => {
      const autoSnapshot: DocumentRevision = {
        id: `rev_${Date.now()}_before_restore`,
        revisionName: `復元直前バックアップ (${new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })})`,
        createdAt: new Date().toISOString(),
        note: `版「${revision.revisionName}」への復元直前の状態`,
        snapshot: createDocumentSnapshot(prev),
      };
      return {
        ...restoredDoc,
        id: prev.id,
        revisions: [autoSnapshot, ...(prev.revisions || [])],
        updatedAt: new Date().toISOString(),
      };
    });
    announce(`版「${revision.revisionName}」の状態に復元しました。`);
  };

  const handleStartRevision = () => {
    const today = new Date().toISOString().slice(0, 10);
    const baselineName = `現行版（${today} 改正前）`;
    const baselineSnapshot: DocumentRevision = {
      id: `rev_${Date.now()}`,
      revisionName: baselineName,
      createdAt: new Date().toISOString(),
      note: '改正作業開始時に自動保存された現行基準版',
      kind: 'milestone',
      snapshot: createDocumentSnapshot(activeDoc),
    };
    updateActiveDoc((prev) => ({
      ...prev,
      status: 'under_revision',
      revisions: [baselineSnapshot, ...(prev.revisions || [])],
      updatedAt: new Date().toISOString(),
    }));
    announce(`現行版を「${baselineName}」として保存し、改正案の編集を開始しました。`);
  };

  const handleFinalizeRevision = () => {
    const today = new Date().toISOString().slice(0, 10);
    const finalizedName = `改正確定版（${today}）`;
    updateActiveDoc((prev) => {
      const nextDoc: LegalDocument = {
        ...prev,
        status: 'active',
        updatedAt: new Date().toISOString(),
      };
      const finalizedSnapshot: DocumentRevision = {
        id: `rev_${Date.now()}`,
        revisionName: finalizedName,
        createdAt: new Date().toISOString(),
        note: '改正作業を確定し現行規程化',
        kind: 'milestone',
        snapshot: createDocumentSnapshot(nextDoc),
      };
      return {
        ...nextDoc,
        revisions: [finalizedSnapshot, ...(prev.revisions || [])],
      };
    });
    announce(`改正を確定し「現行規程」へ切り替えました（${finalizedName} を保存）。`);
  };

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
            title="① 規程一覧・体系ポータルへ戻る"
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
          {(activeScreen === 'edit' || activeScreen === 'review') && (
            <Button
              size="sm"
              tone="quiet"
              onClick={() => setDiffDialogOpen(true)}
              title="版の履歴と、任意の版との新旧対照（差分）を開く"
            >
              <GitCompare className="w-3.5 h-3.5 text-primary" />
              版・比較
              {(activeDoc.revisions?.length ?? 0) > 0 && (
                <span className="ml-1 text-xs px-1.5 py-0.2 rounded bg-primary/10 text-primary font-mono tabular-nums">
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
              <span className="ml-1 text-xs px-1.5 py-0.2 rounded bg-primary/10 text-primary font-mono tabular-nums">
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

      {/* 4-Stage Workflow Stepper */}
      <nav
        aria-label="作業ステージ切替"
        className="shrink-0 border-b border-border bg-surface/80 px-3 sm:px-4 py-1.5 flex items-center gap-1 overflow-x-auto"
      >
        {(
          [
            {
              id: 'suite' as const,
              step: '1',
              label: '規程一覧・体系',
              desc: '全体俯瞰・新規/取込',
              icon: Layers,
            },
            {
              id: 'edit' as const,
              step: '2',
              label: '条文執筆・改定',
              desc: '条項編集・定義語・プレビュー',
              icon: PenLine,
            },
            {
              id: 'review' as const,
              step: '3',
              label: 'ミス防止・精査',
              desc: '機械検証・人の判断チェック',
              icon: ShieldAlert,
            },
            {
              id: 'publish' as const,
              step: '4',
              label: '新旧対照・出力',
              desc: '対照表・清書・AKN XML',
              icon: GitCompare,
            },
          ]
        ).map((item, idx) => {
          const Icon = item.icon;
          const isActive = activeScreen === item.id;
          return (
            <div key={item.id} className="flex items-center gap-1 shrink-0">
              {idx > 0 && (
                <ChevronRight className="w-3.5 h-3.5 text-muted/60 shrink-0 hidden sm:block" />
              )}
              <button
                type="button"
                aria-current={isActive ? 'step' : undefined}
                onClick={() => setActiveScreen(item.id)}
                className={`px-2.5 py-1.5 rounded-control text-xs transition-colors cursor-pointer flex items-center gap-1.5 border ${
                  isActive
                    ? 'bg-primary text-primary-foreground border-primary font-semibold'
                    : 'bg-background/60 text-muted border-transparent hover:text-foreground hover:border-border'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-control text-xs font-semibold tabular-nums inline-flex items-center justify-center ${
                    isActive
                      ? 'bg-primary-foreground/20 text-primary-foreground'
                      : 'bg-surface border border-border text-foreground'
                  }`}
                >
                  {item.step}
                </span>
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="whitespace-nowrap">{item.label}</span>
                <span
                  className={`hidden xl:inline text-xs font-normal ${
                    isActive ? 'text-primary-foreground/80' : 'text-muted'
                  }`}
                >
                  — {item.desc}
                </span>

                {/* Dynamic Contextual Badges */}
                {item.id === 'edit' && activeDoc.status === 'under_revision' && (
                  <span
                    className={`text-xs px-1.5 py-0 rounded-control font-semibold ${
                      isActive
                        ? 'bg-primary-foreground/20 text-primary-foreground'
                        : 'bg-accent/15 text-accent'
                    }`}
                  >
                    改正中
                  </span>
                )}
                {item.id === 'review' && (
                  reviewAlertCount > 0 ? (
                    <span
                      className={`text-xs px-1.5 py-0 rounded-control font-semibold tabular-nums ${
                        isActive
                          ? 'bg-primary-foreground/20 text-primary-foreground'
                          : 'bg-accent text-primary-foreground'
                      }`}
                    >
                      {reviewAlertCount}
                    </span>
                  ) : (
                    <CheckCircle2
                      className={`w-3.5 h-3.5 ${
                        isActive ? 'text-primary-foreground' : 'text-valid'
                      }`}
                    />
                  )
                )}
                {item.id === 'publish' &&
                  activeDoc.revisions &&
                  activeDoc.revisions.length > 0 && (
                    <span
                      className={`text-xs px-1.5 py-0 rounded-control font-mono tabular-nums ${
                        isActive
                          ? 'bg-primary-foreground/20 text-primary-foreground'
                          : 'bg-primary/10 text-primary'
                      }`}
                    >
                      {activeDoc.revisions.length}
                    </span>
                  )}
              </button>
            </div>
          );
        })}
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

      {/* Stage 1: 規程一覧・体系ポータル */}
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
          onGoToReview={() => setActiveScreen('review')}
          onGoToPublish={() => setActiveScreen('publish')}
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
                    ? 'bg-primary text-primary-foreground'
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
                onSelectNode={(nodeId) => {
                  setSelectedNodeId(nodeId);
                  setMobilePane('editor');
                }}
                onChangeDoc={updateActiveDoc}
                onStatus={announce}
                onGoToReview={() => setActiveScreen('review')}
              />
            </div>
          </div>
        </>
      )}

      {/* Stage 3: ミス防止・精査ゲート */}
      {activeScreen === 'review' && (
        <ReviewGateView
          doc={activeDoc}
          allDocs={documents}
          numbers={numbers}
          onChangeDoc={updateActiveDoc}
          onJumpToArticleInEdit={(articleId) => {
            setSelectedNodeId(articleId);
            setMobilePane('editor');
            setActiveScreen('edit');
          }}
          onSelectOtherDocumentAndEdit={(docId, articleId) => {
            setActiveDocId(docId);
            setSelectedNodeId(articleId ?? null);
            setMobilePane('editor');
            setActiveScreen('edit');
          }}
          onBackToEdit={() => setActiveScreen('edit')}
          onProceedToPublish={() => setActiveScreen('publish')}
          onOpenClbKnowledge={() => setClbKnowledgeOpen(true)}
          onOpenCitationDialog={() => {
            setCitationActiveArticleId(undefined);
            setCitationDialogOpen(true);
          }}
          onStatus={announce}
        />
      )}

      {/* Stage 4: 新旧対照・公開出力スタジオ */}
      {activeScreen === 'publish' && (
        <PublishStudioView
          doc={activeDoc}
          numbers={numbers}
          onBackToReview={() => setActiveScreen('review')}
          onStartRevision={handleStartRevision}
          onFinalizeRevision={handleFinalizeRevision}
          onCreateSnapshot={handleCreateSnapshot}
          onRestoreRevision={handleRestoreRevision}
          onExportJson={handleExportJson}
          onExportSuiteBackup={handleExportSuiteBackup}
          onStatus={announce}
        />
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
      />

      <HelpSyntaxDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

      <ClbKnowledgeDialog
        open={clbKnowledgeOpen}
        onClose={() => setClbKnowledgeOpen(false)}
      />
    </div>
  );
}
