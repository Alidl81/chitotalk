import { createClient, ClientEvent, RoomEvent } from 'matrix-js-sdk';

const SERVER_ORIGIN = (typeof __CHITOTALK_SERVER_ORIGIN__ === 'string' ? __CHITOTALK_SERVER_ORIGIN__ : '') || globalThis.location?.origin || '';

export function normalizeUsername(username) { return String(username || '').trim().toLowerCase(); }

// Tokens and passwords are held only for the current page session.
export async function openMatrixSession(user, password, onUpdate) {
  if (!globalThis.isSecureContext) throw new Error('برای ورود و استفاده از برنامه، اتصال HTTPS لازم است.');
  const auth = createClient({ baseUrl: SERVER_ORIGIN });
  const login = await auth.loginRequest({ type: 'm.login.password', identifier: { type: 'm.id.user', user }, password, initial_device_display_name: 'ChitoTalk web' });
  const client = createClient({ baseUrl: SERVER_ORIGIN, accessToken: login.access_token, userId: login.user_id, deviceId: login.device_id });
  try {
    client.on(ClientEvent.Sync, onUpdate);
    client.on(RoomEvent.Timeline, onUpdate);
    await client.startClient({ initialSyncLimit: 30 });
    return { client, accessToken: login.access_token, userId: login.user_id, deviceId: login.device_id };
  } catch (err) {
    client.stopClient();
    try { await client.logout(); } catch { /* The local session is gone. */ }
    throw err;
  }
}

export async function registerAccount({ username, displayName, password, inviteCode }) {
  if (!globalThis.isSecureContext) throw new Error('برای ساخت حساب، اتصال HTTPS لازم است.');
  const response = await fetch(`${SERVER_ORIGIN}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, display_name: displayName, password, invite_code: inviteCode }),
  });
  if (!response.ok) {
    let body;
    try { body = await response.json(); } catch { /* Keep a generic error. */ }
    throw new Error(typeof body?.detail === 'string' ? body.detail : 'ساخت حساب انجام نشد. اطلاعات و کد دعوت را بررسی کن.');
  }
  return response.json();
}

export async function setMatrixPresence(session, presence) {
  if (!session?.client || !['online', 'unavailable', 'offline'].includes(presence)) throw new Error('وضعیت انتخاب‌شده معتبر نیست.');
  await Promise.all([session.client.setSyncPresence(presence), session.client.setPresence({ presence })]);
}

export async function closeMatrixSession(session) {
  if (!session?.client || session.closed) return;
  session.closed = true;
  try { await setMatrixPresence(session, 'offline'); } catch { /* Best effort on logout. */ }
  session.client.stopClient();
  try { await session.client.logout(); } catch { /* The local session is gone. */ }
}

export async function createChatRoom(client, name, invitee) {
  const invite = invitee ? [invitee] : [];
  const result = await client.createRoom({ visibility: 'private', preset: 'private_chat', name: name.trim(), invite });
  return result.room_id;
}

export async function sendChatMessage(client, roomId, message) {
  const room = client.getRoom(roomId);
  if (!room || room.getMyMembership() !== 'join' || room.hasEncryptionStateEvent()) {
    throw new Error('ارسال پیام به این اتاق در حال حاضر امکان‌پذیر نیست.');
  }
  await client.sendTextMessage(roomId, message);
}
