import type { ChangeMap } from './changeMarks';
import { computeTextDiffChunks } from '../utils/diffComparator';
import type { Node as PmNode } from 'prosemirror-model';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { ComputedNumberInfo, ItemNode, StyleConfig } from '../types/legal';
import { segmentTextByTerms, type ResolvedTermDefinition } from '../utils/termDefinitions';
import { computeItemNumbers, formatItemPrefix, formatNumberByStyle } from '../utils/numbering';

/**
 * 番号の表示(文書には入れない)。条ごとの結果は、条のノードが変わらず番号の元も同じなら使い回す
 * (ProseMirror はノードを共有するので、1文字入力しても変わるのは編集中の1条だけ)。
 */
export interface IssueTarget { title: string; text?: string }

interface Spec { from: number; to: number; label: string }

const cache = new WeakMap<PmNode, { key: string; specs: Spec[] }>();

/** 条の先頭を 0 とした位置での、見出し・項・号の番号ラベル */
function articleSpecs(article: PmNode, label: string, style: StyleConfig, styleKey: string): Spec[] {
  const key = `${label}|${styleKey}`;
  const hit = cache.get(article);
  if (hit && hit.key === key) return hit.specs;
  const specs: Spec[] = [{ from: 1, to: 1 + article.child(0).nodeSize, label }];
  const walkItems = (parent: PmNode, parentStart: number, depth: number) => {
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
      specs.push({ from: s.pos + 1, to: s.pos + 1 + s.node.child(0).nodeSize, label: formatItemPrefix(items[idx], idx, depth, style, nums.get(items[idx].id)) });
      walkItems(s.node, s.pos + 1, depth + 1);
    });
  };
  let pos = 1 + article.child(0).nodeSize;
  let pIdx = 0;
  article.forEach((c, _o, i) => {
    if (i === 0) return;
    pIdx += 1;
    const showNum = !(pIdx === 1 && style.omitFirstParagraphNum);
    specs.push({ from: pos + 1, to: pos + 1 + c.child(0).nodeSize, label: showNum ? formatNumberByStyle(pIdx, style.paragraphFormat) : '' });
    walkItems(c, pos + 1, 0);
    pos += c.nodeSize;
  });
  cache.set(article, { key, specs });
  return specs;
}

interface TermSpec { from: number; to: number; id: string; site: boolean }
const termCache = new WeakMap<PmNode, { defs: ResolvedTermDefinition[]; specs: TermSpec[] }>();

/** 条の先頭を 0 とした位置での、用語の出現箇所(条のノードと用語一覧が同じなら使い回す) */
function termSpecs(article: PmNode, defs: ResolvedTermDefinition[]): TermSpec[] {
  const hit = termCache.get(article);
  if (hit && hit.defs === defs) return hit.specs;
  const specs: TermSpec[] = [];
  const articleId = article.attrs.id as string;
  const scan = (node: PmNode, start: number, paragraphId: string, isItem: boolean) => {
    const text = node.child(0).textContent;
    const textStart = start + 2; // 要素の開始 + 本文ブロックの開始
    if (text) {
      let off = 0;
      for (const seg of segmentTextByTerms(text, defs, { articleId, paragraphId, itemId: isItem ? (node.attrs.id as string) : undefined })) {
        if (seg.def) specs.push({ from: textStart + off, to: textStart + off + seg.text.length, id: seg.def.id, site: Boolean(seg.isDefinitionSite) });
        off += seg.text.length;
      }
    }
    let p = start + 1 + node.child(0).nodeSize;
    node.forEach((c, _o, i) => {
      if (i === 0) return;
      scan(c, p, paragraphId, true);
      p += c.nodeSize;
    });
  };
  let pos = 1 + article.child(0).nodeSize;
  article.forEach((c, _o, i) => {
    if (i === 0) return;
    scan(c, pos, c.attrs.id as string, false);
    pos += c.nodeSize;
  });
  termCache.set(article, { defs, specs });
  return specs;
}

