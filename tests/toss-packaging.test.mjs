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
