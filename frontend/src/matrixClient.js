import { createClient, ClientEvent, RoomEvent, MatrixEventEvent } from 'matrix-js-sdk';
import {
  CryptoEvent,
  OnlySignedDevicesIsolationMode,
  VerificationPhase,
  VerificationRequestEvent,
  VerifierEvent,
  decodeRecoveryKey,
} from 'matrix-js-sdk/lib/crypto-api/index.js';
import { invoke, isTauri } from '@tauri-apps/api/core';

const VOICE_ENCRYPTION_ALGORITHM = 'm.megolm.v1.aes-sha2';
const SERVER_ORIGIN = (typeof __CHITOTALK_SERVER_ORIGIN__ === 'string' ? __CHITOTALK_SERVER_ORIGIN__ : '') || globalThis.location?.origin || '';
const DEVICE_ID_STORAGE_KEY = 'chitotalk.matrix.deviceId.v1';
const sessionLifecycles = new WeakMap();
const clientSessions = new WeakMap();

// The device ID is non-secret; credentials and recovery material are never persisted here.
// Web Locks keeps the Rust crypto store exclusive across tabs/windows for this origin.
// This is an experimental bridge, not a substitute for cross-signing or recovery.
function persistentCryptoEnvironment() {
  if (!globalThis.isSecureContext) throw new Error('برای چت رمزگذاری‌شده، محیط امن مرورگر لازم است.');
  if (!globalThis.indexedDB) throw new Error('ذخیره‌سازی پایدار رمزگذاری در این مرورگر یا WebView در دسترس نیست.');
  if (!globalThis.navigator?.locks?.request) throw new Error('این محیط قفل امن بین پنجره‌ها را پشتیبانی نمی‌کند؛ ورود برای جلوگیری از آسیب به کلیدها متوقف شد.');
  if (!SERVER_ORIGIN) throw new Error('نشانی سرور Matrix تنظیم نشده است.');
}

function newDeviceId() {
  if (!globalThis.crypto?.getRandomValues) throw new Error('ساخت شناسهٔ امن دستگاه در این محیط ممکن نیست.');
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function rotateDeviceId() {
  try {
    globalThis.localStorage.setItem(DEVICE_ID_STORAGE_KEY, newDeviceId());
    return true;
  } catch {
    try {
      globalThis.localStorage.removeItem(DEVICE_ID_STORAGE_KEY);
      return true;
    } catch {
      return false;
    }
  }
}

function stableDeviceId() {
  let stored;
  try {
    stored = globalThis.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  } catch {
    throw new Error('ذخیره‌سازی شناسهٔ دستگاه در این محیط در دسترس نیست.');
  }
  if (stored && /^[A-F0-9]{32}$/.test(stored)) return stored;

  const deviceId = newDeviceId();
  try {
    globalThis.localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
  } catch {
    throw new Error('شناسهٔ پایدار دستگاه ذخیره نشد؛ ورود Matrix انجام نشد.');
  }
  return deviceId;
}

function cryptoDatabasePrefix(userId, deviceId) {
  const serverOrigin = new URL(SERVER_ORIGIN).origin;
  return `chitotalk-matrix-v1-${encodeURIComponent(serverOrigin)}-${encodeURIComponent(userId)}-${deviceId}`;
}

function cryptoReadyMarkerKey(databasePrefix) {
  return `chitotalk.matrix.cryptoReady.v1:${databasePrefix}`;
}

async function cryptoStoreKeyOptions(password, databasePrefix) {
  if (!isTauri()) return { storagePassword: password };

  let value;
  try {
    value = await invoke('get_matrix_storage_key', { databasePrefix });
  } catch (error) {
    throw new Error(`بازیابی کلید محلی رمزگذاری ویندوز ناموفق بود؛ کلید موجود جایگزین نشد. ${String(error)}`);
  }
  const storageKey = value instanceof Uint8Array
    ? value
    : Array.isArray(value) && value.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)
      ? Uint8Array.from(value)
      : null;
  if (!storageKey || storageKey.length !== 32) {
    throw new Error('کلید رمزگذاری ذخیرهٔ محلی ویندوز معتبر نیست؛ کلید موجود جایگزین نشد.');
  }
  return { storageKey };
}

async function deleteDesktopCryptoStorageKey(databasePrefix) {
  if (isTauri()) {
    await invoke('delete_matrix_storage_key', { databasePrefix });
  }
}

