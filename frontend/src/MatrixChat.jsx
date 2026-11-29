import React, { useEffect, useState } from 'react';
import { openMatrixSession, closeMatrixSession, encryptedRooms, createEncryptedRoom, sendEncryptedMessage } from './matrixClient.js';

// Prototype: no password, access token, or recovery key is intentionally persisted.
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
  const [busy, setBusy] = useState(false);

  const update = () => refresh(x => x + 1);
  useEffect(() => () => { if (session) void closeMatrixSession(session); }, [session]);
  async function run(f) { setError(''); setBusy(true); try { await f(); update(); } catch (err) { setError(err?.message || 'خطایی رخ داد.'); } finally { setBusy(false); } }
  async function login(e) {
    e.preventDefault();
    await run(async () => { const s = await openMatrixSession(user, password, update); setPassword(''); setSession(s); onSessionChange(s); });
  }
  async function logout() { await onBeforeLogout(); if (session) await closeMatrixSession(session); onSessionChange(null); setSession(null); setRoomId(''); }
  const rooms = session ? encryptedRooms(session.client) : [];
  const invites = session ? session.client.getRooms().filter(r => r.getMyMembership() === 'invite') : [];
  const room = session?.client.getRoom(roomId);
  const events = room?.getLiveTimeline().getEvents().filter(event => event.isEncrypted() && event.getType() === 'm.room.message' && event.getContent()?.msgtype === 'm.text') || [];
  void version;
  return <section dir="rtl" className="matrix-chat" aria-label="چت رمزگذاری‌شده">
    <h2>چت رمزگذاری‌شده آزمایشی</h2>
    <p>این بخش حساب Matrix جداگانه دارد. تأیید دستگاه و بازیابی کلید هنوز آماده نیست؛ از آن برای اطلاعات حساس استفاده نکنید. با بستن یا نوسازی صفحه و خروج، کلیدهای این نشست از دست می‌روند و ممکن است به پیام‌های قبلی دسترسی نداشته باشید.</p>
    {error && <p role="alert">{error}</p>}
    {!session ? <form onSubmit={login}>
      <label>شناسه Matrix <input required autoComplete="username" value={user} onChange={e => setUser(e.target.value)} placeholder="@user:example.com" /></label>
      <label>رمز عبور <input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      <button disabled={busy}>ورود به چت</button>
    </form> : <>
      <p>حساب: <b dir="ltr">{session.userId}</b> <button type="button" onClick={logout}>خروج</button></p>
      {invites.length > 0 && <div><h3>دعوت‌ها</h3>{invites.map(r => <div key={r.roomId}>{r.name} <button type="button" disabled={busy} onClick={() => void run(async () => { await session.client.joinRoom(r.roomId); })}>پذیرش دعوت</button> <button type="button" disabled={busy} onClick={() => void run(async () => { await session.client.leave(r.roomId); })}>رد دعوت</button></div>)}</div>}
      <form onSubmit={e => { e.preventDefault(); void run(async () => { const id = await createEncryptedRoom(session.client, roomName, invitee); setRoomName(''); setInvitee(''); setRoomId(id); }); }}>
        <label>نام اتاق <input required value={roomName} maxLength={80} onChange={e => setRoomName(e.target.value)} /></label>
        <label>شناسه کامل دعوت‌شونده <input required value={invitee} pattern="@[^: ]+:[^ ]+" placeholder="@friend:example.com" onChange={e => setInvitee(e.target.value)} /></label>
        <button disabled={busy}>ساخت اتاق رمزگذاری‌شده</button>
      </form>
      <label>اتاق <select value={roomId} onChange={e => setRoomId(e.target.value)}><option value="">انتخاب کنید</option>{rooms.map(r => <option key={r.roomId} value={r.roomId}>{r.name}</option>)}</select></label>
      {room && <>
        <div role="log" aria-live="polite">{events.slice(-100).map((event, i) => <p key={event.getId() || i}><b dir="ltr">{event.getSender()}</b>: {event.getContent().body}</p>)}</div>
        <form onSubmit={e => { e.preventDefault(); void run(async () => { const text = message.trim(); if (text) { await sendEncryptedMessage(session.client, roomId, text); setMessage(''); } }); }}>
          <input value={message} onChange={e => setMessage(e.target.value)} maxLength={4000} placeholder="پیام…" aria-label="متن پیام" /> <button disabled={busy || !message.trim()}>ارسال</button>
        </form>
      </>}
    </>}
  </section>;
}
