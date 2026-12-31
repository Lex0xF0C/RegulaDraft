import { useEffect, useRef } from 'react';
import { baseKeymap } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node as PmNode } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import type { ArticleNode, ItemNode, StyleConfig } from '../types/legal';
import { computeItemNumbers, formatItemPrefix, formatNumberByStyle } from '../utils/numbering';
import { articleToPm, pmToArticle } from './convert';
import { backspaceAtStart, enterAt, shiftTabAt, tabAt, type OpResult } from './ops';
import { buildSchema } from './schema';

/**
 * 条1つ分の構造化エディタ(試験版)。
 * - 本文は ProseMirror が持ち、変更のたびに ArticleNode へ変換して親へ返す(正本は LegalDocument)。
 * - 号の番号・項番号は文書に入れず、デコレーション(data-num 属性+CSS)で表示する。
 * - Enter=次の項/号、Tab=一段下げ、Shift+Tab=一段上げ、Backspace(先頭)=結合。貼り付けはプレーンテキストのみ。
 */
const schema = buildSchema();

interface Props {
  article: ArticleNode;
  style: StyleConfig;
  articleLabel: string;
  /** 見出し・項・号だけを差し替える(条のフラグ類は親が持つ) */
  onChange: (next: Pick<ArticleNode, 'caption' | 'paragraphs'>) => void;
}

const bodyOf = (a: ArticleNode) => JSON.stringify([a.caption, a.paragraphs]);

function makeDoc(a: ArticleNode): PmNode {
  return schema.nodes.doc.create(null, [articleToPm(schema, a)]);
}

function posOf(doc: PmNode, id: string): number | null {
  let found: number | null = null;
  doc.descendants((n, pos) => {
    if (found === null && n.attrs.id === id && (n.type.name === 'paragraph' || n.type.name === 'item')) found = pos;
    return found === null;
  });
  return found;
}

function buildDecorations(doc: PmNode, style: StyleConfig, articleLabel: string): DecorationSet {
  const decos: Decoration[] = [];
  const article = doc.firstChild;
  if (!article) return DecorationSet.empty;
  article.child(0);
  decos.push(Decoration.node(1, 1 + article.child(0).nodeSize, { 'data-num': articleLabel }));
  let pos = 1 + article.child(0).nodeSize;
  const walkItems = (parent: PmNode, parentStart: number, depth: number) => {
    // parent の最初の子(テキスト)を飛ばした位置から号を走査する
    const items: ItemNode[] = [];
    const starts: { node: PmNode; pos: number }[] = [];
    let p = parentStart + parent.child(0).nodeSize;
    parent.forEach((c, _o, i) => {
      if (i === 0) return;
      items.push({ id: c.attrs.id, content: '', children: [], isBranch: c.attrs.isBranch ?? undefined, manualBranch: c.attrs.manualBranch ?? undefined });
      starts.push({ node: c, pos: p });
      p += c.nodeSize;
    });
    const nums = computeItemNumbers(items, style.branchStartFrom);
    starts.forEach((s, idx) => {
      const label = formatItemPrefix(items[idx], idx, depth, style, nums.get(items[idx].id));
      decos.push(Decoration.node(s.pos + 1, s.pos + 1 + s.node.child(0).nodeSize, { 'data-num': label }));
      walkItems(s.node, s.pos + 1, depth + 1);
    });
  };
  let pIdx = 0;
  article.forEach((c, _o, i) => {
    if (i === 0) return;
    pIdx += 1;
    const showNum = !(pIdx === 1 && style.omitFirstParagraphNum);
    const label = showNum ? formatNumberByStyle(pIdx, style.paragraphFormat) : '';
    decos.push(Decoration.node(pos + 1, pos + 1 + c.child(0).nodeSize, { 'data-num': label }));
    walkItems(c, pos + 1, 0);
    pos += c.nodeSize;
  });
  return DecorationSet.create(doc, decos);
}