async function createSession(user, password, onUpdate, deviceId) {
  const auth = createClient({ baseUrl: SERVER_ORIGIN });
  const login = await auth.loginRequest({
    type: 'm.login.password',
    identifier: { type: 'm.id.user', user: user.trim() },
    password,
    device_id: deviceId,
    initial_device_display_name: 'ChitoTalk web',
  });
  const cryptoContext = { keyId: null, key: null };
  const client = createClient({
    baseUrl: SERVER_ORIGIN,
    accessToken: login.access_token,
    userId: login.user_id,
    deviceId: login.device_id,
    verificationMethods: ['m.sas.v1'],
    cryptoCallbacks: {
      getSecretStorageKey: async ({ keys }) => {
        if (cryptoContext.keyId && cryptoContext.key && Object.hasOwn(keys, cryptoContext.keyId)) {
          return [cryptoContext.keyId, cryptoContext.key];
        }
        return null;
      },
      cacheSecretStorageKey: (keyId, _keyInfo, key) => {
        cryptoContext.key?.fill(0);
        cryptoContext.keyId = keyId;
        cryptoContext.key = Uint8Array.from(key);
      },
    },
  });
  const databasePrefix = cryptoDatabasePrefix(login.user_id, deviceId);
  const readyMarkerKey = cryptoReadyMarkerKey(databasePrefix);
  let storeInitialized = false;
  const serverDeviceMatches = login.device_id === deviceId;
  try {
    storeInitialized = globalThis.localStorage.getItem(readyMarkerKey) === '1';
    if (!serverDeviceMatches) throw new Error('سرور شناسهٔ پایدار این دستگاه را نپذیرفت؛ رمزگذاری آغاز نشد.');
    await client.initRustCrypto({
      useIndexedDB: true,
      cryptoDatabasePrefix: databasePrefix,
      ...(await cryptoStoreKeyOptions(password, databasePrefix)),
    });
    if (!client.getCrypto()) throw new Error('راه‌اندازی رمزگذاری ناموفق بود.');
    client.getCrypto().setDeviceIsolationMode(new OnlySignedDevicesIsolationMode());
    if (!storeInitialized) {
      globalThis.localStorage.setItem(readyMarkerKey, '1');
      storeInitialized = true;
    }
    const session = {
      client,
      userId: login.user_id,
      deviceId,
      accessToken: login.access_token,
      cryptoDatabasePrefix: databasePrefix,
      cryptoReadyMarkerKey: readyMarkerKey,
      cryptoContext,
      verificationRequests: [],
      verificationEntries: [],
      verificationTasks: new WeakSet(),
      notify: onUpdate,
      pendingUiaPrompt: null,
      pendingRecoveryMaterial: null,
      trustState: null,
    };
    clientSessions.set(client, session);
    client.on(CryptoEvent.VerificationRequestReceived, request => watchVerificationRequest(session, request));
    client.on(CryptoEvent.UserTrustStatusChanged, onUpdate);
    client.on(CryptoEvent.KeyBackupStatus, () => { session.backupState = undefined; onUpdate(); });
    client.on(ClientEvent.Sync, onUpdate);
    client.on(RoomEvent.Timeline, onUpdate);
    client.on(MatrixEventEvent.Decrypted, onUpdate);
    await client.startClient({ initialSyncLimit: 30 });
    return session;
  } catch (err) {
    let clientStopped = false;
    try { client.stopClient(); clientStopped = true; } catch { /* keep the store and device ID for a safe retry */ }
    if (!serverDeviceMatches) {
      let deviceRemoved = false;
      try {
        await client.deleteDevice(login.device_id, {
          type: 'm.login.password',
          identifier: { type: 'm.id.user', user: login.user_id },
          password,
        });
        deviceRemoved = true;
      } catch { /* the homeserver may require an unsupported UIA stage */ }
      if (!deviceRemoved) {
        try { await client.logout(); } catch { /* token will expire or can be revoked in account settings */ }
        throw new Error('سرور شناسهٔ پایدار را نپذیرفت. نشست ساخته‌شده پاک نشد؛ فهرست دستگاه‌های Matrix را بررسی کنید.');
      }
      throw err;
    }
    if (!storeInitialized) {
      let deviceRemoved = false;
      let localStoreCleared = false;
      try {
        await client.deleteDevice(login.device_id, {
          type: 'm.login.password',
          identifier: { type: 'm.id.user', user: login.user_id },
          password,
        });
        deviceRemoved = true;
      } catch { /* the homeserver may require an unsupported UIA stage */ }
      if (clientStopped) {
        try {
          await client.clearStores({ cryptoDatabasePrefix: databasePrefix });
          localStoreCleared = true;
          try {
            await deleteDesktopCryptoStorageKey(databasePrefix);
          } catch {
            localStoreCleared = false;
          }
        } catch { /* leave the store available for manual cleanup */ }
      }
      if (deviceRemoved || localStoreCleared) {
        rotateDeviceId();
        try { globalThis.localStorage.removeItem(readyMarkerKey); } catch { /* marker contains no secret */ }
      }
      if (!deviceRemoved) {
        try { await client.logout(); } catch { /* token will expire or can be revoked in account settings */ }
      }
      if (!deviceRemoved || !localStoreCleared) {
        throw new Error(`${err?.message || 'راه‌اندازی رمزگذاری ناموفق بود.'} پاک‌سازی کامل نشست جدید تأیید نشد؛ فهرست دستگاه‌های Matrix و داده‌های محلی را بررسی کنید.`);
      }
    } else {
      try { await client.logout(); } catch { /* server will expire/revoke token independently */ }
    }
    throw err;
  }
}

