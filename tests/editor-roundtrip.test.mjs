import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

let tmp, seeds, conv, schemaMod, profiles;
before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-ed-'));
  execFileSync(process.execPath,
    [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--esModuleInterop', '--skipLibCheck', '--outDir', tmp, 'src/data/seedDocuments.ts', 'src/editor/convert.ts', 'src/editor/schema.ts'],
    { stdio: 'pipe' });
  // 出力先から node_modules を解決できるようにする
  fs.symlinkSync(path.resolve('node_modules'), path.join(tmp, 'node_modules'), 'dir');
  const imp = (f) => import(pathToFileURL(path.join(tmp, f)).href);
  seeds = await imp('data/seedDocuments.js');
  conv = await imp('editor/convert.js');
  schemaMod = await imp('editor/schema.js');
  profiles = await imp('data/structureProfiles.js');
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('エディタ変換層', () => {
  it('同梱の全規程で 変換→逆変換 が完全一致する(全プロファイル)', () => {
    for (const p of profiles.STRUCTURE_PROFILE_LIST) {
      const schema = schemaMod.buildSchema(p);
      for (const doc of seeds.createSeedDocuments()) {
        const pm = conv.provisionsToPmDoc(schema, doc.provisions);
        assert.deepEqual(conv.pmDocToProvisions(pm), doc.provisions, `${p.id}/${doc.meta.title}`);
      }
    }
  });

  it('プロファイルに合わない文書も失わず往復する', () => {
    const schema = schemaMod.buildSchema(profiles.STRUCTURE_PROFILES.guideline);
    const doc = seeds.createSeedDocuments()[0];
    const pm = conv.provisionsToPmDoc(schema, doc.provisions);
    assert.deepEqual(conv.pmDocToProvisions(pm), doc.provisions);
  });

  it('JSON 経由でも一致する(保存・復元の想定)', () => {
    const schema = schemaMod.buildSchema();
    for (const doc of seeds.createSeedDocuments()) {
      const pm = conv.provisionsToPmDoc(schema, doc.provisions);
      const back = schema.nodeFromJSON(JSON.parse(JSON.stringify(pm.toJSON())));
      assert.deepEqual(conv.pmDocToProvisions(back), doc.provisions);
    }
  });
});
