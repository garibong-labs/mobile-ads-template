import {
  AdMob, AdmobConsentStatus, BannerAdPluginEvents, BannerAdPosition, BannerAdSize,
  InterstitialAdPluginEvents, RewardAdPluginEvents,
} from '@capacitor-community/admob';
import type { AdMobPlugin } from '@capacitor-community/admob';
import type { Fullscreen } from './ads.ts';

// iOS (Capacitor) adapter for @capacitor-community/admob. The shared `fullscreen()` controller in
// ads.ts drives it with the same event names as the Toss SDK: loaded, show, userEarnedReward, dismissed.
type Handle = { remove: () => Promise<void> };
type Listen = (event: string, listener: (data?: unknown) => void) => Promise<Handle>;
const on = (sdk: AdMobPlugin) => sdk.addListener.bind(sdk) as unknown as Listen;
const removeAll = (handles: Promise<Handle>[]) => () => {
  for (const handle of handles) handle.then(h => h.remove()).catch(() => {});
};

/**
 * `directTracking`: the app may ask ATT itself. Only when UMP reports that no consent message applies
 * (NOT_REQUIRED) and ads are allowed. Where UMP ran a consent message, ATT belongs to UMP's IDFA explainer:
 * Apple forbids showing ATT after the user opted out on a preceding consent screen, and the app cannot read
 * those choices. Unknown or failed consent also leaves it false.
 */
export type Consent = { canRequestAds: boolean; privacyRequired: boolean; directTracking: boolean };
const consentOf = (info: { status: string; canRequestAds: boolean; privacyOptionsRequirementStatus: string }): Consent => ({
  canRequestAds: info.canRequestAds === true,
  privacyRequired: info.privacyOptionsRequirementStatus === 'REQUIRED',
  directTracking: info.canRequestAds === true && info.status === AdmobConsentStatus.NOT_REQUIRED,
});

/**
 * Refresh UMP consent each launch, then let UMP decide: the plugin's showConsentForm() wraps
 * ConsentForm.loadAndPresentIfRequired, which returns at once when no form is needed. The plugin only
 * rejects it when no form is available, so skip just that case. On a form error keep the last known ad
 * eligibility, without a direct ATT request.
 */
export async function admobConsent(sdk: AdMobPlugin = AdMob): Promise<Consent> {
  const info = await sdk.requestConsentInfo();
  if (!info.isConsentFormAvailable) return consentOf(info);
  try {
    return consentOf(await sdk.showConsentForm());
  } catch {
    // Keep the last known ad eligibility, but a failed form presentation never allows a direct ATT request:
    // the app cannot tell what the user saw or chose.
    return { ...consentOf(info), directTracking: false };
  }
}

/** Privacy options entry point (shown only when UMP reports it as required). */
export async function admobPrivacyOptions(sdk: AdMobPlugin = AdMob): Promise<Consent> {
  await sdk.showPrivacyOptionsForm();
  return consentOf(await sdk.requestConsentInfo());
}

type Visibility = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
/** Resolves on the next transition to visible (or at once if `now` and already visible). */
function whenVisible(doc: Visibility, now: boolean) {
  if (now && doc.visibilityState === 'visible') return Promise.resolve();
  return new Promise<void>(resolve => {
    const listener = () => {
      if (doc.visibilityState !== 'visible') return;
      doc.removeEventListener('visibilitychange', listener);
      resolve();
    };
    doc.addEventListener('visibilitychange', listener);
  });
}

let trackingOwner = 0;
/**
 * Direct App Tracking Transparency request, used only where `Consent.directTracking` is true. With an IDFA
 * explainer message published in AdMob, UMP already showed the explainer and the ATT alert inside
 * showConsentForm(), so the status is decided and this is a no-op.
 *
 * `allowed` is the caller's live check (page alive and the latest consent still permits a direct request);
 * it is rechecked after every bridge await. Each call takes ownership, so an older call or its pending
 * retry never asks. iOS shows the alert only while the app is active and otherwise completes at once with
 * the status still `notDetermined`; then ads continue without the IDFA and the alert is asked once more on
 * the next return to the foreground. The returned promise never waits for that retry.
 */
