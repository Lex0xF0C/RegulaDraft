import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let tmp, seeds, cm;
before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-chg-'));
  execFileSync(process.execPath, [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
    '--esModuleInterop', '--skipLibCheck', '--outDir', tmp, 'src/data/seedDocuments.ts', 'src/editor/changeMarks.ts'], { stdio: 'pipe' });
  seeds = await import(pathToFileURL(path.join(tmp, 'data/seedDocuments.js')).href);
  cm = await import(pathToFileURL(path.join(tmp, 'editor/changeMarks.js')).href);
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const arts = (doc) => { const w = (ns) => ns.flatMap((n) => (n.kind === 'container' ? w(n.children) : [n])); return w(doc.provisions); };

describe('本文上の変更マーク(表示専用)', () => {
  it('同一なら差なし。修正・追加・削除を検出する', () => {
    const base = seeds.createSeedDocuments()[0];
    const cur = structuredClone(base);
    assert.equal(cm.buildChangeMap(base, cur).total, 0);
    const a = arts(cur)[0];
    a.paragraphs[0].content += '追記';
    a.paragraphs.push({ id: 'p_new', content: '新しい項', items: [] });
    const a2 = arts(cur)[1];
    const removedId = a2.paragraphs.pop().id;
    const m = cm.buildChangeMap(base, cur);
    assert.equal(m.nodes.get(a.paragraphs[0].id).kind, 'modified');
    assert.equal(m.nodes.get('p_new').kind, 'added');
    assert.equal(m.removedCount.get(a2.id), 1, removedId);
    assert.equal(m.total, 3);
  });
});