function secretStorageIdentityReady(storageStatus) {
  const map = storageStatus?.secretStorageKeyValidityMap || {};
  return Boolean(storageStatus?.defaultKeyId)
    && map['m.cross_signing.master'] === true
    && map['m.cross_signing.self_signing'] === true
    && map['m.cross_signing.user_signing'] === true;
}

function allPrivateCrossSigningKeysCached(status) {
  const local = status?.privateKeysCachedLocally || {};
  return Boolean(local.masterKey && local.selfSigningKey && local.userSigningKey);
}

function anyPrivateCrossSigningKeyCached(status) {
  const local = status?.privateKeysCachedLocally || {};
  return Boolean(local.masterKey || local.selfSigningKey || local.userSigningKey);
}

async function inspectBackup(session) {
  try {
    const check = await session.client.getCrypto().checkKeyBackupAndEnable();
    if (!check) return { kind: 'none' };
    if (!check.trustInfo.trusted) return { kind: 'untrusted', version: check.backupInfo.version };
    if (!check.trustInfo.matchesDecryptionKey) return { kind: 'trusted-key-unavailable', version: check.backupInfo.version };
    return { kind: 'restorable', version: check.backupInfo.version };
  } catch (error) {
    return { kind: 'unknown', error: error?.message || String(error) };
  }
}

export async function inspectMatrixTrust(session) {
  const crypto = session?.client?.getCrypto();
  if (!crypto) throw new Error('رمزگذاری Matrix آماده نیست.');

  const [storageStatus, crossSigningStatus, masterKeyId, currentDeviceStatus] = await Promise.all([
    crypto.getSecretStorageStatus(),
    crypto.getCrossSigningStatus(),
    crypto.getCrossSigningKeyId(),
    crypto.getDeviceVerificationStatus(session.userId, session.deviceId).catch(() => null),
  ]);
  if (session.backupState === undefined) session.backupState = await inspectBackup(session);
  const backup = session.backupState;
  const storageIdentityReady = secretStorageIdentityReady(storageStatus);
  const localCrossSigningReady = allPrivateCrossSigningKeysCached(crossSigningStatus) && Boolean(masterKeyId);
  const deviceSigned = Boolean(currentDeviceStatus?.signedByOwner || currentDeviceStatus?.crossSigningVerified);
  const chatReady = storageIdentityReady && localCrossSigningReady && deviceSigned;
  const hasDefaultSecretStorageKey = Boolean(storageStatus.defaultKeyId);
  const hasRecoverablePrivateCrossSigningKeys = Boolean(crossSigningStatus.privateKeysInSecretStorage);
  const hasExistingPublicIdentity = Boolean(crossSigningStatus.publicKeysOnDevice);
  const hasPartialLocalPrivateKeys = anyPrivateCrossSigningKeyCached(crossSigningStatus) && !allPrivateCrossSigningKeysCached(crossSigningStatus);
  const safeToCreateRecoveryKey = !hasDefaultSecretStorageKey
    && !hasRecoverablePrivateCrossSigningKeys
    && !hasPartialLocalPrivateKeys
    && (!hasExistingPublicIdentity || localCrossSigningReady);
  const recoveryNeeded = !chatReady && hasDefaultSecretStorageKey;
  const unrecoverableIdentity = !chatReady
    && !hasRecoverablePrivateCrossSigningKeys
    && !localCrossSigningReady
    && (hasExistingPublicIdentity || hasPartialLocalPrivateKeys);

  const state = {
    chatReady,
    storageIdentityReady,
    localCrossSigningReady,
    deviceSigned,
    hasDefaultSecretStorageKey,
    hasRecoverablePrivateCrossSigningKeys,
    safeToCreateRecoveryKey,
    recoveryNeeded,
    unrecoverableIdentity,
    backup,
  };
  session.trustState = state;
  return state;
}

export function prepareNewRecoveryKey(session) {
  if (!session?.trustState?.safeToCreateRecoveryKey) {
    throw new Error('برای این حساب نمی‌توان بدون بازیابی امن، کلید ذخیره‌سازی تازه ساخت. از یک دستگاه مورداعتماد بازیابی کنید.');
  }
  if (session.pendingRecoveryMaterial?.encodedPrivateKey) return session.pendingRecoveryMaterial.encodedPrivateKey;
  return session.client.getCrypto().createRecoveryKeyFromPassphrase().then(material => {
    if (!material.encodedPrivateKey) throw new Error('ساخت کلید بازیابی ناموفق بود.');
    session.pendingRecoveryMaterial?.privateKey?.fill(0);
    session.pendingRecoveryMaterial = material;
    return material.encodedPrivateKey;
  });
}

