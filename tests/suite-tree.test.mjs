import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-suite-'));
execFileSync(process.execPath, [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022', '--esModuleInterop', '--skipLibCheck', '--outDir', tmp, 'src/data/seedDocuments.ts', 'src/utils/suiteGraph.ts'], { stdio: 'pipe' });
const { createSeedDocuments } = await import(pathToFileURL(path.join(tmp, 'data/seedDocuments.js')).href);
const { analyzeRegulationSuite } = await import(pathToFileURL(path.join(tmp, 'utils/suiteGraph.js')).href);

const count = (entries, id) => entries.reduce((n, e) => n + (e.node.doc.id === id ? 1 : 0) + count(e.children, id), 0);

test('親が複数ある文書は系統ツリーに1回だけ出る', () => {
  const docs = createSeedDocuments();
  // 2つの文書が同じ子を委任先にする(親が2つ)状態を作る
  const [a, b, c] = docs;
  const docs2 = docs.map((d) => (d.id === a.id || d.id === b.id ? { ...d, delegatedToDocIds: [...(d.delegatedToDocIds ?? []), c.id] } : d));
  const an = analyzeRegulationSuite(docs2);
  for (const d of docs2) {
    assert.equal(count(an.connectedTrees, d.id) <= 1, true, `${d.meta.title} が木に複数回出ている`);
    for (const sys of an.systems) assert.equal(count(sys.connectedTrees, d.id) <= 1, true);
  }
});
