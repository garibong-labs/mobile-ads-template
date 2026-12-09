import './style.css';
import { banners, fullscreen, serialLoads } from './ads.ts';
import type { Fullscreen, Slot, State } from './ads.ts';

// One web app for both targets. ids: [banner 1, banner 2, interstitial, rewarded].
declare const __ADS__: { platform: 'toss' | 'ios'; mode: 'mock' | 'demo' | 'live'; ids: [string, string, string, string] };
const config = __ADS__;
const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
get('mode').textContent = config.mode === 'mock' ? '브라우저 모의 광고 · 실제 네트워크 요청 없음'
  : `${config.platform === 'ios' ? 'iOS AdMob' : 'Toss SDK'} · ${config.mode}`;
let points = 0;
let rewards = 0;
const score = () => { get('counter').textContent = `점수 ${points} · 보상 ${rewards}`; };
get('play').onclick = () => { points += 1; score(); };
const names = ['interstitial', 'rewarded'] as const;
const states: Record<Slot, State> = { interstitial: 'loading', rewarded: 'loading' };
const labels: Record<State, string> = {
  unsupported: '이 환경에서는 광고를 지원하지 않아요.', loading: '광고 준비 중', ready: '준비됨',
  showing: '광고 표시 중', cooldown: '재고 부족 · 잠시 후 자동으로 다시 준비해요.', unavailable: '지금은 광고를 볼 수 없어요.', restricted: '광고가 제공되지 않는 지면이에요.',
};
const refresh = () => {
  const busy = names.some(slot => states[slot] === 'showing' || states[slot] === 'loading');
  for (const slot of names) {
    const button = get<HTMLButtonElement>(slot);
    const state = states[slot];
    button.hidden = state === 'unsupported' || state === 'restricted';
    button.disabled = state === 'showing' || state === 'cooldown' || (state === 'ready' && busy) || state === 'loading';
    button.textContent = state === 'cooldown' ? '자동 재시도 대기 중' : state === 'unavailable' ? '광고 다시 준비' : slot === 'rewarded' ? '리워드 광고 보기 · 보상 +1' : '전면 광고 보기';
    get(`${slot}-status`).textContent = labels[state];
  }
};
const setAll = (state: State, text?: string) => {
  for (const slot of names) states[slot] = state;
  refresh();
  if (text) for (const slot of names) get(`${slot}-status`).textContent = text;
};

let dispose = () => {};
let disposed = false;
let retryAds = (_slot: Slot) => {};
let show = (_slot: Slot) => {};
for (const slot of names) {
  get<HTMLButtonElement>(slot).onclick = () => { if (states[slot] === 'unavailable') retryAds(slot); else show(slot); };
}

/** Shared interstitial/rewarded wiring for every platform adapter. */
function mountFullscreen(api: Fullscreen, schedule?: ReturnType<typeof serialLoads>) {
  const controller = fullscreen(api, { interstitial: config.ids[2], rewarded: config.ids[3] },
    (slot, state) => { states[slot] = state; refresh(); }, () => { rewards += 1; score(); }, undefined, schedule);
  retryAds = slot => controller.preload(slot);
  show = slot => { controller.show(slot); };
  const onVisibility = () => controller.setHidden(document.hidden);
  document.addEventListener('visibilitychange', onVisibility);
  onVisibility();
  controller.start();
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    controller.dispose();
    show = () => {};
  };
}

async function mountToss() {
  const sdk = config.mode === 'mock' ? await import('./mock.ts') : await import('./toss.ts');
  if (disposed) return;
  const schedule = sdk.legacySerialLoads() ? serialLoads() : undefined;
  const clearFullscreen = mountFullscreen(sdk.tossFullscreen, schedule);
  const clearBanners = banners(sdk.tossBanner, ['list', 'feed'].map((name, i) => {
    const element = get(name);
    return { id: config.ids[i], element, state: state => { element.classList.toggle('collapsed', state !== 'ready'); } };
  }), undefined, schedule);
  dispose = () => { clearFullscreen(); clearBanners(); };
}

async function mountIos() {
  document.documentElement.classList.add('ios');
  document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
  const admob = await import('./admob.ts');
  const privacy = get<HTMLButtonElement>('privacy');
  const toggle = get<HTMLButtonElement>('banner-toggle');
  const bannerHeight = (px: number) => document.documentElement.style.setProperty('--ad-bottom', `${px}px`);
  let stop = () => {};
  let busy = false;
  let directTracking = false; // latest UMP result; read live by a pending ATT retry
  const pause = () => { stop(); stop = () => {}; toggle.hidden = true; };
  // UMP consent first; the SDK starts and ads load only while canRequestAds is true.
  const apply = async (consent: () => Promise<{ canRequestAds: boolean; privacyRequired: boolean; directTracking: boolean }>) => {
    if (busy || disposed) return;
    busy = true;
    pause();
    retryAds = () => {};
    setAll('loading', '광고 설정 확인 중 · 기본 기능은 사용할 수 있어요.');
    try {
      directTracking = false;
      const result = await consent().catch(() => ({ canRequestAds: false, privacyRequired: !privacy.hidden, directTracking: false }));
      privacy.hidden = !result.privacyRequired;
      directTracking = result.directTracking;
      if (disposed) return;
      // ATT before the SDK starts. UMP's IDFA explainer owns it wherever a consent message ran; the app asks
      // directly only when no consent message applies. Declining keeps ads on (no IDFA).
      if (directTracking) await admob.admobTracking(() => !disposed && directTracking).catch(() => {});
      if (disposed) return;
      if (!result.canRequestAds) throw new Error('consent');
      await admob.startAdMob();
      if (disposed) return;
      const clearFullscreen = mountFullscreen(admob.admobFullscreen({ interstitial: config.ids[2], rewarded: config.ids[3] }));
      const banner = admob.admobBanner({ adaptive: config.ids[0], rectangle: config.ids[1] }, bannerHeight);
      toggle.hidden = false;
      toggle.onclick = () => { toggle.textContent = banner.toggle() === 'adaptive' ? '배너 2(300×250)로 바꾸기' : '배너 1(적응형)로 바꾸기'; };
      toggle.textContent = '배너 2(300×250)로 바꾸기';
      stop = () => { clearFullscreen(); banner.dispose(); };
    } catch {
      // Offline or no consent: the base feature keeps working; "광고 다시 준비" re-runs UMP.
      setAll('unavailable', '광고 요청 불가 · 기본 기능은 계속 사용할 수 있어요.');
      retryAds = () => void apply(admob.admobConsent);
    } finally {
      busy = false;
    }
  };
  privacy.onclick = () => { if (!names.some(slot => states[slot] === 'showing')) void apply(admob.admobPrivacyOptions); };
  for (const name of ['list', 'feed']) get(name).hidden = true; // Toss inline banner slots.
  dispose = pause;
  await apply(admob.admobConsent);
}

(config.platform === 'ios' ? mountIos() : mountToss())
  .catch(() => { for (const slot of names) get(`${slot}-status`).textContent = labels.unavailable; });
// A page restored from the back/forward cache still owns its state and same SDK initialization.
window.addEventListener('pagehide', event => { if (!event.persisted) { disposed = true; dispose(); } });
