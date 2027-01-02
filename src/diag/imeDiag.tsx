import { baseKeymap } from 'prosemirror-commands';
import { history } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Schema } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { createAltImeGuard, type AltGuardMode } from '../utils/imeAltGuard';
import ProseDocumentEditor from '../editor/ProseDocumentEditor';
import { createSeedDocuments } from '../data/seedDocuments';
import type { LegalDocument } from '../types/legal';
import { computeDocumentNumbers } from '../utils/numbering';

/**
 * 日本語入力(IME)の診断ページ。本体の画面とは別で、入力内容はどこにも送らない(この画面の中だけ)。
 * 4つの入力欄(textarea / 素の contenteditable / 装飾なしの ProseMirror / 本番と同じエディタ)で、
 * キー・変換・入力・フォーカス・選択のイベントと本文の変化を時刻つきで記録し、コピーできる。
 */
const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*', toDOM: () => ['p', 0], parseDOM: [{ tag: 'p' }] },
    text: { group: 'inline' },
  },
});

type Row = { t: number; pane: string; type: string; detail: string };
const log: Row[] = [];
let listeners: (() => void)[] = [];
const push = (r: Omit<Row, 't'>) => {
  log.push({ t: Math.round(performance.now() * 10) / 10, ...r });
  if (log.length > 4000) log.shift();
  listeners.forEach((l) => l());
};

const paneOf = (n: EventTarget | null): string => ((n as HTMLElement | null)?.closest?.('[data-pane]') as HTMLElement | null)?.dataset.pane ?? '(外)';
const textOf = (pane: string): number => {
  const el = document.querySelector(`[data-pane="${pane}"]`) as HTMLElement | null;
  if (!el) return -1;
  return el instanceof HTMLTextAreaElement ? el.value.length : (el.textContent ?? '').length;
};

function useGlobalRecorder() {
  useEffect(() => {
    const kb = (e: Event) => {
      const k = e as KeyboardEvent;
      push({ pane: paneOf(e.target), type: e.type, detail: `key=${k.key} code=${k.code} keyCode=${k.keyCode} isComposing=${k.isComposing} alt=${k.altKey} prevented=${k.defaultPrevented}` });
    };
    const comp = (e: Event) => {
      const c = e as CompositionEvent;
      const pane = paneOf(e.target);
      push({ pane, type: e.type, detail: `data="${c.data}" 本文長=${textOf(pane)}` });
    };
    const inp = (e: Event) => {
      const i = e as InputEvent;
      const pane = paneOf(e.target);
      push({ pane, type: e.type, detail: `inputType=${i.inputType} data="${i.data ?? ''}" isComposing=${i.isComposing} 本文長=${textOf(pane)}` });
    };
    const foc = (e: Event) => push({ pane: paneOf(e.target), type: e.type, detail: `target=${(e.target as HTMLElement).tagName} related=${paneOf((e as FocusEvent).relatedTarget)}` });
    const sel = () => {
      const s = window.getSelection();
      push({ pane: paneOf(s?.anchorNode ?? null), type: 'selectionchange', detail: `anchor=${s?.anchorNode?.nodeName}:${s?.anchorOffset} focus=${s?.focusNode?.nodeName}:${s?.focusOffset} collapsed=${s?.isCollapsed}` });
    };
    const evs: [string, (e: Event) => void][] = [
      ['keydown', kb], ['keyup', kb],
      ['compositionstart', comp], ['compositionupdate', comp], ['compositionend', comp],
      ['beforeinput', inp], ['input', inp],
      ['focusin', foc], ['focusout', foc],
    ];
    for (const [n, f] of evs) document.addEventListener(n, f, true);
    document.addEventListener('selectionchange', sel);
    // 本文の変化(DOM の書き換え)
    const mo = new MutationObserver((ms) => {
      const byPane = new Map<string, number>();
      for (const m of ms) byPane.set(paneOf(m.target), (byPane.get(paneOf(m.target)) ?? 0) + 1);
      byPane.forEach((n, pane) => pane !== '(外)' && push({ pane, type: 'DOM変化', detail: `${n}件 本文長=${textOf(pane)}` }));
    });
    mo.observe(document.body, { childList: true, characterData: true, subtree: true });
    return () => {
      for (const [n, f] of evs) document.removeEventListener(n, f, true);
      document.removeEventListener('selectionchange', sel);
      mo.disconnect();
    };
  }, []);
}

