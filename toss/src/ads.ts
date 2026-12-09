export type Slot = 'interstitial' | 'rewarded';
export type State = 'unsupported' | 'loading' | 'ready' | 'showing' | 'unavailable' | 'restricted';
type Events = { id: string; event: (type: string) => void; error: (error: unknown) => void };
export type Fullscreen = {
  supported: () => boolean;
  load: (events: Events) => () => void;
  show: (events: Events) => () => void;
};
export type Banner = {
  supported: () => boolean;
  init: (ready: () => void, fail: () => void) => void;
  attach: (id: string, element: HTMLElement, rendered: () => void, fail: () => void) => { destroy: () => void };
};

function errorCode(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
}
function supported(check: () => boolean) {
  try { return check(); } catch { return false; }
}
function release(fn?: () => void) {
  // Cleanup must never interrupt the app or cleanup of another slot.
  try { fn?.(); } catch { /* provider cleanup is best-effort */ }
}

// Safe even when the bridge invokes a callback synchronously before returning its cleanup function.
function request<T>(timeoutMs: number, fallback: T, settle: (result: T) => void,
  start: (finish: (result: T) => void, active: () => boolean) => void | (() => void)) {
  let done = false;
  let unregister: void | (() => void) = undefined;
  const end = () => {
    if (done) return false;
    done = true;
    clearTimeout(timer);
    if (unregister) release(unregister);
    return true;
  };
  const finish = (value: T) => { if (end()) settle(value); };
  const timer = setTimeout(() => finish(fallback), timeoutMs);
  try { unregister = start(finish, () => !done); } catch { finish(fallback); }
  if (done && unregister) release(unregister);
  return () => { end(); };
}

export function fullscreen(api: Fullscreen, ids: Record<Slot, string>,
  onState: (slot: Slot, state: State) => void, onReward: () => void,
  options = { loadMs: 10_000, showMs: 120_000, retryMs: 15_000 }) {
  const names = ['interstitial', 'rewarded'] as const;
  const states: Record<Slot, State> = { interstitial: 'unavailable', rewarded: 'unavailable' };
  const attempts: Partial<Record<Slot, number>> = {};
  const retryAt: Partial<Record<Slot, number>> = {};
  const pending = new Set<Slot>();
  let loading: Slot | undefined;
  let showing: Slot | undefined;
  let cancelLoad: (() => void) | undefined;
  let cancelShow: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const set = (slot: Slot, state: State) => { states[slot] = state; onState(slot, state); };
  function fail(slot: Slot, error: unknown) {
    const code = errorCode(error);
    if (code === '1005') { set(slot, 'restricted'); return; }
    // One automatic no-fill retry per load chain; generic errors and legacy NO_AD wait for manual retry.
    if (code === '1003' && !attempts[slot]) {
      attempts[slot] = 1;
      retryAt[slot] = Date.now() + options.retryMs;
      pending.add(slot);
    }
    set(slot, 'unavailable');
  }
  function pump() {
    if (disposed || loading || showing) return;
    clearTimeout(retry);
    const now = Date.now();
    const next = [...pending].find(slot => (retryAt[slot] ?? 0) <= now);
    if (!next) {
      if (pending.size) retry = setTimeout(pump, Math.min(...[...pending].map(slot => retryAt[slot]!)) - now);
      return;
    }
    pending.delete(next);
    delete retryAt[next];
    if (!supported(api.supported)) { set(next, 'unsupported'); pump(); return; }
    loading = next;
    set(next, 'loading');
    cancelLoad = request<{ loaded: boolean; error?: unknown }>(options.loadMs, { loaded: false }, result => {
      loading = undefined;
      if (result.loaded) { delete attempts[next]; set(next, 'ready'); }
      else fail(next, result.error);
      // Avoid reentrancy if the SDK reports loaded before returning its unregister function.
      queueMicrotask(pump);
    }, finish => api.load({ id: ids[next], event: type => {
      if (type === 'loaded') finish({ loaded: true });
    }, error: error => finish({ loaded: false, error }) }));
  }
  function preload(slot: Slot) {
    if (disposed || pending.has(slot) || !['unavailable', 'unsupported'].includes(states[slot])) return;
    delete attempts[slot];
    pending.add(slot);
    pump();
  }
  function show(slot: Slot) {
    if (disposed || showing || loading || states[slot] !== 'ready') return false;
    if (!supported(api.supported)) { set(slot, 'unsupported'); return false; }
    showing = slot;
    set(slot, 'showing');
    let granted = false;
    cancelShow = request<{ type: string; error?: unknown }>(options.showMs, { type: 'timeout' }, result => {
      showing = undefined;
      if (result.type === 'error') fail(slot, result.error);
      else {
        set(slot, 'unavailable');
        if (result.type !== 'timeout') pending.add(slot);
      }
      queueMicrotask(pump);
    }, (finish, active) => api.show({ id: ids[slot], event: type => {
      if (!active()) return;
      if (type === 'userEarnedReward' && slot === 'rewarded' && !granted) {
        granted = true;
        onReward();
      }
      if (type === 'dismissed' || type === 'failedToShow') finish({ type });
    }, error: error => finish({ type: 'error', error }) }));
    return true;
  }
  return {
    start() { for (const slot of names) preload(slot); },
    preload, show,
    dispose() {
      disposed = true;
      clearTimeout(retry);
      cancelLoad?.();
      cancelShow?.();
      pending.clear();
    },
  };
}

type BannerState = 'unsupported' | 'ready' | 'unavailable';
export function banners(api: Banner, slots: { id: string; element: HTMLElement; state: (state: BannerState) => void }[], timeoutMs = 10_000) {
  if (!supported(api.supported)) {
    slots.forEach(slot => slot.state('unsupported'));
    return () => {};
  }
  const disposeSlots: (() => void)[] = [];
  const cancelInit = request(timeoutMs, false, initialized => {
    for (const slot of slots) {
      if (!initialized) { slot.state('unavailable'); continue; }
      let handle: { destroy: () => void } | undefined;
      let dead = false;
      const stop = () => {
        if (dead) return;
        dead = true;
        clearTimeout(timer);
        if (handle) release(() => handle!.destroy());
      };
      const fail = () => { if (!dead) { stop(); slot.state('unavailable'); } };
      const timer = setTimeout(fail, timeoutMs);
      disposeSlots.push(stop);
      try {
        handle = api.attach(slot.id, slot.element, () => {
          if (!dead) { clearTimeout(timer); slot.state('ready'); }
        }, fail);
        if (dead) release(() => handle!.destroy());
      } catch { fail(); }
    }
  }, finish => api.init(() => finish(true), () => finish(false)));
  return () => { cancelInit(); disposeSlots.forEach(dispose => dispose()); };
}