function requestUiaPassword(session) {
  if (session.pendingUiaPrompt) return session.pendingUiaPrompt.promise;
  let resolve;
  let reject;
  const prompt = { promise: new Promise((res, rej) => { resolve = res; reject = rej; }) };
  prompt.resolve = resolve;
  prompt.reject = reject;
  session.pendingUiaPrompt = prompt;
  session.notify?.();
  return prompt.promise.finally(() => {
    if (session.pendingUiaPrompt === prompt) session.pendingUiaPrompt = null;
    session.notify?.();
  });
}

export function submitMatrixUiaPassword(session, password) {
  if (!session?.pendingUiaPrompt || !password) throw new Error('برای این مرحله، گذرواژهٔ Matrix را وارد کنید.');
  const prompt = session.pendingUiaPrompt;
  session.pendingUiaPrompt = null;
  prompt.resolve(password);
  session.notify?.();
}

export function cancelMatrixUiaPrompt(session) {
  if (!session?.pendingUiaPrompt) return;
  const prompt = session.pendingUiaPrompt;
  session.pendingUiaPrompt = null;
  prompt.reject(new Error('تأیید گذرواژه لغو شد.'));
  session.notify?.();
}

async function authenticateCrossSigningUpload(session, makeRequest) {
  const password = await requestUiaPassword(session);
  try {
    return await makeRequest({
      type: 'm.login.password',
      identifier: { type: 'm.id.user', user: session.userId },
      password,
    });
  } catch (error) {
    throw new Error(`تأیید دوبارهٔ حساب Matrix انجام نشد؛ کلیدهای cross-signing برای این دستگاه بارگذاری نشدند. ${error?.message || ''}`.trim());
  }
}

async function assertRecoverableCrossSigningState(session) {
  const status = await session.client.getCrypto().getCrossSigningStatus();
  const localAll = allPrivateCrossSigningKeysCached(status);
  const localAny = anyPrivateCrossSigningKeyCached(status);
  if (localAny && !localAll && !status.privateKeysInSecretStorage) {
    throw new Error('کلیدهای خصوصی cross-signing این حساب ناقص‌اند. برای جلوگیری از جایگزینی هویت، این دستگاه متوقف شد؛ از یک دستگاه مورداعتماد بازیابی کنید.');
  }
  if (status.publicKeysOnDevice && !localAll && !status.privateKeysInSecretStorage) {
    throw new Error('این حساب هویت cross-signing موجود دارد، اما کلیدهای خصوصی آن در دستگاه یا Secret Storage پیدا نشدند. کلید تازه ساخته نشد تا هویت حساب جایگزین نشود. از یک دستگاه مورداعتماد بازیابی کنید.');
  }
}

async function finishTrustSetup(session) {
  const crypto = session.client.getCrypto();
  await assertRecoverableCrossSigningState(session);
  await crypto.bootstrapCrossSigning({
    authUploadDeviceSigningKeys: makeRequest => authenticateCrossSigningUpload(session, makeRequest),
  });
  // No setupNewSecretStorage or setupNewKeyBackup flags: those can replace account key material.
  await crypto.bootstrapSecretStorage();

  const [storageStatus, crossSigningStatus, masterKeyId, deviceStatus] = await Promise.all([
    crypto.getSecretStorageStatus(),
    crypto.getCrossSigningStatus(),
    crypto.getCrossSigningKeyId(),
    crypto.getDeviceVerificationStatus(session.userId, session.deviceId),
  ]);
  const ready = secretStorageIdentityReady(storageStatus)
    && allPrivateCrossSigningKeysCached(crossSigningStatus)
    && Boolean(masterKeyId)
    && Boolean(deviceStatus?.signedByOwner || deviceStatus?.crossSigningVerified);
  if (!ready) {
    throw new Error('Matrix نتوانست ذخیرهٔ Secret Storage، کلیدهای cross-signing و امضای همین دستگاه را کامل تأیید کند؛ چت تا تکمیل بازیابی غیرفعال می‌ماند.');
  }
  session.backupState = undefined;
  const state = await inspectMatrixTrust(session);
  if (!state.chatReady) throw new Error('اعتماد رمزنگاری این دستگاه کامل نشد؛ پیام‌رسانی متوقف ماند.');
  session.pendingRecoveryMaterial?.privateKey?.fill(0);
  session.pendingRecoveryMaterial = null;
  session.notify?.();
  return state;
}

