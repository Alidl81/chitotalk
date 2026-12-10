import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const origin = 'https://chitotalk.example.test';

function loadWorker({ offline = false, cacheControl } = {}) {
  const handlers = new Map();
  const cached = [];
  const deleted = [];
  const offlineShell = new Response('<title>ChitoTalk</title>');
  runInNewContext(worker, {
    URL, Response,
    self: {
      location: { origin }, addEventListener: (name, fn) => handlers.set(name, fn),
      clients: { claim() {} }
    },
    fetch: async () => {
      if (offline) throw new Error('offline');
      const response = new Response('asset', { headers: cacheControl ? { 'Cache-Control': cacheControl } : {} });
      return { ok: true, type: 'basic', headers: response.headers, clone: () => response.clone() };
    },
    caches: {
      keys: async () => ['other-site-storage', 'chitotalk-shell-v1', 'chitotalk-shell-v2'],
      delete: async key => deleted.push(key),
      match: async path => path === '/index.html' ? offlineShell : undefined,
      open: async () => ({
        match: async () => undefined,
        put: async request => cached.push(request.url)
      })
    }
  });
  return { handlers, cached, deleted };
}

function request(handler, path, extra = {}) {
  let response;
  handler({
    request: { url: new URL(path, origin).href, method: 'GET', mode: 'cors', headers: new Headers(), ...extra },
    respondWith(result) { response = result; }
  });
  return response;
}

test('the service worker leaves private routes, signed assets, and credentialed requests to the browser', () => {
  const handler = loadWorker().handlers.get('fetch');
  for (const path of ['/api/health', '/_matrix/media/v3/download/example/id', '/rtc', '/assets/test.png?token=x', 'https://elsewhere.test/assets/test.png']) {
    assert.equal(request(handler, path), undefined, path);
  }
  assert.equal(request(handler, '/assets/test.png', { headers: new Headers({ Authorization: 'Bearer fixture' }) }), undefined);
});

test('public assets can be cached and cleanup keeps other caches', async () => {
  const { handlers, cached, deleted } = loadWorker();
  await request(handlers.get('fetch'), '/assets/app-hash.js');
  assert.deepEqual(cached, [origin + '/assets/app-hash.js']);
  let activation;
  handlers.get('activate')({ waitUntil(value) { activation = value; } });
  await activation;
  assert.deepEqual(deleted, ['chitotalk-shell-v1']);
});

test('only app-shell navigation uses the offline HTML fallback', async () => {
  const handler = loadWorker({ offline: true }).handlers.get('fetch');
  const response = await request(handler, '/', { mode: 'navigate' });
  assert.match(await response.text(), /ChitoTalk/);
  assert.equal(request(handler, '/_matrix/client/v3/sync', { mode: 'navigate' }), undefined);
  await assert.rejects(request(handler, '/assets/missing.js'), /offline/);
});

test('private or no-store public-path responses do not enter the cache', async () => {
  for (const cacheControl of ['private, max-age=60', 'no-store']) {
    const { handlers, cached } = loadWorker({ cacheControl });
    await request(handlers.get('fetch'), '/assets/app-hash.js');
    assert.deepEqual(cached, []);
  }
});
