/**
 * 任意のファイル保存(File System Access API)。対応していないブラウザでは何もしない
 * (呼び出し側は従来のダウンロード保存をそのまま使う)。ハンドルはこのタブの間だけ保持する。
 */
interface FileHandleLike {
  name: string;
  createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
  queryPermission?: (d: { mode: 'readwrite' }) => Promise<string>;
  requestPermission?: (d: { mode: 'readwrite' }) => Promise<string>;
}
type PickerFn = (opts: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileHandleLike>;

const handles = new Map<string, FileHandleLike>();

export function supportsFileSave(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';
}

export function hasSaveTarget(key: string): string | null {
  return handles.get(key)?.name ?? null;
}

/** 保存先を選んで(または前回の保存先へ)書き込む。取り消したときは null。 */
export async function saveJsonToFile(key: string, suggestedName: string, content: string, reuse: boolean): Promise<string | null> {
  if (!supportsFileSave()) return null;
  let handle = reuse ? handles.get(key) : undefined;
  try {
    if (handle && handle.queryPermission && (await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      if (!handle.requestPermission || (await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') handle = undefined;
    }
    if (!handle) {
      const picker = (window as unknown as { showSaveFilePicker: PickerFn }).showSaveFilePicker;
      handle = await picker({ suggestedName, types: [{ description: 'RegulaDraft JSON', accept: { 'application/json': ['.json'] } }] });
      handles.set(key, handle);
    }
    const w = await handle.createWritable();
    await w.write(content);
    await w.close();
    return handle.name;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    handles.delete(key);
    throw e;
  }
}
