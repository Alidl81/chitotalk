import { createClient, ClientEvent, RoomEvent, MatrixEventEvent } from 'matrix-js-sdk';
import { invoke, isTauri } from '@tauri-apps/api/core';

const VOICE_ENCRYPTION_ALGORITHM = 'm.megolm.v1.aes-sha2';
const SERVER_ORIGIN = (typeof __CHITOTALK_SERVER_ORIGIN__ === 'string' ? __CHITOTALK_SERVER_ORIGIN__ : '') || globalThis.location?.origin || '';
const DEVICE_ID_STORAGE_KEY = 'chitotalk.matrix.deviceId.v1';

function hasSecureAppContext() {
  if (globalThis.isSecureContext) return true;
  const location = globalThis.location;
  return location?.protocol === 'tauri:' && location?.hostname === 'localhost';
}

function isTauriRuntime() {
  try { return typeof isTauri === 'function' && isTauri(); } catch { return false; }
}

function isWindowsTauriRuntime() {
  return isTauriRuntime() && /Windows/i.test(globalThis.navigator?.userAgent || '');
}

// Rust crypto needs a secure origin and IndexedDB. Web Locks are useful for
// multi-tab coordination, but requiring them made otherwise supported browsers
// fail at login and left the UI looking blank.
function requireCryptoEnvironment() {
  if (!hasSecureAppContext()) throw new Error('برای ورود و چت رمزگذاری‌شده، اتصال امن HTTPS لازم است.');
  if (!globalThis.indexedDB) throw new Error('ذخیره‌سازی امن مرورگر در این محیط در دسترس نیست.');
  if (!SERVER_ORIGIN) throw new Error('نشانی سرور Matrix تنظیم نشده است.');
}

function newDeviceId() {
  if (!globalThis.crypto?.getRandomValues) throw new Error('ساخت شناسهٔ امن دستگاه در این محیط ممکن نیست.');
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function stableDeviceId() {
  if (!globalThis.localStorage) throw new Error('ذخیره‌سازی شناسهٔ دستگاه در این محیط در دسترس نیست.');
  let stored;
  try { stored = globalThis.localStorage.getItem(DEVICE_ID_STORAGE_KEY); } catch {
    throw new Error('ذخیره‌سازی شناسهٔ دستگاه در این محیط در دسترس نیست.');
  }
  if (stored && /^[A-F0-9]{32}$/.test(stored)) return stored;
  const deviceId = newDeviceId();
  try { globalThis.localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId); } catch {
    throw new Error('شناسهٔ پایدار دستگاه ذخیره نشد؛ ورود Matrix انجام نشد.');
  }
  return deviceId;
}

function cryptoDatabasePrefix(userId, deviceId) {
  const serverOrigin = new URL(SERVER_ORIGIN).origin;
  return `chitotalk-matrix-v1-${encodeURIComponent(serverOrigin)}-${encodeURIComponent(userId)}-${deviceId}`;
}

async function cryptoStoreKeyOptions(password, databasePrefix) {
  // Windows desktop stores the local Matrix key with the OS user profile. The
  // browser and Linux desktop keep the key in the SDK's password-protected
  // IndexedDB store, so the password never leaves this process.
  if (!isWindowsTauriRuntime()) return { storagePassword: password };

  let value;
  try {
    value = await invoke('get_matrix_storage_key', { databasePrefix });
  } catch (error) {
    throw new Error(`بازیابی کلید محلی رمزگذاری ویندوز ناموفق بود. ${String(error)}`);
  }
  const storageKey = value instanceof Uint8Array
    ? value
    : Array.isArray(value) && value.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)
      ? Uint8Array.from(value)
      : null;
  if (!storageKey || storageKey.length !== 32) {
    throw new Error('کلید رمزگذاری ذخیرهٔ محلی ویندوز معتبر نیست.');
  }
  return { storageKey };
}

export function normalizeUsername(username) { return String(username || '').trim().toLowerCase(); }

// Tokens, the Matrix password, and the optional storage password are held only
// for the current page/session. Rust crypto keeps room keys in IndexedDB.
export async function openMatrixSession(user, password, onUpdate = () => {}) {
  requireCryptoEnvironment();
  const deviceId = stableDeviceId();
  const auth = createClient({ baseUrl: SERVER_ORIGIN });
  const login = await auth.loginRequest({
    type: 'm.login.password',
    identifier: { type: 'm.id.user', user: normalizeUsername(user) },
    password,
    device_id: deviceId,
    initial_device_display_name: /Tauri/i.test(globalThis.navigator?.userAgent || '') ? 'ChitoTalk Desktop' : 'ChitoTalk Web',
  });
  const serverDeviceId = login.device_id || deviceId;
  const client = createClient({
    baseUrl: SERVER_ORIGIN,
    accessToken: login.access_token,
    userId: login.user_id,
    deviceId: serverDeviceId,
  });
  const databasePrefix = cryptoDatabasePrefix(login.user_id, serverDeviceId);
  try {
    await client.initRustCrypto({
      useIndexedDB: true,
      cryptoDatabasePrefix: databasePrefix,
      ...(await cryptoStoreKeyOptions(password, databasePrefix)),
    });
    const crypto = client.getCrypto?.();
    if (!crypto) throw new Error('راه‌اندازی رمزگذاری Matrix ناموفق بود.');

    client.on(ClientEvent.Sync, onUpdate);
    client.on(RoomEvent.Timeline, onUpdate);
    client.on(MatrixEventEvent.Decrypted, onUpdate);
    await client.startClient({ initialSyncLimit: 30 });
    return {
      client,
      accessToken: login.access_token,
      userId: login.user_id,
      deviceId: serverDeviceId,
      cryptoDatabasePrefix: databasePrefix,
      cryptoReady: true,
    };
  } catch (error) {
    try { client.stopClient(); } catch { /* The client may not have started. */ }
    try { await client.logout(); } catch { /* The local session is gone. */ }
    throw error;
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

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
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
  const result = await client.createRoom({
    visibility: 'private',
    preset: 'private_chat',
    name: name.trim(),
    invite,
    initial_state: [{
      type: 'm.room.encryption',
      state_key: '',
      content: { algorithm: VOICE_ENCRYPTION_ALGORITHM },
    }],
  });
  return result.room_id;
}

export async function sendChatMessage(client, roomId, message) {
  const room = client.getRoom(roomId);
  if (!room || room.getMyMembership() !== 'join') {
    throw new Error('ارسال پیام به این اتاق در حال حاضر امکان‌پذیر نیست.');
  }
  if (!client.getCrypto?.()) {
    throw new Error('رمزگذاری Matrix آماده نیست؛ پیام ارسال نشد.');
  }
  await client.sendTextMessage(roomId, message);
}
