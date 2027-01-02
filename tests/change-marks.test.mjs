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

  it('見出し・区分名の変更と、条・項の並べ替えを検出する', () => {
    const base = seeds.createSeedDocuments()[0];
    const cur = structuredClone(base);
    const cont = cur.provisions.find((n) => n.kind === 'container');
    cont.title += '改';
    const list = cont.children.filter((n) => n.kind === 'article');
    const a0 = list[0];
    a0.caption += '改';
    // 先頭の条を区分内の末尾へ移す
    cont.children = [...cont.children.slice(1), cont.children[0]];
    const m = cm.buildChangeMap(base, cur);
    assert.equal(m.containers.get(cont.id).kind, 'modified');
    assert.ok(m.captions.has(a0.id));
    assert.ok(m.moved.has(a0.id));
    assert.equal([...m.moved].length, 1);
    // 項の入れ替え
    const cur2 = structuredClone(base);
    const art = arts(cur2).find((a) => a.paragraphs.length >= 2);
    if (art) {
      art.paragraphs.reverse();
      const m2 = cm.buildChangeMap(base, cur2);
      assert.ok(m2.moved.size >= 1);
    }
  });
});
