import test from 'node:test';
import assert from 'node:assert/strict';
import { banners, fullscreen } from '../toss/src/ads.ts';

function fixture(t, options = {}) {
  const loads = [], shows = [], state = {};
  let rewards = 0, cleanup = 0;
  const track = array => event => { array.push(event); return () => { cleanup++; }; };
  const controller = fullscreen({ supported: () => true, load: track(loads), show: track(shows), ...options },
    { interstitial: 'I', rewarded: 'R' }, (slot, value) => state[slot] = value, () => { rewards++; },
    { loadMs: 20, showMs: 40, retryMs: 30 });
  t.after(() => controller.dispose());
  return { controller, loads, shows, state, rewards: () => rewards, cleanup: () => cleanup };
}
const tick = async () => { await Promise.resolve(); };
async function ready(f) {
  f.controller.start();
  f.loads[0].event('loaded');
  await tick();
  f.loads[1].event('loaded');
  await tick();
}

test('sequential preload, same ID, single show, reload after dismissal', async t => {
  const f = fixture(t);
  f.controller.start();
  assert.equal(f.loads.length, 1);
  assert.equal(f.controller.show('interstitial'), false);
  f.loads[0].event('loaded');
  await tick();
  assert.equal(f.loads[1].id, 'R');
  f.loads[1].event('loaded');
  assert.equal(f.controller.show('interstitial'), true);
  assert.equal(f.shows[0].id, 'I');
  assert.equal(f.controller.show('rewarded'), false);
  f.shows[0].event('userEarnedReward');
  f.shows[0].event('dismissed');
  await tick();
  assert.equal(f.loads[2].id, 'I');
  assert.equal(f.rewards(), 0);
  assert.equal(f.cleanup(), 3);
});

test('reward only on SDK reward, not click/impression/dismissal, at most once', async t => {
  const f = fixture(t);
  await ready(f);
  f.controller.show('rewarded');
  f.shows[0].event('impression');
  f.shows[0].event('clicked');
  f.shows[0].event('dismissed');
  f.shows[0].event('userEarnedReward');
  assert.equal(f.rewards(), 0);
  await tick();
  f.loads[2].event('loaded');
  f.controller.show('rewarded');
  f.shows[1].event('userEarnedReward');
  f.shows[1].event('userEarnedReward');
  f.shows[1].event('dismissed');
  assert.equal(f.rewards(), 1);
});

test('unsupported or throwing support checks do not call bridge', t => {
  const f = fixture(t, { supported: () => { throw new Error(); } });
  f.controller.start();
  assert.deepEqual(f.state, { interstitial: 'unsupported', rewarded: 'unsupported' });
  assert.deepEqual(f.loads, []);
});

test('1005 suppresses a placement; legacy NO_AD does not auto-retry', async t => {
  const f = fixture(t);
  f.controller.start();
  f.loads[0].error({ code: 1005 });
  await tick();
  f.loads[1].error({ message: 'NO_AD' });
  await tick();
  f.controller.preload('interstitial');
  assert.equal(f.state.interstitial, 'restricted');
  assert.equal(f.state.rewarded, 'unavailable');
  assert.equal(f.loads.length, 2);
});

test('1003 retries with delay just once and does not block the other slot', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const f = fixture(t);
  f.controller.start();
  f.loads[0].error({ code: '1003' });
  await tick();
  f.loads[1].event('loaded');
  await tick();
  t.mock.timers.tick(29);
  assert.equal(f.loads.length, 2);
  t.mock.timers.tick(1);
  assert.equal(f.loads[2].id, 'I');
  f.loads[2].error({ code: 1003 });
  await tick();
  t.mock.timers.tick(300);
  assert.equal(f.loads.length, 3);
});

test('failedToShow reloads; show timeout unregisters and ignores stale rewards', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const f = fixture(t);
  await ready(f);
  f.controller.show('rewarded');
  f.shows[0].event('failedToShow');
  await tick();
  f.loads[2].event('loaded');
  assert.equal(f.controller.show('rewarded'), true);
  t.mock.timers.tick(40);
  f.shows[1].event('userEarnedReward');
  assert.equal(f.state.rewarded, 'unavailable');
  assert.equal(f.rewards(), 0);
  assert.equal(f.cleanup(), 5);
});

test('load timeout and disposal unregister and ignore late events', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const f = fixture(t);
  f.controller.start();
  t.mock.timers.tick(20);
  f.loads[0].event('loaded');
  await tick();
  assert.equal(f.state.interstitial, 'unavailable');
  f.controller.dispose();
  f.loads[1].event('loaded');
  assert.equal(f.state.rewarded, 'loading');
  assert.equal(f.cleanup(), 2);
});

test('banner init once, synchronous no-fill destroys only own slot, late render ignored', () => {
  const states = [[], []], closed = [], rendered = [];
  let init = 0;
  const dispose = banners({ supported: () => true, init: ready => { init++; ready(); },
    attach(id, _, render, fail) {
      rendered.push(render);
      if (id === 0) fail();
      else render();
      return { destroy: () => closed.push(id) };
    },
  }, states.map((array, id) => ({ id, element: {}, state: s => array.push(s) })));
  rendered[0]();
  assert.equal(init, 1);
  assert.deepEqual(states, [['unavailable'], ['ready']]);
  assert.deepEqual(closed, [0]);
  dispose();
  assert.deepEqual(closed, [0, 1]);
});

test('banner initialization failure never attaches', () => {
  const state = [];
  const dispose = banners({ supported: () => true, init: (_, fail) => fail(), attach: () => assert.fail('attached') },
    [{ id: 'list', element: {}, state: value => state.push(value) }]);
  assert.deepEqual(state, ['unavailable']);
  dispose();
});
