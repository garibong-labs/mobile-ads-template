import assert from 'node:assert/strict';
import test from 'node:test';
import { tossFullscreen } from '../toss/src/mock.ts';
import { fullscreen } from '../toss/src/ads.ts';

// Minimal DOM double; actual browser behavior is additionally smoke-tested with a virtual clock.
test('mock fullscreen confirms presentation and earns one reward after the request watchdog', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let dialog;
  const priorDocument = globalThis.document;
  globalThis.document = {
    body: { append(el) { dialog = el; } },
    createElement() {
      return {
        children: [], open: false, removed: false,
        append(child) { this.children.push(child); },
        showModal() { this.open = true; },
        close() { this.open = false; this.onclose?.(); },
        remove() { this.removed = true; },
      };
    },
  };
  t.after(() => { if (priorDocument) globalThis.document = priorDocument; else delete globalThis.document; });
  let rewards = 0;
  const controller = fullscreen(tossFullscreen, { interstitial: 'mock-interstitial', rewarded: 'mock-reward' }, () => {}, () => { rewards++; });
  t.after(() => controller.dispose());
  controller.start();
  t.mock.timers.tick(40); await Promise.resolve();
  t.mock.timers.tick(40); await Promise.resolve();
  assert.equal(controller.show('rewarded'), true);
  assert.equal(dialog.open, true);
  t.mock.timers.tick(120_001);
  assert.equal(dialog.removed, false);
  dialog.children.find(child => child.textContent === '모의 시청 완료').onclick();
  assert.equal(rewards, 1);
  assert.equal(dialog.removed, true);
});
