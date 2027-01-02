import { useEffect, useRef, useState } from 'react';
import { baseKeymap } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node as PmNode } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { ArticleNode, ComputedNumberInfo, LegalDocument, ProvisionNode } from '../types/legal';
import { updateArticleInDoc, updateContainerInDoc } from '../utils/provisionOps';
import { articleToPm, pmToArticle, provisionsToPmDoc } from './convert';
import { deleteArticle, insertArticleAfter, mergeWithNext, moveArticle, moveContainer, splitArticleAt, type StructOpResult } from './articleOps';
import { buildDocDecorations, type IssueTarget } from './numberDecorations';
import { backspaceAtStart, enterAt, pasteLinesAt, shiftTabAt, tabAt, type OpResult } from './ops';
import { buildSchema } from './schema';

/**
 * 本則全体を1つのエディタで編集する(試験版)。
 * - 編集は「変わった条」だけを ArticleNode に変換して LegalDocument へ返す(全文変換は読み込み時と構造変更時のみ)。
 * - 条をまたぐ削除・貼り付けは受け付けない。条の分割・結合・移動は専用ボタン/ショートカット(純関数 articleOps)で行う。
 * - 番号はデコレーション表示のみ。検査・番号再計算は親が入力の停止後に行う。
 */
const schema = buildSchema(undefined, { permissive: true });

interface Props {
  doc: LegalDocument;
  numbers: Map<string, ComputedNumberInfo>;
  onChangeDoc: (updater: (prev: LegalDocument) => LegalDocument) => void;
  /** 条ID → 確認が必要な事項(検査結果)。該当する条に印を付ける */
  issues?: Map<string, string[]>;
  /** 項・号のID → 指摘(本文中の該当文字列があればその箇所に印を付ける) */
  issueTargets?: Map<string, IssueTarget[]>;
  /** アウトラインで選ばれた条(そこへスクロールしてカーソルを置く) */
  selectedId?: string | null;
}

type Unit = { id: string; kind: 'article' | 'title'; node: PmNode; pos: number; end: number };

/** 位置 pos を含む「条」または「区分の見出し」 */
function unitAt(doc: PmNode, pos: number): Unit | null {
  if (pos < 0 || pos > doc.content.size) return null;
  const $p = doc.resolve(pos);
  for (let d = $p.depth; d >= 1; d--) {
    const n = $p.node(d);
    if (n.type.name === 'article') return { id: n.attrs.id, kind: 'article', node: n, pos: $p.before(d), end: $p.after(d) };
    if (n.type.name === 'container_title') return { id: $p.node(d - 1).attrs.id, kind: 'title', node: n, pos: $p.before(d), end: $p.after(d) };
  }
  // 条の直前の境界(条ごと差し替える元に戻す操作など)。同じIDの条どうしのときだけ同一単位として扱う
  const after = $p.nodeAfter;
  if (after && after.type.name === 'article') return { id: after.attrs.id, kind: 'article', node: after, pos, end: pos + after.nodeSize };
  return null;
}

/** 変更が1つの条(または見出し)の中に収まっているなら、その単位を返す */
function singleUnit(before: PmNode, after: PmNode): Unit | null {
  const start = before.content.findDiffStart(after.content);
  if (start == null) return null;
  const e = before.content.findDiffEnd(after.content)!;
  const overlap = Math.max(start - Math.min(e.a, e.b), 0);
  const endA = e.a + overlap;
  const endB = e.b + overlap;
  const ua = unitAt(before, start);
  const ub = unitAt(after, start);
  if (!ua || !ub || ua.id !== ub.id || ua.kind !== ub.kind) return null;
  if (endA > ua.end || endB > ub.end) return null;
  return ub;
}

function signature(nodes: ProvisionNode[], out: string[] = []): string {
  for (const n of nodes) {
    if (n.kind === 'article') out.push(n.id);
    else {
      out.push(`${n.id}:${n.level}[`);
      signature(n.children, out);
      out.push(']');
    }
  }
  return out.join('|');
}