/** 文書全体(区分の入れ子を含む)の番号デコレーション */
export function buildDocDecorations(
  doc: PmNode,
  numbers: Map<string, ComputedNumberInfo>,
  style: StyleConfig,
  styleKey: string,
  /** 条ID → 確認が必要な事項の見出し(検査結果。条の外枠に印を付ける) */
  issues?: Map<string, string[]>,
  /** 項・号のID → 指摘(本文中の該当箇所があれば text)。文字単位の印に使う */
  targets?: Map<string, IssueTarget[]>,
  /** 定義済みの用語(本文中の該当箇所に下線を付ける) */
  terms?: ResolvedTermDefinition[],
  /** 基準版との差(表示専用の変更マーク) */
  changes?: ChangeMap
): DecorationSet {
  const decos: Decoration[] = [];
  const walk = (parent: PmNode, start: number) => {
    let pos = start;
    parent.forEach((n) => {
      if (n.type.name === 'article') {
        const label = numbers.get(n.attrs.id)?.displayLabel ?? '条';
        const found = issues?.get(n.attrs.id);
        if (found && found.length > 0) {
          decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'pm-has-issue', 'data-issues': `確認${found.length}件: ${found.slice(0, 3).join(' / ')}`, title: found.join('\n') }));
        }
        if (found && found.length > 0 && targets && targets.size > 0) {
          n.descendants((c, rel) => {
            if (c.type.name !== 'paragraph' && c.type.name !== 'item') return true;
            const ts = targets.get(c.attrs.id);
            if (ts) {
              const textNode = c.child(0);
              const textStart = pos + 1 + rel + 1 + 1; // 条の内側 + 項/号の開始 + 本文ブロックの開始
              const full = textNode.textContent;
              for (const t of ts) {
                const at = t.text ? full.indexOf(t.text) : -1;
                if (at >= 0 && t.text) {
                  decos.push(Decoration.inline(textStart + at, textStart + at + t.text.length, { class: 'pm-issue-mark', title: t.title }));
                } else {
                  decos.push(Decoration.node(pos + 1 + rel + 1, pos + 1 + rel + 1 + textNode.nodeSize, { class: 'pm-issue-block', title: t.title }));
                }
              }
            }
            return true;
          });
        }
        if (changes) {
          if (changes.addedArticles.has(n.attrs.id)) {
            decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'pm-chg-art-add', title: '基準版に無い条(新規)' }));
          }
          if (changes.moved.has(n.attrs.id)) {
            decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'pm-chg-moved', title: '基準版から位置が移動した条' }));
          }
          const capBefore = changes.captions.get(n.attrs.id);
          if (capBefore !== undefined) {
            const cap = n.child(0);
            decos.push(Decoration.node(pos + 1, pos + 1 + cap.nodeSize, { class: 'pm-chg-cap', title: `変更前の見出し: ${capBefore || '(なし)'}` }));
          }
          const removed = changes.removedCount.get(n.attrs.id);
          if (removed) {
            decos.push(Decoration.widget(pos + 1, () => {
              const el = document.createElement('div');
              el.className = 'pm-chg-removed';
              el.contentEditable = 'false';
              el.textContent = `基準版にあった項・号が ${removed}件 削除されています`;
              return el;
            }, { side: -1, key: `rm-${n.attrs.id}-${removed}` }));
          }
          if (changes.nodes.size > 0 || changes.moved.size > 0) {
            n.descendants((c, rel) => {
              if (c.type.name !== 'paragraph' && c.type.name !== 'item') return true;
              if (changes.moved.has(c.attrs.id)) {
                decos.push(Decoration.node(pos + 1 + rel, pos + 1 + rel + c.nodeSize, { class: 'pm-chg-moved', title: '基準版から位置が移動した項・号' }));
              }
              const ch = changes.nodes.get(c.attrs.id);
              if (!ch) return true;
              const textNode = c.child(0);
              const blockStart = pos + 1 + rel + 1;
              const textStart = blockStart + 1;
              if (ch.kind === 'added') {
                decos.push(Decoration.node(blockStart, blockStart + textNode.nodeSize, { class: 'pm-chg-add', title: '基準版に無い項・号(新規)' }));
              } else {
                const after = textNode.textContent;
                const { afterChunks, beforeChunks } = computeTextDiffChunks(ch.before ?? '', after);
                let off = 0;
                for (const k of afterChunks) {
                  if (k.type === 'insert') decos.push(Decoration.inline(textStart + off, textStart + off + k.text.length, { class: 'pm-chg-ins' }));
                  off += k.text.length;
                }
                const dels = beforeChunks.filter((k) => k.type === 'delete').map((k) => k.text);
                if (dels.length > 0) {
                  decos.push(Decoration.widget(textStart + after.length, () => {
                    const el = document.createElement('span');
                    el.className = 'pm-chg-del';
                    el.contentEditable = 'false';
                    el.textContent = `〔削除: ${dels.join(' … ')}〕`;
                    return el;
                  }, { side: 1, key: `del-${c.attrs.id}-${dels.join('')}` }));
                }
              }
              return true;
            });
          }
        }
        if (terms && terms.length > 0) {
          for (const t of termSpecs(n, terms)) {
            decos.push(Decoration.inline(pos + t.from, pos + t.to, { class: t.site ? 'pm-term pm-term-site' : 'pm-term', 'data-term': t.id, title: 'Ctrl/⌘+クリックで定義を表示' }));
          }
        }
        for (const s of articleSpecs(n, label, style, styleKey)) {
          decos.push(Decoration.node(pos + s.from, pos + s.to, { 'data-num': s.label }));
        }
      } else if (n.type.name.startsWith('container_') && n.type.name !== 'container_title') {
        const title = n.child(0);
        const cc = changes?.containers.get(n.attrs.id);
        if (cc) {
          decos.push(Decoration.node(pos + 1, pos + 1 + title.nodeSize, { class: cc.kind === 'added' ? 'pm-chg-add' : 'pm-chg-cap', title: cc.kind === 'added' ? '基準版に無い区分(新規)' : `変更前の名称: ${cc.before || '(なし)'}` }));
        }
        if (changes?.moved.has(n.attrs.id)) {
          decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'pm-chg-moved', title: '基準版から位置が移動した区分' }));
        }
        decos.push(Decoration.node(pos + 1, pos + 1 + title.nodeSize, { 'data-num': numbers.get(n.attrs.id)?.displayLabel ?? '' }));
        walk(n, pos + 1);
      }
      pos += n.nodeSize;
    });
  };
  walk(doc, 0);
  return DecorationSet.create(doc, decos);
}
