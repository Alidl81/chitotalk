import React, { useEffect, useState } from 'react';
import { openMatrixSession, registerAccount, closeMatrixSession, createChatRoom, sendChatMessage } from './matrixClient.js';
import { joinedRooms } from './matrixRooms.js';

export default function MatrixChat({ onSessionChange = () => {}, onBeforeLogout = async () => {} }) {
  const [session, setSession] = useState(null);
  const [mode, setMode] = useState('login');
  const [user, setUser] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [roomId, setRoomId] = useState('');
  const [roomName, setRoomName] = useState('');
  const [invitee, setInvitee] = useState('');
  const [message, setMessage] = useState('');
  const [, refresh] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const update = () => refresh(x => x + 1);
  useEffect(() => () => { if (session) void closeMatrixSession(session); }, [session]);
  async function run(f, fallback = 'انجام نشد؛ اتصال را بررسی کن و دوباره تلاش کن.') { setError(''); setBusy(true); try { await f(); update(); } catch { setError(fallback); } finally { setBusy(false); } }
  async function submit(e) {
    e.preventDefault();
    if (mode === 'register' && password !== confirmation) { setError('رمز عبور و تکرار آن یکسان نیستند.'); return; }
    await run(async () => {
      const username = user.trim();
      if (mode === 'register') {
        await registerAccount({ username, displayName: displayName.trim(), password, inviteCode: inviteCode.trim() });
        setMode('login');
        try {
          const s = await openMatrixSession(username, password, update);
          setPassword(''); setConfirmation(''); setInviteCode(''); setSession(s); onSessionChange(s);
        } catch {
          setInviteCode('');
          setError('حساب ساخته شد؛ حالا با نام کاربری و رمز خود وارد شو.');
          return;
        }
        return;
      }
      const s = await openMatrixSession(username, password, update);
      setPassword(''); setConfirmation(''); setInviteCode(''); setSession(s); onSessionChange(s);
    }, mode === 'register' ? 'ساخت حساب انجام نشد؛ نام کاربری و کد دعوت را بررسی کن.' : 'ورود انجام نشد؛ نام کاربری و رمز عبور را بررسی کن.');
  }
  async function logout() { await onBeforeLogout(); if (session) await closeMatrixSession(session); onSessionChange(null); setSession(null); setRoomId(''); }
  const rooms = session ? joinedRooms(session.client) : [];
  const invites = session ? session.client.getRooms().filter(r => r.getMyMembership() === 'invite' && !r.hasEncryptionStateEvent()) : [];
  const room = session?.client.getRoom(roomId);
  const events = room?.getLiveTimeline().getEvents().filter(event => !event.isEncrypted() && event.getType() === 'm.room.message' && event.getContent()?.msgtype === 'm.text') || [];
  const localName = id => id?.split(':')[0]?.replace(/^@/, '') || '';
  return <section dir="rtl" className="matrix-chat" aria-label="گفت‌وگو">
    {!session ? <>
      <h2>به ChitoTalk خوش اومدی</h2>
      <p>وارد حسابت شو یا برای ساخت حساب از دوستت دعوت‌نامه بگیر.</p>
      <div className="tabs"><button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>ورود</button><button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError(''); }}>ساخت حساب</button></div>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={submit}>
        <label>نام کاربری <input required minLength={3} maxLength={24} pattern="[a-z][a-z0-9._-]{2,23}" title="با حرف انگلیسی کوچک شروع شود؛ حروف کوچک، عدد، نقطه، خط تیره و زیرخط" autoComplete="username" value={user} onChange={e => setUser(e.target.value)} placeholder="مثلاً ali_123" dir="ltr" /></label>
        {mode === 'register' && <label>نام نمایشی <input required maxLength={48} autoComplete="nickname" value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="نامی که دوستانت می‌بینند" /></label>}
        <label>رمز عبور <input required type="password" minLength={mode === 'register' ? 8 : undefined} maxLength={128} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} /></label>
        {mode === 'register' && <><label>تکرار رمز عبور <input required type="password" autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label><label>کد دعوت <input required autoComplete="off" value={inviteCode} onChange={e => setInviteCode(e.target.value)} placeholder="از دوستت بگیر" /></label><small>کد دعوت فقط برای ساخت حساب است؛ بعدش با نام کاربری و رمز وارد می‌شوی. رمز عبور حداقل ۸ کاراکتر باشد.</small></>}
        <button disabled={busy}>{busy ? 'لطفاً صبر کن…' : mode === 'register' ? 'ساخت حساب و ورود' : 'ورود'}</button>
      </form>
    </> : <>
      <h2>گفت‌وگو و اتاق‌ها</h2>
      <p>واردشده با نام کاربری <b dir="ltr">{localName(session.userId)}</b> <button type="button" disabled={busy} onClick={() => void run(logout)}>خروج از حساب</button></p>
      <p>پیام‌ها در مسیر انتقال محافظت می‌شوند؛ محتوای آن‌ها برای مدیر سرور قابل مشاهده است.</p>
      {error && <p role="alert">{error}</p>}
      {invites.length > 0 && <div><h3>دعوت‌ها</h3>{invites.map(r => <div key={r.roomId}>{r.name} <button type="button" disabled={busy} onClick={() => void run(async () => { await session.client.joinRoom(r.roomId); })}>پذیرش</button> <button type="button" disabled={busy} onClick={() => void run(async () => { await session.client.leave(r.roomId); })}>رد</button></div>)}</div>}
      <form onSubmit={e => { e.preventDefault(); void run(async () => {
        const friend = invitee.trim();
        const server = session.userId.slice(session.userId.indexOf(':') + 1);
        const id = await createChatRoom(session.client, roomName, friend ? `@${friend}:${server}` : '');
        setRoomName(''); setInvitee(''); setRoomId(id);
      }); }}>
        <label>نام اتاق <input required value={roomName} maxLength={80} onChange={e => setRoomName(e.target.value)} /></label>
        <label>نام کاربری دوستت <input value={invitee} pattern="[a-z][a-z0-9._-]{2,23}" placeholder="اختیاری" dir="ltr" onChange={e => setInvitee(e.target.value)} /></label>
        <button disabled={busy}>ساخت اتاق</button>
      </form>
      <label>اتاق <select value={roomId} onChange={e => setRoomId(e.target.value)}><option value="">انتخاب کنید</option>{rooms.map(r => <option key={r.roomId} value={r.roomId}>{r.name}</option>)}</select></label>
      {room && !room.hasEncryptionStateEvent() && <>
        <div role="log" aria-live="polite">{events.slice(-100).map((event, i) => <p key={event.getId() || i}><b dir="ltr">{localName(event.getSender())}</b>: {event.getContent().body}</p>)}</div>
        <form onSubmit={e => { e.preventDefault(); void run(async () => { const text = message.trim(); if (text) { await sendChatMessage(session.client, roomId, text); setMessage(''); } }); }}>
          <input value={message} onChange={e => setMessage(e.target.value)} maxLength={4000} placeholder="پیام…" aria-label="متن پیام" /> <button disabled={busy || !message.trim()}>ارسال</button>
        </form>
      </>}
    </>}
  </section>;
}
