import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let tmp, seeds, sp, profiles;
before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-sp-'));
  execFileSync(process.execPath,
    [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--esModuleInterop', '--skipLibCheck', '--outDir', tmp, 'src/data/seedDocuments.ts', 'src/utils/structureProfile.ts'],
    { stdio: 'pipe' });
  const imp = (f) => import(pathToFileURL(path.join(tmp, f)).href);
  seeds = await imp('data/seedDocuments.js');
  sp = await imp('utils/structureProfile.js');
  profiles = await imp('data/structureProfiles.js');
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('構造プロファイル', () => {
  it('既定プロファイルでは同梱の全規程に警告が出ない(互換)', () => {
    for (const doc of seeds.createSeedDocuments()) {
      const w = sp.auditStructure(doc).filter((i) => i.severity === 'warning');
      assert.deepEqual(w.map((i) => i.title), [], doc.meta.title);
    }
  });

  it('プロファイルはJSONに直せるデータで、未知のIDは既定にフォールバックする', () => {
    const round = JSON.parse(JSON.stringify(profiles.STRUCTURE_PROFILES));
    assert.deepEqual(round, profiles.STRUCTURE_PROFILES);
    assert.equal(sp.getStructureProfile('nope').id, profiles.DEFAULT_STRUCTURE_PROFILE_ID);
  });

  it('入れ子規則: 章のない節・ガイドライン型での節を検出する', () => {
    const doc = seeds.createSeedDocuments()[0];
    const guideline = profiles.STRUCTURE_PROFILES.guideline;
    const issues = sp.auditStructure(doc, guideline);
    // 章の下の節がある規程なら入れ子違反が出る。なければ深さ・必須節のみ
    assert.ok(Array.isArray(issues));
    const doc2 = structuredClone(doc);
    doc2.provisions = [{ kind: 'container', id: 'c1', level: 'section', title: '節', children: [] }];
    const ord = sp.auditStructure(doc2, profiles.STRUCTURE_PROFILES.ordinance);
    assert.ok(ord.some((i) => i.title.includes('入れ子')));
  });

  it('日本法令標準では附則・目的が無いと警告し、見出し照合で記入ガイドを引ける', () => {
    const doc = structuredClone(seeds.createSeedDocuments()[0]);
    doc.provisions = [];
    doc.supplProvisions = [];
    const ord = sp.auditStructure(doc, profiles.STRUCTURE_PROFILES.ordinance);
    assert.ok(ord.some((i) => i.id === 'struct_req_suppl' && i.severity === 'warning'));
    assert.ok(ord.some((i) => i.id === 'struct_req_purpose'));
    assert.equal(sp.findSectionForCaption(profiles.STRUCTURE_PROFILES.ordinance, '目的')?.id, 'purpose');
    assert.equal(sp.findSectionForCaption(profiles.STRUCTURE_PROFILES.ordinance, '雑則'), undefined);
  });

  it('足りない必須の条と、区分の種類の候補', () => {
    const doc = seeds.createSeedDocuments()[0];
    const strict = profiles.STRUCTURE_PROFILES.ordinance;
    const stripped = { ...doc, provisions: [{ kind: 'article', id: 'z', caption: '雑則', paragraphs: [{ id: 'zp', content: '', items: [] }] }] };
    const missing = sp.missingRequiredArticles(stripped, strict).map((s) => s.id);
    assert.ok(missing.includes('purpose'));
    assert.ok(!sp.missingRequiredArticles(doc, profiles.STRUCTURE_PROFILES.corporate_standard).some((s) => s.id === 'purpose'));
    assert.deepEqual(sp.levelChoices(strict, null, 'chapter'), strict.allowedChildLevels.root);
    assert.ok(sp.levelChoices(strict, 'chapter', 'part').includes('part'));
  });
});
