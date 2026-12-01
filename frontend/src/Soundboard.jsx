import React, {useEffect, useRef, useState} from 'react';
import {Keyboard, Music2, Sparkles, Trash2, Upload, Volume2} from 'lucide-react';

const MAX_CLIPS = 12;
const MAX_CLIP_BYTES = 12 * 1024 * 1024;
const MAX_SESSION_BYTES = 32 * 1024 * 1024;

export default function Soundboard({room, connected, onError}) {
 const [clips,setClips]=useState([]),[playingSound,setPlayingSound]=useState(''),[assigningShortcut,setAssigningShortcut]=useState(null);
 const playbackRef=useRef(null),playRequestRef=useRef(0),clipsRef=useRef([]),fileInputRef=useRef(null);

 useEffect(()=>{
  function handleShortcut(event){
   if(assigningShortcut){
    if(event.key==='Escape'){event.preventDefault();setAssigningShortcut(null);return}
    if(event.key==='Backspace'||event.key==='Delete'){
     event.preventDefault();setClips(current=>{const next=current.map(clip=>clip.id===assigningShortcut?{...clip,shortcut:''}:clip);clipsRef.current=next;return next});setAssigningShortcut(null);return;
    }
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    if(!/^[a-z0-9]$/i.test(event.key)){onError?.('برای میانبر یک حرف انگلیسی یا عدد انتخاب کن.');return}
    event.preventDefault();const shortcut=event.key.toUpperCase();
    if(clips.some(clip=>clip.id!==assigningShortcut&&clip.shortcut===shortcut)){onError?.('این کلید برای یک صدای دیگر استفاده شده است.');return}
    setClips(current=>{const next=current.map(clip=>clip.id===assigningShortcut?{...clip,shortcut}:clip);clipsRef.current=next;return next});setAssigningShortcut(null);return;
   }
   if(!connected||event.repeat||event.ctrlKey||event.metaKey||event.altKey)return;
   const target=event.target;
   if(target instanceof HTMLElement&&(target.isContentEditable||target.matches('input, textarea, select')))return;
   const clip=clips.find(item=>item.shortcut&&item.shortcut.toLowerCase()===event.key.toLowerCase());
   if(clip){event.preventDefault();void playClip(clip)}
  }
  window.addEventListener('keydown',handleShortcut);return()=>window.removeEventListener('keydown',handleShortcut);
 },[assigningShortcut,clips,connected,onError]);

 useEffect(()=>()=>{
  playRequestRef.current++;
  const stopping=stopPlayback(playbackRef.current,false);
  clipsRef.current.forEach(clip=>URL.revokeObjectURL(clip.url));
  void stopping;
 },[]);
 useEffect(()=>{if(!connected){playRequestRef.current++;void stopPlayback()}},[connected]);

 async function cleanupPlayback(playback){
  if(playback.cleanupPromise)return playback.cleanupPromise;
  playback.cancelled=true;
  playback.cleanupPromise=(async()=>{
   if(playback.publishPromise&&!playback.published){try{await playback.publishPromise;playback.published=true}catch{}}
   if(playback.published&&playback.track){try{await playback.room.localParticipant.unpublishTrack(playback.track)}catch{}}
   if(playback.audio){playback.audio.pause();playback.audio.onended=null;playback.audio.onerror=null;playback.audio.removeAttribute('src');try{playback.audio.load()}catch{}}
   if(playback.oscillator){playback.oscillator.onended=null;try{playback.oscillator.stop()}catch{}}
   try{playback.source?.disconnect()}catch{}try{playback.gain?.disconnect()}catch{}try{playback.destination?.disconnect()}catch{}
   try{playback.track?.stop()}catch{}
   if(playback.context&&playback.context.state!=='closed'){try{await playback.context.close()}catch{}}
  })();
  return playback.cleanupPromise;
 }

 async function stopPlayback(playback=playbackRef.current,updateUi=true){
  if(!playback)return;
  playback.cancelled=true;
  if(playbackRef.current===playback){playbackRef.current=null;if(updateUi)setPlayingSound('')}
  if(playback.audio)playback.audio.pause();
  await cleanupPlayback(playback);
 }

 async function startSound(id,prepareSource,startSource,failureMessage){
  const request=++playRequestRef.current;await stopPlayback();if(request!==playRequestRef.current)return;
  if(!room||!connected){onError?.('برای پخش صدا ابتدا وارد اتاق شو.');return}
  const AudioContextClass=window.AudioContext||window.webkitAudioContext;
  if(!AudioContextClass){onError?.('این مرورگر از پخش امن صدای کمکی پشتیبانی نمی‌کند.');return}
  let context,playback;
  try{
   context=new AudioContextClass();const destination=context.createMediaStreamDestination();const track=destination.stream.getAudioTracks()[0];
   if(!track)throw new Error('audio track unavailable');
   const {Track}=await import('livekit-client');
   playback={id,room,context,destination,track,cancelled:false,published:false};playbackRef.current=playback;setPlayingSound(id);
   prepareSource(playback);await context.resume();
   if(playback.cancelled||playbackRef.current!==playback){await stopPlayback(playback);return}
   playback.publishPromise=room.localParticipant.publishTrack(track,{name:'soundboard',source:Track.Source.Microphone});
   await playback.publishPromise;playback.published=true;
   if(playback.cancelled||playbackRef.current!==playback){await stopPlayback(playback);return}
   await startSource(playback);
   if(playback.cancelled||playbackRef.current!==playback)await stopPlayback(playback);
  }catch(e){console.error('Soundboard error:',e?.name);onError?.(failureMessage);if(playback)await stopPlayback(playback);else if(context&&context.state!=='closed'){try{await context.close()}catch{}}}
 }

 function playTone(freq){return startSound(`tone-${freq}`,playback=>{const oscillator=playback.context.createOscillator(),gain=playback.context.createGain();playback.oscillator=oscillator;playback.gain=gain;oscillator.frequency.value=freq;oscillator.type='sine';gain.gain.setValueAtTime(.16,playback.context.currentTime);gain.gain.exponentialRampToValueAtTime(.001,playback.context.currentTime+.5);oscillator.connect(gain);gain.connect(playback.context.destination);gain.connect(playback.destination);oscillator.onended=()=>{void stopPlayback(playback)}},playback=>{playback.oscillator.start();playback.oscillator.stop(playback.context.currentTime+.5)},'پخش افکت امکان‌پذیر نبود. اتصال را بررسی کن.')}
 function playClip(clip){return startSound(clip.id,playback=>{const audio=new Audio();audio.src=clip.url;audio.preload='auto';playback.audio=audio;playback.source=playback.context.createMediaElementSource(audio);playback.source.connect(playback.context.destination);playback.source.connect(playback.destination);audio.onended=()=>{void stopPlayback(playback)};audio.onerror=()=>{onError?.('این فایل صوتی قابل پخش نیست؛ قالب فایل را بررسی کن.');void stopPlayback(playback)}},playback=>playback.audio.play(),'پخش کلیپ امکان‌پذیر نبود. قالب فایل و اتصال را بررسی کن.')}
 function toggleTone(freq){const id=`tone-${freq}`;if(playingSound===id){playRequestRef.current++;void stopPlayback();return}void playTone(freq)}
 function toggleClip(clip){if(playingSound===clip.id){playRequestRef.current++;void stopPlayback();return}void playClip(clip)}

 function addClipFiles(event){
  const files=Array.from(event.target.files||[]);event.target.value='';if(!files.length)return;
  const audioFiles=files.filter(file=>file.type.startsWith('audio/')||/\.(mp3|wav|ogg|opus|m4a|aac|flac|webm)$/i.test(file.name));
  const available=Math.max(0,MAX_CLIPS-clipsRef.current.length),accepted=[];let message='';
  if(audioFiles.length!==files.length)message='فقط فایل‌های صوتی اضافه می‌شوند.';
  if(audioFiles.length>available)message=`حداکثر ${MAX_CLIPS} کلیپ محلی می‌توانی نگه داری.`;
  let usedBytes=clipsRef.current.reduce((sum,clip)=>sum+clip.size,0);
  for(const file of audioFiles.slice(0,available)){
   if(file.size>MAX_CLIP_BYTES){message=`حجم هر کلیپ باید حداکثر ${Math.floor(MAX_CLIP_BYTES/1024/1024)} مگابایت باشد.`;continue}
   if(usedBytes+file.size>MAX_SESSION_BYTES){message=`مجموع کلیپ‌ها در این نشست نمی‌تواند بیشتر از ${Math.floor(MAX_SESSION_BYTES/1024/1024)} مگابایت باشد.`;continue}
   accepted.push(file);usedBytes+=file.size;
  }
  if(!accepted.length){onError?.(message||'فایل صوتی معتبری انتخاب نشده است.');return}
  const added=accepted.map(file=>({id:crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`,name:file.name,size:file.size,url:URL.createObjectURL(file),shortcut:''}));
  setClips(current=>{const next=[...current,...added];clipsRef.current=next;return next});setAssigningShortcut(null);onError?.(message);
 }

 async function removeClip(clip){
  if(playbackRef.current?.id===clip.id){playRequestRef.current++;await stopPlayback()}
  URL.revokeObjectURL(clip.url);setClips(current=>{const next=current.filter(item=>item.id!==clip.id);clipsRef.current=next;return next});
  if(assigningShortcut===clip.id)setAssigningShortcut(null);
 }

 return <section className="card sound-card">
  <div className="card-top"><div><div className="eyebrow">SOUNDBOARD</div><h3>افکت‌های صوتی</h3></div><Volume2 size={20}/></div>
  <p>افکت‌های کوتاه یا کلیپ صوتی دلخواهت را برای اعضای تماس پخش کن.</p>
  <div className="sound-grid"><button className={playingSound==='tone-660'?'playing':''} disabled={!connected} onClick={()=>toggleTone(660)}><Sparkles size={14}/>{playingSound==='tone-660'?'توقف خوش‌آمد':'خوش‌آمد'}</button><button className={playingSound==='tone-440'?'playing':''} disabled={!connected} onClick={()=>toggleTone(440)}><Music2 size={14}/>{playingSound==='tone-440'?'توقف نت':'نت کوتاه'}</button></div>
  <input ref={fileInputRef} className="clip-file-input" type="file" accept="audio/*,.mp3,.wav,.ogg,.opus,.m4a,.aac,.flac,.webm" multiple onChange={addClipFiles} aria-label="افزودن کلیپ صوتی محلی"/>
  <button className="add-clips" disabled={clips.length>=MAX_CLIPS} onClick={()=>fileInputRef.current?.click()}><Upload size={15}/> افزودن فایل‌های صوتی <span>{clips.length}/{MAX_CLIPS}</span></button>
  <p className="sound-privacy">فایل‌ها فقط در همین نشست روی دستگاهت استفاده می‌شوند و به سرور آپلود نمی‌شوند. هنگام پخش، صدا برای اعضای همین اتاق فرستاده می‌شود.</p>
  {clips.length>0?<div className="clip-list">{clips.map(clip=><div className="clip-row" key={clip.id}><div className="clip-name" title={clip.name}><Volume2 size={15}/><span>{clip.name}</span></div><div className="clip-actions"><button className={'clip-play '+(playingSound===clip.id?'playing':'')} disabled={!connected} onClick={()=>toggleClip(clip)}>{playingSound===clip.id?'توقف':'پخش'}</button><button className={'shortcut-button '+(assigningShortcut===clip.id?'capturing':'')} aria-pressed={assigningShortcut===clip.id} onClick={()=>setAssigningShortcut(assigningShortcut===clip.id?null:clip.id)} title="تنظیم میانبر صفحه‌کلید"><Keyboard size={14}/>{assigningShortcut===clip.id?'یک حرف انگلیسی یا عدد بزن':clip.shortcut?<kbd>{clip.shortcut}</kbd>:'میانبر'}</button><button className="remove-clip" onClick={()=>removeClip(clip)} aria-label={`حذف ${clip.name}`} title="حذف کلیپ"><Trash2 size={15}/></button></div></div>)}</div>:<small className="empty-clips">هنوز کلیپ محلی اضافه نشده است.</small>}
  <small className="shortcut-help">میانبرها حروف انگلیسی یا عدد هستند و هنگام تایپ در ورودی‌ها فعال نمی‌شوند. Delete میانبر را پاک می‌کند و Escape از تنظیم خارج می‌شود.</small>
 </section>;
}
