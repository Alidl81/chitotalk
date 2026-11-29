import React, { useEffect, useState } from 'react';
import { encryptedRooms } from './matrixRooms.js';

function normalizeRecoveryKey(value) {
  return String(value || '').replace(/\s/g, '');
}

function verificationLabel(entry) {
  switch (entry.state) {
    case 'incoming': return 'درخواست ورودی؛ هنوز پذیرفته نشده';
    case 'requested': return 'درخواست فرستاده شد؛ منتظر دستگاه دیگر';
    case 'ready': return 'پذیرفته شد؛ در انتظار شروع SAS';
    case 'verifying': return 'در حال تأیید با Matrix';
    case 'compare': return 'کدهای دو طرف را با هم مقایسه کنید';
    case 'confirming': return 'تأیید کد به Matrix فرستاده می‌شود';
    case 'waiting-completion': return 'کد مطابق بود؛ منتظر پایان تأیید Matrix';
    case 'complete': return entry.trustConfirmed
      ? 'تأیید Matrix کامل شد و وضعیت هویت تأییدشده است'
      : 'فرایند SAS کامل شد، اما وضعیت هویت هنوز تأییدشده نیست';
    case 'mismatch': return 'کدها متفاوت بودند؛ درخواست لغو شد';
    case 'cancelled': return 'درخواست لغو شد';
    case 'unsupported': return 'این دستگاه روش SAS مشترک ندارد';
    case 'failed': return `تأیید کامل نشد${entry.error ? `: ${entry.error}` : ''}`;
    default: return 'در انتظار طرف مقابل';
  }
}

