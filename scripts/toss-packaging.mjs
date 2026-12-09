import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import { AITReader, AITWriter } from '@apps-in-toss/ait-format';

const require = createRequire(import.meta.url);
export function aitCLIArgs() {
  const manifest = require.resolve('@apps-in-toss/web-framework/package.json');
  const entry = JSON.parse(readFileSync(manifest, 'utf8')).bin.ait;
  return [resolve(dirname(manifest), entry), 'build'];
}

export function archivePath(root, file, path = { relative, sep }) {
  return path.relative(root, file).split(path.sep).join('/');
}

// The pinned CLI can emit Windows separators in both its AIT index and ZIP.
// Keep the official output unchanged elsewhere; rebuild only an affected unsigned bundle.
export async function ensurePortableAIT(artifact) {
  const source = AITReader.fromBuffer(artifact);
  const entries = source.listEntries();
  if (!entries.some(name => name.includes('\\'))) return artifact;
  if (source.readSignature()) throw new Error('Cannot rewrite a signed AIT');

  const portable = entries.map(name => {
    if (name.includes('\\') && !name.startsWith('sources/')) throw new Error('Unexpected non-web AIT path');
    const normalized = name.replaceAll('\\', '/');
    if (normalized.split('/').some(part => !part || part === '.' || part === '..' || part.includes(':'))) {
      throw new Error('Invalid AIT entry path');
    }
    return normalized;
  });
  if (new Set(portable).size !== portable.length) throw new Error('Duplicate portable AIT entry');

  const writer = new AITWriter({ appName: source.appName, deploymentId: source.deploymentId,
    createdBy: source.bundle.createdBy, formatVersion: source.formatVersion });
  if (source.metadata) writer.setMetadata(source.metadata);
  for (const { name, access } of source.permissions) writer.addPermission(name, access);
  for (const [index, name] of portable.entries()) writer.addFile(name, await source.readEntry(entries[index]));
  return writer.toBuffer();
}
