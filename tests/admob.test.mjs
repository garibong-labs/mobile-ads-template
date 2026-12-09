import assert from 'node:assert/strict';
import test from 'node:test';
import { fullscreen } from '../web/src/ads.ts';
import { admobBanner, admobConsent, admobFullscreen } from '../web/src/admob.ts';

// Minimal @capacitor-community/admob double: records calls and lets a test emit native events.
function plugin(overrides = {}) {
  const listeners = new Map();
  const calls = [];
  const record = (name, value) => (...args) => { calls.push([name, ...args]); return Promise.resolve(value); };
  return {
    calls,
    emit(event, data) { for (const fn of listeners.get(event) ?? []) fn(data); },
    count: event => listeners.get(event)?.size ?? 0,
    sdk: {
      addListener(event, fn) {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event).add(fn);
        return Promise.resolve({ remove: async () => { listeners.get(event).delete(fn); } });
      },
      prepareInterstitial: record('prepareInterstitial', {}),
      prepareRewardVideoAd: record('prepareRewardVideoAd', {}),
      showInterstitial: record('showInterstitial'),
      showRewardVideoAd: (...args) => { calls.push(['showRewardVideoAd', ...args]); return new Promise(() => {}); },
      showBanner: record('showBanner'),
      removeBanner: record('removeBanner'),
      ...overrides,
    },
  };
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

test('shared controller drives AdMob: load both, reward once, reload after dismissal', async t => {
  const p = plugin();
  const states = {};
  let rewards = 0;
  const controller = fullscreen(admobFullscreen({ interstitial: 'I', rewarded: 'R' }, p.sdk), { interstitial: 'I', rewarded: 'R' },
    (slot, state) => { states[slot] = state; }, () => { rewards++; });
  t.after(() => controller.dispose());
  controller.start();
  await flush(); await flush();
  assert.deepEqual(states, { interstitial: 'ready', rewarded: 'ready' });
  assert.equal(controller.show('rewarded'), true);
  await flush();
  assert.deepEqual(p.calls.at(-1), ['showRewardVideoAd']);
  p.emit('onRewardedVideoAdShowed');
  p.emit('onRewardedVideoAdReward', { type: 'coin', amount: 1 });
  p.emit('onRewardedVideoAdReward', { type: 'coin', amount: 1 });
  p.emit('onRewardedVideoAdDismissed');
  await flush(); await flush();
  assert.equal(rewards, 1);
  assert.equal(p.count('onRewardedVideoAdReward'), 0, 'show listeners are removed after dismissal');
  assert.equal(p.calls.filter(([name]) => name === 'prepareRewardVideoAd').length, 2);
});

test('AdMob load and show failures leave the slot for a manual retry', async t => {
  const p = plugin({ prepareInterstitial: () => Promise.reject(Object.assign(new Error('No fill'), { code: '1' })) });
  const states = {};
  const controller = fullscreen(admobFullscreen({ interstitial: 'I', rewarded: 'R' }, p.sdk), { interstitial: 'I', rewarded: 'R' },
    (slot, state) => { states[slot] = state; }, () => {});
  t.after(() => controller.dispose());
  controller.start();
  await flush(); await flush();
  assert.equal(states.interstitial, 'unavailable');
  assert.equal(states.rewarded, 'ready');
});

test('consent form is shown only when UMP requires it', async () => {
  const p = plugin({
    requestConsentInfo: async () => ({ status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED' }),
    showConsentForm: async () => ({ status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' }),
  });
  assert.deepEqual(await admobConsent(p.sdk), { canRequestAds: true, privacyRequired: true });
  const q = plugin({
    requestConsentInfo: async () => ({ status: 'NOT_REQUIRED', canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED' }),
    showConsentForm: async () => { throw new Error('must not show'); },
  });
  assert.deepEqual(await admobConsent(q.sdk), { canRequestAds: true, privacyRequired: false });
});

test('one native banner at a time: toggle swaps sizes, failure and dispose release the space', async () => {
  const p = plugin();
  const heights = [];
  const banner = admobBanner({ adaptive: 'A', rectangle: 'B' }, h => heights.push(h), p.sdk);
  await flush();
  p.emit('bannerAdSizeChanged', { width: 320, height: 50 });
  assert.equal(heights.at(-1), 50);
  assert.equal(banner.toggle(), 'rectangle');
  await flush();
  const shown = p.calls.filter(([name]) => name === 'showBanner').map(([, options]) => [options.adId, options.adSize]);
  assert.deepEqual(shown, [['A', 'ADAPTIVE_BANNER'], ['B', 'MEDIUM_RECTANGLE']]);
  p.emit('bannerAdFailedToLoad', {});
  assert.equal(heights.at(-1), 0);
  banner.dispose();
  await flush();
  assert.equal(p.calls.at(-1)[0], 'removeBanner');
  p.emit('bannerAdSizeChanged', { width: 320, height: 50 });
  assert.equal(heights.at(-1), 0);
});
