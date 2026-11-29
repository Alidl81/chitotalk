import { createClient, ClientEvent, RoomEvent, MatrixEventEvent } from 'matrix-js-sdk';

const VOICE_ENCRYPTION_ALGORITHM = 'm.megolm.v1.aes-sha2';

// One Matrix device per page session: tokens remain in memory, never localStorage.
// This is an experimental bridge, not a substitute for cross-signing or recovery.
export async function openMatrixSession(user, password, onUpdate) {
  if (!window.isSecureContext) throw new Error('برای چت رمزگذاری‌شده به HTTPS نیاز است.');
  const auth = createClient({ baseUrl: window.location.origin });
  const login = await auth.loginRequest({ type: 'm.login.password', identifier: { type: 'm.id.user', user }, password, initial_device_display_name: 'ChitoTalk web' });
  const client = createClient({ baseUrl: window.location.origin, accessToken: login.access_token, userId: login.user_id, deviceId: login.device_id });
  try {
    // No recoverable device session exists yet, so keep keys in memory only.
    // Each login creates a new device; closing this page loses these keys.
    await client.initRustCrypto({ useIndexedDB: false });
    if (!client.getCrypto()) throw new Error('راه‌اندازی رمزگذاری ناموفق بود.');
    client.on(ClientEvent.Sync, onUpdate);
    client.on(RoomEvent.Timeline, onUpdate);
    client.on(MatrixEventEvent.Decrypted, onUpdate);
    await client.startClient({ initialSyncLimit: 30 });
    return { client, accessToken: login.access_token, userId: login.user_id, deviceId: login.device_id };
  } catch (err) {
    client.stopClient();
    try { await client.logout(); } catch { /* server will expire/revoke token independently */ }
    throw err;
  }
}

export async function closeMatrixSession(session) {
  session.client.stopClient();
  try { await session.client.logout(); } catch { /* local session is still removed */ }
}

export function encryptedRooms(client) {
  return client.getRooms().filter(r => {
    if (r.getMyMembership() !== 'join') return false;
    const encryption = r.currentState.getStateEvents('m.room.encryption', '');
    const joinRule = r.currentState.getStateEvents('m.room.join_rules', '');
    return encryption?.getContent()?.algorithm === VOICE_ENCRYPTION_ALGORITHM
      && joinRule?.getContent()?.join_rule === 'invite';
  });
}

export async function createEncryptedRoom(client, name, invitee) {
  if (!client.getCrypto()) throw new Error('رمزگذاری آماده نیست.');
  const result = await client.createRoom({
    visibility: 'private', preset: 'private_chat', name: name.trim(),
    invite: [invitee.trim()],
    initial_state: [{ type: 'm.room.encryption', state_key: '', content: { algorithm: VOICE_ENCRYPTION_ALGORITHM } }],
  });
  return result.room_id;
}

export async function sendEncryptedMessage(client, roomId, message) {
  const room = client.getRoom(roomId);
  if (!client.getCrypto() || !room || room.getMyMembership() !== 'join' || !room.hasEncryptionStateEvent() || !(await client.getCrypto().isEncryptionEnabledInRoom(roomId))) {
    throw new Error('وضعیت رمزگذاری اتاق تأیید نشد؛ پیام ارسال نشد.');
  }
  await client.sendTextMessage(roomId, message);
}
