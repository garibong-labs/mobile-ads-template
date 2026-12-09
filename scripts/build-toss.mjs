import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AITReader } from '@apps-in-toss/ait-format';
import { build } from 'vite';
import { readConfig } from './ad-config.mjs';
import { aitCLIArgs, archivePath, ensurePortableAIT } from './toss-packaging.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const [mode, appName, ...extras] = process.argv.slice(2);
if (!['demo', 'live'].includes(mode) || !/^[a-zA-Z][a-zA-Z0-9-]{0,63}$/.test(appName ?? '') || extras.length) {
  throw new Error('Usage: npm run build:toss -- <demo|live> <exact Console appName>');
}
const base = join(root, '.local-build/toss', mode, appName);
const dest = join(base, 'verified');
mkdirSync(base, { recursive: true, mode: 0o700 });
const tmp = mkdtempSync(join(base, 'building-'));
try {
  rmSync(dest, { recursive: true, force: true });
  const ids = readConfig('toss', mode, join(root, '.env.ads.local'));
  const dist = join(tmp, 'dist');
  await build({ configFile: false, envDir: false, root: join(root, 'web'), base: './',
    define: { __ADS__: JSON.stringify({ platform: 'toss', mode, ids }) },
    build: { outDir: dist, emptyOutDir: true, sourcemap: false } });
  writeFileSync(join(tmp, 'package.json'), JSON.stringify({ name: 'mobile-ads-template', version: '0.1.0', private: true }));
  writeFileSync(join(tmp, 'apps-in-toss.config.mjs'), `export default ${JSON.stringify({ appName, permissions: [], webBundleDir: 'dist' })};`);
  const cli = spawnSync(process.execPath, aitCLIArgs(), { cwd: tmp, stdio: 'inherit' });
  if (cli.error || cli.status !== 0) throw new Error('ait build failed');
  const file = join(tmp, `${appName}.ait`);
  const artifact = await ensurePortableAIT(readFileSync(file));
  const pack = AITReader.fromBuffer(artifact);
  if (pack.appName !== appName || !pack.deploymentId) throw new Error('Wrong AIT identity');
  const entries = pack.listEntries();
  if (!['sources/index.html', 'bundle.json', 'project-package.json'].every(name => entries.includes(name))) {
    throw new Error('Missing required AIT entries');
  }
  const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    .map(entry => archivePath(dist, join(entry.parentPath, entry.name)));
  const webFiles = entries.filter(path => path.startsWith('sources/') && !path.endsWith('/'));
  if (webFiles.length !== files.length || !files.some(path => /^assets\/.+-[\w-]+\.js$/.test(path))) {
    throw new Error('Unexpected AIT web asset inventory');
  }
  let size = 0;
  const js = [];
  for (const path of files) {
    const content = await pack.readEntry(`sources/${path}`);
    if (!Buffer.from(content).equals(readFileSync(join(dist, path)))) throw new Error('AIT web bytes differ from local build');
    size += content.length;
    if (path.endsWith('.js')) js.push(Buffer.from(content).toString('utf8'));
  }
  // Conservative limit for a small starter; always check current Console limits for your actual app.
  if (size >= 10_000_000) throw new Error('Starter web bundle exceeds 10 MB');
  const bundle = js.join('\n');
  if (!ids.every(id => bundle.includes(id)) || bundle.includes('mock-reward') || (mode === 'live' && bundle.includes('ait-ad-test-'))) {
    throw new Error('AIT ad-mode verification failed');
  }
  const out = join(tmp, 'verified');
  mkdirSync(out, { mode: 0o700 });
  writeFileSync(join(out, `${appName}.ait`), artifact, { mode: 0o600 });
  writeFileSync(join(out, 'verification.json'), JSON.stringify({ mode, appName, webBytes: size, sha256: createHash('sha256').update(artifact).digest('hex') }, null, 2) + '\n');
  renameSync(out, dest);
  console.log(`Local ${mode} artifact: .local-build/toss/${mode}/${appName}/verified/${appName}.ait (not uploaded)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
