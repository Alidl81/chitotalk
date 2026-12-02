import { createClient, ClientEvent, RoomEvent } from 'matrix-js-sdk';

const SERVER_ORIGIN = (typeof __CHITOTALK_SERVER_ORIGIN__ === 'string' ? __CHITOTALK_SERVER_ORIGIN__ : '') || globalThis.location?.origin || '';

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function hasSecureAppContext() {
  if (globalThis.isSecureContext) return true;
  const location = globalThis.location;
  return location?.protocol === 'tauri:' && location?.hostname === 'localhost';
}

export function normalizeUsername(username) { return String(username || '').trim().toLowerCase(); }

// Tokens and passwords are held only for the current page session.
export async function openMatrixSession(user, password, onUpdate) {
  if (!hasSecureAppContext()) throw new Error('برای ورود و استفاده از برنامه، اتصال امن HTTPS لازم است.');
  const auth = createClient({ baseUrl: SERVER_ORIGIN });
  const login = await auth.loginRequest({ type: 'm.login.password', identifier: { type: 'm.id.user', user }, password, initial_device_display_name: /Tauri/i.test(globalThis.navigator?.userAgent || '') ? 'ChitoTalk Desktop' : 'ChitoTalk Web' });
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

function signupResponseError(status, body) {
  const detail = typeof body?.detail === 'string' ? body.detail : '';
  if (status === 409 || detail === 'Unable to register' || detail === 'Username already exists') {
    return 'این نام کاربری قبلاً استفاده شده است یا امکان ثبت آن وجود ندارد. نام دیگری انتخاب کن.';
  }
  if (status === 422 || detail === 'Invalid request' || detail === 'Invalid username' || detail === 'Invalid password') {
    return 'اطلاعات ثبت‌نام معتبر نیست. نام کاربری، نام نمایشی و رمز عبور را بررسی کن.';
  }
  if (status === 429) {
    return 'تعداد تلاش‌های ثبت‌نام در مدت کوتاه زیاد شده است. حدود یک دقیقه صبر کن و دوباره تلاش کن.';
  }
  if (status === 403 || detail === 'Origin rejected') {
    return 'درخواست ثبت‌نام از این مبدأ مجاز نیست. صفحه را تازه‌سازی کن و دوباره تلاش کن.';
  }
  if (status === 404) {
    return 'سرویس ثبت‌نام پیدا نشد. صفحه را تازه‌سازی کن؛ اگر مشکل ادامه داشت به پشتیبانی اطلاع بده.';
  }
  if (status >= 500) {
    return 'سرویس ثبت‌نام موقتاً در دسترس نیست. چند دقیقه دیگر دوباره تلاش کن. (خطای ' + status + ')';
  }
  if (detail === 'Registration service is temporarily unavailable' || detail === 'Registration unavailable') {
    return 'ارتباط سرویس ثبت‌نام با سرور حساب‌ها برقرار نشد. کمی بعد دوباره تلاش کن.';
  }
  return detail || 'ثبت‌نام انجام نشد. (کد پاسخ ' + status + ')';
}

export async function registerAccount({ username, displayName, password }) {
  if (!hasSecureAppContext()) throw new Error('برای ساخت حساب، اتصال امن HTTPS لازم است.');
  let response;
  try {
    response = await fetchWithTimeout(SERVER_ORIGIN + '/api/auth/register', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, display_name: displayName, password }),
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('سرور در زمان مقرر پاسخ نداد. دوباره تلاش کن.');
    if (error instanceof TypeError) throw new Error('ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.');
    throw error;
  }

  const rawBody = await response.text().catch(() => '');
  let body = null;
  if (rawBody) {
    try { body = JSON.parse(rawBody); } catch { /* A gateway may return an HTML error page. */ }
  }
  if (!response.ok) throw new Error(signupResponseError(response.status, body));
  if (!body || typeof body !== 'object') {
    throw new Error('پاسخ سرور ثبت‌نام قابل‌خواندن نبود. صفحه را تازه‌سازی کن و دوباره تلاش کن.');
  }
  return body;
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
