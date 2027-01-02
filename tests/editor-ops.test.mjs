import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let tmp, ops;
before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-ops-'));
  execFileSync(process.execPath,
    [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--esModuleInterop', '--skipLibCheck', '--outDir', tmp, 'src/editor/ops.ts'], { stdio: 'pipe' });
  ops = await import(pathToFileURL(path.join(tmp, 'editor/ops.js')).href);
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const art = () => ({
  kind: 'article', id: 'a', caption: '目的',
  paragraphs: [
    { id: 'p1', content: '次の各号に掲げる事項', items: [
      { id: 'i1', content: '甲', children: [] },
      { id: 'i2', content: '乙', children: [] },
      { id: 'i3', content: '丙', children: [] },
    ] },
    { id: 'p2', content: '第二項', items: [] },
  ],
});

describe('エディタの構造操作', () => {
  it('項の末尾でEnter: 新しい空の項が後ろにできる(号は元の項に残る)', () => {
    const r = ops.enterAt(art(), 'p1', 10);
    assert.equal(r.article.paragraphs.length, 3);
    assert.equal(r.article.paragraphs[0].items.length, 3);
    assert.equal(r.article.paragraphs[1].content, '');
  });
  it('項の途中でEnter: 後半と号が新しい項へ移る', () => {
    const r = ops.enterAt(art(), 'p1', 2);
    assert.equal(r.article.paragraphs[0].content, '次の');
    assert.equal(r.article.paragraphs[1].content, '各号に掲げる事項');
    assert.equal(r.article.paragraphs[1].items.length, 3);
  });
  it('Tab: 号は直前の号の下位へ、先頭の号は動かない', () => {
    const r = ops.tabAt(art(), 'i2', 0);
    assert.equal(r.article.paragraphs[0].items[0].children[0].id, 'i2');
    assert.equal(ops.tabAt(art(), 'i1', 0), null);
  });
  it('Tab: 第2項は第1項の号になる', () => {
    const r = ops.tabAt(art(), 'p2', 0);
    assert.equal(r.article.paragraphs.length, 1);
    assert.equal(r.article.paragraphs[0].items.at(-1).content, '第二項');
  });
  it('Shift+Tab: 最上位の号は新しい項になり、後続の号は順序を保って付いていく', () => {
    const r = ops.shiftTabAt(art(), 'i2');
    assert.deepEqual(r.article.paragraphs[0].items.map((i) => i.id), ['i1']);
    assert.equal(r.article.paragraphs[1].content, '乙');
    assert.deepEqual(r.article.paragraphs[1].items.map((i) => i.id), ['i3']);
  });
  it('Shift+Tab: 下位の号は親の直後の号になる', () => {
    const a = ops.tabAt(art(), 'i2', 0).article;
    const r = ops.shiftTabAt(a, 'i2');
    assert.deepEqual(r.article.paragraphs[0].items.map((i) => i.id), ['i1', 'i2', 'i3']);
  });
  it('Backspace先頭: 直前と結合。第1項の先頭は何もしない', () => {
    const r = ops.backspaceAtStart(art(), 'p2');
    assert.equal(r.article.paragraphs[0].content, '次の各号に掲げる事項第二項');
    assert.equal(r.focus.offset, 10);
    assert.equal(ops.backspaceAtStart(art(), 'p1'), null);
  });
  it('空の号でEnter: 号を抜けて新しい項になる', () => {
    const a = art();
    a.paragraphs[0].items[2].content = '';
    const r = ops.enterAt(a, 'i3', 0);
    assert.equal(r.article.paragraphs[0].items.length, 2);
    assert.equal(r.article.paragraphs[1].content, '');
  });
  it('複数行の貼り付け(項): 2行目以降は新しい項になり、後半と号は最後の項へ移る', () => {
    const r = ops.pasteLinesAt(art(), 'p1', 2, ['A', 'B', 'C']);
    assert.deepEqual(r.article.paragraphs.map((p) => p.content), ['次のA', 'B', 'C各号に掲げる事項', '第二項']);
    assert.equal(r.article.paragraphs[2].items.length, 3);
    assert.equal(r.article.paragraphs[0].items.length, 0);
    assert.equal(r.focus.offset, 1);
  });
  it('複数行の貼り付け(号): 同じ階層の号として並ぶ。空行は無視。1行だけなら挿入のみ', () => {
    const r = ops.pasteLinesAt(art(), 'i1', 1, ['x', '', 'y']);
    assert.deepEqual(r.article.paragraphs[0].items.map((i) => i.content), ['甲x', 'y', '乙', '丙'].map((c, i) => (i === 0 ? '甲x' : c)));
    const one = ops.pasteLinesAt(art(), 'p2', 0, ['前置き']);
    assert.equal(one.article.paragraphs[1].content, '前置き第二項');
    assert.equal(ops.pasteLinesAt(art(), 'p2', 0, ['', ' ']), null);
  });
});
