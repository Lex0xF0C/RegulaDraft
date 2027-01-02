import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let tmp, m, seeds;
before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-suppl-'));
  execFileSync(process.execPath,
    [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--esModuleInterop', '--skipLibCheck', '--outDir', tmp, 'src/editor/supplMapping.ts', 'src/data/seedDocuments.ts'], { stdio: 'pipe' });
  m = await import(pathToFileURL(path.join(tmp, 'editor/supplMapping.js')).href);
  seeds = await import(pathToFileURL(path.join(tmp, 'data/seedDocuments.js')).href);
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('附則とエディタ用の条の並びの相互変換', () => {
  it('同梱の全規程の全附則で、変換→逆変換が完全一致する(項のみ・条のみ・両方)', () => {
    let n = 0;
    for (const doc of seeds.createSeedDocuments()) {
      for (const s of doc.supplProvisions) {
        const lead = s.paragraphs.length > 0 ? { kind: 'article', id: m.supplLeadId(s.id), caption: '', paragraphs: s.paragraphs } : null;
        assert.deepEqual(m.provisionsToSuppl(s, m.supplToProvisions(s, lead)), s);
        n++;
      }
    }
    assert.ok(n > 0);
  });
  it('リードを削除すると附則の項が空になり、条は残る。並び順が変わってもリードの項は paragraphs に戻る', () => {
    const s = { id: 's1', title: '附則', paragraphs: [{ id: 'p', content: 'x', items: [] }], articles: [{ kind: 'article', id: 'a', caption: '', paragraphs: [] }] };
    const lead = { kind: 'article', id: 's1::lead', caption: '', paragraphs: s.paragraphs };
    const seq = m.supplToProvisions(s, lead);
    assert.deepEqual(m.provisionsToSuppl(s, seq.slice(1)).paragraphs, []);
    assert.equal(m.provisionsToSuppl(s, seq.slice(1)).articles.length, 1);
    assert.deepEqual(m.provisionsToSuppl(s, [seq[1], seq[0]]).paragraphs, s.paragraphs);
  });
});
