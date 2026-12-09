import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { win32 } from 'node:path';
import test from 'node:test';
import { aitCLIArgs, archivePath } from '../scripts/toss-packaging.mjs';

test('AIT archive entry names are portable and do not contain Windows separators', () => {
  assert.equal(archivePath('C:\\path with spaces\\dist', 'C:\\path with spaces\\dist\\assets\\index-abcd.js', win32), 'assets/index-abcd.js');
});

test('AIT invokes the installed JavaScript entry without a platform shim', () => {
  const [entry, cmd] = aitCLIArgs();
  assert.match(entry, /[\\/]bin[\\/]ait\.js$/);
  assert.ok(existsSync(entry));
  assert.equal(cmd, 'build');
});

test('portable AIT rewrites nested Windows ZIP names and preserves CLI data', async () => {
  const { AppsInTossBundle, AITReader, PlatformType } = await import('@apps-in-toss/ait-format');
  const { ensurePortableAIT } = await import('../scripts/toss-packaging.mjs');
  const appName = 'template-check';
  const deploymentId = '019bfa90-ad4c-799f-b227-b4159e6867f7';
  const writer = AppsInTossBundle.writer({ appName, deploymentId, createdBy: '@apps-in-toss/web-framework' });
  writer.setMetadata({ platform: PlatformType.WEB, sdkVersion: '3.12.2', extra: { appsInTossConfig: { appName }, unityMetadata: null } });
  writer.addPermission('camera', 'access');
  const files = {
    'sources/index.html': '<script src="./assets/sub/index-1234.js"></script>',
    'sources/assets\\sub\\index-1234.js': 'console.log("hello")',
    'bundle.json': JSON.stringify({ deploymentId }),
    'project-package.json': '{"private":true}',
  };
  for (const [path, content] of Object.entries(files)) writer.addFile(path, Buffer.from(content));
  const broken = await writer.toBuffer();
  const before = AITReader.fromBuffer(broken);
  await assert.rejects(before.readEntry('sources/assets/sub/index-1234.js'), /Entry not found/);
  const corrected = await ensurePortableAIT(broken);
  const result = AITReader.fromBuffer(corrected);
  assert.deepEqual(result.listEntries(), Object.keys(files).map(path => path.replaceAll('\\', '/')));
  for (const [path, content] of Object.entries(files)) assert.equal(Buffer.from(await result.readEntry(path.replaceAll('\\', '/'))).toString(), content);
  assert.equal(result.appName, appName);
  assert.equal(result.deploymentId, deploymentId);
  assert.equal(result.bundle.createdBy, before.bundle.createdBy);
  assert.deepEqual(result.metadata, before.metadata);
  assert.deepEqual(result.permissions, before.permissions);
  assert.equal(await ensurePortableAIT(corrected), corrected, 'Portable CLI output is left byte-for-byte unchanged');
});

test('portable AIT rejects name collisions and refuses to rewrite a signature', async () => {
  const { AITWriter } = await import('@apps-in-toss/ait-format');
  const { ensurePortableAIT } = await import('../scripts/toss-packaging.mjs');
  const writer = new AITWriter({ appName: 'template-check' });
  writer.addFile('sources/assets\\nested.js', Buffer.from('original'));
  writer.addFile('sources/assets/nested.js', Buffer.from('conflicting'));
  await assert.rejects(ensurePortableAIT(await writer.toBuffer()), /Duplicate portable AIT entry/);
  writer.setSignature(Buffer.from('test signature'));
  await assert.rejects(ensurePortableAIT(await writer.toBuffer()), /Cannot rewrite a signed AIT/);
});
