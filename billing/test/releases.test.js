import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../src/index.js';

const body = 'Kembar fixture';
const sha256 = createHash('sha256').update(body).digest('hex');
const checks = {
  signed: true,
  cleanInstall: true,
  redistribution: true,
  onboarding: true,
  export: true,
  payment: true,
  reviewed: true,
};
function entry(platform, extension) {
  return {
    platform,
    file: 'Kembar-1.2.3-' + platform + '.' + extension,
    version: '1.2.3',
    released: '2026-01-02',
    size: body.length,
    sha256,
    requirements: platform,
    checks: { ...checks, [platform === 'macos' ? 'notarized' : 'windowsHardware']: true },
  };
}
function bucket(manifest) {
  const metadata = { size: body.length, customMetadata: { sha256 } };
  const env = {
    INSTALLERS: {
      head: async () => metadata,
      get: async (key) =>
        key === 'public/releases.json' ? { json: async () => manifest } : { ...metadata, body },
    },
  };
  const call = (path) => worker.fetch(new Request('https://billing.example/v1/' + path), env);
  return {
    env,
    list: async () => (await call('releases')).json(),
    fetchFile: (item) => call('download/' + item.file),
  };
}

test('public downloads serve approved Mac and Windows formats with matching bytes', async () => {
  const items = [
    entry('macos', 'dmg'),
    entry('macos', 'zip'),
    entry('windows', 'exe'),
    entry('windows', 'msi'),
  ];
  const { list, fetchFile } = bucket(items);
  assert.deepEqual(
    (await list()).map((i) => i.file),
    items.map((i) => i.file),
  );
  for (const item of items) {
    const response = await fetchFile(item);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-checksum-sha256'), sha256);
    assert.equal(await response.text(), body);
  }
});

test('wrong platform formats and unapproved artifacts stay private even by direct URL', async () => {
  const untested = entry('windows', 'exe');
  delete untested.checks.windowsHardware;
  const unsigned = entry('macos', 'zip');
  delete unsigned.checks.notarized;
  for (const item of [
    entry('macos', 'exe'),
    entry('macos', 'msi'),
    entry('windows', 'dmg'),
    entry('windows', 'zip'),
    untested,
    unsigned,
  ]) {
    const { list, fetchFile } = bucket([item]);
    assert.equal((await fetchFile(item)).status, 404, item.file);
    assert.deepEqual(await list(), []);
  }
});

test('malformed records cannot hide another platform or appear as releases', async () => {
  const good = entry('windows', 'msi');
  const bad = entry('macos', 'dmg');
  const { list } = bucket([
    null,
    { ...bad, file: 1 },
    { ...bad, requirements: {} },
    { ...bad, requirements: ' ' },
    good,
  ]);
  const items = await list();
  assert.ok(Array.isArray(items), 'release listing must remain available');
  assert.deepEqual(
    items.map((i) => i.file),
    [good.file],
  );
  assert.deepEqual(await bucket({}).list(), []);
  const broken = bucket([]);
  broken.env.INSTALLERS.get = async () => new Response('[');
  assert.deepEqual(await broken.list(), []);
  assert.equal((await broken.fetchFile(good)).status, 404);
});

test('a replaced R2 object must match manifest metadata at download time', async () => {
  const item = entry('macos', 'dmg');
  const { env, list, fetchFile } = bucket([item]);
  const get = env.INSTALLERS.get;
  env.INSTALLERS.get = (key) =>
    key === 'public/' + item.file
      ? { size: body.length, customMetadata: { sha256: '0'.repeat(64) }, body }
      : get(key);
  assert.equal((await list()).length, 1);
  assert.equal((await fetchFile(item)).status, 404);
});