export async function confirmNewRecoveryKey(session, confirmation) {
  const material = session?.pendingRecoveryMaterial;
  if (!material?.encodedPrivateKey) throw new Error('ابتدا کلید بازیابی تازه بسازید.');
  const normalized = value => String(value || '').replace(/\s/g, '');
  if (normalized(confirmation) !== normalized(material.encodedPrivateKey)) {
    throw new Error('کلید واردشده با کلید بازیابی نمایش‌داده‌شده یکسان نیست. چت فعال نشد.');
  }

  const crypto = session.client.getCrypto();
  const defaultKeyId = await session.client.secretStorage.getDefaultKeyId();
  if (!defaultKeyId) {
    await crypto.bootstrapSecretStorage({ createSecretStorageKey: async () => material });
  } else if (!session.cryptoContext.keyId) {
    throw new Error('Secret Storage در بخشی از راه‌اندازی قبلی ساخته شد. کلید بازیابی را وارد و بازیابی موجود را کامل کنید.');
  }
  return finishTrustSetup(session);
}

export async function unlockAndFinishTrustSetup(session, recoveryKey) {
  const text = String(recoveryKey || '').trim();
  if (!text) throw new Error('کلید بازیابی Matrix را وارد کنید.');
  const key = decodeRecoveryKey(text);
  const keyId = await session.client.secretStorage.getDefaultKeyId();
  if (!keyId) {
    key.fill(0);
    throw new Error('برای این حساب کلید پیش‌فرض Secret Storage پیدا نشد؛ ساخت کلید تازه متوقف شد تا داده‌های قبلی حفظ شوند.');
  }
  session.cryptoContext.key?.fill(0);
  session.cryptoContext.keyId = keyId;
  session.cryptoContext.key = Uint8Array.from(key);
  key.fill(0);
  try {
    return await finishTrustSetup(session);
  } catch (error) {
    session.cryptoContext.key?.fill(0);
    session.cryptoContext.keyId = null;
    session.cryptoContext.key = null;
    throw error;
  }
}

export async function restoreTrustedKeyBackup(session, onProgress = () => {}, recoveryKey = '') {
  const crypto = session?.client?.getCrypto();
  if (!crypto) throw new Error('رمزگذاری Matrix آماده نیست.');
  const checked = await crypto.checkKeyBackupAndEnable();
  if (!checked) throw new Error('پشتیبان کلید Matrix روی سرور پیدا نشد.');
  if (!checked.trustInfo.trusted) throw new Error('پشتیبان موجود امضای مورداعتماد ندارد؛ بازیابی متوقف شد و پشتیبان دست‌نخورده ماند.');
  const enteredRecoveryKey = Boolean(recoveryKey);
  if (recoveryKey) {
    const key = decodeRecoveryKey(String(recoveryKey).trim());
    const keyId = await session.client.secretStorage.getDefaultKeyId();
    if (!keyId) {
      key.fill(0);
      throw new Error('کلید پیش‌فرض Secret Storage پیدا نشد؛ بازیابی متوقف شد.');
    }
    session.cryptoContext.key?.fill(0);
    session.cryptoContext.keyId = keyId;
    session.cryptoContext.key = Uint8Array.from(key);
    key.fill(0);
  }
  try {
    await crypto.loadSessionBackupPrivateKeyFromSecretStorage();
  } catch (error) {
    if (enteredRecoveryKey) {
      session.cryptoContext.key?.fill(0);
      session.cryptoContext.keyId = null;
      session.cryptoContext.key = null;
    }
    throw new Error(`کلید پشتیبان در Secret Storage باز نشد؛ هیچ پشتیبانی جایگزین نشد. ${error?.message || ''}`.trim());
  }
  const verified = await crypto.checkKeyBackupAndEnable();
  if (!verified?.trustInfo.trusted || !verified.trustInfo.matchesDecryptionKey) {
    if (enteredRecoveryKey) {
      session.cryptoContext.key?.fill(0);
      session.cryptoContext.keyId = null;
      session.cryptoContext.key = null;
    }
    throw new Error('کلید بازیابی با پشتیبان مورداعتماد تطبیق نکرد؛ بازیابی متوقف شد.');
  }
  const result = await crypto.restoreKeyBackup({ progressCallback: onProgress });
  session.backupState = { kind: 'restorable', version: verified.backupInfo.version };
  session.notify?.();
  return result;
}

function notifyVerificationChange(session, entry) {
  if (entry.request.phase === VerificationPhase.Cancelled && entry.state !== 'mismatch') {
    entry.state = 'cancelled';
    entry.sas = null;
  } else if (entry.request.phase === VerificationPhase.Done && entry.state !== 'complete') {
    // Do not call a flow verified until verifier.verify() has also resolved.
    if (entry.verifyResolved) entry.state = 'complete';
  }
  session.notify?.();
}

