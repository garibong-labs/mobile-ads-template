import { readFileSync } from 'node:fs';

export const keys = {
  ios: ['GOOGLE_ADS_APP_ID', 'GOOGLE_ADS_ADAPTIVE_BANNER_ID', 'GOOGLE_ADS_RECTANGLE_BANNER_ID', 'GOOGLE_ADS_INTERSTITIAL_ID', 'GOOGLE_ADS_REWARDED_ID'],
  toss: ['TOSS_ADS_LIST_ID', 'TOSS_ADS_FEED_ID', 'TOSS_ADS_INTERSTITIAL_ID', 'TOSS_ADS_REWARDED_ID'],
};
const demos = {
  ios: ['ca-app-pub-3940256099942544~1458002511', 'ca-app-pub-3940256099942544/2435281174', 'ca-app-pub-3940256099942544/2934735716', 'ca-app-pub-3940256099942544/4411468910', 'ca-app-pub-3940256099942544/1712485313'],
  toss: ['ait-ad-test-banner-id', 'ait-ad-test-native-image-id', 'ait-ad-test-interstitial-id', 'ait-ad-test-rewarded-id'],
};
const allowed = new Set(Object.values(keys).flat());
export function parseEnv(text) {
  const values = new Map();
  for (const [i, line] of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/).entries()) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const entry = /^([A-Z_]+)\s*=\s*([A-Za-z0-9_./~-]*)$/.exec(trimmed);
    if (!entry || !allowed.has(entry[1]) || values.has(entry[1])) {
      throw new Error(`Invalid ad configuration assignment on line ${i + 1}`);
    }
    values.set(entry[1], entry[2]);
  }
  return values;
}
export function readConfig(platform, mode, file) {
  if (!keys[platform] || !['demo', 'live'].includes(mode)) throw new Error('Choose demo or live explicitly');
  if (mode === 'demo') return demos[platform].slice(); // No local file or inherited IDs.
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { throw new Error('Live mode requires readable .env.ads.local'); }
  const values = parseEnv(text);
  const ids = keys[platform].map((key, i) => {
    const value = values.get(key) ?? '';
    const format = platform === 'ios'
      ? (i === 0 ? /^ca-app-pub-\d{16}~\d{10}$/ : /^ca-app-pub-\d{16}\/\d{10}$/)
      : /^ait\.[A-Za-z0-9._-]+$/;
    if (!format.test(value) || value.startsWith('ca-app-pub-3940256099942544')) {
      throw new Error(`Missing or invalid live ID: ${key}`);
    }
    return value;
  });
  if (new Set(ids).size !== ids.length) throw new Error('Each placement must use a distinct live ID');
  return ids;
}
