import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-guard-'));
execFileSync(process.execPath, [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022', '--skipLibCheck', '--outDir', tmp, 'src/utils/menuKeyGuard.ts'], { stdio: 'pipe' });
const { createMenuKeyGuard, RECENT_COMPOSITION_MS } = await import(pathToFileURL(path.join(tmp, 'menuKeyGuard.js')).href);

const setup = () => {
  let t = 1000;
  const g = createMenuKeyGuard(() => t);
  return { g, wait: (ms) => (t += ms) };
};
const altTap = (g, extra = {}) => {
  g.keyDown({ key: 'Alt', ...extra });
  return g.keyUp({ key: 'Alt', ...extra });
};

test('変換中でなければ Alt 単独・F10 でメニューへ移る', () => {
  const { g } = setup();
  assert.equal(altTap(g), true);
  assert.equal(g.keyDown({ key: 'F10' }), true);
});

test('Alt+他のキーではメニューへ移らない', () => {
  const { g } = setup();
  g.keyDown({ key: 'Alt' });
  g.keyDown({ key: 'ArrowUp' });
  assert.equal(g.keyUp({ key: 'Alt' }), false);
});

test('変換中の Alt / F10 は無視する', () => {
  const { g } = setup();
  g.compositionStart();
  assert.equal(altTap(g, { isComposing: true }), false);
  assert.equal(altTap(g), false); // isComposing が立たない環境でも、変換中状態で止める
  assert.equal(g.keyDown({ key: 'F10' }), false);
  assert.equal(g.keyDown({ key: 'Process', keyCode: 229 }), false);
});

test('Alt を押している間に変換が始まっても、離したときメニューへ移らない', () => {
  const { g } = setup();
  g.keyDown({ key: 'Alt' });
  g.compositionStart();
  assert.equal(g.keyUp({ key: 'Alt' }), false);
});

test('Alt を押している間に変換が終わっても、メニューへ移らない', () => {
  const { g, wait } = setup();
  g.compositionStart();
  g.keyDown({ key: 'Alt', isComposing: true });
  g.compositionEnd();
  wait(RECENT_COMPOSITION_MS + 10);
  assert.equal(g.keyUp({ key: 'Alt' }), false); // 押下が変換中だった Alt は無効
});

test('変換が終わった直後(確定キーの Alt/F10)は無視し、少し経てば使える', () => {
  const { g, wait } = setup();
  g.compositionStart();
  g.compositionEnd();
  wait(50);
  assert.equal(altTap(g), false);
  assert.equal(g.keyDown({ key: 'F10' }), false);
  wait(RECENT_COMPOSITION_MS + 10);
  assert.equal(altTap(g), true);
  assert.equal(g.keyDown({ key: 'F10' }), true);
});

test('IME が返す key=Process / keyCode 229 の Alt は無視する', () => {
  const { g } = setup();
  assert.equal(altTap(g, { key: 'Process', keyCode: 229 }), false);
  g.keyDown({ key: 'Alt', keyCode: 229 });
  assert.equal(g.keyUp({ key: 'Alt' }), false);
});
