import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let tmp, ops, seeds;
before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-aops-'));
  execFileSync(process.execPath,
    [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--esModuleInterop', '--skipLibCheck', '--outDir', tmp, 'src/editor/articleOps.ts', 'src/data/seedDocuments.ts'], { stdio: 'pipe' });
  ops = await import(pathToFileURL(path.join(tmp, 'editor/articleOps.js')).href);
  seeds = await import(pathToFileURL(path.join(tmp, 'data/seedDocuments.js')).href);
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const art = (id, n) => ({ kind: 'article', id, caption: id, paragraphs: Array.from({ length: n }, (_, i) => ({ id: `${id}p${i + 1}`, content: `${id}-${i + 1}`, items: [] })) });
const tree = () => [
  { kind: 'container', id: 'c1', level: 'chapter', title: '一', children: [art('a1', 3), art('a2', 1)] },
  { kind: 'container', id: 'c2', level: 'chapter', title: '二', children: [art('a3', 2)] },
];
const ids = (ns) => ns.map((n) => (n.kind === 'container' ? `${n.id}[${ids(n.children)}]` : n.id)).join(',');
const countParas = (ns) => ns.reduce((s, n) => s + (n.kind === 'container' ? countParas(n.children) : n.paragraphs.length), 0);

describe('条の分割・結合・移動', () => {
  it('分割: 指定の項から後ろが直後の新しい条になる。項の総数は不変・元は変更されない', () => {
    const src = tree();
    const r = ops.splitArticleAt(src, 'a1', 1);
    assert.equal(r.provisions[0].children.length, 3);
    assert.deepEqual(r.provisions[0].children[0].paragraphs.map((p) => p.id), ['a1p1']);
    assert.deepEqual(r.provisions[0].children[1].paragraphs.map((p) => p.id), ['a1p2', 'a1p3']);
    assert.equal(r.focusId, 'a1p2');
    assert.equal(countParas(r.provisions), countParas(src));
    assert.equal(src[0].children.length, 2);
    assert.equal(ops.splitArticleAt(src, 'a1', 0), null);
    assert.equal(ops.splitArticleAt(src, 'a1', 3), null);
  });
  it('結合: 直後の条の項を取り込み、区分をまたぐ結合はしない', () => {
    const r = ops.mergeWithNext(tree(), 'a1');
    assert.equal(r.provisions[0].children.length, 1);
    assert.equal(r.provisions[0].children[0].paragraphs.length, 4);
    assert.equal(ops.mergeWithNext(tree(), 'a2'), null);
  });
  it('分割→結合で項の並びが元に戻る', () => {
    const src = tree();
    const s = ops.splitArticleAt(src, 'a1', 2);
    const m = ops.mergeWithNext(s.provisions, 'a1');
    assert.deepEqual(m.provisions[0].children[0].paragraphs, src[0].children[0].paragraphs);
  });
  it('移動: 区分内で入れ替え、端では隣の区分へ移る', () => {
    assert.equal(ids(ops.moveArticle(tree(), 'a2', -1).provisions), 'c1[a2,a1],c2[a3]');
    assert.equal(ids(ops.moveArticle(tree(), 'a2', 1).provisions), 'c1[a1],c2[a2,a3]');
    assert.equal(ids(ops.moveArticle(tree(), 'a3', -1).provisions), 'c1[a1,a2,a3],c2[]');
    assert.equal(ops.moveArticle(tree(), 'a1', -1), null);
    assert.equal(ops.moveArticle(tree(), 'a3', 1), null);
  });
  it('同梱の全規程で、全条を順に下へ動かしても条の集合が変わらない', () => {
    for (const doc of seeds.createSeedDocuments()) {
      const all = [];
      const w = (ns) => ns.forEach((n) => (n.kind === 'article' ? all.push(n.id) : w(n.children)));
      w(doc.provisions);
      for (const id of all) {
        const r = ops.moveArticle(doc.provisions, id, 1);
        if (!r) continue;
        const after = [];
        const w2 = (ns) => ns.forEach((n) => (n.kind === 'article' ? after.push(n.id) : w2(n.children)));
        w2(r.provisions);
        assert.deepEqual([...after].sort(), [...all].sort());
      }
    }
  });
  it('追加: 直後に空の条ができ、削除: 隣へカーソルが移る。最後の1条は消せない', () => {
    const r = ops.insertArticleAfter(tree(), 'a1');
    assert.equal(r.provisions[0].children.length, 3);
    assert.equal(r.provisions[0].children[1].caption, '');
    assert.equal(r.provisions[0].children[1].paragraphs[0].id, r.focusId);
    const d = ops.deleteArticle(tree(), 'a2');
    assert.equal(ids(d.provisions), 'c1[a1],c2[a3]');
    assert.equal(d.focusId, 'a1p1');
    const only = [{ kind: 'article', id: 'x', caption: '', paragraphs: [{ id: 'xp', content: '', items: [] }] }];
    assert.equal(ops.deleteArticle(only, 'x'), null);
  });
  it('区分の移動: 同じ階層で入れ替わり、端では動かない', () => {
    assert.equal(ids(ops.moveContainer(tree(), 'c1', 1).provisions), 'c2[a3],c1[a1,a2]');
    assert.equal(ops.moveContainer(tree(), 'c1', -1), null);
    assert.equal(ops.moveContainer(tree(), 'c2', 1), null);
  });
  it('追加・分割・結合・削除・移動を重ねても、条・項・号のIDは重複しない(同梱の全規程)', () => {
    const collect = (ns, out) => ns.forEach((n) => { out.push(n.id); if (n.kind === 'container') collect(n.children, out); else n.paragraphs.forEach((p) => { out.push(p.id); const w = (it) => it.forEach((i) => { out.push(i.id); w(i.children); }); w(p.items); }); });
    for (const doc of seeds.createSeedDocuments()) {
      let ps = doc.provisions;
      const first = (ns) => ns.find((n) => n.kind === 'article') ?? first(ns.find((n) => n.kind === 'container').children);
      for (let k = 0; k < 5; k++) {
        const a = first(ps);
        ps = ops.insertArticleAfter(ps, a.id).provisions;
        ps = ops.insertContainerAfter(ps, null, 'chapter').provisions;
        const b = first(ps);
        if (b.paragraphs.length > 1) ps = ops.splitArticleAt(ps, b.id, 1).provisions;
        ps = ops.moveArticle(ps, b.id, 1)?.provisions ?? ps;
      }
      const ids = [];
      collect(ps, ids);
      assert.equal(new Set(ids).size, ids.length, doc.meta.title);
    }
  });
  it('枝番の条の挿入、区分の中への条・下位区分の追加', () => {
    const b = ops.insertArticleAfter(tree(), 'a1', '2');
    const nb = b.provisions[0].children[1];
    assert.equal(nb.isBranch, true);
    assert.equal(nb.manualBranch, '2');
    const a = ops.appendInsideContainer(tree(), 'c2', 'article');
    assert.equal(a.provisions[1].children.length, 2);
    const s = ops.appendInsideContainer(tree(), 'c1', 'container');
    assert.equal(s.provisions[0].children.at(-1).level, 'section');
    const none = tree();
    none[0].level = 'division';
    assert.equal(ops.appendInsideContainer(none, 'c1', 'container'), null);
  });
  it('必須の条の追加: 最後の区分の末尾に、見出しと標準文案つきで入る', () => {
    const r = ops.addRequiredArticles(tree(), [{ label: '目的', alternatives: ['この規程は、〇〇を目的とする。'] }, { label: '定義' }]);
    const kids = r.provisions[1].children;
    assert.deepEqual(kids.map((k) => k.caption), ['a3', '目的', '定義']);
    assert.equal(kids[1].paragraphs[0].content, 'この規程は、〇〇を目的とする。');
    assert.equal(kids[2].paragraphs[0].content, '');
    assert.equal(ops.addRequiredArticles(tree(), []), null);
    const c = ops.appendInsideContainer(tree(), 'c1', 'container', 'division');
    assert.equal(c.provisions[0].children.at(-1).level, 'division');
  });
});
