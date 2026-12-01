import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClientEvent, RoomEvent } from 'matrix-js-sdk';
import { ArrowUp, Hash, MessageCircle, Plus, ShieldCheck, Sparkles } from 'lucide-react';
import { openMatrixSession, registerAccount, sendChatMessage } from './matrixClient.js';

const USERNAME_PATTERN = '[a-z][a-z0-9._-]{2,23}';

export function LoginScreen({ onSessionChange }) {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (mode === 'register' && password !== confirmation) {
      setError('رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }

    setBusy(true);
    try {
      const normalizedUsername = username.trim().toLowerCase();
      let accountCreated = false;
      if (mode === 'register') {
        await registerAccount({
          username: normalizedUsername,
          displayName: displayName.trim(),
          password,
          inviteCode: inviteCode.trim(),
        });
        accountCreated = true;
        setMode('login');
      }

      try {
        const session = await openMatrixSession(normalizedUsername, password, () => {});
        setPassword('');
        setConfirmation('');
        setInviteCode('');
        onSessionChange(session);
      } catch (loginError) {
        if (accountCreated) {
          setPassword('');
          setError('حساب ساخته شد. اکنون با نام کاربری و رمز عبور وارد شو.');
          return;
        }
        throw loginError;
      }
    } catch (requestError) {
      const message = requestError?.message || '';
      setError(message || (mode === 'register'
        ? 'ساخت حساب انجام نشد. نام کاربری و کد دعوت را بررسی کن.'
        : 'ورود انجام نشد. نام کاربری و رمز عبور را بررسی کن.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-screen" dir="rtl">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-brand">
          <span className="brand-symbol"><MessageCircle size={23} strokeWidth={2.2} /></span>
          <span className="brand-wordmark">Chito<span>Talk</span></span>
        </div>
        <div className="auth-intro">
          <span className="auth-kicker"><Sparkles size={14} /> ارتباط نزدیک‌تر، ساده‌تر</span>
          <h1 id="auth-title">{mode === 'register' ? 'به جمع خودت دعوت کن' : 'خوش برگشتی'}</h1>
          <p>{mode === 'register'
            ? 'یک حساب بساز و گروهت را با دوستانت شکل بده.'
            : 'وارد شو تا گفت‌وگوها و اتاق‌های صوتی گروهت را ببینی.'}</p>
        </div>

        <div className="auth-tabs" role="tablist" aria-label="نوع ورود">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>ورود</button>
          <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError(''); }}>ساخت حساب</button>
        </div>

        <form className="auth-form" onSubmit={submit}>
          <label htmlFor="auth-username">نام کاربری</label>
          <input
            id="auth-username"
            required
            minLength={3}
            maxLength={24}
            pattern={USERNAME_PATTERN}
            title="با حرف انگلیسی کوچک شروع شود؛ حروف کوچک، عدد، نقطه، خط تیره و زیرخط مجاز است."
            autoComplete="username"
            value={username}
            onChange={event => setUsername(event.target.value)}
            placeholder="مثلاً ali_123"
            dir="ltr"
          />

          {mode === 'register' && <>
            <label htmlFor="auth-display-name">نام نمایشی</label>
            <input id="auth-display-name" required maxLength={48} autoComplete="nickname" value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder="نامی که دوستانت می‌بینند" />
          </>}

          <label htmlFor="auth-password">رمز عبور</label>
          <input
            id="auth-password"
            required
            type="password"
            minLength={mode === 'register' ? 8 : undefined}
            maxLength={128}
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            value={password}
            onChange={event => setPassword(event.target.value)}
          />

          {mode === 'register' && <>
            <label htmlFor="auth-confirmation">تکرار رمز عبور</label>
            <input id="auth-confirmation" required type="password" autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} />
            <label htmlFor="auth-invite">کد دعوت</label>
            <input id="auth-invite" required autoComplete="off" value={inviteCode} onChange={event => setInviteCode(event.target.value)} placeholder="کد دعوت را از مدیر گروه بگیر" dir="ltr" />
            <p className="field-help">رمز عبور باید حداقل ۸ کاراکتر داشته باشد. کد دعوت فقط برای ساخت حساب لازم است.</p>
          </>}

          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="auth-submit" type="submit" disabled={busy}>
            {busy ? <span className="spinner" aria-hidden="true" /> : <ArrowUp size={18} />}
            {busy ? 'در حال اتصال…' : mode === 'register' ? 'ساخت حساب و ورود' : 'ورود به ChitoTalk'}
          </button>
        </form>

        <div className="auth-footer"><ShieldCheck size={15} /> اتصال حساب و پیام‌ها از طریق سرور گروه انجام می‌شود.</div>
      </section>
    </main>
  );
}

function formatMessageTime(timestamp) {
  if (!Number.isFinite(timestamp)) return '';
  return new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(new Date(timestamp));
}

function formatMessageDate(timestamp) {
  if (!Number.isFinite(timestamp)) return '';
  return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(new Date(timestamp));
}

export default function MatrixChat({ session, room, onOpenGroupDialog }) {
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const messageListRef = useRef(null);
  const preserveScrollRef = useRef(null);
  const composerRef = useRef(null);

  useEffect(() => {
    if (!session?.client) return undefined;
    const client = session.client;
    const update = () => setRevision(value => value + 1);
    client.on(ClientEvent.Sync, update);
    client.on(RoomEvent.Timeline, update);
    client.on(RoomEvent.MyMembership, update);
    return () => {
      client.removeListener(ClientEvent.Sync, update);
      client.removeListener(RoomEvent.Timeline, update);
      client.removeListener(RoomEvent.MyMembership, update);
    };
  }, [session]);

  useEffect(() => {
    preserveScrollRef.current = null;
    setHasMoreHistory(true);
    setHistoryError('');
    setMessage('');
    setError('');
    if (composerRef.current) composerRef.current.style.height = 'auto';
  }, [room?.roomId]);

  const events = useMemo(() => {
    if (!room) return [];
    return room.getLiveTimeline().getEvents()
      .filter(event => {
        if (event.isEncrypted?.()) return false;
        if (event.getType() !== 'm.room.message') return false;
        const type = event.getContent()?.msgtype;
        return type === 'm.text' || type === 'm.notice';
      });
  }, [room, revision]);

  useEffect(() => {
    const node = messageListRef.current;
    if (!node) return;
    if (preserveScrollRef.current) {
      const previous = preserveScrollRef.current;
      node.scrollTop = previous.top + (node.scrollHeight - previous.height);
      preserveScrollRef.current = null;
      return;
    }
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    node.scrollTo({ top: node.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [events.length, room?.roomId]);

  async function loadOlderMessages() {
    if (!room || loadingHistory || !hasMoreHistory) return;
    const node = messageListRef.current;
    const before = room.getLiveTimeline().getEvents().length;
    preserveScrollRef.current = node ? { height: node.scrollHeight, top: node.scrollTop } : null;
    setLoadingHistory(true);
    setHistoryError('');
    try {
      await session.client.scrollback(room, 50);
      const after = room.getLiveTimeline().getEvents().length;
      if (after <= before) {
        preserveScrollRef.current = null;
        setHasMoreHistory(false);
      }
      setRevision(value => value + 1);
    } catch {
      preserveScrollRef.current = null;
      setHistoryError('دریافت پیام‌های قدیمی‌تر انجام نشد. دوباره تلاش کن.');
    } finally {
      setLoadingHistory(false);
    }
  }

  async function send(event) {
    event.preventDefault();
    const text = message.trim();
    if (!text || !room || sending) return;
    setSending(true);
    setError('');
    try {
      await sendChatMessage(session.client, room.roomId, text);
      setMessage('');
      if (composerRef.current) composerRef.current.style.height = 'auto';
      composerRef.current?.focus();
    } catch (sendError) {
      setError(sendError?.message || 'ارسال پیام انجام نشد. اتصال را بررسی کن و دوباره تلاش کن.');
    } finally {
      setSending(false);
    }
  }

  function handleComposerKeyDown(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.nativeEvent?.isComposing || event.nativeEvent?.keyCode === 229) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  function handleMessageChange(event) {
    setMessage(event.target.value);
    event.currentTarget.style.height = 'auto';
    event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 132)}px`;
  }

  if (!room) {
    return (
      <section className="chat-empty-state">
        <div className="empty-illustration"><MessageCircle size={34} /></div>
        <h1>گروهت را بساز و شروع کن</h1>
        <p>با ساخت یک گروه، صفحه گفت‌وگو باز می‌شود و می‌توانی کنار آن اتاق صوتی همان گروه را فعال کنی.</p>
        <button className="primary-button" onClick={onOpenGroupDialog}><Plus size={17} /> ساخت گروه جدید</button>
      </section>
    );
  }

  let previousDate = '';
  return (
    <section className="chat-workspace" aria-label="گفت‌وگوی گروه">
      <header className="chat-channel-header">
        <div className="chat-channel-title">
          <span className="channel-title-icon"><Hash size={20} /></span>
          <div>
            <h1>گفت‌وگو</h1>
            <p>{room.name || 'گروه'} · پیام‌های گروه</p>
          </div>
        </div>
        <div className="chat-header-tools">
          <span className="header-member-count">{room.getMembers?.().filter(member => member.membership === 'join').length || 0} عضو</span>
        </div>
      </header>

      <div className="message-list" ref={messageListRef} role="log" aria-live="polite" aria-relevant="additions text">
        {hasMoreHistory && <button className="history-load-button" type="button" onClick={() => void loadOlderMessages()} disabled={loadingHistory}>{loadingHistory ? <span className="spinner" /> : null}{loadingHistory ? 'در حال دریافت…' : 'بارگذاری پیام‌های قبلی'}</button>}
        {historyError && <p className="history-error" role="status">{historyError}</p>}
        {events.length === 0 ? (
          <div className="chat-welcome">
            <div className="chat-welcome-icon"><Hash size={27} /></div>
            <h2>به گفت‌وگوی {room.name || 'گروه'} خوش آمدی</h2>
            <p>این‌جا اولین پیام گروهت را بفرست.</p>
          </div>
        ) : events.map((event, index) => {
          const content = event.getContent() || {};
          const sender = event.getSender();
          const member = room.getMember?.(sender);
          const user = session.client.getUser?.(sender);
          const senderName = member?.name || user?.displayName || sender?.split(':')[0]?.replace(/^@/, '') || 'عضو گروه';
          const own = sender === session.userId;
          const notice = content.msgtype === 'm.notice';
          const timestamp = event.getTs?.();
          const date = formatMessageDate(timestamp);
          const showDate = date && date !== previousDate;
          previousDate = date;
          return (
            <React.Fragment key={event.getId?.() || `${sender}-${timestamp}-${index}`}>
              {showDate && <div className="message-date-divider"><span>{date}</span></div>}
              <article className={`message-row ${own ? 'own' : ''} ${notice ? 'notice' : ''}`}>
                <div className="message-avatar" aria-hidden="true">{senderName.slice(0, 1).toUpperCase()}</div>
                <div className="message-body">
                  <div className="message-meta"><strong>{own ? 'شما' : senderName}</strong><time dateTime={timestamp ? new Date(timestamp).toISOString() : undefined}>{formatMessageTime(timestamp)}</time></div>
                  <p>{content.body || ''}</p>
                </div>
              </article>
            </React.Fragment>
          );
        })}
        <div className="message-list-end" />
      </div>

      <div className="composer-area">
        {error && <p className="composer-error" role="alert">{error}</p>}
        <form className="message-composer" onSubmit={send}>
          <textarea
            ref={composerRef}
            value={message}
            onChange={handleMessageChange}
            onKeyDown={handleComposerKeyDown}
            maxLength={4000}
            rows={1}
            aria-label="متن پیام"
            placeholder={`ارسال پیام در ${room.name || 'گروه'}…`}
          />
          <button className="send-message-button" type="submit" disabled={sending || !message.trim()} aria-label="ارسال پیام" title="ارسال پیام">
            {sending ? <span className="spinner" aria-hidden="true" /> : <ArrowUp size={19} />}
          </button>
        </form>
        <div className="composer-hint"><span>Enter برای ارسال</span><span>Shift + Enter برای خط جدید</span></div>
      </div>
    </section>
  );
}
