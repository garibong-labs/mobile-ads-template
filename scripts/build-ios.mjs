import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { build } from 'vite';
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
const run = (cmd, args) => {
  const result = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (result.error || result.status !== 0) throw new Error(`${cmd} ${args[0]} failed`);
};
// Capacitor copies .local-build/ios/web into the shared ios/App/App/public. Run one local build at a time.
try {
  rmSync(output, { force: true, recursive: true });
  const [app, ...ids] = readConfig('ios', mode, join(root, '.env.ads.local'));
  const web = join(base, 'web');
  await build({ configFile: false, envDir: false, root: join(root, 'web'), base: './', logLevel: 'warn',
    define: { __ADS__: JSON.stringify({ platform: 'ios', mode, ids }) },
    build: { outDir: web, emptyOutDir: true, sourcemap: false } });
  run('npx', ['cap', 'sync', 'ios']);

  // The tracked Info.plist stays ad-free; the App ID is added only to this build's copy.
  const template = readFileSync(join(root, 'ios/App/App/Info.plist'), 'utf8');
  const end = '</dict>\n</plist>';
  if (/GADApplicationIdentifier|AdsMode/.test(template) || !template.includes(end)) throw new Error('Unexpected tracked Info.plist');
  const plist = join(temp, 'Info.plist');
  writeFileSync(plist, template.replace(end, `\t<key>GADApplicationIdentifier</key>\n\t<string>${app}</string>\n\t<key>AdsMode</key>\n\t<string>${mode}</string>\n${end}`), { mode: 0o600 });

  run('xcodebuild', ['-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Release',
    '-sdk', target === 'simulator' ? 'iphonesimulator' : 'iphoneos', '-destination', target === 'simulator' ? 'generic/platform=iOS Simulator' : 'generic/platform=iOS',
    '-clonedSourcePackagesDirPath', join(base, 'packages'), '-derivedDataPath', join(base, `derived-${target}`),
    `INFOPLIST_FILE=${plist}`, `CONFIGURATION_BUILD_DIR=${temp}`, 'CODE_SIGNING_ALLOWED=NO', '-quiet', 'build']);

  const bundle = join(temp, 'App.app');
  const compiled = spawnSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', join(bundle, 'Info.plist')], { encoding: 'utf8' });
  if (compiled.error || compiled.status !== 0) throw new Error('Cannot read compiled app configuration');
  const embedded = JSON.parse(compiled.stdout);
  if (embedded.GADApplicationIdentifier !== app || embedded.AdsMode !== mode) throw new Error('Wrong application setting');
  // ATT text (docs/ios-att.md): without it the ATT request crashes and App Review rejects the UMP form.
  if (!embedded.NSUserTrackingUsageDescription || !['en', 'ko'].every(lang => existsSync(join(bundle, `${lang}.lproj/InfoPlist.strings`)))) {
    throw new Error('Missing ATT usage description');
  }
  const js = readdirSync(join(bundle, 'public/assets')).filter(name => name.endsWith('.js'))
    .map(name => readFileSync(join(bundle, 'public/assets', name), 'utf8')).join('\n');
  if (!ids.every(id => js.includes(id)) || (mode === 'live' && js.includes('ca-app-pub-3940256099942544'))) {
    throw new Error('Bundled web ad IDs do not match this mode');
  }
  rmSync(plist);
  renameSync(temp, output);
  console.log(`Local ${mode} app: .local-build/ios/${mode}-${target}/App.app (not uploaded)`);
} finally {
  rmSync(temp, { force: true, recursive: true });
}
