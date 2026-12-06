import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let tmp;
let st;

function fakeBackend(name, { failSet = false, failGet = false } = {}) {
  const m = new Map();
  return {
    name, m,
    async get(k) { if (failGet) throw new Error('get fail'); return m.has(k) ? m.get(k) : null; },
    async set(k, v) { if (failSet) throw new Error('quota'); m.set(k, v); },
    async remove(k) { m.delete(k); },
  };
}

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-st-'));
  execFileSync(
    process.execPath,
    [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022',
      '--lib', 'es2022,dom', '--skipLibCheck', '--outDir', tmp, 'src/utils/docStorage.ts'],
    { stdio: 'pipe' }
  );
  st = await import(pathToFileURL(path.join(tmp, 'docStorage.js')).href);
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('docStorage(IndexedDB 移行・保存)', () => {
  it('主保存先が空なら旧 localStorage から読む', async () => {
    const p = fakeBackend('idb'); const l = fakeBackend('ls');
    l.m.set('k', '[1]');
    assert.deepEqual(await st.loadStoredRaw(p, l, 'k'), { raw: '[1]', source: 'legacy' });
  });
  it('主保存先を優先し、両方空なら none', async () => {
    const p = fakeBackend('idb'); const l = fakeBackend('ls');
    assert.deepEqual(await st.loadStoredRaw(p, l, 'k'), { raw: null, source: 'none' });
    p.m.set('k', 'new'); l.m.set('k', 'old');
    assert.equal((await st.loadStoredRaw(p, l, 'k')).raw, 'new');
  });
  it('保存成功・読み戻し一致後に旧データを削除する', async () => {
    const p = fakeBackend('idb'); const l = fakeBackend('ls');
    l.m.set('k', 'old');
    await st.createSaver(p, l, 'k').save('data');
    assert.equal(p.m.get('k'), 'data');
    assert.equal(l.m.has('k'), false);
  });
  it('主保存先の書込み失敗時は旧データを消さず localStorage へ退避する', async () => {
    const p = fakeBackend('idb', { failSet: true }); const l = fakeBackend('ls');
    l.m.set('k', 'old');
    const results = [];
    await st.createSaver(p, l, 'k', (r) => results.push(r)).save('data');
    assert.equal(l.m.get('k'), 'data');
    assert.equal(results[0].where, 'legacy');
  });
  it('両方失敗した場合は ok=false を通知する', async () => {
    const p = fakeBackend('idb', { failSet: true }); const l = fakeBackend('ls', { failSet: true });
    const results = [];
    await st.createSaver(p, l, 'k', (r) => results.push(r)).save('x');
    assert.equal(results[0].ok, false);
  });
  it('連続保存は順序を保ち最新値が最終的に残る', async () => {
    const p = fakeBackend('idb'); const l = fakeBackend('ls');
    const saver = st.createSaver(p, l, 'k');
    await Promise.all([saver.save('1'), saver.save('2'), saver.save('3')]);
    assert.equal(p.m.get('k'), '3');
  });
  it('主保存先なし(IndexedDB 非対応)では localStorage に保存する', async () => {
    const l = fakeBackend('ls');
    await st.createSaver(null, l, 'k').save('v');
    assert.equal(l.m.get('k'), 'v');
  });
});
