import type { Banner, Fullscreen } from './ads.ts';

export const tossBanner: Banner = {
  supported: () => true,
  init: ready => ready(),
  attach: (id, element, rendered) => {
    const stub = document.createElement('p');
    stub.className = 'mock-banner';
    stub.textContent = id === 'mock-feed' ? '모의 피드형 배너' : '모의 리스트형 배너';
    element.append(stub);
    rendered();
    return { destroy: () => stub.remove() };
  },
};
export const tossFullscreen: Fullscreen = {
  supported: () => true,
  load: ({ event }) => { const timer = setTimeout(() => event('loaded'), 40); return () => clearTimeout(timer); },
  show: ({ id, event }) => {
    const dialog = document.createElement('dialog');
    const label = document.createElement('p');
    label.textContent = id === 'mock-reward' ? '모의 리워드 광고' : '모의 전면 광고';
    dialog.append(label);
    const close = document.createElement('button');
    close.textContent = '닫기';
    close.onclick = () => dialog.close();
    dialog.append(close);
    if (id === 'mock-reward') {
      const earn = document.createElement('button');
      earn.textContent = '모의 시청 완료';
      earn.onclick = () => { event('userEarnedReward'); dialog.close(); };
      dialog.append(earn);
    }
    dialog.onclose = () => event('dismissed');
    document.body.append(dialog);
    try { dialog.showModal(); } catch (error) {
      dialog.remove();
      throw error;
    }
    event('show');
    return () => { dialog.onclose = null; dialog.remove(); };
  },
};

export const legacySerialLoads = () => false;
