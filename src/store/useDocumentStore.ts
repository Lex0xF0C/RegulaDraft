import { useEffect, useMemo, useRef, useState } from 'react';
import { createSeedDocuments } from '../data/seedDocuments';
import type { CustomCitationLink, DocumentRevision, LegalDocument } from '../types/legal';
import {
  createIndexedDbBackend,
  createLocalStorageBackend,
  createSaver,
} from '../utils/docStorage';
import { migrateDocument, migrateDocumentCollection } from '../utils/migration';
import { applyAutoSnapshot } from '../utils/revisions';

export const STORAGE_KEY = 'lexstudio_documents_v5';
const ACTIVE_DOC_KEY = 'lexstudio_active_doc_v5';

export interface InitialLoadResult {
  docs: LegalDocument[];
  storageError: string | null;
  migratedCount: number;
  /** 破損時の退避ダウンロード用に、読み込んだ生の保存データを保持する */
  rawText: string;
}

export const legacyBackend = createLocalStorageBackend();
export const primaryBackend = createIndexedDbBackend();

export function buildInitialState(raw: string | null): InitialLoadResult {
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

/**
 * 文書集合・保存・版管理(スナップショット/復元/改正開始・確定)・引用リンクの状態。
 * 画面(どの画面を開くか、選択ノード、ダイアログ)の状態は含めない。
 */
export function useDocumentStore(initialState: InitialLoadResult) {
  const [documents, setDocuments] = useState<LegalDocument[]>(initialState.docs);
  const [storageError, setStorageError] = useState<string | null>(initialState.storageError);
  const [activeDocId, setActiveDocId] = useState<string>(() => loadActiveDocId(initialState.docs));
  const [statusMessage, setStatusMessage] = useState<string>(() =>
    initialState.migratedCount > 0
      ? `保存データを現行スキーマへ自動マイグレーションしました（${initialState.migratedCount}件）。`
      : ''
  );

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? documents[0],
    [documents, activeDocId]
  );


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
    // 300条規模では全文のJSON化と保存が重いので、入力が止まって0.4秒後にまとめて保存する。
    // タブを隠す・閉じるときは即座に保存する(取りこぼし防止)。
    const flush = () => {
      window.clearTimeout(timer);
      void saverRef.current?.save(JSON.stringify(documents));
      dirty = false;
    };
    let dirty = true;
    const timer = window.setTimeout(flush, 400);
    const onHide = () => {
      if (dirty) flush();
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      // 次の変更で再実行される前に未保存分があれば、次の保存にまとまるので何もしない
    };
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
    delete cloned.annotations;
    delete cloned.approvals;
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

  /** 保存済みの版を本人の操作で削除する(自動では消さない)。承認記録が指す版は消せない。 */
  const handleDeleteRevision = (revisionId: string) => {
    if ((activeDoc.approvals ?? []).some((a) => a.revisionId === revisionId)) {
      announce('承認記録が指している版は削除できません。');
      return;
    }
    updateActiveDoc((prev) => ({
      ...prev,
      revisions: (prev.revisions || []).filter((r) => r.id !== revisionId),
      updatedAt: new Date().toISOString(),
    }));
    announce('版を削除しました。');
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
        // 注釈・承認は版の復元で失わない(別の層)
        annotations: prev.annotations,
        approvals: prev.approvals,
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

  return {
    documents,
    setDocuments,
    storageError,
    setStorageError,
    activeDocId,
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
  };
}
