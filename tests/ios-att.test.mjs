import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { admobConsent, admobTracking } from '../web/src/admob.ts';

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
  const att = main.indexOf('if (directTracking) await admob.admobTracking(');
  const start = main.indexOf('admob.startAdMob()');
  assert.ok(consent > 0 && att > consent && start > att);
});

// Native double: status sequence, request count, optional gate to hold the status call pending.
function att(statuses) {
  let requests = 0, gate;
  const sdk = {
    trackingAuthorizationStatus: async () => { if (gate) await gate.promise; return { status: statuses.length > 1 ? statuses.shift() : statuses[0] }; },
    requestTrackingAuthorization: async () => { requests++; },
  };
  return { sdk, requests: () => requests, hold() { let resolve; gate = { promise: new Promise(r => { resolve = r; }) }; return () => { gate = undefined; resolve(); }; } };
}
function page(state = 'visible') {
  const listeners = new Set();
  return {
    get visibilityState() { return state; },
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
    show() { state = 'visible'; [...listeners].forEach(fn => fn()); },
    hide() { state = 'hidden'; [...listeners].forEach(fn => fn()); },
  };
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

test('ATT alert is requested only while undetermined', async () => {
  for (const [status, expected] of [['notDetermined', 1], ['authorized', 0], ['denied', 0], ['restricted', 0]]) {
    const native = att([status, 'authorized']);
    await admobTracking(() => true, native.sdk, page());
    assert.equal(native.requests(), expected, status);
  }
});

test('a page disposed while the status call is pending never raises the alert', async () => {
  const native = att(['notDetermined']);
  const release = native.hold();
  let alive = true;
  const done = admobTracking(() => alive, native.sdk, page());
  alive = false; // pagehide while the bridge call is in flight
  release();
  await done;
  assert.equal(native.requests(), 0);
});

test('a hidden app waits for the foreground before asking', async () => {
  const native = att(['notDetermined', 'denied']);
  const doc = page('hidden');
  const done = admobTracking(() => true, native.sdk, doc);
  await flush();
  assert.equal(native.requests(), 0);
  doc.show();
  await done;
  assert.equal(native.requests(), 1);
});

test('an alert iOS suppressed (status unchanged) does not hold ads and is retried once on the next foreground', async () => {
  const native = att(['notDetermined']);
  const doc = page();
  await admobTracking(() => true, native.sdk, doc); // resolves: ads start without the IDFA
  assert.equal(native.requests(), 1);
  doc.hide(); doc.show();
  await flush();
  assert.equal(native.requests(), 2);
  doc.hide(); doc.show();
  await flush();
  assert.equal(native.requests(), 2, 'only one retry');
});

test('the app asks ATT directly only when no UMP consent message applies', async () => {
  const consent = (info, form) => admobConsent({ requestConsentInfo: async () => info, showConsentForm: form ?? (async () => info) });
  const base = { canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED' };
  // No consent message for this user (e.g. outside the EEA, no IDFA explainer published): direct request.
  assert.equal((await consent({ ...base, status: 'NOT_REQUIRED', isConsentFormAvailable: false })).directTracking, true);
  // A consent message ran (GDPR and/or IDFA explainer): UMP owns ATT, even if the user opted out of everything.
  const optedOut = { status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' };
  assert.equal((await consent({ ...base, status: 'REQUIRED', isConsentFormAvailable: true }, async () => optedOut)).directTracking, false);
  // Ads not allowed, or the form failed with consent still required: no direct request.
  assert.equal((await consent({ ...base, status: 'NOT_REQUIRED', canRequestAds: false, isConsentFormAvailable: false })).directTracking, false);
  assert.equal((await consent({ ...base, status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true },
    async () => { throw new Error('offline'); })).directTracking, false);
  // Form available but presentation failed: keep ad eligibility, never ask directly.
  const failed = await consent({ ...base, status: 'NOT_REQUIRED', isConsentFormAvailable: true }, async () => { throw new Error('No ViewController'); });
  assert.deepEqual(failed, { canRequestAds: true, privacyRequired: false, directTracking: false });
  const main = read('web/src/main.ts');
  assert.match(main, /catch\(\(\) => \(\{ canRequestAds: false, privacyRequired: [^,]+, directTracking: false \}\)\)/, 'failed consent never asks');
});

test('a newer request or a consent change cancels a pending retry', async () => {
  const native = att(['notDetermined']);
  const doc = page();
  let eligible = true;
  await admobTracking(() => eligible, native.sdk, doc);
  eligible = false; // e.g. the user changed privacy options and a consent message now applies
  doc.hide(); doc.show();
  await flush();
  assert.equal(native.requests(), 1);
  eligible = true;
  await admobTracking(() => true, native.sdk, doc); // newer owner
  const second = native.requests();
  await admobTracking(() => true, native.sdk, doc); // supersedes the previous retry
  doc.hide(); doc.show();
  await flush();
  assert.equal(native.requests(), second + 2, 'one retry for the latest owner only');
});

test('the retry is not spent while the app went back to the background during its status read', async () => {
  const native = att(['notDetermined']);
  const doc = page();
  await admobTracking(() => true, native.sdk, doc);
  assert.equal(native.requests(), 1);
  const release = native.hold();
  doc.hide(); doc.show(); // foreground: retry starts its status read
  doc.hide();             // background again before it returns
  release();
  await flush();
  assert.equal(native.requests(), 1, 'no request while hidden');
  doc.show();
  await flush();
  assert.equal(native.requests(), 2, 'the single retry happens on the next foreground');
  doc.hide(); doc.show();
  await flush();
  assert.equal(native.requests(), 2);
});

test('a privacy-options rerun leaves one retry listener for the same foreground', async () => {
  const native = att(['notDetermined']);
  const doc = page();
  await admobTracking(() => true, native.sdk, doc);  // first attempt, alert suppressed
  await admobTracking(() => true, native.sdk, doc);  // UMP privacy-options flow reruns the attempt
  const before = native.requests();
  doc.hide(); doc.show();
  await flush();
  assert.equal(native.requests(), before + 1);
});