export default function ProseArticleEditor({ article, style, articleLabel, onChange }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const propsRef = useRef({ style, articleLabel, onChange });
  propsRef.current = { style, articleLabel, onChange };
  const lastBody = useRef(bodyOf(article));

  useEffect(() => {
    if (!hostRef.current) return;
    const applyOp = (view: EditorView, r: OpResult | null) => {
      if (!r) return true;
      const doc = makeDoc(r.article);
      let tr: Transaction = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content);
      const pos = posOf(tr.doc, r.focus.id);
      if (pos !== null) tr = tr.setSelection(TextSelection.create(tr.doc, pos + 2 + r.focus.offset));
      view.dispatch(tr.scrollIntoView());
      return true;
    };
    const ctx = (view: EditorView) => {
      const sel = view.state.selection;
      if (!sel.empty) return null;
      const $f = sel.$from;
      const type = $f.parent.type.name;
      if (type === 'article_caption') return { caption: true as const, id: '', offset: $f.parentOffset, atEnd: $f.parentOffset === $f.parent.content.size };
      if (type !== 'para_text' && type !== 'item_text') return null;
      return { caption: false as const, id: $f.node($f.depth - 1).attrs.id as string, offset: $f.parentOffset, atEnd: $f.parentOffset === $f.parent.content.size };
    };
    const current = (view: EditorView) => pmToArticle(view.state.doc.firstChild!);
    const withCtx = (fn: (view: EditorView, c: NonNullable<ReturnType<typeof ctx>>) => boolean) =>
      (_s: EditorState, _d: unknown, view?: EditorView) => {
        if (!view || view.composing) return false; // 日本語変換中はキー操作に介入しない
        const c = ctx(view);
        return c ? fn(view, c) : false;
      };

    // 選択範囲があるときなど対象外でも、既定の分割・タブ移動が構造を壊さないよう握りつぶす(変換中は除く)
    const swallow = (f: ReturnType<typeof withCtx>) => (s: EditorState, d: unknown, v?: EditorView) => f(s, d, v) || !(v && v.composing);
    const plugins: Plugin[] = [
      history(),
      keymap({
        Enter: swallow(withCtx((v, c) => (c.caption ? true : applyOp(v, enterAt(current(v), c.id, c.offset))))),
        'Shift-Enter': () => true,
        Backspace: withCtx((v, c) => (c.offset > 0 ? false : c.caption ? true : applyOp(v, backspaceAtStart(current(v), c.id)) )),
        Delete: withCtx((_v, c) => c.atEnd),
        Tab: swallow(withCtx((v, c) => (c.caption ? true : applyOp(v, tabAt(current(v), c.id, c.offset))))),
        'Shift-Tab': swallow(withCtx((v, c) => (c.caption ? true : applyOp(v, shiftTabAt(current(v), c.id, c.offset))))),
        'Mod-z': undo,
        'Mod-y': redo,
        'Shift-Mod-z': redo,
      }),
      keymap(baseKeymap),
      new Plugin({
        // 構造を壊す変更(複数ブロックにまたがる削除など)は受け付けない
        filterTransaction: (tr) => {
          if (!tr.docChanged) return true;
          try {
            tr.doc.firstChild?.check();
            return tr.doc.childCount === 1;
          } catch {
            return false;
          }
        },
        props: {
          decorations: (state) => buildDecorations(state.doc, propsRef.current.style, propsRef.current.articleLabel),
          handlePaste: (view, event) => {
            const text = event.clipboardData?.getData('text/plain') ?? '';
            // 構造は貼り付けで持ち込まない。改行は除いて1つの文として入れる
            const flat = text.replace(/\s*[\r\n]+\s*/g, '');
            if (flat) view.dispatch(view.state.tr.insertText(flat).scrollIntoView());
            return true;
          },
          handleDrop: () => true,
        },
      }),
    ];

    const view = new EditorView(hostRef.current, {
      state: EditorState.create({ schema, doc: makeDoc(article), plugins }),
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': '条文の本文(試験版エディタ)。Enterで次の項や号、Tabで一段下げ、Shift+Tabで一段上げ' },
      dispatchTransaction(tr) {
        const next = view.state.apply(tr);
        view.updateState(next);
        if (tr.docChanged) {
          const a = pmToArticle(next.doc.firstChild!);
          lastBody.current = bodyOf(a);
          propsRef.current.onChange({ caption: a.caption, paragraphs: a.paragraphs });
        }
      },
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // 条を切り替えたときだけ作り直す(以降は親の変更を下の effect で取り込む)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article.id]);

  // 他の操作(検証パネルの修正など)で本文が変わったとき、エディタへ取り込む
  useEffect(() => {
    const view = viewRef.current;
    if (!view || bodyOf(article) === lastBody.current) return;
    lastBody.current = bodyOf(article);
    const doc = makeDoc({ ...article });
    view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content).setMeta('addToHistory', false));
  }, [article]);

  // 番号の表示に使う書式が変わったら描き直す
  useEffect(() => {
    viewRef.current?.dispatch(viewRef.current.state.tr.setMeta('redecorate', true));
  }, [style, articleLabel]);

  return <div ref={hostRef} className="pm-host" />;
}
