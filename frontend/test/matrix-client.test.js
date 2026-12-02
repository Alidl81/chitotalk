import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerAccount, sendChatMessage } from '../src/matrixClient.js';

async function withSignupEnvironment(fetchImpl, run) {
  const previous = {
    location: Object.getOwnPropertyDescriptor(globalThis, 'location'),
    secure: Object.getOwnPropertyDescriptor(globalThis, 'isSecureContext'),
    fetch: Object.getOwnPropertyDescriptor(globalThis, 'fetch'),
  };
  try {
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { origin: 'https://chitoproject.ir:10443', protocol: 'https:' },
    });
    Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: true });
    globalThis.fetch = fetchImpl;
    await run();
  } finally {
    for (const [key, descriptor] of Object.entries(previous)) {
      const property = key === 'secure' ? 'isSecureContext' : key;
      if (descriptor) Object.defineProperty(globalThis, property, descriptor);
      else delete globalThis[property];
    }
  }
}

test('sends a message in a joined room without asking the user to manage keys', async () => {
  const sent = [];
  const client = {
    getRoom: () => ({ getMyMembership: () => 'join', hasEncryptionStateEvent: () => false }),
    getCrypto: () => ({}),
    sendTextMessage: async (...args) => sent.push(args),
  };
  await sendChatMessage(client, '!room:example.org', 'hello');
  assert.deepEqual(sent, [['!room:example.org', 'hello']]);
});

test('sends into an encrypted room after Rust crypto has been initialized', async () => {
  const sent = [];
  const client = {
    getRoom: () => ({ getMyMembership: () => 'join', hasEncryptionStateEvent: () => true }),
    getCrypto: () => ({}),
    sendTextMessage: async (...args) => sent.push(args),
  };
  await sendChatMessage(client, '!old:example.org', 'hello');
  assert.deepEqual(sent, [['!old:example.org', 'hello']]);
});

test('refuses sending when the account has not joined the room', async () => {
  let calls = 0;
  const client = { getRoom: () => ({ getMyMembership: () => 'invite', hasEncryptionStateEvent: () => false }), sendTextMessage: () => calls++ };
  await assert.rejects(sendChatMessage(client, '!room:example.org', 'hello'));
  assert.equal(calls, 0);
});


test('registers an account without sending an invitation code', async () => {
  const previous = {
    location: Object.getOwnPropertyDescriptor(globalThis, 'location'),
    secure: Object.getOwnPropertyDescriptor(globalThis, 'isSecureContext'),
    fetch: Object.getOwnPropertyDescriptor(globalThis, 'fetch'),
  };
  let requestBody;
  try {
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { origin: 'https://chitoproject.ir:10443', protocol: 'https:' },
    });
    Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: true });
    globalThis.fetch = async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    await registerAccount({ username: 'alice', displayName: 'Alice', password: 'correct-horse-battery' });
    assert.deepEqual(requestBody, {
      username: 'alice',
      display_name: 'Alice',
      password: 'correct-horse-battery',
    });
    assert.equal('invite_code' in requestBody, false);
  } finally {
    for (const [key, descriptor] of Object.entries(previous)) {
      const property = key === 'secure' ? 'isSecureContext' : key;
      if (descriptor) Object.defineProperty(globalThis, property, descriptor);
      else delete globalThis[property];
    }
  }
});

test('explains signup rate limiting even when the gateway returns HTML', async () => {
  await withSignupEnvironment(
    async () => new Response('<html>Too many requests</html>', { status: 429, headers: { 'Content-Type': 'text/html' } }),
    async () => {
      await assert.rejects(
        registerAccount({ username: 'alice', displayName: 'Alice', password: 'correct-horse-battery' }),
        /تعداد تلاش‌های ثبت‌نام/
      );
    }
  );
});

test('explains signup gateway failures with their HTTP status', async () => {
  await withSignupEnvironment(
    async () => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }),
    async () => {
      await assert.rejects(
        registerAccount({ username: 'alice', displayName: 'Alice', password: 'correct-horse-battery' }),
        /خطای 502/
      );
    }
  );
});