export async function admobTracking(allowed: () => boolean, sdk: AdMobPlugin = AdMob, doc: Visibility = document) {
  const owner = ++trackingOwner;
  const may = () => owner === trackingOwner && allowed();
  const undetermined = async () => (await sdk.trackingAuthorizationStatus()).status === 'notDetermined';
  if (!may() || !(await undetermined()) || !may()) return;
  await whenVisible(doc, true);
  if (!may()) return;
  await sdk.requestTrackingAuthorization();
  if (!may() || !(await undetermined())) return;
  void retryOnForeground(may, undetermined, sdk, doc).catch(() => {});
}

/** One retry, consumed only by a request made while visible and still owned; otherwise it re-arms. */
async function retryOnForeground(may: () => boolean, undetermined: () => Promise<boolean>, sdk: AdMobPlugin, doc: Visibility) {
  for (;;) {
    await whenVisible(doc, false);
    if (!may() || !(await undetermined()) || !may()) return;
    if (doc.visibilityState !== 'visible') continue; // backgrounded during the status read
    await sdk.requestTrackingAuthorization();
    return;
  }
}

let started: Promise<void> | undefined;
/** Start the Mobile Ads SDK once, only after `canRequestAds` is true. */
export function startAdMob(sdk: AdMobPlugin = AdMob) {
  started ??= sdk.initialize().catch(error => { started = undefined; throw error; });
  return started;
}

export function admobFullscreen(ids: { interstitial: string; rewarded: string }, sdk: AdMobPlugin = AdMob): Fullscreen {
  const listen = on(sdk);
  return {
    supported: () => true,
    load: ({ id, event, error }) => {
      let active = true;
      const load = id === ids.rewarded ? sdk.prepareRewardVideoAd({ adId: id }) : sdk.prepareInterstitial({ adId: id });
      load.then(() => { if (active) event('loaded'); }, reason => { if (active) error(reason); });
      return () => { active = false; };
    },
    show: ({ id, event, error }) => {
      let active = true;
      const names = id === ids.rewarded ? RewardAdPluginEvents : InterstitialAdPluginEvents;
      const handles = [
        listen(names.Showed, () => event('show')),
        listen(names.Dismissed, () => event('dismissed')),
        listen(names.FailedToShow, reason => error(reason)),
      ];
      // The plugin resolves showRewardVideoAd only on reward; the event below is the single source.
      if (id === ids.rewarded) handles.push(listen(RewardAdPluginEvents.Rewarded, () => event('userEarnedReward')));
      Promise.all(handles)
        .then(async () => {
          if (!active) return;
          if (id === ids.rewarded) await sdk.showRewardVideoAd();
          else await sdk.showInterstitial();
        })
        .catch(reason => { if (active) error(reason); });
      const remove = removeAll(handles);
      return () => { active = false; remove(); };
    },
  };
}

export type BannerKind = 'adaptive' | 'rectangle';
/**
 * The plugin draws one native banner over the WebView at a time. Report its height so the page can
 * reserve space; a failed or removed banner reports 0 so no empty ad area remains.
 */
export function admobBanner(ids: Record<BannerKind, string>, onHeight: (height: number) => void, sdk: AdMobPlugin = AdMob) {
  const listen = on(sdk);
  let kind: BannerKind = 'adaptive';
  let dead = false;
  let queue = Promise.resolve();
  const height = (value: number) => onHeight(dead ? 0 : Math.max(0, Number(value) || 0));
  const handles = [
    listen(BannerAdPluginEvents.SizeChanged, size => height((size as { height?: number })?.height ?? 0)),
    listen(BannerAdPluginEvents.FailedToLoad, () => height(0)),
  ];
  const serial = (task: () => Promise<void>) => { queue = queue.then(task).catch(() => height(0)); };
  const mount = () => serial(async () => {
    await sdk.removeBanner().catch(() => {});
    height(0);
    if (dead) return;
    await sdk.showBanner({
      adId: ids[kind],
      adSize: kind === 'adaptive' ? BannerAdSize.ADAPTIVE_BANNER : BannerAdSize.MEDIUM_RECTANGLE,
      position: BannerAdPosition.BOTTOM_CENTER,
    });
  });
  mount();
  return {
    /** Switch between banner 1 (adaptive) and banner 2 (300×250) to check both placements. */
    toggle() { kind = kind === 'adaptive' ? 'rectangle' : 'adaptive'; mount(); return kind; },
    dispose() {
      if (dead) return;
      dead = true;
      onHeight(0);
      removeAll(handles)();
      serial(() => sdk.removeBanner());
    },
  };
}
