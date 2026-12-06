/**
 * 規程データの永続化アダプタ(段階E)。
 * - 既定は IndexedDB(容量が大きく、版履歴が増えても安全)。
 * - 旧 localStorage のデータは初回起動時に IndexedDB へ移行する。移行後の読み戻し一致を確認できた場合のみ
 *   旧キーを削除し、確認できなければ旧データを残す(データ損失防止)。
 * - IndexedDB が使えない環境では localStorage にフォールバックする。
 * 保存形式は従来どおり「規程コレクションの JSON 文字列」で、マイグレーション処理は変更しない。
 */

export interface KvBackend {
  readonly name: 'indexeddb' | 'localstorage' | string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export function createLocalStorageBackend(): KvBackend {
  return {
    name: 'localstorage',
    async get(key) {
      return localStorage.getItem(key);
    },
    async set(key, value) {
      localStorage.setItem(key, value);
    },
    async remove(key) {
      localStorage.removeItem(key);
    },
  };
}

const IDB_NAME = 'reguladraft';
const IDB_STORE = 'kv';

export function createIndexedDbBackend(): KvBackend | null {
  if (typeof indexedDB === 'undefined') return null;
  let dbPromise: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB を開けません'));
        req.onblocked = () => reject(new Error('IndexedDB がブロックされています'));
      });
    }
    return dbPromise;
  };
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, mode);
      const req = fn(tx.objectStore(IDB_STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB トランザクション失敗'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB トランザクション中断'));
    });
  };
  return {
    name: 'indexeddb',
    async get(key) {
      const v = await run<unknown>('readonly', (s) => s.get(key));
      return typeof v === 'string' ? v : null;
    },
    async set(key, value) {
      await run('readwrite', (s) => s.put(value, key));
    },
    async remove(key) {
      await run('readwrite', (s) => s.delete(key));
    },
  };
}

export type StoredSource = 'primary' | 'legacy' | 'none';

export interface LoadedRaw {
  raw: string | null;
  source: StoredSource;
}

/** 主保存先(IndexedDB)を優先して読み、無ければ旧 localStorage を読む。 */
export async function loadStoredRaw(
  primary: KvBackend | null,
  legacy: KvBackend,
  key: string
): Promise<LoadedRaw> {
  if (primary) {
    try {
      const v = await primary.get(key);
      if (v !== null) return { raw: v, source: 'primary' };
    } catch {
      // 主保存先が読めない場合は旧保存先へフォールバック
    }
  }
  try {
    const v = await legacy.get(key);
    if (v !== null) return { raw: v, source: 'legacy' };
  } catch {
    // ignore
  }
  return { raw: null, source: 'none' };
}

export interface SaveOutcome {
  ok: boolean;
  where: 'primary' | 'legacy' | 'none';
  error?: string;
}

/**
 * 直列化・最新値優先の保存キュー。連続した編集でも書込み順序が入れ替わらず、
 * 書込み中に来た更新は最後の1件だけを書く。
 */
export function createSaver(
  primary: KvBackend | null,
  legacy: KvBackend,
  key: string,
  onResult?: (r: SaveOutcome) => void
) {
  let pending: string | null = null;
  let running = false;
  let legacyCleared = false;

  const writeOnce = async (value: string): Promise<SaveOutcome> => {
    if (primary) {
      try {
        await primary.set(key, value);
        if (!legacyCleared) {
          // 読み戻しが一致した場合のみ、旧データを削除して容量を解放する
          const back = await primary.get(key);
          if (back === value) {
            try {
              await legacy.remove(key);
            } catch {
              // 削除に失敗しても保存自体は成功
            }
            legacyCleared = true;
          }
        }
        return { ok: true, where: 'primary' };
      } catch (e) {
        // 主保存先に失敗した場合は旧保存先へ退避保存を試みる
        try {
          await legacy.set(key, value);
          return { ok: true, where: 'legacy', error: e instanceof Error ? e.message : String(e) };
        } catch (e2) {
          return { ok: false, where: 'none', error: e2 instanceof Error ? e2.message : String(e2) };
        }
      }
    }
    try {
      await legacy.set(key, value);
      return { ok: true, where: 'legacy' };
    } catch (e) {
      return { ok: false, where: 'none', error: e instanceof Error ? e.message : String(e) };
    }
  };

  const drain = async () => {
    if (running) return;
    running = true;
    try {
      while (pending !== null) {
        const value = pending;
        pending = null;
        const result = await writeOnce(value);
        onResult?.(result);
      }
    } finally {
      running = false;
    }
  };

  return {
    save(value: string): Promise<void> {
      pending = value;
      return drain();
    },
  };
}
