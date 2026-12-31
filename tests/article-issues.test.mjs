import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let tmp, seeds, numbering, issues;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-issues-'));
  execFileSync(
    process.execPath,
    [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--esModuleInterop', '--skipLibCheck', '--outDir', tmp,
      'src/data/seedDocuments.ts', 'src/utils/numbering.ts', 'src/utils/articleIssues.ts'],
    { stdio: 'pipe' }
  );
  const imp = (f) => import(pathToFileURL(path.join(tmp, f)).href);
  seeds = await imp('data/seedDocuments.js');
  numbering = await imp('utils/numbering.js');
  issues = await imp('utils/articleIssues.js');
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('summarizeDocumentIssues(条ごとの確認件数)', () => {
  it('条別件数の合計は全体件数以下で、全シード規程の検査は十分高速', () => {
    const docs = seeds.createSeedDocuments();
    let worst = 0;
    for (const doc of docs) {
      const numbers = numbering.computeDocumentNumbers(doc);
      const t0 = performance.now();
      const s = issues.summarizeDocumentIssues(doc, numbers, docs);
      worst = Math.max(worst, performance.now() - t0);
      let perArticle = 0;
      for (const c of s.byArticle.values()) perArticle += c.error + c.warning;
      assert.ok(perArticle <= s.total);
    }
    // 全文書再検証でも体感に影響しない(変更条だけの再検証は不要と判断する根拠)
    assert.ok(worst < 500, `検査が遅い: ${worst}ms`);
    console.log(`  最大の検査時間: ${worst.toFixed(1)}ms`);
  });

  it('本文に誤りを入れた条にだけバッジ件数が付く', () => {
    const docs = seeds.createSeedDocuments();
    const doc = docs[0];
    const numbers = numbering.computeDocumentNumbers(doc);
    const before = issues.summarizeDocumentIssues(doc, numbers, docs);
    const art = doc.provisions.flatMap((n) => (n.kind === 'container' ? n.children : [n])).find((n) => n.kind === 'article');
    art.paragraphs[0].content = '第第一条（誤り' + art.paragraphs[0].content;
    const after = issues.summarizeDocumentIssues(doc, numbering.computeDocumentNumbers(doc), docs);
    const b = before.byArticle.get(art.id);
    const a = after.byArticle.get(art.id);
    assert.ok((a?.error ?? 0) + (a?.warning ?? 0) > (b ? b.error + b.warning : 0));
  });
});
