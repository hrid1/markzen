import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFeedback, sanitizePageUrl } from '../src/feedback/model.ts';
import { createFeedbackStore } from '../src/feedback/storage.ts';

const id = '1'.repeat(32);
const secondId = '2'.repeat(32);
const draft = {
  id,
  createdAt: '2026-12-15T01:00:00.000Z',
  title: ' ',
  description: '  An example comment.  ',
  category: 'Bug',
  priority: 'High',
  context: null,
};

test('page URLs keep their origin and path but drop credentials, queries, and fragments', () => {
  assert.equal(
    sanitizePageUrl(
      'https://user:pass@example.com:8443/path?token=private#fragment',
    ),
    'https://example.com:8443/path',
  );
  assert.equal(sanitizePageUrl('http://example.com/'), 'http://example.com/');
  assert.equal(sanitizePageUrl('chrome://extensions/'), null);
  assert.equal(sanitizePageUrl('not a URL'), null);
});

test('draft validation trims text, generates a title, and rejects invalid fields', () => {
  assert.deepEqual(parseFeedback(draft), {
    ...draft,
    title: 'Bug feedback',
    description: 'An example comment.',
  });
  for (const invalid of [
    { description: ' \n ' },
    { description: 'x'.repeat(2001) },
    { title: 'x'.repeat(121) },
    { priority: 'Other' },
    { category: 'Other' },
    { createdAt: 'invalid' },
    { id: 'another storage key' },
    { context: { pageUrl: 'https://example.com/' } },
  ]) {
    assert.equal(parseFeedback({ ...draft, ...invalid }), null);
  }
});

test('context validation redacts URLs again and drops fields outside the capture schema', () => {
  const point = { x: 1, y: 2, formValue: 'synthetic private value' };
  const size = { width: 100, height: 200 };
  const context = {
    pageUrl: 'https://example.com/page?secret=test#private',
    pageTitle: 'Demo',
    browser: 'Chrome',
    operatingSystem: 'Linux',
    viewport: size,
    screen: size,
    devicePixelRatio: 1,
    scroll: point,
    viewportPoint: point,
    documentPoint: point,
    tag: 'button',
    selector: '[id="demo-button"]',
    identifier: 'id: demo-button',
    bounds: { ...point, ...size },
    relativePoint: point,
    cookies: 'synthetic cookie',
  };
  const record = parseFeedback({ ...draft, context, formValue: 'test' });
  assert.ok(record?.context);
  assert.equal(record.context.pageUrl, 'https://example.com/page');
  assert.deepEqual(record.context.viewportPoint, { x: 1, y: 2 });
  assert.equal('cookies' in record.context, false);
  assert.equal('formValue' in record, false);
});

test('failed writes, retries, independent saves, and deletion preserve record boundaries', async () => {
  const data = { unrelated: 'keep' };
  let failNextWrite = true;
  const storage = {
    async get() {
      return { ...data };
    },
    async set(items) {
      if (failNextWrite) {
        failNextWrite = false;
        throw new Error('simulated quota error');
      }
      Object.assign(data, items);
    },
    async remove(key) {
      delete data[key];
    },
  };
  const store = createFeedbackStore(storage);

  await assert.rejects(store.save(draft), /simulated quota error/);
  assert.deepEqual(await store.list(), []);
  assert.equal(await store.save({ ...draft, description: '' }), false);

  await Promise.all([
    store.save(draft),
    store.save({
      ...draft,
      id: secondId,
      createdAt: '2026-12-15T02:00:00.000Z',
    }),
  ]);
  await store.save({ ...draft, description: 'Retry with the same ID' });
  data['markzen:feedback:corrupt'] = { id };
  const fromNewWorker = createFeedbackStore(storage);
  const records = await fromNewWorker.list();
  assert.deepEqual(
    records.map((record) => record.id),
    [secondId, id],
  );
  assert.equal(records[1].description, 'Retry with the same ID');

  assert.equal(await store.remove('unrelated'), false);
  assert.equal(await store.remove(id), true);
  assert.equal(await store.remove(id), true);
  assert.deepEqual(
    (await fromNewWorker.list()).map((record) => record.id),
    [secondId],
  );
  assert.equal(data.unrelated, 'keep');
});