function findByIdPos(doc: PmNode, id: string, types: string[]): number | null {
  let found: number | null = null;
  doc.descendants((n, pos) => {
    if (found !== null) return false;
    if (n.attrs?.id === id && types.includes(n.type.name)) {
      found = pos;
      return false;
    }
    return !(n.type.name === 'article' && !types.includes('paragraph')); // 条の中は必要なときだけ探す
  });
  return found;
}

const bodyOf = (a: { caption: string; paragraphs: unknown }) => JSON.stringify([a.caption, a.paragraphs]);

export default function ProseDocumentEditor({ doc, numbers, onChangeDoc, selectedId, issues, issueTargets }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const live = useRef({ doc, numbers, onChangeDoc, issues, issueTargets });
  live.current = { doc, numbers, onChangeDoc, issues, issueTargets };
  const styleKey = useRef('');
  styleKey.current = JSON.stringify(doc.style);
  const emitted = useRef(new Map<string, unknown>());
  const seen = useRef(new Map<string, unknown>());
  const sig = useRef('');
  const pendingFocus = useRef<string | null>(null);
  const [message, setMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const currentArticle = (view: EditorView) => {
    const $f = view.state.selection.$from;
    for (let d = $f.depth; d >= 1; d--) {
      if ($f.node(d).type.name === 'article') return { id: $f.node(d).attrs.id as string, paraIdx: $f.index(d) - 1 };
    }
    return null;
  };

  const runStruct = (fn: (p: ProvisionNode[]) => StructOpResult | null, done: string, failed: string) => {
    const view = viewRef.current;
    if (!view) return true;
    const r = fn(live.current.doc.provisions);
    if (!r) {
      setMessage(failed);
      return true;
    }
    pendingFocus.current = r.focusId;
    live.current.onChangeDoc((prev) => {
      const again = fn(prev.provisions);
      return again ? { ...prev, provisions: again.provisions, updatedAt: new Date().toISOString() } : prev;
    });
    setMessage(done);
    return true;
  };
  const act = {
    split: () => {
      const v = viewRef.current;
      const c = v && currentArticle(v);
      if (!c) return setMessage('条の中にカーソルを置いてください');
      runStruct((p) => splitArticleAt(p, c.id, c.paraIdx), '条を分けました(見出しは空です)', '分けられません(第2項以降の項にカーソルを置いてください)');
    },
    merge: () => {
      const v = viewRef.current;
      const c = v && currentArticle(v);
      if (!c) return setMessage('条の中にカーソルを置いてください');
      runStruct((p) => mergeWithNext(p, c.id), '次の条と結合しました', '結合できません(同じ区分内の次の条がありません)');
    },
    add: () => {
      const v = viewRef.current;
      const c = v && currentArticle(v);
      if (!c) return setMessage('条の中にカーソルを置いてください');
      runStruct((p) => insertArticleAfter(p, c.id), '直後に新しい条を追加しました', '追加できません');
    },
    remove: () => {
      const v = viewRef.current;
      const c = v && currentArticle(v);
      setConfirmDelete(false);
      if (!c) return setMessage('条の中にカーソルを置いてください');
      runStruct((p) => deleteArticle(p, c.id), '条を削除しました(版の履歴から復元できます)', '削除できません(最後の1条は消せません)');
    },
    moveSection: (dir: -1 | 1) => {
      const v = viewRef.current;
      const $f = v?.state.selection.$from;
      let cid: string | null = null;
      if ($f) for (let d = $f.depth; d >= 1 && !cid; d--) {
        const n = $f.node(d);
        if (n.type.name.startsWith('container_') && n.type.name !== 'container_title') cid = n.attrs.id;
      }
      if (!cid) return setMessage('区分(章など)の中にカーソルを置いてください');
      runStruct((p) => moveContainer(p, cid!, dir), dir < 0 ? '区分を上へ移しました' : '区分を下へ移しました', 'これ以上動かせません');
    },
    move: (dir: -1 | 1) => {
      const v = viewRef.current;
      const c = v && currentArticle(v);
      if (!c) return setMessage('条の中にカーソルを置いてください');
      runStruct((p) => moveArticle(p, c.id, dir), dir < 0 ? '条を上へ移しました' : '条を下へ移しました', 'これ以上動かせません');
    },
  };
  const actRef = useRef(act);
  actRef.current = act;

  useEffect(() => {
    if (!hostRef.current) return;
    const initial = provisionsToPmDoc(schema, live.current.doc.provisions);
    sig.current = signature(live.current.doc.provisions);
    const markSeen = (ns: ProvisionNode[]) => ns.forEach((n) => (seen.current.set(n.id, n), n.kind === 'container' && markSeen(n.children)));
    markSeen(live.current.doc.provisions);

    const applyArticleOp = (view: EditorView, unit: Unit, r: OpResult | null) => {
      if (!r) return true;
      const node = articleToPm(schema, r.article);
      let tr: Transaction = view.state.tr.replaceWith(unit.pos, unit.end, node).setMeta('articleEdit', unit.id);
      // 新しい条の中でカーソル位置のID(項・号)を探す
      let rel: number | null = null;
      node.descendants((n, p) => {
        if (rel === null && n.attrs.id === r.focus.id && (n.type.name === 'paragraph' || n.type.name === 'item')) rel = p;
        return rel === null;
      });
      if (rel !== null) tr = tr.setSelection(TextSelection.create(tr.doc, unit.pos + 1 + rel + 2 + r.focus.offset));
      view.dispatch(tr.scrollIntoView());
      return true;
    };
    const ctx = (view: EditorView) => {
      const sel = view.state.selection;
      if (!sel.empty) return null;
      const $f = sel.$from;
      const t = $f.parent.type.name;
      const atEnd = $f.parentOffset === $f.parent.content.size;
      if (t === 'para_text' || t === 'item_text') {
        const unit = unitAt(view.state.doc, $f.pos);
        return unit ? { kind: 'body' as const, id: $f.node($f.depth - 1).attrs.id as string, offset: $f.parentOffset, atEnd, unit } : null;
      }
      return { kind: 'other' as const, id: '', offset: $f.parentOffset, atEnd, unit: null };
    };
    type C = NonNullable<ReturnType<typeof ctx>>;
    const withCtx = (fn: (v: EditorView, c: C) => boolean) => (_s: EditorState, _d: unknown, view?: EditorView) => {
      if (!view || view.composing) return false; // 日本語変換中はキー操作に介入しない
      const c = ctx(view);
      return c ? fn(view, c) : false;
    };
    const swallow = (f: ReturnType<typeof withCtx>) => (s: EditorState, d: unknown, v?: EditorView) => f(s, d, v) || !(v && v.composing);
    const body = (c: C, f: (a: ArticleNode, id: string) => OpResult | null, v: EditorView) =>
      c.kind === 'other' || !c.unit ? true : applyArticleOp(v, c.unit, f(pmToArticle(c.unit.node), c.id));

    const plugins: Plugin[] = [
      history(),
      keymap({
        Enter: swallow(withCtx((v, c) => body(c, (a, id) => enterAt(a, id, c.offset), v))),
        'Shift-Enter': () => true,
        Backspace: withCtx((v, c) => (c.offset > 0 ? false : body(c, (a, id) => backspaceAtStart(a, id), v))),
        Delete: withCtx((_v, c) => c.atEnd),
        Tab: swallow(withCtx((v, c) => body(c, (a, id) => tabAt(a, id, c.offset), v))),
        'Shift-Tab': swallow(withCtx((v, c) => body(c, (a, id) => shiftTabAt(a, id, c.offset), v))),
        'Alt-ArrowUp': () => (actRef.current.move(-1), true),
        'Alt-ArrowDown': () => (actRef.current.move(1), true),
        'Mod-z': undo,
        'Mod-y': redo,
        'Shift-Mod-z': redo,
      }),
      keymap(baseKeymap),
      new Plugin({
        // 1つの条(または区分の見出し)の中に収まらない変更は受け付けない(条の分割・結合・移動は専用操作で行う)
        filterTransaction: (tr) => {
          if (!tr.docChanged || tr.getMeta('reload') || tr.getMeta('articleEdit') || tr.getMeta('noemit')) return true;
          const u = singleUnit(tr.before, tr.doc);
          if (!u) return false;
          try {
            if (u.kind === 'article') u.node.check();
            return true;
          } catch {
            return false;
          }
        },
        props: {
          decorations: (state) => buildDocDecorations(state.doc, live.current.numbers, live.current.doc.style, styleKey.current, live.current.issues, live.current.issueTargets),
          handlePaste: (view, event) => {
            const raw = event.clipboardData?.getData('text/plain') ?? '';
            const c = ctx(view);
            if (/[\r\n]/.test(raw.trim()) && c && c.kind === 'body') {
              // 複数行: 2行目以降は新しい項/号として並べる(構造は貼り付けでは持ち込まない)
              applyArticleOp(view, c.unit!, pasteLinesAt(pmToArticle(c.unit!.node), c.id, c.offset, raw.split(/\r?\n/)));
              return true;
            }
            const flat = (event.clipboardData?.getData('text/plain') ?? '').replace(/\s*[\r\n]+\s*/g, '');
            if (flat) view.dispatch(view.state.tr.insertText(flat).scrollIntoView());
            return true;
          },
          handleDrop: () => true,
        },
      }),
    ];

    const view = new EditorView(hostRef.current, {
      state: EditorState.create({ schema, doc: initial, plugins }),
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': '本則の全文(試験版エディタ)。Enterで次の項や号、Tabで一段下げ、Shift+Tabで一段上げ、Alt+上下で条を移動',
      },
      dispatchTransaction(tr) {
        const next = view.state.apply(tr);
        view.updateState(next);
        if (!tr.docChanged || tr.getMeta('reload') || tr.getMeta('noemit')) return;
        const id = tr.getMeta('articleEdit') as string | undefined;
        const unit = id ? unitAt(next.doc, (findByIdPos(next.doc, id, ['article']) ?? 0) + 1) : singleUnit(tr.before, next.doc);
        if (!unit) return;
        if (unit.kind === 'article') {
          const a = pmToArticle(unit.node);
          live.current.onChangeDoc((prev) =>
            updateArticleInDoc(prev, unit.id, (old) => {
              const merged = { ...old, caption: a.caption, paragraphs: a.paragraphs };
              emitted.current.set(unit.id, merged);
              return merged;
            })
          );
        } else {
          const title = unit.node.textContent;
          live.current.onChangeDoc((prev) =>
            updateContainerInDoc(prev, unit.id, (old) => {
              const merged = { ...old, title };
              emitted.current.set(unit.id, merged);
              return merged;
            })
          );
        }
      },
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // 外部の変更(精査の修正・アウトラインの追加削除・構造ボタン)をエディタへ取り込む
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const provisions = doc.provisions;
    const nextSig = signature(provisions);
    if (nextSig !== sig.current) {
      sig.current = nextSig;
      const fresh = provisionsToPmDoc(schema, provisions);
      let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, fresh.content).setMeta('reload', true).setMeta('addToHistory', false);
      const focus = pendingFocus.current;
      pendingFocus.current = null;
      if (focus) {
        const pos = findByIdPos(tr.doc, focus, ['paragraph', 'item', 'article']);
        if (pos !== null) tr = tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 2)));
      }
      view.dispatch(focus ? tr.scrollIntoView() : tr);
      seen.current.clear();
      const mark = (ns: ProvisionNode[]) => ns.forEach((n) => (seen.current.set(n.id, n), n.kind === 'container' && mark(n.children)));
      mark(provisions);
      return;
    }
    // 構造が同じ: 参照が変わった条・見出しのうち、自分の編集でないものだけ本文を比べて差し替える
    const changed: ProvisionNode[] = [];
    const scan = (ns: ProvisionNode[]) =>
      ns.forEach((n) => {
        if (seen.current.get(n.id) !== n) {
          seen.current.set(n.id, n);
          if (emitted.current.get(n.id) !== n) changed.push(n);
        }
        if (n.kind === 'container') scan(n.children);
      });
    scan(provisions);
    for (const n of changed) {
      if (n.kind === 'article') {
        const pos = findByIdPos(view.state.doc, n.id, ['article']);
        if (pos === null) continue;
        const cur = view.state.doc.nodeAt(pos)!;
        const curA = pmToArticle(cur);
        if (bodyOf(curA) === bodyOf(n)) continue;
        view.dispatch(view.state.tr.replaceWith(pos, pos + cur.nodeSize, articleToPm(schema, n)).setMeta('noemit', true).setMeta('addToHistory', false));
      } else {
        const pos = findByIdPos(view.state.doc, n.id, schema.nodes[`container_${n.level}`] ? [`container_${n.level}`] : []);
        if (pos === null) continue;
        const cur = view.state.doc.nodeAt(pos)!;
        if (cur.child(0).textContent === n.title) continue;
        const from = pos + 1;
        view.dispatch(view.state.tr.replaceWith(from, from + cur.child(0).nodeSize, schema.nodes.container_title.create(null, n.title ? [schema.text(n.title)] : [])).setMeta('noemit', true).setMeta('addToHistory', false));
      }
    }
  }, [doc.provisions]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !selectedId) return;
    const pos = findByIdPos(view.state.doc, selectedId, ['article']);
    if (pos === null) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos + 2))).scrollIntoView());
  }, [selectedId]);

  // 番号の書式が変わったら表示を描き直す
  useEffect(() => {
    viewRef.current?.dispatch(viewRef.current.state.tr.setMeta('redecorate', true));
  }, [doc.style, issues, issueTargets]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs" role="toolbar" aria-label="条の操作">
        <button type="button" onClick={act.split} className="px-2 py-1 rounded-control border border-border bg-surface cursor-pointer">カーソルの項から条を分ける</button>
        <button type="button" onClick={act.merge} className="px-2 py-1 rounded-control border border-border bg-surface cursor-pointer">次の条と結合</button>
        <button type="button" onClick={() => act.move(-1)} className="px-2 py-1 rounded-control border border-border bg-surface cursor-pointer">条を上へ(Alt+↑)</button>
        <button type="button" onClick={() => act.move(1)} className="px-2 py-1 rounded-control border border-border bg-surface cursor-pointer">条を下へ(Alt+↓)</button>
        <button type="button" onClick={() => act.moveSection(-1)} className="px-2 py-1 rounded-control border border-border bg-surface cursor-pointer">区分(章など)を上へ</button>
        <button type="button" onClick={() => act.moveSection(1)} className="px-2 py-1 rounded-control border border-border bg-surface cursor-pointer">区分を下へ</button>
        <button type="button" onClick={act.add} className="px-2 py-1 rounded-control border border-border bg-surface cursor-pointer">この条の後ろに条を追加</button>
        {confirmDelete ? (
          <span className="inline-flex items-center gap-1">
            <span className="text-accent">この条を削除しますか?</span>
            <button type="button" onClick={act.remove} className="px-2 py-1 rounded-control border border-accent text-accent cursor-pointer">削除する</button>
            <button type="button" onClick={() => setConfirmDelete(false)} className="px-2 py-1 rounded-control border border-border bg-surface cursor-pointer">やめる</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className="px-2 py-1 rounded-control border border-border bg-surface text-accent cursor-pointer">この条を削除</button>
        )}
        <span role="status" aria-live="polite" className="text-muted">{message}</span>
      </div>
      <div ref={hostRef} className="pm-host pm-doc rounded-control border border-border bg-surface px-3" />
    </div>
  );
}
