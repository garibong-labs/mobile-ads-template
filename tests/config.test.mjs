import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { keys, parseEnv, readConfig } from '../scripts/ad-config.mjs';

test('demo ignores missing, malformed and inherited production settings', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ads-fixture-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, '.env.ads.local');
  const demo = readConfig('toss', 'demo', file);
  assert.equal(demo.length, 4);
  writeFileSync(file, 'UNEXPECTED=bad');
  const inherited = process.env.TOSS_ADS_LIST_ID;
  t.after(() => { if (inherited === undefined) delete process.env.TOSS_ADS_LIST_ID; else process.env.TOSS_ADS_LIST_ID = inherited; });
  process.env.TOSS_ADS_LIST_ID = 'ignored';
  assert.deepEqual(readConfig('toss', 'demo', file), demo);
  assert.throws(() => readConfig('toss', 'live', file), /line 1/);
});

test('live rejects absent, demo, duplicate and swapped App/unit IDs', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ads-fixture-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, '.env.ads.local');
  assert.throws(() => readConfig('ios', 'live', file), /requires readable/);
  for (const platform of ['ios', 'toss']) {
    const demo = readConfig(platform, 'demo', file);
    writeFileSync(file, keys[platform].map((key, i) => `${key}=${demo[i]}`).join('\n'));
    assert.throws(() => readConfig(platform, 'live', file), /invalid live ID/);
  }
  const ids = keys.ios.map((_, i) => `ca-app-pub-${'0'.repeat(16)}${i ? '/' : '~'}${String(i).padStart(10, '0')}`);
  const write = () => writeFileSync(file, [...keys.ios.map((key, i) => `${key}=${ids[i]}`), 'TOSS_ADS_LIST_ID='].join('\r\n'));
  write();
  assert.deepEqual(readConfig('ios', 'live', file), ids);
  ids[2] = ids[1]; write();
  assert.throws(() => readConfig('ios', 'live', file), /distinct/);
  ids[0] = ids[1]; write();
  assert.throws(() => readConfig('ios', 'live', file), /GOOGLE_ADS_APP_ID/);
});

test('literal parser accepts BOM and blank values but rejects duplicates and shell expressions', () => {
  assert.equal(parseEnv('\uFEFF# comment\r\nTOSS_ADS_LIST_ID = ').get('TOSS_ADS_LIST_ID'), '');
  assert.throws(() => parseEnv('TOSS_ADS_LIST_ID=\nTOSS_ADS_LIST_ID=abc'), /line 2/);
  assert.throws(() => parseEnv('GOOGLE_ADS_APP_ID=$(x)'), /line 1/);
});

test('Toss live accepts a local console-shaped fixture with empty iOS values', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ads-fixture-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, '.env.ads.local');
  const ids = keys.toss.map((_, i) => ['ait', 'local-fixture', i].join('.'));
  writeFileSync(file, [...keys.toss.map((key, i) => `${key}=${ids[i]}`), 'GOOGLE_ADS_APP_ID='].join('\n'));
  assert.deepEqual(readConfig('toss', 'live', file), ids);
});
