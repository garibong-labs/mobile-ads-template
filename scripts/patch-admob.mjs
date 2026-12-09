// Bounded upstream 8.2.1 lifecycle fixes, reproducible after npm ci.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
const file = (p) => fileURLToPath(new URL(p, root));
const base = 'node_modules/@capacitor-community/admob/';
if (JSON.parse(readFileSync(file(base + 'package.json'), 'utf8')).version !== '8.2.1')
  throw Error('Review AdMob native patch before SDK update');
function patch(path, marker, replacements) {
  let source = readFileSync(file(base + path), 'utf8');
  if (source.includes(marker)) return;
  for (const [old, next] of replacements) {
    if (!source.includes(old)) throw Error('AdMob patch source mismatch');
    source = source.replace(old, next);
  }
  writeFileSync(file(base + path), source);
}
patch('ios/Sources/AdMobPlugin/Banner/BannerExecutor.swift', '// template lifecycle guard', [
  [
    'self.bannerView = BannerView(adSize: bannerSize)',
    'self.removeBannerViewToView()\n            self.bannerView = BannerView(adSize: bannerSize)',
  ],
  ['        removeBannerViewToView()\n        bannerView.translates', '        bannerView.translates'],
  [
    '    private func removeBannerViewToView() {',
    '    private func removeBannerViewToView() {\n        // template lifecycle guard: cancel unattached banners too.\n        bannerView?.delegate = nil\n        bannerView?.removeFromSuperview()\n        bannerView = nil',
  ],
  ['                bannerView.delegate = nil\n', ''],
  [
    '        NSLog("bannerViewDidReceiveAd")',
    '        guard bannerView === self.bannerView else { return }\n        guard UIApplication.shared.applicationState == .active else { removeBannerViewToView(); return }\n        NSLog("bannerViewDidReceiveAd")',
  ],
  [
    '        NSLog("bannerView:didFailToReceiveAdWithError:',
    '        guard bannerView === self.bannerView else { return }\n        NSLog("bannerView:didFailToReceiveAdWithError:',
  ],
]);
patch(
  'ios/Sources/AdMobPlugin/Interstitial/AdInterstitialExecutor.swift',
  '// template foreground guard',
  [
    [
      '    func showInterstitial(_ call: CAPPluginCall) {',
      '    func showInterstitial(_ call: CAPPluginCall) {\n        // template foreground guard: never present from a delayed background bridge call.\n        guard UIApplication.shared.applicationState == .active, let root = plugin?.getRootVC(), root.view.window != nil, root.presentedViewController == nil else {\n            call.reject("Presentation unavailable")\n            return\n        }',
    ],
  ],
);
// Without a presentable root the upstream call neither resolves nor rejects,
// which would leave the app locked behind an ad that never appears.
patch('ios/Sources/AdMobPlugin/Rewarded/AdRewardExecutor.swift', '// template foreground guard', [
  [
    '    func showRewardVideoAd(_ call: CAPPluginCall) {',
    '    func showRewardVideoAd(_ call: CAPPluginCall) {\n        // template foreground guard: never present from a delayed background bridge call.\n        guard UIApplication.shared.applicationState == .active, let root = plugin?.getRootVC(), root.view.window != nil, root.presentedViewController == nil else {\n            call.reject("Presentation unavailable")\n            return\n        }',
  ],
]);
// Keep the actual overlay delegate alive until DID dismiss, including native
// background/removal races that can precede the JavaScript Opened callback.
patch('ios/Sources/AdMobPlugin/Banner/BannerExecutor.swift', '// template banner overlay owner', [
  [
    '    var bannerView: BannerView!',
    '    var bannerView: BannerView!\n    // template banner overlay owner\n    private var overlayBanner: BannerView?',
  ],
  [
    '        bannerView?.delegate = nil',
    '        if bannerView !== overlayBanner { bannerView?.delegate = nil }',
  ],
  [
    '    func bannerViewWillPresentScreen(_ bannerView: BannerView) {',
    '    func bannerViewWillPresentScreen(_ bannerView: BannerView) {\n        guard bannerView === self.bannerView else { return }\n        overlayBanner = bannerView',
  ],
  [
    '    func bannerViewWillDismissScreen(_ bannerView: BannerView) {',
    '    func bannerViewDidDismissScreen(_ bannerView: BannerView) {\n        guard bannerView === overlayBanner else { return }\n        overlayBanner = nil\n        if bannerView !== self.bannerView { bannerView.delegate = nil }',
  ],
]);
