// 計測用の大規模文書(約300条)を作る: node scripts/gen-large-doc.mjs [条数] > public/samples/large-300.json
// 同梱の規程の条を複製して章に並べ直し、ID・タイトルだけ付け替える(単体JSONとして「規程を追加・取込」で読み込める)。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const total = Number(process.argv[2] ?? 300);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-large-'));
execFileSync(process.execPath, [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022', '--esModuleInterop', '--skipLibCheck', '--outDir', tmp, 'src/data/seedDocuments.ts'], { stdio: 'pipe' });
const { createSeedDocuments } = await import(pathToFileURL(path.join(tmp, 'data/seedDocuments.js')).href);
const doc = createSeedDocuments()[0];
const arts = [];
const walk = (ns) => ns.forEach((n) => (n.kind === 'article' ? arts.push(n) : walk(n.children)));
walk(doc.provisions);
const reid = (o, s) => JSON.parse(JSON.stringify(o).replace(/"id":"([^"]+)"/g, (_m, id) => `"id":"${id}_${s}"`));
const chapters = [];
let n = 0;
for (let c = 0; n < total; c++) {
  const children = [];
  for (let k = 0; k < 15 && n < total; k++, n++) children.push(reid(arts[n % arts.length], n));
  chapters.push({ kind: 'container', id: `ch_large_${c}`, level: 'chapter', title: `計測用の章${c + 1}`, children });
}
const out = { ...doc, id: 'doc_large_sample', meta: { ...doc.meta, title: `計測用の大規模規程(${total}条)` }, provisions: chapters, revisions: [], entities: [], citations: [] };
process.stdout.write(JSON.stringify(out));
fs.rmSync(tmp, { recursive: true, force: true });
