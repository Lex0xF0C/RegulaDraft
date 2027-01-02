import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-altguard-'));
execFileSync(process.execPath, [path.resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--module', 'commonjs', '--target', 'es2022', '--skipLibCheck', '--lib', 'es2022,dom', '--outDir', tmp, 'src/utils/imeAltGuard.ts'], { stdio: 'pipe' });
const { createAltImeGuard } = await import(pathToFileURL(path.join(tmp, 'imeAltGuard.js')).href);
const ALT = { key: 'Alt' };

test('変換中の Alt 単独は keydown/keyup とも止める(both)', () => {
  const g = createAltImeGuard('both');
  g.compositionStart();
  assert.equal(g.keyDown({ ...ALT, isComposing: true }), true);
  assert.equal(g.keyUp(ALT), true);
});

test('モードごとに止めるイベントが違う', () => {
  for (const [mode, kd, ku] of [['none', false, false], ['keydown', true, false], ['keyup', false, true], ['both', true, true]]) {
    const g = createAltImeGuard(mode);
    g.compositionStart();
    assert.equal(g.keyDown(ALT), kd, `${mode} keydown`);
    assert.equal(g.keyUp(ALT), ku, `${mode} keyup`);
  }
});

test('変換していないときの Alt は止めない', () => {
  const g = createAltImeGuard('both');
  assert.equal(g.keyDown(ALT), false);
  assert.equal(g.keyUp(ALT), false);
});

test('Alt+他のキー(Alt+↑、Alt+Tab など)は止めない', () => {
  const g = createAltImeGuard('both');
  g.compositionStart();
  g.keyDown(ALT); // 変換中の Alt 押下
  assert.equal(g.keyDown({ key: 'ArrowUp' }), false);
  assert.equal(g.keyUp(ALT), false); // 他のキーが押されたので単独ではない
  g.compositionEnd();
  assert.equal(g.keyDown({ key: 'Tab' }), false);
});

test('Alt を押している間に変換が終わっても、その keyup は止める', () => {
  const g = createAltImeGuard('both');
  g.compositionStart();
  g.keyDown({ ...ALT, isComposing: true });
  g.compositionEnd();
  assert.equal(g.keyUp(ALT), true);
});

test('Alt を押してから変換が始まった場合、keyup は止める', () => {
  const g = createAltImeGuard('both');
  g.keyDown(ALT);
  g.compositionStart();
  assert.equal(g.keyUp(ALT), true);
});

test('Ctrl/Shift/Meta と一緒の Alt は対象外', () => {
  const g = createAltImeGuard('both');
  g.compositionStart();
  assert.equal(g.keyDown({ ...ALT, ctrlKey: true }), false);
  assert.equal(g.keyUp({ ...ALT, shiftKey: true }), false);
});

test('変換が終わって単独の Alt に戻れば止めない', () => {
  const g = createAltImeGuard('both');
  g.compositionStart();
  g.compositionEnd();
  assert.equal(g.keyDown(ALT), false);
  assert.equal(g.keyUp(ALT), false);
});
