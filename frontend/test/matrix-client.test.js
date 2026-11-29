import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendEncryptedMessage } from '../src/matrixClient.js';

test('refuses to send if room encryption state is missing', async () => {
  let calls = 0;
  const client = { getCrypto: () => ({}), getRoom: () => ({ getMyMembership: () => 'join', hasEncryptionStateEvent: () => false }), sendTextMessage: () => calls++ };
  await assert.rejects(sendEncryptedMessage(client, '!room:example.org', 'private'));
  assert.equal(calls, 0);
});

test('refuses to send when crypto has not confirmed room encryption', async () => {
  let calls = 0;
  const client = { getCrypto: () => ({ isEncryptionEnabledInRoom: async () => false }), getRoom: () => ({ getMyMembership: () => 'join', hasEncryptionStateEvent: () => true }), sendTextMessage: () => calls++ };
  await assert.rejects(sendEncryptedMessage(client, '!room:example.org', 'private'));
  assert.equal(calls, 0);
});

test('refuses to send until a trusted Matrix session is active', async () => {
  let calls = 0;
  const client = { getCrypto: () => ({ isEncryptionEnabledInRoom: async () => true }), getRoom: () => ({ getMyMembership: () => 'join', hasEncryptionStateEvent: () => true }), sendTextMessage: () => calls++ };
  await assert.rejects(sendEncryptedMessage(client, '!room:example.org', 'hello'), /نشست امن Matrix فعال نیست/);
  assert.equal(calls, 0);
});