async function runVerifier(session, entry, verifier) {
  if (!verifier || entry.verifyPromise) return;
  entry.verifier = verifier;
  verifier.on(VerifierEvent.ShowSas, sas => {
    entry.sas = sas;
    entry.state = 'compare';
    session.notify?.();
  });
  verifier.on(VerifierEvent.Cancel, error => {
    entry.sas = null;
    if (entry.state !== 'mismatch') entry.state = 'cancelled';
    entry.error = error?.message || 'طرف مقابل لغو کرد.';
    session.notify?.();
  });
  entry.state = 'verifying';
  entry.verifyPromise = verifier.verify().then(async () => {
    if (entry.request.phase !== VerificationPhase.Done) {
      throw new Error('SDK فرایند تأیید را کامل اعلام نکرد.');
    }
    entry.verifyResolved = true;
    const crypto = session.client.getCrypto();
    try {
      if (entry.request.isSelfVerification && entry.request.otherDeviceId) {
        const status = await crypto.getDeviceVerificationStatus(entry.request.otherUserId, entry.request.otherDeviceId);
        entry.trustConfirmed = Boolean(status?.signedByOwner || status?.crossSigningVerified || status?.localVerified);
      } else {
        const status = await crypto.getUserVerificationStatus(entry.request.otherUserId);
        entry.trustConfirmed = status.isCrossSigningVerified();
      }
    } catch { entry.trustConfirmed = false; }
    entry.state = 'complete';
    entry.sas = null;
    await inspectMatrixTrust(session).catch(() => {});
    notifyVerificationChange(session, entry);
  }).catch(error => {
    if (entry.state !== 'mismatch' && entry.state !== 'cancelled') entry.state = 'failed';
    entry.sas = null;
    entry.error = error?.message || 'تأیید Matrix کامل نشد.';
    session.notify?.();
  });
}

async function advanceVerification(session, entry) {
  const request = entry.request;
  // `initiatedByMe` is not a stable way to identify an outgoing to-device
  // request: on that transport it describes who sent the `start` event. Track
  // locally-created requests explicitly, and let the remote initiator start
  // after we accept an incoming request.
  if (request.phase === VerificationPhase.Ready && entry.initiatedLocally && !entry.starting) {
    if (!request.methods.includes('m.sas.v1')) {
      entry.state = 'unsupported';
      entry.error = 'طرف مقابل با SAS مقایسهٔ عدد/ایموجی سازگار نیست.';
      session.notify?.();
      return;
    }
    entry.starting = true;
    try {
      const verifier = await request.startVerification('m.sas.v1');
      await runVerifier(session, entry, verifier);
    } catch (error) {
      entry.state = 'failed';
      entry.error = error?.message || 'شروع SAS ناموفق بود.';
      session.notify?.();
    }
    return;
  }
  if (request.phase === VerificationPhase.Started && request.verifier) {
    await runVerifier(session, entry, request.verifier);
  }
}

function watchVerificationRequest(session, request, initiatedLocally = false) {
  let entry = session.verificationEntries.find(candidate => candidate.request === request);
  if (entry) {
    // The SDK event can arrive before requestOwnUserVerification() or
    // requestVerificationDM() returns the same request to the caller.
    if (initiatedLocally && !entry.initiatedLocally) {
      entry.initiatedLocally = true;
      if (request.phase === VerificationPhase.Requested) entry.state = 'requested';
      void advanceVerification(session, entry);
    }
    return entry;
  }
  entry = {
    id: `${Date.now()}-${session.verificationEntries.length}`,
    request,
    state: request.phase === VerificationPhase.Requested ? (initiatedLocally ? 'requested' : 'incoming') : 'waiting',
    initiatedLocally,
    sas: null,
    verifier: null,
    verifyPromise: null,
    verifyResolved: false,
    trustConfirmed: false,
    error: null,
  };
  session.verificationRequests.push(request);
  session.verificationEntries.push(entry);
  request.on(VerificationRequestEvent.Change, () => {
    if (request.phase === VerificationPhase.Requested) entry.state = entry.initiatedLocally ? 'requested' : 'incoming';
    else if (request.phase === VerificationPhase.Ready) entry.state = 'ready';
    else if (request.phase === VerificationPhase.Started && !entry.sas) entry.state = 'verifying';
    notifyVerificationChange(session, entry);
    void advanceVerification(session, entry);
  });
  void advanceVerification(session, entry);
  session.notify?.();
  return entry;
}

export function verificationEntries(session) {
  return session?.verificationEntries || [];
}

