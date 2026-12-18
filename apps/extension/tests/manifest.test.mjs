import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { URL } from 'node:url';

const output = new URL('../.output/chrome-mv3/', import.meta.url);

test('Chrome build provides an MV3 popup and uses only temporary page access', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('manifest.json', output), 'utf8'),
  );

  assert.equal(manifest.name, 'Markzen');
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.action?.default_popup, 'popup.html');
  assert.deepEqual([...manifest.permissions].sort(), [
    'activeTab',
    'alarms',
    'identity',
    'scripting',
    'storage',
  ]);
  assert.ok(manifest.host_permissions.length >= 1);
  for (const pattern of manifest.host_permissions) {
    assert.match(pattern, /^https?:\/\/[^*/]+\/\*$/);
  }
  assert.deepEqual(manifest.optional_permissions ?? [], []);
  assert.deepEqual(manifest.optional_host_permissions ?? [], []);
  assert.deepEqual(manifest.content_scripts ?? [], []);
  assert.equal(manifest.externally_connectable, undefined);
  assert.deepEqual(manifest.web_accessible_resources ?? [], []);
  assert.equal(manifest.background?.service_worker, 'background.js');
  for (const script of ['background.js', 'content-scripts/feedback.js']) {
    assert.ok((await readFile(new URL(script, output))).length > 0);
  }

  const popup = await readFile(
    new URL(manifest.action.default_popup, output),
    'utf8',
  );
  assert.match(popup, /<title>Markzen<\/title>/);
  const bundledScript = popup.match(/<script[^>]+src="([^"]+)"/)?.[1];
  assert.ok(bundledScript);
  const bundleUrl = new URL(bundledScript.replace(/^\//, ''), output);
  assert.ok(bundleUrl.href.startsWith(output.href));
  assert.ok((await readFile(bundleUrl)).length > 0);
});
