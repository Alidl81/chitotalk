import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendChatMessage } from '../src/matrixClient.js';

test('sends a message in a joined room without asking the user to manage keys', async () => {
  const sent = [];
  const client = {
    getRoom: () => ({ getMyMembership: () => 'join', hasEncryptionStateEvent: () => false }),
    sendTextMessage: async (...args) => sent.push(args),
  };
  await sendChatMessage(client, '!room:example.org', 'hello');
  assert.deepEqual(sent, [['!room:example.org', 'hello']]);
});

test('refuses sending into a historical encrypted room instead of silently changing it', async () => {
  let calls = 0;
  const client = { getRoom: () => ({ getMyMembership: () => 'join', hasEncryptionStateEvent: () => true }), sendTextMessage: () => calls++ };
  await assert.rejects(sendChatMessage(client, '!old:example.org', 'hello'));
  assert.equal(calls, 0);
});

test('refuses sending when the account has not joined the room', async () => {
  let calls = 0;
  const client = { getRoom: () => ({ getMyMembership: () => 'invite', hasEncryptionStateEvent: () => false }), sendTextMessage: () => calls++ };
  await assert.rejects(sendChatMessage(client, '!room:example.org', 'hello'));
  assert.equal(calls, 0);
});
