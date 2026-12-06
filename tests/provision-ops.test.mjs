import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let tmp;
let ops;

const art = (id, extra = {}) => ({ kind: 'article', id, caption: id, paragraphs: [], ...extra });
const doc = () => ({
  style: { branchStartFrom: 2 },
  updatedAt: '2000-01-01T00:00:00.000Z',
  provisions: [
    { kind: 'container', id: 'c1', level: 'chapter', title: '章', children: [art('a1'), art('a2')] },
    art('a3'),
  ],
  supplProvisions: [{ id: 's1', articles: [art('a9')] }],
});

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-ops-'));
  execFileSync(
    process.execPath,
    [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--skipLibCheck', '--outDir', tmp, 'src/utils/provisionOps.ts'],
    { stdio: 'pipe' }
  );
  ops = await import(pathToFileURL(path.join(tmp, 'utils/provisionOps.js')).href);
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('provisionOps(条文ツリー純関数)', () => {
  it('入れ子の条を更新し、元データを変更しない', () => {
    const d = doc();
    const n = ops.updateArticleInDoc(d, 'a2', (a) => ({ ...a, caption: '新' }));
    assert.equal(n.provisions[0].children[1].caption, '新');
    assert.equal(d.provisions[0].children[1].caption, 'a2');
    assert.notEqual(n.updatedAt, d.updatedAt);
  });
  it('附則の条も更新できる', () => {
    const n = ops.updateArticleInDoc(doc(), 'a9', (a) => ({ ...a, caption: 'X' }));
    assert.equal(n.supplProvisions[0].articles[0].caption, 'X');
  });
  it('指定条の直後へ枝番条を挿入する', () => {
    const n = ops.insertArticleAfterInDoc(doc(), 'a1', true);
    const kids = n.provisions[0].children;
    assert.equal(kids.length, 3);
    assert.equal(kids[1].isBranch, true);
    assert.equal(kids[1].manualBranch, '2');
  });
  it('端では移動せず、範囲内では入れ替える', () => {
    const d = doc();
    assert.deepEqual(ops.moveProvisionInDoc(d, 'a1', -1).provisions[0].children.map((x) => x.id), ['a1', 'a2']);
    assert.deepEqual(ops.moveProvisionInDoc(d, 'a1', 1).provisions[0].children.map((x) => x.id), ['a2', 'a1']);
  });
  it('削除と容器への追加', () => {
    const d = ops.deleteProvisionInDoc(doc(), 'a2');
    assert.deepEqual(d.provisions[0].children.map((x) => x.id), ['a1']);
    const e = ops.appendInsideContainerInDoc(doc(), 'c1', 'section');
    assert.equal(e.provisions[0].children.at(-1).level, 'section');
  });
  it('文末キューを検出する', () => {
    assert.deepEqual(ops.detectSentenceCues('第3条に従い実施しなければならない。'), ['義務', '参照: 第3条']);
  });
});
