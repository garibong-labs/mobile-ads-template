import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export function aitCLIArgs() {
  const manifest = require.resolve('@apps-in-toss/web-framework/package.json');
  const entry = JSON.parse(readFileSync(manifest, 'utf8')).bin.ait;
  return [resolve(dirname(manifest), entry), 'build'];
}

export function archivePath(root, file, path = { relative, sep }) {
  return path.relative(root, file).split(path.sep).join('/');
}