export async function requestOwnDeviceVerification(session) {
  const crypto = session?.client?.getCrypto();
  if (!crypto) throw new Error('نشست امن Matrix فعال نیست.');
  const [storageStatus, crossSigningStatus, masterKeyId] = await Promise.all([
    crypto.getSecretStorageStatus(),
    crypto.getCrossSigningStatus(),
    crypto.getCrossSigningKeyId(),
  ]);
  if (!secretStorageIdentityReady(storageStatus) || !allPrivateCrossSigningKeysCached(crossSigningStatus) || !masterKeyId) {
    throw new Error('برای تأیید دستگاه‌های خود، ابتدا Secret Storage و کلیدهای cross-signing را بازیابی کنید.');
  }
  const request = await crypto.requestOwnUserVerification();
  return watchVerificationRequest(session, request, true);
}

export async function requestContactVerification(session, userId, roomId) {
  await requireTrustReady(session);
  if (!userId || !roomId || userId === session.userId) throw new Error('کاربر یا اتاق گفت‌وگوی مستقیم معتبر نیست.');
  const request = await session.client.getCrypto().requestVerificationDM(userId, roomId);
  return watchVerificationRequest(session, request, true);
}

export async function acceptVerificationRequest(session, entry) {
  await requireTrustReady(session);
  if (entry?.request?.phase !== VerificationPhase.Requested || entry.initiatedLocally) {
    throw new Error('این درخواست در وضعیت پذیرش نیست.');
  }
  await entry.request.accept();
  entry.state = 'ready';
  session.notify?.();
}

export async function cancelVerification(session, entry) {
  if (!entry?.request || [VerificationPhase.Done, VerificationPhase.Cancelled].includes(entry.request.phase)) return;
  if (entry.verifier) entry.verifier.cancel(new Error('User cancelled verification'));
  else await entry.request.cancel({ reason: 'Verification cancelled by user' });
  entry.sas = null;
  entry.state = 'cancelled';
  session.notify?.();
}

export async function confirmSasMatch(session, entry) {
  if (entry?.state !== 'compare' || !entry.sas?.confirm) throw new Error('مقایسهٔ SAS در این مرحله در دسترس نیست.');
  entry.state = 'confirming';
  session.notify?.();
  try {
    await entry.sas.confirm();
    entry.state = 'waiting-completion';
  } catch (error) {
    entry.state = 'failed';
    entry.error = error?.message || 'تأیید SAS به Matrix ارسال نشد.';
    entry.sas = null;
    throw error;
  } finally {
    session.notify?.();
  }
}

export function rejectSasMismatch(session, entry) {
  if (entry?.state !== 'compare' || !entry.sas?.mismatch) throw new Error('مقایسهٔ SAS در این مرحله در دسترس نیست.');
  entry.sas.mismatch();
  entry.sas = null;
  entry.state = 'mismatch';
  entry.error = 'کدها مطابقت نداشتند؛ درخواست لغو شد.';
  session.notify?.();
}

export async function roomIdentityStatuses(session, room) {
  if (!session || !room) return [];
  const crypto = session.client.getCrypto();
  const userIds = room.getJoinedMembers().map(member => member.userId).filter(userId => userId !== session.userId);
  return Promise.all(userIds.map(async userId => {
    try {
      const status = await crypto.getUserVerificationStatus(userId);
      return {
        userId,
        verified: status.isCrossSigningVerified(),
        needsApproval: status.needsUserApproval,
        known: status.known,
      };
    } catch (error) {
      return { userId, verified: false, needsApproval: false, known: false, error: error?.message || String(error) };
    }
  }));
}

export async function ownDeviceStatuses(session) {
  const { devices } = await session.client.getDevices();
  const crypto = session.client.getCrypto();
  return Promise.all(devices.map(async device => {
    let status = null;
    try { status = await crypto.getDeviceVerificationStatus(session.userId, device.device_id); } catch { /* show unknown as not verified */ }
    return {
      deviceId: device.device_id,
      displayName: device.display_name || 'بدون نام',
      current: device.device_id === session.deviceId,
      signedByOwner: Boolean(status?.signedByOwner),
      crossSigningVerified: Boolean(status?.crossSigningVerified),
      localVerified: Boolean(status?.localVerified),
    };
  }));
}

async function requireTrustReady(session) {
  if (!session?.client?.getCrypto()) throw new Error('نشست امن Matrix فعال نیست.');
  const state = await inspectMatrixTrust(session);
  if (!state.chatReady) throw new Error('ارسال مسدود شد: این دستگاه هنوز Secret Storage، cross-signing و امضای دستگاه را کامل نکرده است.');
}