export default function MatrixChat({ onSessionChange = () => {}, onBeforeLogout = async () => {} }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [roomId, setRoomId] = useState('');
  const [roomName, setRoomName] = useState('');
  const [invitee, setInvitee] = useState('');
  const [message, setMessage] = useState('');
  const [version, refresh] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [deviceRemovalPassword, setDeviceRemovalPassword] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [recoveryKeyConfirmation, setRecoveryKeyConfirmation] = useState('');
  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [trustState, setTrustState] = useState(null);
  const [ownDevices, setOwnDevices] = useState([]);
  const [roomIdentities, setRoomIdentities] = useState([]);
  const [uiaPassword, setUiaPassword] = useState('');
  const [backupProgress, setBackupProgress] = useState(null);
  const [backupResult, setBackupResult] = useState(null);
  const [backupRecoveryKey, setBackupRecoveryKey] = useState('');
  const [busy, setBusy] = useState(false);

  const update = () => refresh(x => x + 1);
  useEffect(() => () => { if (session) void import('./matrixClient.js').then(({closeMatrixSession}) => closeMatrixSession(session)); }, [session]);

  useEffect(() => {
    if (session?.trustState) setTrustState(session.trustState);
  }, [session, version]);

  useEffect(() => {
    let active = true;
    if (!session || !roomId) {
      setRoomIdentities([]);
      return () => { active = false; };
    }
    void (async () => {
      try {
        const room = session.client.getRoom(roomId);
        const { roomIdentityStatuses } = await import('./matrixClient.js');
        const statuses = await roomIdentityStatuses(session, room);
        if (active) setRoomIdentities(statuses);
      } catch {
        if (active) setRoomIdentities([]);
      }
    })();
    return () => { active = false; };
  }, [session, roomId, version]);

  async function run(f) {
    setError('');
    setNotice('');
    setBusy(true);
    try { await f(); update(); }
    catch (err) { setError(err?.message || 'خطایی رخ داد.'); }
    finally { setBusy(false); }
  }

  async function refreshSecurity() {
    if (!session) return;
    await run(async () => {
      const { inspectMatrixTrust, ownDeviceStatuses } = await import('./matrixClient.js');
      setTrustState(await inspectMatrixTrust(session));
      setOwnDevices(await ownDeviceStatuses(session));
    });
  }

  async function login(e) {
    e.preventDefault();
    await run(async () => {
      const { openMatrixSession, inspectMatrixTrust, ownDeviceStatuses } = await import('./matrixClient.js');
      const s = await openMatrixSession(user, password, update);
      setPassword('');
      setSession(s);
      onSessionChange(s);
      try { setTrustState(await inspectMatrixTrust(s)); }
      catch { setTrustState(null); }
      try { setOwnDevices(await ownDeviceStatuses(s)); }
      catch { setOwnDevices([]); }
    });
  }

  async function logout() {
    await onBeforeLogout();
    if (session) {
      const { closeMatrixSession } = await import('./matrixClient.js');
      await closeMatrixSession(session);
    }
    onSessionChange(null);
    setSession(null);
    setRoomId('');
    setTrustState(null);
    setOwnDevices([]);
    setRoomIdentities([]);
    setRecoveryKey('');
    setRecoveryKeyConfirmation('');
    setRecoveryKeyInput('');
  }

  async function removeDevice(e) {
    e.preventDefault();
    await run(async () => {
      let result;
      try {
        await onBeforeLogout();
        const { removeMatrixDevice } = await import('./matrixClient.js');
        result = await removeMatrixDevice(session, deviceRemovalPassword);
      } finally {
        setDeviceRemovalPassword('');
      }
      onSessionChange(null);
      setSession(null);
      setRoomId('');
      setTrustState(null);
      setNotice(result.localStoreCleared
        ? 'این دستگاه از حساب حذف شد و کلیدهای محلی پاک شدند. ورود بعدی یک دستگاه تازه می‌سازد.'
        : 'دستگاه از حساب حذف شد، اما پاک‌کردن کامل کلیدهای محلی تأیید نشد. داده‌های سایت را از تنظیمات مرورگر/WebView پاک کنید.');
    });
  }

  async function prepareRecoveryKey() {
    await run(async () => {
      const { prepareNewRecoveryKey } = await import('./matrixClient.js');
      setRecoveryKey(await prepareNewRecoveryKey(session));
      setRecoveryKeyConfirmation('');
    });
  }

  async function finishNewRecoveryKey(e) {
    e.preventDefault();
    await run(async () => {
      const { confirmNewRecoveryKey } = await import('./matrixClient.js');
      setTrustState(await confirmNewRecoveryKey(session, recoveryKeyConfirmation));
      setRecoveryKey('');
      setRecoveryKeyConfirmation('');
      const { ownDeviceStatuses } = await import('./matrixClient.js');
      setOwnDevices(await ownDeviceStatuses(session));
      setNotice('Recovery Key ذخیره شد، cross-signing راه‌اندازی شد و این دستگاه می‌تواند چت کند.');
    });
  }

  async function unlockSecretStorage(e) {
    e.preventDefault();
    await run(async () => {
      const { unlockAndFinishTrustSetup, ownDeviceStatuses } = await import('./matrixClient.js');
      setTrustState(await unlockAndFinishTrustSetup(session, recoveryKeyInput));
      setRecoveryKeyInput('');
      setOwnDevices(await ownDeviceStatuses(session));
      setNotice('Secret Storage باز شد و cross-signing این دستگاه بررسی شد.');
    });
  }

  async function verifyOwnDevices() {
    await run(async () => {
      const { requestOwnDeviceVerification } = await import('./matrixClient.js');
      await requestOwnDeviceVerification(session);
      setNotice('درخواست SAS به دستگاه‌های دیگر همین حساب فرستاده شد. تا پایان تأیید Matrix، وضعیت verified نمایش داده نمی‌شود.');
    });
  }

  async function verifyContact(userId) {
    await run(async () => {
      const { requestContactVerification } = await import('./matrixClient.js');
      await requestContactVerification(session, userId, roomId);
      setNotice(`درخواست SAS برای ${userId} در همین اتاق فرستاده شد.`);
    });
  }

  async function restoreBackup() {
    setBackupProgress(null);
    setBackupResult(null);
    await run(async () => {
      const { restoreTrustedKeyBackup, inspectMatrixTrust } = await import('./matrixClient.js');
      const result = await restoreTrustedKeyBackup(session, progress => setBackupProgress(progress), backupRecoveryKey);
      setBackupResult(result);
      setBackupRecoveryKey('');
      setTrustState(await inspectMatrixTrust(session));
      setNotice(`بازیابی پشتیبان پایان یافت: ${result.imported} کلید از ${result.total} کلید وارد شد.`);
    });
  }

  async function acceptVerification(entry) {
    await run(async () => {
      const { acceptVerificationRequest } = await import('./matrixClient.js');
      await acceptVerificationRequest(session, entry);
    });
  }

  async function cancelVerification(entry) {
    await run(async () => {
      const { cancelVerification } = await import('./matrixClient.js');
      await cancelVerification(session, entry);
    });
  }

  async function confirmSas(entry) {
    await run(async () => {
      const { confirmSasMatch } = await import('./matrixClient.js');
      await confirmSasMatch(session, entry);
    });
  }

  async function reportSasMismatch(entry) {
    await run(async () => {
      const { rejectSasMismatch } = await import('./matrixClient.js');
      rejectSasMismatch(session, entry);
    });
  }

  async function submitUia(e) {
    e.preventDefault();
    try {
      const { submitMatrixUiaPassword } = await import('./matrixClient.js');
      submitMatrixUiaPassword(session, uiaPassword);
      setUiaPassword('');
    } catch (err) { setError(err?.message || 'گذرواژهٔ Matrix پذیرفته نشد.'); }
  }

  async function cancelUia() {
    const { cancelMatrixUiaPrompt } = await import('./matrixClient.js');
    cancelMatrixUiaPrompt(session);
    setUiaPassword('');
  }

  const rooms = session ? encryptedRooms(session.client) : [];
  const invites = session ? session.client.getRooms().filter(r => r.getMyMembership() === 'invite') : [];
  const room = session?.client.getRoom(roomId);
  const joinedMembers = room?.getJoinedMembers() || [];
  const isDirectRoom = joinedMembers.length === 2;
  const events = room?.getLiveTimeline().getEvents().filter(event => event.isEncrypted() && event.getType() === 'm.room.message' && event.getContent()?.msgtype === 'm.text') || [];
  const verificationRequests = session?.verificationEntries?.slice(-10) || [];
  void version;

  return <section dir="rtl" className="matrix-chat" aria-label="چت رمزگذاری‌شده">
    <h2>چت رمزگذاری‌شده آزمایشی</h2>
    <p>نسخهٔ اولیه برای بررسی امنیت و کارکرد است و هنوز محصول امنِ آمادهٔ استفادهٔ حساس محسوب نمی‌شود. رمزگذاری Matrix متکی به تأیید هویت دستگاه‌هاست. این برنامه کلید اتاق را فقط برای دستگاه‌های امضاشده می‌فرستد و ارسال به مخاطبی را که هویت cross-signing او با SAS تأیید نشده باشد متوقف می‌کند.</p>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!session ? <form onSubmit={login}>
      <label>شناسه Matrix <input required autoComplete="username" value={user} onChange={e => setUser(e.target.value)} placeholder="@user:example.com" /></label>
      <label>رمز عبور <input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      <button disabled={busy}>ورود به چت</button>
    </form> : <>
      <p>حساب: <b dir="ltr">{session.userId}</b> <button type="button" disabled={busy} onClick={() => void run(logout)}>خروج</button></p>
      <p>شناسهٔ دستگاه: <code dir="ltr">{session.deviceId}</code></p>
      <p>پایگاه رمزگذاری Rust در IndexedDB همین مرورگر یا WebView می‌ماند. در ویندوز، کلید محلی با DPAPI حساب فعلی ویندوز محافظت می‌شود. در وب، گذرواژهٔ Matrix برای رمزگذاری پایگاه محلی استفاده می‌شود و ذخیره نمی‌شود. اگر گذرواژهٔ Matrix را عوض کنید، گذرواژهٔ جدید دیگر پایگاه وب قبلی را باز نمی‌کند؛ Recovery Key این پایگاه محلی را رمزگشایی یا دوباره‌رمزگذاری نمی‌کند. پیش از تغییر گذرواژه، تا وقتی گذرواژهٔ فعلی را دارید، این دستگاه را از بخش پایین حذف و بازنشانی کنید و بپذیرید که پیام‌های فقط‌محلی ممکن است از دست بروند. اگر گذرواژهٔ قدیمی را ندارید، راه امنی برای چرخاندن کلید پایگاه وب در این نسخه وجود ندارد؛ ورود با گذرواژهٔ جدید متوقف می‌شود تا داده‌ها اشتباهاً بازنویسی نشوند.</p>

      {session.pendingUiaPrompt && <form className="matrix-uia-prompt" onSubmit={submitUia}>
        <p>Matrix برای بارگذاری امضای کلیدهای cross-signing، تأیید دوبارهٔ حساب (UIA) می‌خواهد. گذرواژه فقط برای همین درخواست استفاده می‌شود.</p>
        <label>گذرواژهٔ Matrix <input required type="password" autoComplete="current-password" value={uiaPassword} onChange={e => setUiaPassword(e.target.value)} /></label>
        <button type="submit" disabled={!uiaPassword}>تأیید حساب</button>
        <button type="button" onClick={() => void cancelUia()}>لغو راه‌اندازی</button>
      </form>}

      {!trustState ? <section className="matrix-trust-setup" aria-live="polite">
        <h3>در حال بررسی وضعیت رمزنگاری</h3>
        <p>تا تأیید Secret Storage، cross-signing و امضای این دستگاه، ارسال پیام غیرفعال است.</p>
        <button type="button" disabled={busy} onClick={() => void refreshSecurity()}>بررسی دوباره</button>
      </section> : !trustState.chatReady ? <section className="matrix-trust-setup" aria-live="polite">
        <h3>راه‌اندازی بازیابی و اعتماد دستگاه</h3>
        {trustState.unrecoverableIdentity ? <p role="alert">این حساب از قبل کلیدهای cross-signing عمومی دارد، اما کلید خصوصی قابل‌بازیابی در دستگاه یا Secret Storage پیدا نشد. کلید تازه ساخته نمی‌شود تا هویت موجود جایگزین نشود. این حساب را با یک دستگاه مورداعتماد Matrix بازیابی کنید.</p>
          : trustState.localCrossSigningReady && trustState.storageIdentityReady && !trustState.deviceSigned ? <>
            <p>کلیدهای cross-signing و Secret Storage موجودند؛ Matrix هنوز امضای این دستگاه را گزارش نکرده است. با همگام‌سازی دوباره بررسی کنید.</p>
            <button type="button" disabled={busy} onClick={() => void refreshSecurity()}>بررسی وضعیت Matrix</button>
            <button type="button" disabled={busy} onClick={() => void run(verifyOwnDevices)}>درخواست SAS از دستگاه مورداعتماد خودم</button>
          </>
            : trustState.safeToCreateRecoveryKey ? <>
              <p>پیش از فعال‌شدن چت، یک Recovery Key تصادفی برای Secret Storage و cross-signing بسازید. آن را خارج از این دستگاه، در مکانی آفلاین و امن نگه دارید. هرکسی این کلید را داشته باشد می‌تواند اسرار رمزنگاری Matrix حساب را بازیابی کند.</p>
              <p>این برنامه اکنون پشتیبان تازه‌ای از کلیدهای پیام اتاق نمی‌سازد: API فعلی SDK برای ساخت backup کل نسخه‌های قبلی را حذف می‌کند. از دست‌رفتن پایگاه محلی می‌تواند تاریخچهٔ پیام را غیرقابل‌بازیابی کند، حتی اگر Recovery Key را حفظ کرده باشید.</p>
              {!recoveryKey ? <button type="button" disabled={busy} onClick={() => void prepareRecoveryKey()}>ساخت Recovery Key</button> : <form onSubmit={finishNewRecoveryKey}>
                <label>Recovery Key را روی کاغذ یا مدیر گذرواژهٔ امن ذخیره کنید
                  <textarea readOnly rows={3} dir="ltr" autoComplete="off" value={recoveryKey} onFocus={e => e.target.select()} />
                </label>
                <label>برای تأیید، Recovery Key را دوباره وارد کنید
                  <input required dir="ltr" autoComplete="off" spellCheck="false" value={recoveryKeyConfirmation} onChange={e => setRecoveryKeyConfirmation(e.target.value)} />
                </label>
                <label className="matrix-confirm-check"><input required type="checkbox" /> من Recovery Key را خارج از این دستگاه ذخیره کردم و می‌دانم این برنامه فعلاً پشتیبان تاریخچهٔ پیام را ایجاد نمی‌کند.</label>
                <button type="submit" disabled={busy || normalizeRecoveryKey(recoveryKey) !== normalizeRecoveryKey(recoveryKeyConfirmation)}>تأیید کلید و راه‌اندازی cross-signing</button>
              </form>}
            </> : trustState.recoveryNeeded ? <>
              <p>Secret Storage این حساب موجود است. برای بازکردن کلیدهای cross-signing و امضای این دستگاه، Recovery Key همان حساب را وارد کنید. برنامه کلیدهای قبلی را جایگزین نمی‌کند.</p>
              <form onSubmit={unlockSecretStorage}>
                <label>Recovery Key Matrix <input required dir="ltr" autoComplete="off" spellCheck="false" type="password" value={recoveryKeyInput} onChange={e => setRecoveryKeyInput(e.target.value)} /></label>
                <button type="submit" disabled={busy || !recoveryKeyInput}>بازکردن Secret Storage و تأیید دستگاه</button>
              </form>
            </> : <>
              <p role="alert">وضعیت این حساب برای راه‌اندازی خودکار امن نیست. کلیدهای تازه ساخته یا کلیدهای قبلی جایگزین نمی‌شوند.</p>
              <button type="button" disabled={busy} onClick={() => void refreshSecurity()}>بررسی دوباره</button>
            </>}
      </section> : <>
        <section className="matrix-security-status" aria-live="polite">
          <h3>اعتماد و بازیابی</h3>
          <p>این دستگاه با cross-signing آماده است. چت فقط برای مخاطبانی فعال می‌شود که هویتشان با SAS تأیید شده باشد. کلید اتاق برای دستگاه‌های امضانشده ارسال نمی‌شود.</p>
          <button type="button" disabled={busy} onClick={() => void run(verifyOwnDevices)}>درخواست SAS از دستگاه‌های دیگرم</button>
          <button type="button" disabled={busy} onClick={() => void refreshSecurity()}>تازه‌سازی وضعیت دستگاه‌ها</button>
          {ownDevices.length > 0 && <ul aria-label="دستگاه‌های حساب Matrix">
            {ownDevices.map(device => <li key={device.deviceId}>
              <b>{device.displayName}</b> <code dir="ltr">{device.deviceId}</code>{device.current ? ' (این دستگاه)' : ''} — {device.signedByOwner || device.crossSigningVerified || device.localVerified ? 'امضا/تأیید شده' : 'تأیید نشده؛ کلید اتاق برای آن به اشتراک گذاشته نمی‌شود'}
            </li>)}
          </ul>}
          {trustState.backup?.kind === 'none' && <p role="note">روی سرور پشتیبان کلیدهای پیام پیدا نشد. به‌علت رفتار مخرب‌پذیر API فعلی ساخت backup، برنامه نسخهٔ جدیدی ایجاد نمی‌کند؛ این محدودیت را پیش از استفادهٔ حساس در نظر بگیرید.</p>}
          {trustState.backup?.kind === 'untrusted' && <p role="alert">پشتیبان سرور امضای مورداعتماد ندارد. برنامه آن را بازیابی یا جایگزین نمی‌کند.</p>}
          {trustState.backup?.kind === 'trusted-key-unavailable' && <>
            <p role="note">پشتیبان امضای مورداعتماد دارد، اما کلید decryption هنوز با پشتیبان تطبیق نکرده است. برای تلاش امن، Recovery Key همان حساب را وارد کنید؛ کلید تازه یا backup جایگزین ساخته نمی‌شود.</p>
            <label>Recovery Key برای بازکردن کلید پشتیبان <input dir="ltr" type="password" autoComplete="off" spellCheck="false" value={backupRecoveryKey} onChange={e => setBackupRecoveryKey(e.target.value)} /></label>
          </>}
          {trustState.backup?.kind === 'unknown' && <p role="alert">وضعیت پشتیبان قابل‌تأیید نیست؛ بازیابی متوقف است.</p>}
          {['restorable', 'trusted-key-unavailable'].includes(trustState.backup?.kind) && <button type="button" disabled={busy || (trustState.backup?.kind === 'trusted-key-unavailable' && !backupRecoveryKey)} onClick={() => void restoreBackup()}>بازیابی پشتیبان مورداعتماد Matrix</button>}
          {backupProgress?.stage === 'load_keys' && <p role="status">بازیابی کلیدهای پیام: {backupProgress.successes} از {backupProgress.total} موفق؛ خطا: {backupProgress.failures}.</p>}
          {backupProgress?.stage === 'fetch' && <p role="status">در حال دریافت پشتیبان Matrix…</p>}
          {backupResult && <p role="status">پشتیبان پردازش شد: {backupResult.imported} کلید از {backupResult.total}.</p>}
        </section>

        <section className="matrix-verification" aria-label="درخواست‌های تأیید SAS">
          <h3>تأیید با SAS</h3>
          <p>در هر دو دستگاه، هفت ایموجی یا سه عدد را با هم مقایسه کنید. فقط اگر هر دو طرف دقیقاً یکسان‌اند «مطابقت دارد» را بزنید. اگر فرق دارند، «مطابقت ندارد» را انتخاب کنید؛ Matrix درخواست را لغو می‌کند.</p>
          {verificationRequests.length === 0 && <p>درخواست تأییدی در جریان نیست.</p>}
          {verificationRequests.map(entry => <article key={entry.id} className="matrix-verification-request">
            <p><b dir="ltr">{entry.request.otherUserId}</b>{entry.request.isSelfVerification ? ` — دستگاه ${entry.request.otherDeviceId || 'دیگر همین حساب'}` : ' — مخاطب'}: {verificationLabel(entry)}</p>
            {entry.sas && <div className="matrix-sas">
              {entry.sas.sas.emoji && <ol aria-label="هفت ایموجی SAS">{entry.sas.sas.emoji.map(([emoji, name], i) => <li key={`${i}-${emoji}`}><span aria-hidden="true">{emoji}</span> {name}</li>)}</ol>}
              {entry.sas.sas.decimal && <p dir="ltr" className="matrix-sas-numbers">{entry.sas.sas.decimal.join(' · ')}</p>}
              <button type="button" disabled={busy} onClick={() => void confirmSas(entry)}>مطابقت دارد</button>
              <button type="button" disabled={busy} onClick={() => void reportSasMismatch(entry)}>مطابقت ندارد</button>
            </div>}
            {entry.error && <p role="alert">{entry.error}</p>}
            {entry.state === 'incoming' && <button type="button" disabled={busy || !trustState.chatReady} onClick={() => void acceptVerification(entry)}>پذیرفتن و شروع SAS</button>}
            {!['complete', 'mismatch', 'cancelled', 'failed', 'unsupported'].includes(entry.state) && <button type="button" disabled={busy} onClick={() => void cancelVerification(entry)}>لغو درخواست</button>}
          </article>)}
        </section>

        {invites.length > 0 && <div><h3>دعوت‌ها</h3>{invites.map(r => <div key={r.roomId}>{r.name} <button type="button" disabled={busy} onClick={() => void run(async () => { await session.client.joinRoom(r.roomId); })}>پذیرش دعوت</button> <button type="button" disabled={busy} onClick={() => void run(async () => { await session.client.leave(r.roomId); })}>رد دعوت</button></div>)}</div>}
        <form onSubmit={e => { e.preventDefault(); void run(async () => { const { createEncryptedRoom } = await import('./matrixClient.js'); const id = await createEncryptedRoom(session.client, roomName, invitee); setRoomName(''); setInvitee(''); setRoomId(id); }); }}>
          <label>نام اتاق <input required value={roomName} maxLength={80} onChange={e => setRoomName(e.target.value)} /></label>
          <label>شناسه کامل دعوت‌شونده <input required value={invitee} pattern="@[^: ]+:[^ ]+" placeholder="@friend:example.com" onChange={e => setInvitee(e.target.value)} /></label>
          <button disabled={busy}>ساخت اتاق رمزگذاری‌شده</button>
        </form>
        <label>اتاق <select value={roomId} onChange={e => setRoomId(e.target.value)}><option value="">انتخاب کنید</option>{rooms.map(r => <option key={r.roomId} value={r.roomId}>{r.name}</option>)}</select></label>
        {room && <>
          <section className="matrix-room-trust">
            <p>کلید پیام برای دستگاه‌های امضانشده به اشتراک گذاشته نمی‌شود. برای ارسال، هویت cross-signing همهٔ اعضای حاضر باید با SAS تأیید شده باشد.</p>
            {roomIdentities.map(identity => <p key={identity.userId}>
              <b dir="ltr">{identity.userId}</b> — {identity.verified && !identity.needsApproval ? 'هویت تأیید شده' : identity.needsApproval ? 'هویت تغییر کرده و نیازمند بررسی SAS است' : 'هویت هنوز با SAS تأیید نشده'}
              {isDirectRoom && !identity.verified && <button type="button" disabled={busy || !trustState.chatReady} onClick={() => void verifyContact(identity.userId)}>درخواست SAS</button>}
            </p>)}
            {!isDirectRoom && roomIdentities.some(identity => !identity.verified || identity.needsApproval) && <p>این اتاق بیش از دو عضو دارد؛ این نسخه برای درخواست SAS فقط از گفت‌وگوی مستقیم استفاده می‌کند.</p>}
          </section>
          <div role="log" aria-live="polite">{events.slice(-100).map((event, i) => <p key={event.getId() || i}><b dir="ltr">{event.getSender()}</b>: {event.getContent().body}</p>)}</div>
          <form onSubmit={e => { e.preventDefault(); void run(async () => { const text = message.trim(); if (text) { const { sendEncryptedMessage } = await import('./matrixClient.js'); await sendEncryptedMessage(session.client, roomId, text); setMessage(''); } }); }}>
            <input value={message} onChange={e => setMessage(e.target.value)} maxLength={4000} placeholder="پیام…" aria-label="متن پیام" /> <button disabled={busy || !message.trim()}>ارسال</button>
          </form>
        </>}
      </>}

      <details className="matrix-device-reset">
        <summary>حذف این دستگاه و کلیدهای محلی</summary>
        <p>این کار نشست Matrix این دستگاه را از حساب حذف می‌کند و پس از پاک‌شدن موفق پایگاه رمزگذاری محلی، کلید DPAPI مربوط به همین دستگاه را نیز حذف می‌کند. برای تأیید دوباره گذرواژه لازم است. اگر پاک‌سازی محلی کامل نشود، دستگاه باز هم از حساب حذف می‌شود و باید داده‌های سایت را از تنظیمات مرورگر/WebView پاک کنید. اگر کلید DPAPI گم یا غیرقابل‌بازیابی شود، پیام‌های محلی بدون پشتیبان Matrix قابل‌بازیابی نیستند.</p>
        <form onSubmit={removeDevice}>
          <label>گذرواژهٔ حساب Matrix برای تأیید
            <input required type="password" autoComplete="current-password" value={deviceRemovalPassword} onChange={e => setDeviceRemovalPassword(e.target.value)} />
          </label>
          <button type="submit" disabled={busy || !deviceRemovalPassword}>حذف دستگاه و بازنشانی</button>
        </form>
      </details>
    </>}
  </section>;
}
