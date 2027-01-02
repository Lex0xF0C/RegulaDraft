import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 段階A(出力不変の担保): 同梱の全シード規程について AKN XML 出力を
 * tests/golden/ のゴールデンと比較する。リファクタリングで出力が変わらないことを保証する。
 * 意図して出力を変えた場合のみ `UPDATE_GOLDEN=1 npm test` で更新し、CHANGELOG に記録すること。
 */
let tmpOutDir;
let seeds;
let xmlOut;

const GOLDEN_DIR = path.resolve('tests/golden');

// 実行日に依存する値(生成日)を固定化する
function normalize(xml) {
  return xml.replace(/date="\d{4}-\d{2}-\d{2}" name="生成"/g, 'date="0000-00-00" name="生成"');
}

before(async () => {
  tmpOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-golden-'));
  execFileSync(
    process.execPath,
    [
      path.resolve('node_modules/typescript/bin/tsc'),
      '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--esModuleInterop', '--skipLibCheck', '--outDir', tmpOutDir,
      'src/data/seedDocuments.ts',
      'src/utils/xmlAkomaNtoso.ts',
      'src/utils/annotations.ts',
    ],
    { stdio: 'pipe' }
  );
  seeds = await import(pathToFileURL(path.join(tmpOutDir, 'data/seedDocuments.js')).href);
  xmlOut = await import(pathToFileURL(path.join(tmpOutDir, 'utils/xmlAkomaNtoso.js')).href);
});

after(() => {
  if (tmpOutDir && fs.existsSync(tmpOutDir)) fs.rmSync(tmpOutDir, { recursive: true, force: true });
});

describe('AKN 出力ゴールデン(出力不変の担保)', () => {
  for (const version of ['3.0', '3.1']) {
    it(`全シード規程の AKN ${version} 出力がゴールデンと一致する`, () => {
      const docs = seeds.createSeedDocuments();
      assert.ok(docs.length > 0);
      const actual = docs
        .map((d) => `<!-- ${d.id} -->\n${normalize(xmlOut.serializeToAkomaNtoso(d, version))}`)
        .join('\n');
      const file = path.join(GOLDEN_DIR, `seed-akn-${version}.xml`);
      if (process.env.UPDATE_GOLDEN === '1' || !fs.existsSync(file)) {
        fs.mkdirSync(GOLDEN_DIR, { recursive: true });
        fs.writeFileSync(file, actual);
      }
      assert.equal(actual, fs.readFileSync(file, 'utf8'));
    });
  }
});

describe('レビュー注釈のAKN出力(書き出し時に選ぶ。既定は含めない)', () => {
  it('既定では注釈があっても出力は注釈なしと同一。含める指定のときだけ <proprietary> に入る', () => {
    const doc = seeds.createSeedDocuments()[0];
    const base = normalize(xmlOut.serializeToAkomaNtoso(doc, '3.1'));
    const art = (function walk(ns) { for (const n of ns) { if (n.kind === 'container') { const r = walk(n.children); if (r) return r; } else return n; } })(doc.provisions);
    doc.annotations = [{ id: 'c1', nodeId: art.id, kind: 'comment', body: '定義が曖昧', authorName: 'A', authorRole: 'reviewer', status: 'open', createdAt: '2026-12-31T00:00:01.000Z' }];
    assert.equal(normalize(xmlOut.serializeToAkomaNtoso(doc, '3.1')), base);
    assert.equal(normalize(xmlOut.serializeToAkomaNtoso(doc, '3.1', { includeAnnotations: false })), base);
    const withAnn = xmlOut.serializeToAkomaNtoso(doc, '3.1', { includeAnnotations: true });
    assert.ok(withAnn.includes('<reguladraft:annotations') && withAnn.includes('定義が曖昧'));
  });
});
