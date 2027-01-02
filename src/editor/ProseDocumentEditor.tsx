import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { baseKeymap } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node as PmNode } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { ArticleNode, ArticleSemanticRole, ComputedNumberInfo, ContainerLevel, ContainerNode, ItemNode, LegalDocument, ProvisionNode } from '../types/legal';
import { CONTAINER_LEVEL_LABELS, flattenArticles } from '../utils/numbering';
import { allowedChildLevels, articleAllowedIn, getStructureProfile, levelChoices, missingRequiredArticles } from '../utils/structureProfile';
import { updateArticleInDoc, updateContainerInDoc } from '../utils/provisionOps';
import { articleToPm, pmToArticle, provisionsToPmDoc } from './convert';
import { addRequiredArticles, appendInsideContainer, deleteArticle, deleteContainer, insertArticleAfter, insertContainerAfter, mergeWithNext, moveArticle, moveContainer, setContainerLevel, splitArticleAt, type StructOpResult } from './articleOps';
import { buildChangeMap } from './changeMarks';
import { buildDocDecorations, type IssueTarget } from './numberDecorations';
import { WholeEditorPanel } from '../components/WholeEditorPanel';
import type { DocumentAudits } from '../utils/articleIssues';
import type { ResolvedTermDefinition } from '../utils/termDefinitions';
import { backspaceAtStart, deleteElementAt, enterAt, pasteLinesAt, shiftTabAt, tabAt, type OpResult } from './ops';
import { buildSchema } from './schema';
import { ContextMenu } from '../components/ContextMenu';
import { editorBridge, editorMenuItems, useEditorBridge, type EditorCaps, type EditorCommands } from './editorBridge';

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
  /** 基準にする版(あれば本文上に変更マークを重ねる。表示専用) */
  baseline?: LegalDocument | null;
  allDocs?: LegalDocument[];
  audits?: Pick<DocumentAudits, 'clbItems' | 'preventionAudit'>;
  /** 定義済みの用語(本文中の該当箇所に下線。Ctrl/⌘+クリックで定義を表示) */
  definitions?: ResolvedTermDefinition[];
  onSelectTerm?: (id: string) => void;
  onOpenCitationLink?: (articleId: string) => void;
  onSelectDocument?: (docId: string, articleId?: string) => void;
  /** アウトラインで選ばれた条(そこへスクロールしてカーソルを置く) */
  selectedId?: string | null;
  /** 用語ポップアップなどからの「この条へ移る」要求(n が変わるたびに移る) */
  jumpRequest?: { id: string; n: number } | null;
  /** false のとき区分(章など)の操作を出さない(附則用) */
  sections?: boolean;
  /** 操作結果のメッセージ(ステータスバーに出す) */
  onStatus?: (message: string) => void;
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

