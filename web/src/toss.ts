import { Device, Environment, isMinVersionSupported, loadFullScreenAd, showFullScreenAd, TossAds } from '@apps-in-toss/web-framework';
import { needsSerialLoads } from './ads.ts';
import type { Banner, Fullscreen } from './ads.ts';

export const tossFullscreen: Fullscreen = {
  supported: () => loadFullScreenAd.isSupported() && showFullScreenAd.isSupported(),
  load: ({ id, event, error }) => loadFullScreenAd({ options: { adGroupId: id }, onEvent: e => event(e.type), onError: error }),
  show: ({ id, event, error }) => showFullScreenAd({ options: { adGroupId: id }, onEvent: e => event(e.type), onError: error }),
};
export const tossBanner: Banner = {
  supported: () => isMinVersionSupported({ ios: '5.241.0', android: '5.241.0' })
    && TossAds.initialize.isSupported() && TossAds.attachBanner.isSupported(),
  init: (ready, fail) => TossAds.initialize({ callbacks: { onInitialized: ready, onInitializationFailed: fail } }),
  attach: (id, element, rendered, fail) => TossAds.attachBanner(id, element, {
    theme: 'light', tone: 'grey', variant: 'expanded',
    callbacks: { onAdRendered: rendered, onNoFill: fail, onAdFailedToRender: fail },
  }),
};

export function legacySerialLoads() {
  try { return needsSerialLoads(Device.os, Environment.tossAppVersion); } catch { return false; }
}