/** Alt の扱いを変えた textarea。変換中の Alt 単独の keydown / keyup を止める(または止めない)。 */
function GuardedTextarea({ mode, label }: { mode: AltGuardMode; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const g = createAltImeGuard(mode);
    const kd = (e: KeyboardEvent) => { if (g.keyDown(e)) { e.preventDefault(); push({ pane: label, type: 'preventDefault', detail: 'keydown Alt' }); } };
    const ku = (e: KeyboardEvent) => { if (g.keyUp(e)) { e.preventDefault(); push({ pane: label, type: 'preventDefault', detail: 'keyup Alt' }); } };
    const cs = () => g.compositionStart();
    const ce = () => g.compositionEnd();
    el.addEventListener('keydown', kd); el.addEventListener('keyup', ku);
    el.addEventListener('compositionstart', cs); el.addEventListener('compositionend', ce);
    return () => { el.removeEventListener('keydown', kd); el.removeEventListener('keyup', ku); el.removeEventListener('compositionstart', cs); el.removeEventListener('compositionend', ce); };
  }, [mode, label]);
  return <textarea ref={ref} data-pane={label} className="w-full border border-border bg-surface p-2" rows={2} />;
}

function BarePm() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = new EditorView(ref.current!, { state: EditorState.create({ schema, plugins: [history(), keymap(baseKeymap)] }) });
    return () => view.destroy();
  }, []);
  return <div ref={ref} data-pane="装飾なしPM" className="ime-pane border border-border bg-surface p-2 min-h-16" />;
}

function ProdEditor() {
  const [doc, setDoc] = useState<LegalDocument>(() => createSeedDocuments()[0]);
  const numbers = useMemo(() => computeDocumentNumbers(doc), [doc]);
  return (
    <div data-pane="本番エディタ" className="border border-border bg-surface p-2 max-h-72 overflow-auto pm-wrap">
      <ProseDocumentEditor doc={doc} numbers={numbers} onChangeDoc={(u) => setDoc(u)} />
    </div>
  );
}

function Page() {
  useGlobalRecorder();
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.push(l);
    return () => {
      listeners = listeners.filter((x) => x !== l);
    };
  }, []);
  const text = log.map((r) => `${r.t}\t${r.pane}\t${r.type}\t${r.detail}`).join('\n');
  const [copied, setCopied] = useState('');
  return (
    <div className="p-4 space-y-3 text-sm max-w-5xl mx-auto">
      <h1 className="text-lg font-semibold">日本語入力の診断</h1>
      <p className="text-muted">
        各欄で日本語を変換中(下線が付いた状態)に Alt キー(単独)を押して、未確定の文字が消えるかを試し、下のログを「コピー」して貼り付けてください。入力内容はこの画面の中だけで、外部へは送りません。
        試す欄: ① textarea(4種) ② 素の contenteditable ③ 装飾なしの ProseMirror ④ 本番と同じエディタ。
      </p>
      <div className="space-y-2">
        <div>① textarea 4種(変換中の Alt 単独を「何もしない / keydown だけ止める / keyup だけ止める / 両方止める」。どれで文字が残るかを比べる)</div>
        <GuardedTextarea mode="none" label="textarea:何もしない" />
        <GuardedTextarea mode="keydown" label="textarea:keydownだけ止める" />
        <GuardedTextarea mode="keyup" label="textarea:keyupだけ止める" />
        <GuardedTextarea mode="both" label="textarea:両方止める" />
        <div>② 素の contenteditable</div>
        <div data-pane="contenteditable" contentEditable suppressContentEditableWarning className="border border-border bg-surface p-2 min-h-12" />
        <div>③ 装飾なしの ProseMirror</div>
        <BarePm />
        <div>④ 本番と同じエディタ(本則の全文エディタ)</div>
        <ProdEditor />
      </div>
      <div className="flex gap-2">
        <button type="button" className="border border-border bg-surface px-3 py-1 cursor-pointer" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied('コピーしました'); } catch { setCopied('コピーできませんでした。下の欄を選択してコピーしてください'); } }}>ログをコピー</button>
        <button type="button" className="border border-border bg-surface px-3 py-1 cursor-pointer" onClick={() => { log.length = 0; force((n) => n + 1); setCopied(''); }}>ログを消す</button>
        <span className="text-muted">{log.length}行 {copied}</span>
      </div>
      <textarea readOnly aria-label="記録" value={text} className="w-full h-72 border border-border bg-surface p-2 font-mono text-xs" />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
