import React, {useEffect, useState} from 'react';
import {Bot, CircleAlert, Music2, Power, Radio} from 'lucide-react';

const SERVER_ORIGIN = __CHITOTALK_SERVER_ORIGIN__ || window.location.origin;

export default function VoiceBots({roomId, roomName, user, connected, activeBotIds, busyBotId, onStart, onStop, onAction}) {
  const [bots, setBots] = useState([]);
  const [catalogError, setCatalogError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setBots([]);
    setCatalogError('');
    if (!roomId || !user?.accessToken) return () => { cancelled = true; };
    fetch(`${SERVER_ORIGIN}/api/voice/bots/catalog`, {
      method: 'POST',
      cache: 'no-store',
      headers: {'Authorization': `Bearer ${user.accessToken}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({room_id: roomId}),
    }).then(async response => {
      if (!response.ok) throw new Error('دریافت فهرست بات‌های مجاز ممکن نشد.');
      return response.json();
    }).then(result => {
      if (!cancelled) setBots(Array.isArray(result.bots) ? result.bots : []);
    }).catch(error => {
      if (!cancelled) setCatalogError(error?.message || 'فهرست بات‌ها در دسترس نیست.');
    });
    return () => { cancelled = true; };
  }, [roomId, user?.accessToken]);

  if (!roomName) return null;
  const active = new Set(activeBotIds || []);
  return <section className="card server-soundboard" aria-label="Registered voice bots">
    <div className="card-top">
      <div><div className="eyebrow">VOICE BOTS</div><h3><Bot size={17}/> بات‌های ثبت‌شده</h3></div>
      <span className={'connection '+(active.size?'online':'')}><i/>{active.size?`${active.size} فعال`:'خاموش'}</span>
    </div>
    <p>بات‌های ثبت‌شده را به اتاق «{roomName}» اضافه کن؛ هر بات با هویت جداگانه و قابل‌مشاهده وارد می‌شود.</p>
    <div className="bot-disclosure"><CircleAlert size={16}/><span>بات با نام مشخص وارد اتاق می‌شود و حضورش برای همه قابل مشاهده است. سرور می‌تواند صدای تماس را پردازش کند.</span></div>
    {catalogError&&<small className="error-text">{catalogError}</small>}
    {!bots.length&&!catalogError&&<small>در حال دریافت فهرست بات‌ها…</small>}
    <div className="registered-bots">{bots.map(bot => {
      const isActive = active.has(bot.id);
      const busy = busyBotId === bot.id;
      return <article className="registered-bot" key={bot.id}>
        <div className="registered-bot-heading"><strong>{bot.name}</strong><span className={'connection '+(isActive?'online':'')}><i/>{isActive?'در اتاق':'آماده'}</span></div>
        <p>{bot.summary}</p>
        <small>قابلیت‌ها: {(bot.capabilities || []).join('، ')}</small>
        {!isActive
          ? <button className="bot-start" disabled={!connected||busyBotId!==null} onClick={()=>onStart(bot)}><Radio size={16}/>{busy?'در حال راه‌اندازی…':'افزودن به اتاق'}</button>
          : <>
            <div className="bot-tone-grid">{(bot.actions || []).map(action=><button key={action.id} disabled={!connected||busyBotId!==null} onClick={()=>onAction(bot.id,action.id)}><Music2 size={15}/>{action.label}</button>)}</div>
            <button className="bot-stop" disabled={busyBotId!==null} onClick={()=>onStop(bot.id)}><Power size={15}/>{busy?'در حال خاموش‌شدن…':'خاموش‌کردن بات'}</button>
          </>}
      </article>;
    })}</div>
    <small>اگر اتصال کنترل‌کننده قطع بماند، بات خودکار از اتاق خارج می‌شود. بات فعلی افکت‌های کوتاه تولید می‌کند؛ پخش موسیقی از فایل یا سرویس خارجی پشتیبانی نمی‌شود.</small>
  </section>;
}