async function requireVerifiedRoomUsers(client, room) {
  const session = clientSessions.get(client);
  await requireTrustReady(session);
  const crypto = client.getCrypto();
  const userIds = room.getJoinedMembers().map(member => member.userId).filter(userId => userId !== session.userId);
  for (const userId of userIds) {
    const status = await crypto.getUserVerificationStatus(userId);
    if (!status.isCrossSigningVerified() || status.needsUserApproval) {
      throw new Error(`پیام ارسال نشد: ${userId} هویت cross-signing مورداعتماد ندارد یا تغییر آن نیاز به تأیید دارد. از همین گفت‌وگوی مستقیم درخواست SAS کنید؛ کلید اتاق برای همهٔ دستگاه‌ها به‌طور خودکار ارسال نمی‌شود.`);
    }
  }
}

export async function openMatrixSession(user, password, onUpdate) {
  persistentCryptoEnvironment();
  const deviceId = stableDeviceId();
  const lockName = `chitotalk-matrix-crypto:${deviceId}`;
  let resolveReady;
  let rejectReady;
  let releaseLock;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const holdLock = new Promise(resolve => { releaseLock = resolve; });
  const lockTaskRef = { promise: null };

  lockTaskRef.promise = globalThis.navigator.locks.request(lockName, { mode: 'exclusive', ifAvailable: true }, async lock => {
    if (!lock) throw new Error('این دستگاه در پنجرهٔ دیگری فعال است؛ آن را ببندید و دوباره تلاش کنید.');
    try {
      const session = await createSession(user, password, onUpdate, deviceId);
      sessionLifecycles.set(session, { releaseLock, lockTaskRef, finalization: null });
      resolveReady(session);
      await holdLock;
    } catch (err) {
      rejectReady(err);
      throw err;
    }
  });
  lockTaskRef.promise.catch(rejectReady);
  return ready;
}

export async function closeMatrixSession(session) {
  return finalizeSession(session, { logout: true });
}

export async function removeMatrixDevice(session, password) {
  if (!password) throw new Error('برای حذف دستگاه، گذرواژهٔ Matrix را دوباره وارد کنید.');
  const lifecycle = sessionLifecycles.get(session);
  if (!lifecycle || lifecycle.finalization) throw new Error('نشست Matrix دیگر فعال نیست.');

  // UIA password auth is used only for this explicit device-removal action.
  await session.client.deleteDevice(session.deviceId, {
    type: 'm.login.password',
    identifier: { type: 'm.id.user', user: session.userId },
    password,
  });
  return finalizeSession(session, { clearStores: true, clearDeviceId: true });
}

async function finalizeSession(session, { logout = false, clearStores = false, clearDeviceId = false } = {}) {
  if (!session) return { localStoreCleared: !clearStores };
  const lifecycle = sessionLifecycles.get(session);
  if (!lifecycle) return { localStoreCleared: !clearStores };
  if (lifecycle.finalization) return lifecycle.finalization;

  lifecycle.finalization = (async () => {
    let localStoreCleared = true;
    let clientStopped = false;
    try {
      session.client.stopClient();
      clientStopped = true;
    } catch {
      localStoreCleared = false;
    }

    if (logout) {
      try { await session.client.logout(); } catch { /* local session is still removed */ }
    }

    if (session.pendingUiaPrompt) {
      const prompt = session.pendingUiaPrompt;
      session.pendingUiaPrompt = null;
      prompt.reject(new Error('نشست Matrix بسته شد.'));
    }
    session.cryptoContext?.key?.fill(0);
    if (session.cryptoContext) {
      session.cryptoContext.key = null;
      session.cryptoContext.keyId = null;
    }
    session.pendingRecoveryMaterial?.privateKey?.fill(0);
    session.pendingRecoveryMaterial = null;

    if (clearStores) {
      if (clientStopped) {
        try {
          await session.client.clearStores({ cryptoDatabasePrefix: session.cryptoDatabasePrefix });
          await deleteDesktopCryptoStorageKey(session.cryptoDatabasePrefix);
        } catch {
          localStoreCleared = false;
        }
      } else {
        localStoreCleared = false;
      }
    }
    if (clearDeviceId) {
      if (!rotateDeviceId()) localStoreCleared = false;
      try { globalThis.localStorage.removeItem(session.cryptoReadyMarkerKey); } catch { localStoreCleared = false; }
    }

    return { localStoreCleared };
  })().finally(async () => {
    lifecycle.releaseLock();
    try { await lifecycle.lockTaskRef.promise; } catch { /* a failed lock request has already released itself */ }
  });
  return lifecycle.finalization;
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
  const session = clientSessions.get(client);
  await requireTrustReady(session);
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
  await requireVerifiedRoomUsers(client, room);
  try {
    return await client.sendTextMessage(roomId, message);
  } catch (error) {
    throw new Error(`Matrix پیام را ارسال نکرد؛ کلید اتاق برای دستگاه‌های ناامن یا امضانشده به اشتراک گذاشته نشد. دستگاه‌ها را با SAS تأیید کنید و دوباره تلاش کنید. ${error?.message || ''}`.trim());
  }
}
