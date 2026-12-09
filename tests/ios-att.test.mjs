import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { admobTracking } from '../web/src/admob.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const usage = lang => read(`ios/App/App/${lang}.lproj/InfoPlist.strings`).match(/"NSUserTrackingUsageDescription" = "(.+)";/)?.[1];

// App Review 5.1.2(i): a UMP form about personalised ads must come with an ATT request.
test('ATT text is in Info.plist and every bundled localization', () => {
  const en = usage('en');
  assert.ok(en && usage('ko'));
  assert.ok(read('ios/App/App/Info.plist').includes(`<key>NSUserTrackingUsageDescription</key>\n\t<string>${en}</string>`));
  const project = read('ios/App/App.xcodeproj/project.pbxproj');
  for (const lang of ['en', 'ko']) assert.ok(project.includes(`path = ${lang}.lproj/InfoPlist.strings;`));
  assert.match(project, /InfoPlist\.strings in Resources \*\/,/);
});

test('iOS asks ATT after UMP and before the ads SDK starts', () => {
  const main = read('web/src/main.ts');
  const consent = main.indexOf('await consent()');
  const att = main.indexOf('admob.admobTracking()');
  const start = main.indexOf('admob.startAdMob()');
  assert.ok(consent > 0 && att > consent && start > att);
});

test('ATT alert is requested only while undetermined', async () => {
  for (const [status, expected] of [['notDetermined', 1], ['authorized', 0], ['denied', 0], ['restricted', 0]]) {
    let requests = 0;
    await admobTracking({ trackingAuthorizationStatus: async () => ({ status }), requestTrackingAuthorization: async () => { requests++; } });
    assert.equal(requests, expected, status);
  }
});
