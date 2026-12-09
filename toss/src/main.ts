import './style.css';
import { banners, fullscreen, serialLoads } from './ads.ts';
import type { Slot, State } from './ads.ts';

declare const __ADS__: { mode: 'mock' | 'demo' | 'live'; ids: [string, string, string, string] };
const config = __ADS__;
const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
get('mode').textContent = config.mode === 'mock' ? '브라우저 모의 광고 · 실제 네트워크 요청 없음' : `Toss SDK · ${config.mode}`;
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
let dispose = () => {};
let disposed = false;
async function mount() {
  const sdk = config.mode === 'mock' ? await import('./mock.ts') : await import('./sdk.ts');
  if (disposed) return;
  const schedule = sdk.legacySerialLoads() ? serialLoads() : undefined;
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
  const controller = fullscreen(sdk.tossFullscreen, { interstitial: config.ids[2], rewarded: config.ids[3] },
    (slot, state) => { states[slot] = state; refresh(); }, () => { rewards += 1; score(); }, undefined, schedule);
  for (const slot of names) {
    get<HTMLButtonElement>(slot).onclick = () => {
      if (states[slot] === 'unavailable') controller.preload(slot);
      else controller.show(slot);
    };
  }
  const onVisibility = () => controller.setHidden(document.hidden);
  document.addEventListener('visibilitychange', onVisibility);
  onVisibility();
  controller.start();
  const clearBanners = banners(sdk.tossBanner, ['list', 'feed'].map((name, i) => {
    const element = get(name);
    return { id: config.ids[i], element, state: state => { element.classList.toggle('collapsed', state !== 'ready'); } };
  }), undefined, schedule);
  dispose = () => {
    document.removeEventListener('visibilitychange', onVisibility);
    controller.dispose();
    clearBanners();
  };
}
mount().catch(() => { for (const slot of names) get(`${slot}-status`).textContent = labels.unavailable; });
// A page restored from the back/forward cache still owns its state and same SDK initialization.
window.addEventListener('pagehide', event => { if (!event.persisted) { disposed = true; dispose(); } });
