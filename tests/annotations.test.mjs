import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let tmp, seeds, ann, mig, rev;
before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-ann-'));
  execFileSync(
    process.execPath,
    [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--esModuleInterop', '--skipLibCheck', '--outDir', tmp, 'src/data/seedDocuments.ts', 'src/utils/annotations.ts', 'src/utils/migration.ts', 'src/utils/revisions.ts'],
    { stdio: 'pipe' }
  );
  const imp = (f) => import(pathToFileURL(path.join(tmp, f)).href);
  seeds = await imp('data/seedDocuments.js');
  ann = await imp('utils/annotations.js');
  mig = await imp('utils/migration.js');
  rev = await imp('utils/revisions.js');
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const firstArticle = (doc) => {
  const walk = (ns) => ns.flatMap((n) => (n.kind === 'container' ? walk(n.children) : [n]));
  return walk(doc.provisions)[0];
};
const mkSuggestion = (doc, art, text = '修正後の本文') => ({
  id: 'a1', nodeId: art.id, kind: 'suggestion', body: '言い換え', authorName: '法務 太郎', authorRole: 'reviewer',
  status: 'open', createdAt: '2026-12-31T00:00:00.000Z',
  suggestion: { targetType: 'paragraph', targetId: art.paragraphs[0].id, originalText: art.paragraphs[0].content, suggestedText: text },
});

describe('注釈ファイルの往復', () => {
  it('書き出した注釈ファイルを読み込める。不正な内容は丸ごと拒否する', () => {
    const doc = seeds.createSeedDocuments()[0];
    const art = firstArticle(doc);
    doc.annotations = [mkSuggestion(doc, art), { id: 'c1', nodeId: art.id, kind: 'comment', body: '定義が曖昧', authorName: 'A', authorRole: 'reviewer', status: 'open', createdAt: '2026-12-31T00:00:01.000Z' }];
    const text = ann.buildAnnotationFile(doc);
    const res = ann.parseAnnotationFile(text);
    assert.equal(res.ok, true);
    assert.equal(res.file.annotations.length, 2);
    assert.equal(res.file.docId, doc.id);

    assert.equal(ann.parseAnnotationFile('{').ok, false);
    assert.equal(ann.parseAnnotationFile('{"format":"other"}').ok, false);
    const bad = JSON.parse(text);
    bad.annotations[0].status = 'weird';
    assert.equal(ann.parseAnnotationFile(JSON.stringify(bad)).ok, false);
    const noSug = JSON.parse(text);
    delete noSug.annotations[0].suggestion;
    assert.equal(ann.parseAnnotationFile(JSON.stringify(noSug)).ok, false);
    const future = JSON.parse(text);
    future.version = 99;
    assert.equal(ann.parseAnnotationFile(JSON.stringify(future)).ok, false);
  });

  it('統合は重複せず、状態が進んでいる側を採り、既存の本文は書き換えない', () => {
    const doc = seeds.createSeedDocuments()[0];
    const art = firstArticle(doc);
    const base = mkSuggestion(doc, art);
    const incoming = [
      { ...base, status: 'resolved', body: '改ざん' },
      { ...base, id: 'new1', kind: 'comment', suggestion: undefined, body: '新規' },
    ];
    const r = ann.mergeAnnotations([base], incoming);
    assert.equal(r.added, 1);
    assert.equal(r.updated, 1);
    assert.equal(r.merged.length, 2);
    assert.equal(r.merged.find((a) => a.id === 'a1').status, 'resolved');
    assert.equal(r.merged.find((a) => a.id === 'a1').body, '言い換え');
    // 逆方向(open が resolved を戻さない)
    const r2 = ann.mergeAnnotations([{ ...base, status: 'accepted' }], [base]);
    assert.equal(r2.merged[0].status, 'accepted');
    assert.equal(r2.unchanged, 1);
  });
});

describe('提案の受け入れ', () => {
  it('提案時点の本文と一致すれば反映し、変わっていれば衝突として止める(強制は可)', () => {
    const doc = seeds.createSeedDocuments()[0];
    const art = firstArticle(doc);
    const s = mkSuggestion(doc, art);
    const ok = ann.applySuggestion(doc, s);
    assert.equal(ok.ok, true);
    assert.equal(firstArticle(ok.doc).paragraphs[0].content, '修正後の本文');
    // 元の doc は不変
    assert.notEqual(art.paragraphs[0].content, '修正後の本文');

    const edited = structuredClone(doc);
    firstArticle(edited).paragraphs[0].content = '別の人が先に直した本文';
    const conflict = ann.applySuggestion(edited, s);
    assert.equal(conflict.ok, false);
    assert.equal(conflict.reason, 'text_changed');
    assert.equal(ann.applySuggestion(edited, s, true).ok, true);

    const gone = ann.applySuggestion(doc, { ...s, nodeId: 'no_such' });
    assert.equal(gone.reason, 'target_missing');
  });

  it('見出し・号も提案の対象にでき、対象一覧に出る', () => {
    const doc = seeds.createSeedDocuments()[0];
    const walk = (ns) => ns.flatMap((n) => (n.kind === 'container' ? walk(n.children) : [n]));
    const art = walk(doc.provisions).find((a) => a.paragraphs.some((p) => p.items.length > 0));
    const targets = ann.listSuggestionTargets(art);
    const item = targets.find((t) => t.targetType === 'item');
    assert.ok(item);
    const s = { id: 'i1', nodeId: art.id, kind: 'suggestion', body: '', authorName: 'x', authorRole: 'reviewer', status: 'open', createdAt: 'x',
      suggestion: { targetType: 'item', targetId: item.targetId, originalText: item.text, suggestedText: '号の修正' } };
    const r = ann.applySuggestion(doc, s);
    assert.equal(r.ok, true);
    const after = ann.listSuggestionTargets(walk(r.doc.provisions).find((a) => a.id === art.id));
    assert.equal(after.find((t) => t.targetId === item.targetId).text, '号の修正');
  });
});

describe('既存データとの互換', () => {
  it('注釈・承認のない既存データはそのまま読め、注釈付きデータも移行で失われない', () => {
    const doc = seeds.createSeedDocuments()[0];
    assert.equal(doc.annotations, undefined);
    assert.equal(mig.migrateDocument(doc).ok, true);
    const art = firstArticle(doc);
    doc.annotations = [mkSuggestion(doc, art)];
    doc.approvals = [{ id: 'p1', approverName: 'A', approverRole: 'drafter', at: '2026-12-31T00:00:00Z', revisionId: 'r1', openAnnotationsAtApproval: 1 }];
    const res = mig.migrateDocument(JSON.parse(JSON.stringify(doc)));
    assert.equal(res.ok, true);
    assert.equal(res.doc.annotations.length, 1);
    assert.equal(res.doc.approvals.length, 1);
  });

  it('自動スナップショットには注釈・承認を複製しない', () => {
    const doc = seeds.createSeedDocuments()[0];
    doc.annotations = [mkSuggestion(doc, firstArticle(doc))];
    doc.approvals = [];
    const next = { ...doc, updatedAt: '2099-01-01T00:00:00.000Z' };
    const out = rev.applyAutoSnapshot(doc, next, new Date('2099-01-01T10:00:00'));
    const snap = out.revisions[0].snapshot;
    assert.equal(snap.annotations, undefined);
    assert.equal(snap.approvals, undefined);
    assert.equal(out.annotations.length, 1);
  });
});
