import { mkdirSync, mkdtempSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readConfig } from './ad-config.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const mode = process.argv[2];
const target = process.argv[3] ?? 'simulator';
if (!['demo', 'live'].includes(mode) || !['simulator', 'device'].includes(target) || process.argv.length > 4) {
  throw new Error('Usage: npm run build:ios -- <demo|live> [simulator|device]');
}
const base = join(root, '.local-build/ios');
const output = join(base, `${mode}-${target}`);
mkdirSync(base, { recursive: true, mode: 0o700 });
const temp = mkdtempSync(join(base, 'building-'));
// XcodeGen owns the same generated project for both modes. Run one local build at a time.
try {
  rmSync(output, { force: true, recursive: true });
  const [app, adaptive, rectangle, interstitial, rewarded] = readConfig('ios', mode, join(root, '.env.ads.local'));
  const plist = join(temp, 'Info.plist');
  const config = { GADApplicationIdentifier: app, AdsMode: mode, AdaptiveID: adaptive,
    RectangleID: rectangle, InterstitialID: interstitial, RewardedID: rewarded, CFBundleDisplayName: `Ads ${mode}`,
    CFBundleExecutable: '$(EXECUTABLE_NAME)', CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)',
    CFBundleName: '$(PRODUCT_NAME)', CFBundlePackageType: 'APPL', CFBundleVersion: '1', CFBundleShortVersionString: '1.0' };
  writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>${Object.entries(config).map(([k, v]) => `<key>${k}</key><string>${v}</string>`).join('')}<key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/><key>UISceneConfigurations</key><dict><key>UIWindowSceneSessionRoleApplication</key><array><dict><key>UISceneConfigurationName</key><string>Ads</string><key>UISceneDelegateClassName</key><string>$(PRODUCT_MODULE_NAME).SceneDelegate</string></dict></array></dict></dict><key>UILaunchScreen</key><dict/></dict></plist>`, { mode: 0o600 });
  const run = (cmd, args, cwd) => {
    const result = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
    if (result.error || result.status !== 0) throw new Error(`${cmd} failed`);
  };
  run('xcodegen', ['generate', '--spec', 'project.yml'], join(root, 'ios'));
  run('xcodebuild', ['-project', 'ios/AdsTemplate.xcodeproj', '-scheme', 'AdsTemplate', '-configuration', 'Release',
    '-sdk', target === 'simulator' ? 'iphonesimulator' : 'iphoneos', '-destination', target === 'simulator' ? 'generic/platform=iOS Simulator' : 'generic/platform=iOS',
    '-clonedSourcePackagesDirPath', join(base, 'packages'), '-derivedDataPath', join(base, `derived-${target}`),
    `INFOPLIST_FILE=${plist}`, `CONFIGURATION_BUILD_DIR=${temp}`, 'CODE_SIGNING_ALLOWED=NO', '-quiet', 'build'], root);
  const compiled = spawnSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', join(temp, 'AdsTemplate.app/Info.plist')], { encoding: 'utf8' });
  if (compiled.error || compiled.status !== 0) throw new Error('Cannot read compiled app configuration');
  const embedded = JSON.parse(compiled.stdout);
  for (const key of ['GADApplicationIdentifier', 'AdsMode', 'AdaptiveID', 'RectangleID', 'InterstitialID', 'RewardedID']) {
    if (embedded[key] !== config[key]) throw new Error(`Wrong application setting: ${key}`);
  }
  const scene = embedded.UIApplicationSceneManifest?.UISceneConfigurations?.UIWindowSceneSessionRoleApplication?.[0];
  if (scene?.UISceneDelegateClassName !== 'AdsTemplate.SceneDelegate') throw new Error('Missing UIKit scene delegate');
  rmSync(plist);
  renameSync(temp, output);
  console.log(`Local ${mode} app: .local-build/ios/${mode}-${target}/AdsTemplate.app (not uploaded)`);
} finally {
  rmSync(temp, { force: true, recursive: true });
}
