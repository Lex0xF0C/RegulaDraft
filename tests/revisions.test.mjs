import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let tmp;
let rev;
const base = (over = {}) => ({ id: 'd', updatedAt: '2026-01-01T00:00:00.000Z', provisions: [], revisions: undefined, ...over });

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-rev-'));
  execFileSync(
    process.execPath,
    [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--skipLibCheck', '--outDir', tmp, 'src/utils/revisions.ts'],
    { stdio: 'pipe' }
  );
  rev = await import(pathToFileURL(path.join(tmp, 'utils/revisions.js')).href);
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('applyAutoSnapshot(自動スナップショット)', () => {
  it('初回の編集で編集直前の状態を自動版として追加する', () => {
    const prev = base();
    const next = { ...prev, updatedAt: '2026-01-02T00:00:00.000Z', provisions: [1] };
    const out = rev.applyAutoSnapshot(prev, next, new Date('2026-01-02T10:00:00'));
    assert.equal(out.revisions.length, 1);
    assert.equal(out.revisions[0].kind, 'auto');
    assert.deepEqual(out.revisions[0].snapshot.provisions, []);
    assert.equal(out.revisions[0].snapshot.revisions, undefined);
  });
  it('間隔内は追加しない/間隔後は追加する', () => {
    const t0 = new Date('2026-01-02T10:00:00');
    const first = rev.applyAutoSnapshot(base(), base({ updatedAt: 'x' }), t0);
    const soon = rev.applyAutoSnapshot(first, { ...first, updatedAt: 'y' }, new Date(t0.getTime() + 10 * 60000));
    assert.equal(soon.revisions.length, 1);
    const later = rev.applyAutoSnapshot(first, { ...first, updatedAt: 'z' }, new Date(t0.getTime() + 31 * 60000));
    assert.equal(later.revisions.length, 2);
  });
  it('revisions を書き換えた更新(復元・明示保存)や無変更では何もしない', () => {
    const prev = base();
    assert.equal(rev.applyAutoSnapshot(prev, prev), prev);
    const same = { ...prev };
    assert.equal(rev.applyAutoSnapshot(prev, same), same);
    const manual = { ...prev, updatedAt: 'm', revisions: [{ id: 'r', kind: 'manual', createdAt: 'x', snapshot: prev }] };
    assert.equal(rev.applyAutoSnapshot(prev, manual), manual);
  });
  it('自動版は最大数で古いものから間引き、手動版は残す', () => {
    let d = base({ revisions: [{ id: 'keep', revisionName: '手動', createdAt: '2020-01-01T00:00:00Z', snapshot: base() }] });
    let t = new Date('2026-01-02T00:00:00').getTime();
    for (let i = 0; i < rev.AUTO_SNAPSHOT_MAX + 4; i += 1) {
      t += 60 * 60000;
      d = rev.applyAutoSnapshot(d, { ...d, updatedAt: `u${i}` }, new Date(t));
    }
    assert.equal(d.revisions.filter((r) => r.kind === 'auto').length, rev.AUTO_SNAPSHOT_MAX);
    assert.ok(d.revisions.some((r) => r.id === 'keep'));
  });
});

describe('revisionMark(版種別の表示印)', () => {
  it('自動=なし、明示=★、節目=◆。節目は自動版の間引きで消えない', () => {
    assert.equal(rev.revisionMark({ kind: 'auto' }), '');
    assert.equal(rev.revisionMark({ kind: 'manual' }), '★ ');
    assert.equal(rev.revisionMark({}), '★ ');
    assert.equal(rev.revisionMark({ kind: 'milestone' }), '◆ ');
    const prev = base({ revisions: [{ id: 'm', kind: 'milestone', createdAt: '2020-01-01T00:00:00Z', revisionName: 'm', snapshot: {} }] });
    const next = { ...prev, updatedAt: '2026-01-02T00:00:00.000Z' };
    const out = rev.applyAutoSnapshot(prev, next, new Date('2026-01-02T10:00:00'));
    assert.ok(out.revisions.some((r) => r.id === 'm'));
  });
});