export default function ProseDocumentEditor({ doc, numbers, onChangeDoc, selectedId, jumpRequest, sections = true, issues, issueTargets, baseline = null, allDocs = [], audits, definitions, onSelectTerm, onOpenCitationLink, onSelectDocument, onStatus }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const changes = useMemo(() => (baseline ? buildChangeMap(baseline, doc) : undefined), [baseline, doc]);
  const live = useRef({ doc, numbers, onChangeDoc, issues, issueTargets, definitions, onSelectTerm, changes, onStatus });
  live.current = { doc, numbers, onChangeDoc, issues, issueTargets, definitions, onSelectTerm, changes, onStatus };
  const styleKey = useRef('');
  styleKey.current = JSON.stringify(doc.style);
  const emitted = useRef(new Map<string, unknown>());
  const seen = useRef(new Map<string, unknown>());
  const sig = useRef('');
  const pendingFocus = useRef<string | null>(null);
  const setMessage = (m: string) => live.current.onStatus?.(m);
  const edId = useId();
  const bridge = useEditorBridge();
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  /** カーソルのある条・区分(条の設定パネルと区分の操作の対象) */
  const [cursor, setCursor] = useState<{ articleId: string | null; containerId: string | null; elementId: string | null; selectedText: string }>({ articleId: null, containerId: null, elementId: null, selectedText: '' });

  const applyArticleOpRef = useRef<((v: EditorView, u: Unit, r: OpResult | null) => boolean) | null>(null);
  const ctxBody = (view: EditorView) => {
    const $f = view.state.selection.$from;
    const t = $f.parent.type.name;
    if (t !== 'para_text' && t !== 'item_text') return null;
    const unit = unitAt(view.state.doc, $f.pos);
    return unit ? { id: $f.node($f.depth - 1).attrs.id as string, unit } : null;
  };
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
    const base = live.current.doc.provisions;
    live.current.onChangeDoc((prev) => {
      // 新しいIDを作る操作(追加・分割)は、カーソル位置のIDと揃えるため、計算済みの結果をそのまま使う
      const next = prev.provisions === base ? r : fn(prev.provisions);
      return next ? { ...prev, provisions: next.provisions, updatedAt: new Date().toISOString() } : prev;
    });
    setMessage(done);
    view.focus();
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
    addBranch: () => {
      const v = viewRef.current;
      const c = v && currentArticle(v);
      if (!c) return setMessage('条の中にカーソルを置いてください');
      runStruct((p) => insertArticleAfter(p, c.id, String(live.current.doc.style.branchStartFrom)), '直後に枝番の条(特則)を追加しました', '追加できません');
    },
    appendIn: (kind: 'article' | 'container') => {
      if (!cursor.containerId) return setMessage('区分(章など)の中にカーソルを置いてください');
      const id = cursor.containerId;
      const childLevel = kind === 'container' ? allowedChildLevels(profile, cursorLevel())[0] : undefined;
      if (kind === 'container' && !childLevel) return setMessage(`「${profile.label}」では、この区分の中に下位の区分は置けません`);
      runStruct((p) => appendInsideContainer(p, id, kind, childLevel), kind === 'article' ? '区分の末尾に条を追加しました' : '区分の中に下位の区分を追加しました', kind === 'article' ? '追加できません' : 'これより下位の区分は作れません');
    },
    addRequired: () => {
      const missing = missingRequiredArticles(live.current.doc, profile);
      runStruct((p) => addRequiredArticles(p, missing), `「${profile.label}」の必須の条 ${missing.length}件を末尾に追加しました(標準文案の先頭を入れています)`, '追加する必須の条はありません');
    },
    remove: () => {
      const v = viewRef.current;
      const c = v && currentArticle(v);
      if (!c) return setMessage('条の中にカーソルを置いてください');
      if (!window.confirm('この条を削除しますか?(版の履歴から復元できます)')) return;
      runStruct((p) => deleteArticle(p, c.id), '条を削除しました(版の履歴から復元できます)', '削除できません(最後の1条は消せません)');
    },
    removeElement: () => {
      const v = viewRef.current;
      const c = v && ctxBody(v);
      if (!c) return setMessage('項または号の中にカーソルを置いてください');
      const r = deleteElementAt(pmToArticle(c.unit.node), c.id);
      if (!r) return setMessage('削除できません(条の最後の項は消せません)');
      applyArticleOpRef.current?.(v, c.unit, r);
      v.focus();
      setMessage('項・号を削除しました(Ctrl/⌘+Z で元に戻せます)');
    },
    addSection: () => {
      const level = (cursorLevel() ?? 'chapter') as ContainerLevel;
      runStruct((p) => insertContainerAfter(p, cursor.containerId, level), '区分を追加しました(見出しを入力してください)', '追加できません');
    },
    removeSection: () => {
      if (!cursor.containerId) return setMessage('区分(章など)の中にカーソルを置いてください');
      if (!window.confirm('この区分を中の条ごと削除しますか?(版の履歴から復元できます)')) return;
      const id = cursor.containerId;
      runStruct((p) => deleteContainer(p, id), '区分を中の条ごと削除しました(版の履歴から復元できます)', '削除できません(本則の条がなくなる削除はできません)');
    },
    changeSectionLevel: (level: ContainerLevel) => {
      if (!cursor.containerId) return setMessage('区分(章など)の中にカーソルを置いてください');
      const id = cursor.containerId;
      runStruct((p) => setContainerLevel(p, id, level), `区分の種類を「${CONTAINER_LEVEL_LABELS[level].ja}」にしました`, '変更できません');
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
  const findContainerLevel = (nodes: ProvisionNode[], id: string): ContainerLevel | null => {
    for (const n of nodes) {
      if (n.kind !== 'container') continue;
      if (n.id === id) return n.level;
      const r = findContainerLevel(n.children, id);
      if (r) return r;
    }
    return null;
  };
  const profile = useMemo(() => getStructureProfile(doc.profileId), [doc.profileId]);
  const missingRequired = useMemo(() => (sections ? missingRequiredArticles(doc, profile) : []), [doc, profile, sections]);
  const findParentLevel = (nodes: ProvisionNode[], id: string, parent: ContainerLevel | null): ContainerLevel | null | undefined => {
    for (const n of nodes) {
      if (n.kind !== 'container') continue;
      if (n.id === id) return parent;
      const r = findParentLevel(n.children, id, n.level);
      if (r !== undefined) return r;
    }
    return undefined;
  };
  function cursorLevel(): ContainerLevel | null {
    return cursor.containerId ? findContainerLevel(doc.provisions, cursor.containerId) : null;
  }
  const actRef = useRef(act);
  actRef.current = act;
  const commands = useMemo<EditorCommands>(() => {
    const a = () => actRef.current;
    const withView = (fn: (v: EditorView) => void) => () => {
      const v = viewRef.current;
      if (v) fn(v);
    };
    return {
      undo: withView((v) => { undo(v.state, v.dispatch); v.focus(); }),
      redo: withView((v) => { redo(v.state, v.dispatch); v.focus(); }),
      split: () => a().split(),
      merge: () => a().merge(),
      addArticle: () => a().add(),
      addBranch: () => a().addBranch(),
      moveArticle: (d) => a().move(d),
      removeArticle: () => a().remove(),
      removeElement: () => a().removeElement(),
      addSection: () => a().addSection(),
      moveSection: (d) => a().moveSection(d),
      removeSection: () => a().removeSection(),
      appendIn: (k) => a().appendIn(k),
      addRequired: () => a().addRequired(),
      changeLevel: (l) => a().changeSectionLevel(l),
      focus: withView((v) => v.focus()),
    };
  }, []);
  // 本則のエディタは、まだ誰も使っていなければ自動で操作の対象になる。附則は、カーソルを置いたとき対象になる
  useEffect(() => {
    if (sections && !editorBridge.getActiveId()) editorBridge.activate(edId, commands);
    return () => editorBridge.release(edId);
  }, []);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const on = () => editorBridge.activate(edId, commands);
    host.addEventListener('focusin', on);
    // 変換中に Alt などの修飾キーだけを押すと、ProseMirror は keyCode が 229 でないキーを見て
    // 「DOMの変更を今すぐ取り込む」処理(forceFlush)を走らせ、未確定の文字列を確定扱いで取り込んで表示を作り直し、
    // 変換が壊れることがある。変換中の修飾キー単独・ファンクションキーは ProseMirror に渡さない。
    const guardKey = (e: KeyboardEvent) => {
      if (!viewRef.current?.composing) return;
      const mod = ['Alt', 'Control', 'Shift', 'Meta', 'AltGraph', 'CapsLock', 'ContextMenu'].includes(e.key) || /^F\d+$/.test(e.key);
      if (mod) e.stopPropagation();
    };
    host.addEventListener('keydown', guardKey, true);
    host.addEventListener('keyup', guardKey, true);
    return () => {
      host.removeEventListener('focusin', on);
      host.removeEventListener('keydown', guardKey, true);
      host.removeEventListener('keyup', guardKey, true);
    };
  }, []);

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
    applyArticleOpRef.current = applyArticleOp;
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
        'Alt-ArrowUp': (_s, _d, v) => (v?.composing ? false : (actRef.current.move(-1), true)),
        'Alt-ArrowDown': (_s, _d, v) => (v?.composing ? false : (actRef.current.move(1), true)),
        // 変換中は元に戻す/やり直しに介入しない
        'Mod-z': (s, d, v) => (v?.composing ? false : undo(s, d)),
        'Mod-y': (s, d, v) => (v?.composing ? false : redo(s, d)),
        'Shift-Mod-z': (s, d, v) => (v?.composing ? false : redo(s, d)),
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
          decorations: (state) => buildDocDecorations(state.doc, live.current.numbers, live.current.doc.style, styleKey.current, live.current.issues, live.current.issueTargets, live.current.definitions, live.current.changes),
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
          handleClick: (view, pos, event) => {
            if (!(event.ctrlKey || event.metaKey)) return false;
            // クリック位置の文字が用語の下線の中か(event.target は編集領域全体になることがあるため、位置から探す)
            const at = view.domAtPos(pos).node;
            const base = at.nodeType === 1 ? (at as HTMLElement) : at.parentElement;
            const el = (base?.closest('.pm-term') ?? (event.target as HTMLElement | null)?.closest?.('.pm-term')) as HTMLElement | null;
            const id = el?.dataset.term;
            if (!id || !live.current.onSelectTerm) return false;
            live.current.onSelectTerm(id);
            return true;
          },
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
        {
          const $f = next.selection.$from;
          let articleId: string | null = null;
          let containerId: string | null = null;
          let elementId: string | null = null;
          for (let d = $f.depth; d >= 1; d--) {
            const n = $f.node(d);
            const t = n.type.name;
            if (!elementId && (t === 'paragraph' || t === 'item')) elementId = n.attrs.id;
            if (!articleId && t === 'article') articleId = n.attrs.id;
            if (!containerId && t.startsWith('container_') && t !== 'container_title') containerId = n.attrs.id;
          }
          const selectedText = next.selection.empty || next.selection.to - next.selection.from > 60 ? '' : next.doc.textBetween(next.selection.from, next.selection.to, '');
          setCursor((c) => (c.articleId === articleId && c.containerId === containerId && c.elementId === elementId && c.selectedText === selectedText ? c : { articleId, containerId, elementId, selectedText }));
        }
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
    const target = jumpRequest?.id ?? selectedId;
    if (!view || !target) return;
    const pos = findByIdPos(view.state.doc, target, ['article']);
    if (pos === null) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos + 2))).scrollIntoView());
  }, [selectedId, jumpRequest]);

  // 条番号などの表示が変わったら(枝番の切替・条の入れ替えなど)描き直す
  const labelSig = useMemo(() => {
    const parts: string[] = [];
    numbers.forEach((v, k) => parts.push(k + v.displayLabel));
    return parts.join('|');
  }, [numbers]);
  useEffect(() => {
    viewRef.current?.dispatch(viewRef.current.state.tr.setMeta('redecorate', true));
  }, [labelSig]);

  // 番号の書式が変わったら表示を描き直す
  useEffect(() => {
    viewRef.current?.dispatch(viewRef.current.state.tr.setMeta('redecorate', true));
  }, [doc.style, issues, issueTargets, definitions, changes]);

  const currentArt = useMemo(() => (cursor.articleId ? flattenArticles(doc.provisions).find((a) => a.id === cursor.articleId) ?? null : null), [cursor.articleId, doc.provisions]);
  const currentContainer = useMemo(() => {
    if (!cursor.containerId) return null;
    const find = (ns: ProvisionNode[]): ContainerNode | null => {
      for (const n of ns) {
        if (n.kind !== 'container') continue;
        if (n.id === cursor.containerId) return n;
        const r = find(n.children);
        if (r) return r;
      }
      return null;
    };
    return find(doc.provisions);
  }, [cursor.containerId, doc.provisions]);
  const currentItem = useMemo(() => {
    if (!currentArt || !cursor.elementId) return null;
    const find = (items: ItemNode[]): ItemNode | null => {
      for (const it of items) {
        if (it.id === cursor.elementId) return it;
        const r = find(it.children);
        if (r) return r;
      }
      return null;
    };
    for (const p of currentArt.paragraphs) {
      const r = find(p.items);
      if (r) return r;
    }
    return null;
  }, [currentArt, cursor.elementId]);
  /** 号のフラグ(枝番・削除扱い)を、エディタの属性として書き換える(1つの変更として元に戻せる) */
  const patchItem = (patch: { isBranch?: boolean; manualBranch?: string | null; isDeleted?: boolean }) => {
    const view = viewRef.current;
    if (!view || !currentArt || !currentItem) return;
    const pos = findByIdPos(view.state.doc, currentItem.id, ['paragraph', 'item']);
    if (pos === null) return;
    const node = view.state.doc.nodeAt(pos)!;
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch }).setMeta('articleEdit', currentArt.id));
  };
  const patchArticle = (patch: Partial<ArticleNode>) => {
    if (!currentArt) return;
    live.current.onChangeDoc((prev) => updateArticleInDoc(prev, currentArt.id, (a) => ({ ...a, ...patch })));
  };

  const isActive = bridge.activeId === edId;
  const lvl = cursorLevel();
  const paraIdx = currentArt && cursor.elementId ? currentArt.paragraphs.findIndex((p) => p.id === cursor.elementId) : -1;
  useEffect(() => {
    if (!isActive) return;
    const caps: EditorCaps = {
      sections,
      hasArticle: !!cursor.articleId,
      hasContainer: !!cursor.containerId,
      hasElement: !!cursor.elementId,
      canAppendArticle: !!cursor.containerId && articleAllowedIn(profile, lvl),
      canAppendContainer: !!cursor.containerId && allowedChildLevels(profile, lvl).length > 0,
      missingRequired: missingRequired.length,
      profileLabel: profile.label,
      level: lvl,
      levelChoices: (cursor.containerId && lvl ? levelChoices(profile, findParentLevel(doc.provisions, cursor.containerId, null) ?? null, lvl) : (Object.keys(CONTAINER_LEVEL_LABELS) as ContainerLevel[])).map((l) => ({ level: l, label: CONTAINER_LEVEL_LABELS[l].ja })),
      positionLabel: cursor.articleId ? `${numbers.get(cursor.articleId)?.displayLabel ?? '条'}${paraIdx >= 0 && (currentArt?.paragraphs.length ?? 0) > 1 ? ` 第${paraIdx + 1}項` : ''}` : null,
    };
    editorBridge.publishCaps(edId, caps);
  });

  return (
    <div className="space-y-2">
      {isActive && bridge.panelHost && createPortal(
        <div className="space-y-3 text-xs">
          {currentArt ? (
            <>
              <div className="space-y-2 rounded-control border border-border bg-background px-2 py-2" role="group" aria-label="この条の設定">
                <div className="font-medium">この条の設定({numbers.get(currentArt.id)?.displayLabel ?? '条'})</div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={Boolean(currentArt.isBranch)} onChange={(e) => patchArticle({ isBranch: e.target.checked, manualBranch: e.target.checked ? currentArt.manualBranch ?? String(doc.style.branchStartFrom) : currentArt.manualBranch })} />
                    枝番
                  </label>
                  {currentArt.isBranch && (
                    <input type="text" aria-label="枝番指定" value={currentArt.manualBranch ?? ''} onChange={(e) => patchArticle({ manualBranch: e.target.value })} placeholder="2 または 2の2" className="w-24 rounded-control border border-border bg-surface px-2 py-0.5 tabular-nums" />
                  )}
                  <label className="inline-flex items-center gap-1 cursor-pointer text-accent">
                    <input type="checkbox" checked={Boolean(currentArt.isDeleted)} onChange={(e) => patchArticle({ isDeleted: e.target.checked })} />
                    削除扱い
                  </label>
                  <label className="inline-flex items-center gap-1">
                    役割
                    <select aria-label="条の機能役割" value={currentArt.semanticRole ?? 'general'} onChange={(e) => patchArticle({ semanticRole: e.target.value as ArticleSemanticRole })} className="rounded-control border border-border bg-surface px-1 py-0.5">
                      <option value="general">通常</option>
                      <option value="definition">定義条項</option>
                      <option value="delegation">委任条項</option>
                      <option value="penalty">罰則・制裁</option>
                    </select>
                  </label>
                </div>
                {currentItem && (
                  <div className="flex flex-wrap items-center gap-3 border-t border-border pt-2" role="group" aria-label="この号の設定">
                    <span className="font-medium">この号の設定:</span>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={Boolean(currentItem.isBranch)} onChange={(e) => patchItem({ isBranch: e.target.checked, manualBranch: e.target.checked ? currentItem.manualBranch || String(doc.style.branchStartFrom) : null })} />
                      号の枝番
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer text-accent">
                      <input type="checkbox" checked={Boolean(currentItem.isDeleted)} onChange={(e) => patchItem({ isDeleted: e.target.checked })} />
                      削除
                    </label>
                  </div>
                )}
                {sections && currentContainer && (
                  <div className="flex flex-wrap items-center gap-3 border-t border-border pt-2" role="group" aria-label="この区分の設定">
                    <span className="font-medium">この区分({currentContainer.title || '無題'}):</span>
                    <label className="inline-flex items-center gap-1">
                      種類
                      <select aria-label="区分の種類" value={lvl ?? ''} onChange={(e) => act.changeSectionLevel(e.target.value as ContainerLevel)} className="rounded-control border border-border bg-surface px-1 py-0.5">
                        {(bridge.caps?.levelChoices ?? []).map((c) => (
                          <option key={c.level} value={c.level}>{c.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={Boolean(currentContainer.isBranch)} onChange={(e) => live.current.onChangeDoc((prev) => updateContainerInDoc(prev, currentContainer.id, (c) => ({ ...c, isBranch: e.target.checked, manualBranch: e.target.checked ? c.manualBranch || String(prev.style.branchStartFrom) : c.manualBranch })))} />
                      区分の枝番
                    </label>
                  </div>
                )}
              </div>
              {audits && (
                <WholeEditorPanel
                  doc={doc}
                  allDocs={allDocs}
                  article={currentArt}
                  label={numbers.get(currentArt.id)?.displayLabel ?? '条'}
                  elementId={cursor.elementId}
                  selectedText={cursor.selectedText}
                  audits={audits}
                  profile={profile}
                  onChangeDoc={onChangeDoc}
                  onOpenCitationLink={onOpenCitationLink}
                  onSelectDocument={onSelectDocument}
                />
              )}
            </>
          ) : (
            <p className="text-muted">本文の条にカーソルを置くと、この条の設定・記入ガイド・確認事項・用語・引用がここに出ます。</p>
          )}
        </div>,
        bridge.panelHost
      )}
      <div
        ref={hostRef}
        onContextMenu={(e) => {
          if (viewRef.current?.composing) return; // 変換中はメニューを出さない(フォーカス移動で未確定文字が消えるため)
          e.preventDefault();
          editorBridge.activate(edId, commands);
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }}
        className="pm-host pm-doc"
      />
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          label="本文の操作"
          items={editorMenuItems(commands, bridge.caps).context}
          onClose={() => {
            setCtxMenu(null);
            commands.focus();
          }}
        />
      )}
    </div>
  );
}
