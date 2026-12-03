import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AudioLines, Bell, Check, ChevronDown, CircleAlert, Hash, Headphones, LogOut,
  Menu, Mic, MicOff, MoreHorizontal, Plus, Radio, Settings, Volume2, VolumeX, X,
} from 'lucide-react';
import { ClientEvent, RoomEvent } from 'matrix-js-sdk';
import { MediaDeviceFailure, Room as LiveKitRoom, RoomEvent as LiveKitRoomEvent, Track } from 'livekit-client';
import './style.css';
import MatrixChat, { LoginScreen } from './MatrixChat.jsx';
import { closeMatrixSession, createChatRoom, matrixRoomId, restoreMatrixSession, setMatrixPresence } from './matrixClient.js';
import { joinedRooms } from './matrixRooms.js';
import Soundboard from './Soundboard.jsx';
import VoiceBots from './VoiceBots.jsx';

const SERVER_ORIGIN = __CHITOTALK_SERVER_ORIGIN__ || window.location.origin;
const USERNAME_PATTERN = /^[a-z][a-z0-9._-]{2,23}$/;

const MEDIA_DEVICE_ERRORS = {
  PermissionDenied: 'اجازه دسترسی به میکروفون داده نشد.',
  NotFound: 'میکروفونی برای استفاده پیدا نشد.',
  DeviceInUse: 'میکروفون در برنامه دیگری در حال استفاده است.',
};

function mediaDeviceErrorMessage(error) {
  const failure = MediaDeviceFailure.getFailure(error);
  return MEDIA_DEVICE_ERRORS[failure] || 'دسترسی به دستگاه صوتی با خطا روبه‌رو شد.';
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [rooms, setRooms] = useState([]);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [inviteUsername, setInviteUsername] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [groupName, setGroupName] = useState('');
  const [invitee, setInvitee] = useState('');
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState('');
  const [presence, setPresence] = useState('online');
  const [presenceBusy, setPresenceBusy] = useState(false);
  const [matrixStatus, setMatrixStatus] = useState('connecting');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);

  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('آماده اتصال');
  const [voiceError, setVoiceError] = useState('');
  const [connected, setConnected] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [muted, setMuted] = useState(true);
  const [deaf, setDeaf] = useState(false);
  const [peers, setPeers] = useState([]);
  const [voiceRoomId, setVoiceRoomId] = useState('');
  const [voiceRoomName, setVoiceRoomName] = useState('');
  const [audioInputs, setAudioInputs] = useState([]);
  const [audioOutputs, setAudioOutputs] = useState([]);
  const [selectedInput, setSelectedInput] = useState('');
  const [selectedOutput, setSelectedOutput] = useState('');
  const [deviceError, setDeviceError] = useState('');

  const [activeBotIds, setActiveBotIds] = useState([]);
  const [botBusyId, setBotBusyId] = useState(null);
  const [pendingBot, setPendingBot] = useState(null);

  const roomRef = useRef(null);
  const voiceRoomIdRef = useRef('');
  const audioElementsRef = useRef(new Map());
  const deafRef = useRef(false);
  const generationRef = useRef(0);
  const activeBotIdsRef = useRef([]);

  useEffect(() => {
    let cancelled = false;
    restoreMatrixSession((syncState) => {
      if (cancelled) return;
      if (syncState === 'ERROR') setAuthError('نشست قبلی دیگر معتبر نیست؛ دوباره وارد شو.');
    }).then(session => {
      if (!cancelled && session) setUser(session);
    }).catch(error => {
      if (!cancelled) setAuthError(error?.message || 'بازیابی نشست قبلی انجام نشد؛ دوباره وارد شو.');
    }).finally(() => {
      if (!cancelled) setAuthReady(true);
    });
    return () => { cancelled = true; };
  }, []);

  const selectedRoom = rooms.find(room => room.id === selectedRoomId) || null;
  const voiceRoom = rooms.find(room => room.id === voiceRoomId) || null;
  const handle = user?.userId?.split(':')[0]?.replace(/^@/, '') || '';
  const displayName = user?.client?.getUser(user.userId)?.displayName || handle || 'کاربر';

  useEffect(() => {
    activeBotIdsRef.current = activeBotIds;
  }, [activeBotIds]);

  useEffect(() => {
    if (!user?.client) {
      setRooms([]);
      setSelectedRoomId('');
      setPresence('online');
      setMatrixStatus('connecting');
      return undefined;
    }

    const client = user.client;
    const refreshRooms = (syncState) => {
      if (typeof syncState === 'string') {
        setMatrixStatus(syncState === 'ERROR' ? 'offline' : (syncState === 'SYNCING' || syncState === 'PREPARED' ? 'online' : 'connecting'));
      }
      const next = joinedRooms(client).map(room => ({
        id: room.roomId,
        name: room.name || room.getCanonicalAlias?.() || 'گروه بدون نام',
        room,
      }));
      setRooms(next);
      setSelectedRoomId(current => next.some(room => room.id === current) ? current : (next[0]?.id || ''));
    };

    client.on(ClientEvent.Sync, refreshRooms);
    client.on(RoomEvent.MyMembership, refreshRooms);
    refreshRooms();
    return () => {
      client.removeListener(ClientEvent.Sync, refreshRooms);
      client.removeListener(RoomEvent.MyMembership, refreshRooms);
    };
  }, [user]);

  useEffect(() => {
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.enumerateDevices) return undefined;
    void refreshAudioDevices();
    const handleDeviceChange = () => void refreshAudioDevices();
    mediaDevices.addEventListener?.('devicechange', handleDeviceChange);
    return () => mediaDevices.removeEventListener?.('devicechange', handleDeviceChange);
  }, []);

  async function refreshAudioDevices() {
    try {
      const [inputDevices, outputDevices] = await Promise.all([
        LiveKitRoom.getLocalDevices('audioinput', false),
        LiveKitRoom.getLocalDevices('audiooutput', false),
      ]);
      const inputs = inputDevices.map((device, index) => ({
        id: device.deviceId,
        label: device.label || `میکروفون ${index + 1}`,
      }));
      const outputs = outputDevices.map((device, index) => ({
        id: device.deviceId,
        label: device.label || `بلندگو ${index + 1}`,
      }));
      setAudioInputs(inputs);
      setAudioOutputs(outputs);
      setSelectedInput(current => inputs.some(device => device.id === current) ? current : (inputs[0]?.id || ''));
      setSelectedOutput(current => outputs.some(device => device.id === current) ? current : (outputs[0]?.id || ''));
      setDeviceError('');
    } catch {
      setDeviceError('فهرست دستگاه‌های صوتی در دسترس نیست. مجوزهای سیستم را بررسی کن.');
    }
  }

  // Ask for the browser/WebView microphone permission when the user joins a
  // voice room. The permission is requested once, then every track is stopped
  // immediately so joining still starts muted. This also unlocks real device
  // labels for enumerateDevices() on browsers that redact them before consent.
  async function primeMicrophonePermission() {
    if (!navigator.mediaDevices?.getUserMedia) {
      return { granted: false, message: 'این محیط دسترسی به میکروفون را پشتیبانی نمی‌کند؛ به‌صورت شنونده وارد می‌شوی.' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      stream.getTracks().forEach(track => track.stop());
      await refreshAudioDevices();
      return { granted: true, message: '' };
    } catch (error) {
      if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
        return { granted: false, message: 'مجوز میکروفون رد شد؛ به‌صورت شنونده وارد می‌شوی. هر زمان خواستی می‌توانی مجوز را از تنظیمات فعال کنی.' };
      }
      if (error?.name === 'NotFoundError') {
        return { granted: false, message: 'میکروفونی پیدا نشد؛ به‌صورت شنونده وارد می‌شوی.' };
      }
      return { granted: false, message: 'دسترسی میکروفون آماده نشد؛ به‌صورت شنونده وارد می‌شوی.' };
    }
  }

  async function createGroup(event) {
    event.preventDefault();
    if (!user || groupBusy) return;
    const name = groupName.trim();
    const friend = invitee.trim().toLowerCase();
    if (!name) {
      setGroupError('برای گروه یک نام وارد کن.');
      return;
    }
    if (friend && !USERNAME_PATTERN.test(friend)) {
      setGroupError('نام کاربری دوستت معتبر نیست.');
      return;
    }

    setGroupBusy(true);
    setGroupError('');
    try {
      const serverName = user.userId.slice(user.userId.indexOf(':') + 1);
      const inviteUserId = friend ? `@${friend}:${serverName}` : '';
      const roomId = await createChatRoom(user.client, name, inviteUserId);
      let matrixRoom = user.client.getRoom(roomId);
      if (!matrixRoom) {
        try { matrixRoom = await user.client.joinRoom(roomId); } catch { /* The sync cycle may add it shortly. */ }
        matrixRoom = matrixRoom || user.client.getRoom(roomId);
      }
      setRooms(current => current.some(room => room.id === roomId) ? current : [...current, {
        id: roomId,
        name: matrixRoom?.name || name,
        room: matrixRoom,
      }]);
      setSelectedRoomId(roomId);
      setGroupName('');
      setInvitee('');
      setGroupDialogOpen(false);
      setMobileSidebarOpen(false);
    } catch (error) {
      setGroupError(error?.message || 'ساخت گروه انجام نشد. اتصال و نام کاربری دعوت‌شده را بررسی کن.');
    } finally {
      setGroupBusy(false);
    }
  }

  async function inviteMember(event) {
    event.preventDefault();
    const targetGroup = connected ? (voiceRoom || selectedRoom) : selectedRoom;
    if (!user || !targetGroup || inviteBusy) return;
    const friend = inviteUsername.trim().toLowerCase();
    if (!USERNAME_PATTERN.test(friend)) {
      setInviteError('نام کاربری معتبر نیست.');
      return;
    }
    if (friend === handle) {
      setInviteError('نمی‌توانی خودت را به گروه دعوت کنی.');
      return;
    }
    setInviteBusy(true);
    setInviteError('');
    try {
      const serverName = user.userId.slice(user.userId.indexOf(':') + 1);
      await user.client.invite(targetGroup.id, `@${friend}:${serverName}`);
      setInviteUsername('');
      setInviteDialogOpen(false);
    } catch (error) {
      const message = error?.message || '';
      setInviteError(message || 'دعوت انجام نشد. ممکن است این حساب وجود نداشته باشد یا سطح دسترسی دعوت را نداشته باشی.');
    } finally {
      setInviteBusy(false);
    }
  }

  async function acceptInvite(invitedRoom) {
    try {
      const joined = await user.client.joinRoom(invitedRoom.roomId) || user.client.getRoom(invitedRoom.roomId);
      setRooms(current => current.some(room => room.id === invitedRoom.roomId) ? current : [...current, {
        id: invitedRoom.roomId,
        name: joined?.name || invitedRoom.name || 'گروه جدید',
        room: joined,
      }]);
      setSelectedRoomId(invitedRoom.roomId);
      setMobileSidebarOpen(false);
    } catch {
      setVoiceError('پذیرفتن دعوت انجام نشد. اتصال سرور را بررسی کن.');
    }
  }

  async function rejectInvite(invitedRoom) {
    try {
      await user.client.leave(invitedRoom.roomId);
    } catch {
      setVoiceError('رد کردن دعوت انجام نشد. دوباره تلاش کن.');
    }
  }

  const invites = useMemo(() => user?.client?.getRooms?.().filter(room => (
    room.getMyMembership() === 'invite'
  )) || [], [user, rooms]);

  async function updatePresence(next) {
    if (!user || presenceBusy) return;
    setPresenceBusy(true);
    try {
      await setMatrixPresence(user, next);
      setPresence(next);
    } catch {
      setVoiceError('تغییر وضعیت حساب انجام نشد. اتصال را بررسی کن.');
    } finally {
      setPresenceBusy(false);
    }
  }

  async function botRequest(path, roomId, payload = {}) {
    if (!user || !roomId) throw new Error('ابتدا وارد یک اتاق صوتی شو.');
    let response;
    try {
      response = await fetchWithTimeout(`${SERVER_ORIGIN}${path}`, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${user.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ room_id: roomId, ...payload }),
      });
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('سرور در زمان مقرر پاسخ نداد. دوباره تلاش کن.');
      throw error;
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.detail || 'درخواست بات انجام نشد. اتصال و عضویت اتاق را بررسی کن.');
    return result;
  }

  function updatePeers(room) {
    setPeers([
      {
        identity: room.localParticipant.identity,
        name: room.localParticipant.name || displayName || handle || 'شما',
        isLocal: true,
        muted: !room.localParticipant.isMicrophoneEnabled,
      },
      ...Array.from(room.remoteParticipants.values()).map(participant => ({
        identity: participant.identity,
        name: participant.name || 'عضو گروه',
        isLocal: false,
        muted: !participant.isMicrophoneEnabled,
      })),
    ]);
  }

  async function leaveVoice() {
    generationRef.current += 1;
    const currentRoom = roomRef.current;
    const currentVoiceRoomId = voiceRoomIdRef.current || voiceRoomId;
    const active = [...activeBotIdsRef.current];
    roomRef.current = null;
    activeBotIdsRef.current = [];
    setActiveBotIds([]);

    try { await currentRoom?.disconnect(); } catch { /* Local audio cleanup still follows. */ }
    audioElementsRef.current.forEach(element => {
      try { element.pause(); } catch { /* The element may already be detached. */ }
      element.remove();
    });
    audioElementsRef.current.clear();
    setConnected(false);
    setMuted(true);
    setDeaf(false);
    deafRef.current = false;
    setPeers([]);
    setVoiceStatus('آماده اتصال');
    setVoiceRoomId('');
    voiceRoomIdRef.current = '';
    setVoiceRoomName('');

    if (user && currentVoiceRoomId) {
      for (const botId of active) {
        try {
          await botRequest(`/api/voice/bots/${encodeURIComponent(botId)}/stop`, currentVoiceRoomId, { bot_id: botId });
        } catch {
          setVoiceError('خروج یکی از بات‌ها هنوز تأیید نشده است؛ اتصال کنترل‌کننده را بررسی کن.');
        }
      }
    }
  }

  async function joinVoice(targetRoom = selectedRoom) {
    if (!targetRoom || !user || voiceBusy) return;
    if (roomRef.current && voiceRoomId === targetRoom.id) {
      setVoicePanelOpen(true);
      return;
    }
    if (roomRef.current) await leaveVoice();
    setMobileSidebarOpen(false);
    const trustedTauriOrigin = window.location.protocol === 'tauri:' && window.location.hostname === 'localhost';
    if ((!window.isSecureContext && !trustedTauriOrigin) || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError('برای تماس صوتی، برنامه باید از یک مبدأ امن اجرا شود و دسترسی رسانه‌ای سیستم فعال باشد.');
      setVoicePanelOpen(true);
      return;
    }

    setVoiceBusy(true);
    setVoiceError('');
    setVoiceStatus('درخواست مجوز میکروفون…');
    const generation = ++generationRef.current;
    let nextRoom;
    const targetMatrixRoomId = matrixRoomId(targetRoom.room || targetRoom);
    if (!targetMatrixRoomId) {
      setVoiceBusy(false);
      setVoiceStatus('شناسهٔ گروه نامعتبر');
      setVoiceError('شناسهٔ Matrix این گروه پیدا نشد. گروه را تازه‌سازی کن و دوباره تلاش کن.');
      setVoicePanelOpen(true);
      return;
    }

    try {
      const microphone = await primeMicrophonePermission();
      if (microphone.message) setVoiceError(microphone.message);
      setVoiceStatus('در حال دریافت مجوز تماس…');
      const response = await fetchWithTimeout(`${SERVER_ORIGIN}/api/voice/token`, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${user.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ room_id: targetMatrixRoomId, display_name: displayName || handle }),
      });
      const tokenData = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401) throw new Error('نشست حساب منقضی شده است. دوباره وارد شو.');
        if (response.status === 403) throw new Error('عضویت این گروه برای ورود به اتاق صوتی تأیید نشد.');
        throw new Error(tokenData.detail || 'دریافت مجوز تماس از سرور انجام نشد.');
      }
      if (generation !== generationRef.current) return;

      nextRoom = new LiveKitRoom({
        adaptiveStream: false,
        audioCaptureDefaults: {
          deviceId: selectedInput || undefined,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      roomRef.current = nextRoom;
      setVoiceRoomId(targetMatrixRoomId);
      voiceRoomIdRef.current = targetMatrixRoomId;
      setVoiceRoomName(targetRoom.name);

      nextRoom.on(LiveKitRoomEvent.TrackSubscribed, (track) => {
        if (track.kind !== Track.Kind.Audio) return;
        const element = track.attach();
        element.autoplay = true;
        element.playsInline = true;
        element.muted = deafRef.current;
        element.dataset.chitotalkAudio = 'true';
        document.body.appendChild(element);
        if (selectedOutput && typeof element.setSinkId === 'function') {
          void element.setSinkId(selectedOutput).catch(() => setDeviceError('انتخاب بلندگو در این سیستم پشتیبانی نمی‌شود.'));
        } else if (selectedOutput) {
          setDeviceError('این محیط تغییر بلندگو را پشتیبانی نمی‌کند؛ خروجی پیش‌فرض سیستم استفاده می‌شود.');
        }
        audioElementsRef.current.set(track.sid, element);
        void element.play().catch(() => {
          setAudioPlaybackBlocked(true);
          setVoiceError('برای شنیدن صدای اعضا، پخش صدا را فعال کن.');
        });
      });
      nextRoom.on(LiveKitRoomEvent.AudioPlaybackStatusChanged, () => {
        setAudioPlaybackBlocked(!nextRoom.canPlaybackAudio);
      });
      nextRoom.on(LiveKitRoomEvent.MediaDevicesError, error => {
        setVoiceError(mediaDeviceErrorMessage(error));
      });
      nextRoom.on(LiveKitRoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach(element => element.remove());
        audioElementsRef.current.delete(track.sid);
      });
      nextRoom.on(LiveKitRoomEvent.ParticipantConnected, () => updatePeers(nextRoom));
      nextRoom.on(LiveKitRoomEvent.ParticipantDisconnected, () => updatePeers(nextRoom));
      nextRoom.on(LiveKitRoomEvent.TrackMuted, () => updatePeers(nextRoom));
      nextRoom.on(LiveKitRoomEvent.TrackUnmuted, () => updatePeers(nextRoom));
      nextRoom.on(LiveKitRoomEvent.Reconnecting, () => setVoiceStatus('در حال اتصال مجدد…'));
      nextRoom.on(LiveKitRoomEvent.Reconnected, () => {
        setVoiceStatus('متصل');
        updatePeers(nextRoom);
      });
      nextRoom.on(LiveKitRoomEvent.Disconnected, () => {
        if (roomRef.current === nextRoom) void leaveVoice();
      });

      const rtcConfig = tokenData.ice_servers?.length
        ? { rtcConfig: { iceServers: tokenData.ice_servers } }
        : undefined;
      await nextRoom.connect(tokenData.url, tokenData.token, rtcConfig);
      if (generation !== generationRef.current) return;
      setAudioPlaybackBlocked(!nextRoom.canPlaybackAudio);
      await nextRoom.localParticipant.setMicrophoneEnabled(false);
      if (generation !== generationRef.current) return;
      setConnected(true);
      setMuted(true);
      setVoiceStatus('متصل');
      updatePeers(nextRoom);
      setVoicePanelOpen(true);
      await refreshAudioDevices();
    } catch (error) {
      if (nextRoom && roomRef.current !== nextRoom) {
        try { await nextRoom.disconnect(); } catch { /* A cancelled connection is already closing. */ }
      }
      if (generation === generationRef.current) {
        setVoiceError(error?.name === 'AbortError' ? 'سرور در زمان مقرر پاسخ نداد. اتصال شبکه را بررسی کن.' : (error?.message || 'اتصال صوتی برقرار نشد. تنظیمات شبکه و دستگاه صوتی را بررسی کن.'));
        await leaveVoice();
        setVoicePanelOpen(true);
      }
    } finally {
      setVoiceBusy(false);
    }
  }

  async function enableRemoteAudio() {
    try {
      await roomRef.current?.startAudio();
      setAudioPlaybackBlocked(false);
      setVoiceError('');
    } catch {
      setVoiceError('فعال‌سازی پخش صدا انجام نشد. تنظیمات خروجی صوتی سیستم را بررسی کن.');
    }
  }

  async function toggleMicrophone() {
    const currentRoom = roomRef.current;
    if (!currentRoom || !connected) return;
    const enable = muted;
    try {
      await currentRoom.localParticipant.setMicrophoneEnabled(enable);
      if (enable && selectedInput) await currentRoom.switchActiveDevice('audioinput', selectedInput, true);
      setMuted(!enable);
      updatePeers(currentRoom);
      if (enable) await refreshAudioDevices();
      setVoiceError('');
    } catch (error) {
      if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
        setVoiceError('دسترسی میکروفون رد شده است. مجوز میکروفون را در تنظیمات مرورگر یا سیستم‌عامل فعال کن.');
      } else if (error?.name === 'NotFoundError') {
        setVoiceError('میکروفونی روی این دستگاه پیدا نشد. دستگاه ورودی دیگری انتخاب کن.');
      } else {
        setVoiceError('فعال‌سازی میکروفون انجام نشد. اتصال دستگاه و مجوز دسترسی را بررسی کن.');
      }
    }
  }

  function toggleDeafen() {
    const next = !deafRef.current;
    deafRef.current = next;
    setDeaf(next);
    audioElementsRef.current.forEach(element => { element.muted = next; });
  }

  async function changeInputDevice(deviceId) {
    setSelectedInput(deviceId);
    if (!deviceId || !roomRef.current?.localParticipant?.isMicrophoneEnabled) return;
    try {
      await roomRef.current.switchActiveDevice('audioinput', deviceId, true);
      setDeviceError('');
    } catch {
      setDeviceError('تغییر میکروفون انجام نشد. دستگاه انتخاب‌شده را بررسی کن.');
    }
  }

  async function changeOutputDevice(deviceId) {
    setSelectedOutput(deviceId);
    if (!deviceId) return;
    const currentRoom = roomRef.current;
    if (!currentRoom) return;
    try {
      const applied = await currentRoom.switchActiveDevice('audiooutput', deviceId, true);
      if (!applied) {
        const canSetSink = typeof HTMLMediaElement !== 'undefined' && typeof HTMLMediaElement.prototype.setSinkId === 'function';
        if (!canSetSink) {
          setDeviceError('این محیط تغییر بلندگو را پشتیبانی نمی‌کند؛ خروجی پیش‌فرض سیستم استفاده می‌شود.');
          return;
        }
        const elements = [...audioElementsRef.current.values()];
        await Promise.all(elements.map(element => element.setSinkId(deviceId)));
      }
      setDeviceError('');
    } catch {
      setDeviceError('انتخاب بلندگو در این مرورگر یا سیستم‌عامل پشتیبانی نمی‌شود.');
    }
  }

  function requestBotStart(bot) {
    if (connected && voiceRoomId) setPendingBot(bot);
  }

  async function confirmBotStart() {
    const bot = pendingBot;
    if (!bot || !user || !voiceRoomId || !connected || botBusyId) return;
    setBotBusyId(bot.id);
    setVoiceError('');
    const generation = generationRef.current;
    const notice = `${bot.name} به اتاق صوتی می‌پیوندد. حضور بات برای همه اعضا قابل مشاهده است و بات می‌تواند صدا پخش کند.`;
    try {
      const announcement = await user.client.sendEvent(voiceRoomId, 'm.room.message', {
        msgtype: 'm.notice',
        body: notice,
        'org.chitotalk.bot_id': bot.id,
        'org.chitotalk.action': 'start',
      });
      const eventId = announcement?.event_id || announcement?.eventId;
      if (typeof eventId !== 'string' || !eventId.startsWith('$')) throw new Error('اعلان ورود بات در گروه ثبت نشد.');
      const result = await botRequest(`/api/voice/bots/${encodeURIComponent(bot.id)}/start`, voiceRoomId, {
        bot_id: bot.id,
        announcement_event_id: eventId,
      });
      if (result?.active !== true) throw new Error('ورود بات از طرف سرور تأیید نشد.');
      if (generation !== generationRef.current) {
        await botRequest(`/api/voice/bots/${encodeURIComponent(bot.id)}/stop`, voiceRoomId, { bot_id: bot.id });
        return;
      }
      setActiveBotIds(current => {
        const next = current.includes(bot.id) ? current : [...current, bot.id];
        activeBotIdsRef.current = next;
        return next;
      });
    } catch (error) {
      setVoiceError(error?.message || 'راه‌اندازی بات انجام نشد.');
    } finally {
      setBotBusyId(null);
      setPendingBot(null);
    }
  }

  async function stopBot(botId) {
    if (!voiceRoomId || !user || botBusyId) return;
    setBotBusyId(botId);
    try {
      const result = await botRequest(`/api/voice/bots/${encodeURIComponent(botId)}/stop`, voiceRoomId, { bot_id: botId });
      if (result?.stopped !== true) throw new Error('خروج بات از اتاق تأیید نشد.');
      setActiveBotIds(current => {
        const next = current.filter(id => id !== botId);
        activeBotIdsRef.current = next;
        return next;
      });
    } catch (error) {
      setVoiceError(error?.message || 'خاموش‌کردن بات انجام نشد.');
    } finally {
      setBotBusyId(null);
    }
  }

  async function runBotAction(botId, action) {
    if (!voiceRoomId || !user || botBusyId) return;
    setBotBusyId(botId);
    try {
      await botRequest(`/api/voice/bots/${encodeURIComponent(botId)}/action`, voiceRoomId, { bot_id: botId, action });
    } catch (error) {
      setVoiceError(error?.message || 'اجرای فرمان بات انجام نشد.');
    } finally {
      setBotBusyId(null);
    }
  }

  useEffect(() => {
    if (!connected || !user || !voiceRoomId) return undefined;
    const checkMembership = () => {
      const activeRoom = user.client.getRoom(voiceRoomId);
      if (activeRoom && activeRoom.getMyMembership() !== 'join') {
        setVoiceError('عضویت این گروه تغییر کرده است؛ تماس صوتی بسته شد.');
        void leaveVoice();
      }
    };
    user.client.on(ClientEvent.Sync, checkMembership);
    user.client.on(RoomEvent.MyMembership, checkMembership);
    return () => {
      user.client.removeListener(ClientEvent.Sync, checkMembership);
      user.client.removeListener(RoomEvent.MyMembership, checkMembership);
    };
  }, [connected, user, voiceRoomId]);

  useEffect(() => {
    if (!connected || !activeBotIds.length || !user || !voiceRoomId) return undefined;
    let cancelled = false;
    const roomId = voiceRoomId;
    async function heartbeat() {
      for (const botId of activeBotIds) {
        try {
          const response = await fetchWithTimeout(`${SERVER_ORIGIN}/api/voice/bots/${encodeURIComponent(botId)}/heartbeat`, {
            method: 'POST',
            cache: 'no-store',
            headers: { Authorization: `Bearer ${user.accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ room_id: roomId, bot_id: botId }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error('heartbeat failed');
          if (!cancelled && !result.active) {
            setActiveBotIds(current => {
        const next = current.filter(id => id !== botId);
        activeBotIdsRef.current = next;
        return next;
      });
            setVoiceError(`${botId} از اتاق صوتی خارج شد.`);
          }
        } catch {
          if (!cancelled) setVoiceError('ارتباط با یکی از بات‌ها موقتاً قطع شده است.');
        }
      }
    }
    const timer = window.setInterval(() => { void heartbeat(); }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [connected, activeBotIds, user, voiceRoomId]);

  async function logout() {
    await leaveVoice();
    const current = user;
    setUser(null);
    setSelectedRoomId('');
    setVoiceError('');
    if (current) await closeMatrixSession(current);
  }

  const memberTargetRoom = connected ? (voiceRoom || selectedRoom) : selectedRoom;
  const members = memberTargetRoom?.room?.getMembers?.().filter(member => member.membership === 'join') || [];
  const sortedMembers = [...members].sort((a, b) => {
    const aName = a.name || a.userId || '';
    const bName = b.name || b.userId || '';
    return aName.localeCompare(bName, 'fa');
  });

  if (!authReady) {
    return (
      <main className="auth-screen" dir="rtl">
        <section className="auth-card auth-loading-card" aria-live="polite">
          <div className="auth-brand"><span className="brand-symbol"><AudioLines size={23} /></span><span className="brand-wordmark">Chito<span>Talk</span></span></div>
          <div className="auth-loading"><span className="spinner" /><p>در حال بازیابی نشست و گفت‌وگوها…</p></div>
        </section>
      </main>
    );
  }

  if (!user) return <LoginScreen onSessionChange={setUser} initialError={authError} />;

  return (
    <div className="app-shell" dir="rtl">
      <aside className="server-rail" aria-label="گروه‌ها">
        <button className="brand-rail-button" type="button" title="ChitoTalk" aria-label="خانه ChitoTalk">
          <AudioLines size={25} />
        </button>
        <div className="rail-separator" />
        <div className="server-list">
          {rooms.map(room => (
            <button
              key={room.id}
              className={`server-icon ${selectedRoomId === room.id ? 'selected' : ''}`}
              type="button"
              title={room.name}
              aria-label={`رفتن به گروه ${room.name}`}
              aria-current={selectedRoomId === room.id ? 'page' : undefined}
              onClick={() => { setSelectedRoomId(room.id); setMobileSidebarOpen(false); }}
            >
              <span>{room.name.slice(0, 1).toUpperCase()}</span>
              <i />
            </button>
          ))}
        </div>
        <button className="server-add-button" type="button" onClick={() => setGroupDialogOpen(true)} title="ساخت گروه" aria-label="ساخت گروه"><Plus size={22} /></button>
        <div className="rail-bottom">
          <button type="button" className="rail-user-button" onClick={logout} title="خروج از حساب" aria-label="خروج از حساب"><LogOut size={18} /></button>
        </div>
      </aside>

      <aside className={`channel-sidebar ${mobileSidebarOpen ? 'open' : ''}`} aria-label="کانال‌های گروه">
        <header className="workspace-header">
          <div className="workspace-heading">
            <span>گروه فعال</span>
            <strong>{selectedRoom?.name || 'گروه‌ها'}</strong>
          </div>
          <button className="icon-button" type="button" onClick={() => setGroupDialogOpen(true)} title="ساخت گروه" aria-label="ساخت گروه"><Plus size={19} /></button>
        </header>

        <div className="channel-scroll-area">
          <section className="channel-section">
            <div className="channel-section-heading"><span>کانال‌های متنی</span><button type="button" onClick={() => setGroupDialogOpen(true)} aria-label="ساخت گروه جدید" title="ساخت گروه"><Plus size={16} /></button></div>
            <button className="channel-row active" type="button" disabled={!selectedRoom}>
              <Hash size={18} /><span>گفت‌وگو</span><span className="channel-active-indicator" />
            </button>
          </section>

          <section className="channel-section voice-channel-section">
            <div className="channel-section-heading"><span>کانال‌های صوتی</span><button type="button" onClick={() => selectedRoom && void joinVoice(selectedRoom)} disabled={!selectedRoom || voiceBusy} aria-label="ایجاد اتاق صوتی" title="ایجاد اتاق صوتی"><Plus size={16} /></button></div>
            <button className={`channel-row voice-channel-row ${connected && voiceRoomId === selectedRoom?.id ? 'voice-active' : ''}`} type="button" onClick={() => selectedRoom && void joinVoice(selectedRoom)} disabled={!selectedRoom || voiceBusy}>
              <Volume2 size={18} /><span>اتاق صوتی</span>
              {connected && voiceRoomId === selectedRoom?.id && <span className="voice-live-dot" aria-label="متصل" />}
            </button>
            {connected && <div className="channel-voice-presence"><span className="live-dot" />{voiceRoomName} · {peers.length} نفر در تماس</div>}
          </section>

          {invites.length > 0 && <section className="channel-section invite-section">
            <div className="channel-section-heading"><span>دعوت‌های دریافتی</span><span className="invite-count">{invites.length}</span></div>
            {invites.map(invitedRoom => (
              <div className="invite-row" key={invitedRoom.roomId}>
                <span className="invite-room-name">{invitedRoom.name || 'گروه جدید'}</span>
                <div>
                  <button type="button" onClick={() => void acceptInvite(invitedRoom)} aria-label="پذیرفتن دعوت" title="پذیرفتن"><Check size={15} /></button>
                  <button type="button" onClick={() => void rejectInvite(invitedRoom)} aria-label="رد دعوت" title="رد دعوت"><X size={15} /></button>
                </div>
              </div>
            ))}
          </section>}
        </div>

        <div className="channel-sidebar-bottom">
          <div className="voice-quick-card">
            <div className="voice-quick-top">
              <span className={`voice-quick-indicator ${connected ? 'connected' : ''}`} />
              <div><strong>{connected ? 'در اتاق صوتی' : 'اتاق صوتی گروه'}</strong><small>{connected ? voiceRoomName : 'برای شروع تماس وارد شو'}</small></div>
            </div>
            {connected
              ? <button className="voice-quick-button connected" type="button" onClick={() => setVoicePanelOpen(true)}><Headphones size={16} /> نمایش تماس</button>
              : <button className="voice-quick-button" type="button" disabled={!selectedRoom || voiceBusy} onClick={() => void joinVoice(selectedRoom)}><Radio size={16} /> {voiceBusy ? 'در حال اتصال…' : 'ایجاد و ورود'}</button>}
          </div>

          <div className="account-panel">
            <div className="account-avatar">{displayName.slice(0, 1).toUpperCase()}</div>
            <div className="account-identity"><strong>{displayName}</strong><span>@{handle}</span></div>
            <label className="presence-select-wrap" title="وضعیت حساب">
              <span className={`presence-dot ${presence}`} />
              <select aria-label="وضعیت حساب" value={presence} disabled={presenceBusy} onChange={event => void updatePresence(event.target.value)}>
                <option value="online">آنلاین</option>
                <option value="unavailable">مشغول</option>
                <option value="offline">آفلاین</option>
              </select>
              <ChevronDown size={13} />
            </label>
            <button className="account-menu-button" type="button" onClick={logout} title="خروج از حساب" aria-label="خروج از حساب"><MoreHorizontal size={19} /></button>
          </div>
        </div>
      </aside>

      <main className="main-chat-area">
        <header className="main-topbar">
          <div className="main-topbar-title">
            <button className="icon-button mobile-only" type="button" onClick={() => { setVoicePanelOpen(false); setMobileSidebarOpen(true); }} aria-label="نمایش گروه‌ها و کانال‌ها"><Menu size={19} /></button>
            <div className="breadcrumb"><span>گروه‌ها</span><span className="breadcrumb-divider">/</span><strong>{selectedRoom?.name || 'خانه'}</strong></div>
          </div>
          <div className="main-topbar-actions">
            <span className={`connection-pill ${matrixStatus}`}><span className="connection-pill-dot" />{matrixStatus === 'online' ? 'Matrix متصل' : matrixStatus === 'offline' ? 'Matrix قطع است' : 'اتصال Matrix'}</span>
            <button className="icon-button mobile-only" type="button" onClick={() => { setMobileSidebarOpen(false); setVoicePanelOpen(value => !value); }} aria-label="نمایش اتاق صوتی"><Headphones size={18} /></button>
          </div>
        </header>

        {voiceError && <div className="global-error" role="alert"><CircleAlert size={16} /><span>{voiceError}</span><button type="button" onClick={() => setVoiceError('')} aria-label="بستن پیام"><X size={15} /></button></div>}
        <MatrixChat
          session={user}
          room={selectedRoom?.room || null}
          onOpenGroupDialog={() => setGroupDialogOpen(true)}
        />
      </main>

      <aside className={`voice-panel ${voicePanelOpen ? 'open' : ''}`} aria-label="اتاق صوتی و اعضا">
        <header className="voice-panel-header">
          <div><span className="panel-eyebrow">VOICE CHANNEL</span><h2>اتاق صوتی</h2><p>{connected ? voiceRoomName : selectedRoom?.name || 'گروهی انتخاب نشده'}</p></div>
          <div className="voice-panel-header-actions">
            <span className={`voice-state-pill ${connected ? 'connected' : ''}`}><i />{voiceStatus}</span>
            <button className="icon-button mobile-only" type="button" onClick={() => setVoicePanelOpen(false)} aria-label="بستن پنل صوتی"><X size={17} /></button>
          </div>
        </header>

        {!connected ? (
          <div className="voice-idle-state">
            <div className="voice-orb"><AudioLines size={30} /></div>
            <h3>{selectedRoom ? 'آماده‌ای وارد تماس شوی؟' : 'ابتدا یک گروه انتخاب کن'}</h3>
            <p>با اولین ورود، اتاق صوتی این گروه ساخته و برای اعضای آن قابل دسترسی می‌شود.</p>
            <button className="voice-join-button" type="button" disabled={!selectedRoom || voiceBusy} onClick={() => void joinVoice(selectedRoom)}>
              <Headphones size={18} />{voiceBusy ? 'در حال اتصال…' : 'ایجاد و ورود به اتاق'}
            </button>
          </div>
        ) : (
          <div className="voice-connected-state">
            <div className="voice-connected-banner"><span className="live-dot" /> تماس زنده · {peers.length} نفر</div>
            {audioPlaybackBlocked && <button type="button" className="audio-unlock-button" onClick={() => void enableRemoteAudio()}><Volume2 size={15} /> فعال‌سازی صدای اعضا</button>}
            <div className="voice-participant-list">
              {peers.map(peer => (
                <div className="voice-participant" key={peer.identity}>
                  <span className="participant-avatar">{peer.name.slice(0, 1).toUpperCase()}</span>
                  <span className="participant-name">{peer.name}{peer.isLocal ? ' (شما)' : ''}</span>
                  <span className={`participant-mic ${peer.muted ? 'muted' : ''}`} title={peer.muted ? 'میکروفون خاموش' : 'میکروفون روشن'}>{peer.muted ? <MicOff size={15} /> : <Mic size={15} />}</span>
                </div>
              ))}
            </div>
            <div className="voice-controls">
              <button className={`voice-control-button ${!muted ? 'active' : ''}`} type="button" onClick={() => void toggleMicrophone()} aria-label={muted ? 'روشن کردن میکروفون' : 'خاموش کردن میکروفون'} title={muted ? 'روشن کردن میکروفون' : 'خاموش کردن میکروفون'}>{muted ? <MicOff size={18} /> : <Mic size={18} />}<span>{muted ? 'روشن‌کردن' : 'خاموش‌کردن'}</span></button>
              <button className={`voice-control-button ${deaf ? 'danger' : ''}`} type="button" onClick={toggleDeafen} aria-label={deaf ? 'وصل کردن صدای خروجی' : 'قطع صدای خروجی'} title={deaf ? 'وصل کردن صدا' : 'قطع صدا'}>{deaf ? <VolumeX size={18} /> : <Volume2 size={18} />}<span>{deaf ? 'وصل صدا' : 'قطع صدا'}</span></button>
              <button className="voice-control-button leave" type="button" onClick={() => void leaveVoice()} aria-label="خروج از اتاق صوتی" title="خروج از تماس"><LogOut size={18} /><span>خروج</span></button>
            </div>
          </div>
        )}

        <section className="device-settings" aria-label="تنظیمات دستگاه صوتی">
          <div className="device-settings-heading"><span>دستگاه‌های صوتی</span><button type="button" onClick={() => void refreshAudioDevices()} title="به‌روزرسانی دستگاه‌ها" aria-label="به‌روزرسانی دستگاه‌ها"><Settings size={15} /></button></div>
          <label htmlFor="audio-input">میکروفون</label>
          <select id="audio-input" value={selectedInput} onChange={event => void changeInputDevice(event.target.value)} disabled={!audioInputs.length}>
            {audioInputs.length ? audioInputs.map(device => <option key={device.id || device.label} value={device.id}>{device.label}</option>) : <option value="">میکروفونی شناسایی نشد</option>}
          </select>
          <label htmlFor="audio-output">بلندگو</label>
          <select id="audio-output" value={selectedOutput} onChange={event => void changeOutputDevice(event.target.value)} disabled={!audioOutputs.length}>
            {audioOutputs.length ? audioOutputs.map(device => <option key={device.id || device.label} value={device.id}>{device.label}</option>) : <option value="">بلندگویی شناسایی نشد</option>}
          </select>
          {deviceError && <p className="device-error" role="status">{deviceError}</p>}
          <p className="device-help">برای شناسایی نام دستگاه‌ها، مجوز میکروفون هنگام ورود به اتاق درخواست می‌شود و ورود همیشه در حالت بی‌صدا شروع می‌شود.</p>
        </section>

        <section className="member-section">
          <div className="member-section-heading"><span>اعضای {memberTargetRoom?.name || 'گروه'}</span><div><span>{members.length}</span><button type="button" className="member-invite-button" disabled={!memberTargetRoom} onClick={() => { setInviteError(''); setInviteDialogOpen(true); }}><Plus size={13} /> دعوت</button></div></div>
          {sortedMembers.length ? sortedMembers.map(member => {
            const memberUser = user.client.getUser?.(member.userId);
            const memberPresence = memberUser?.presence || 'offline';
            const name = member.name || memberUser?.displayName || member.userId?.split(':')[0]?.replace(/^@/, '') || 'عضو گروه';
            return <div className="group-member-row" key={member.userId}>
              <span className="group-member-avatar">{name.slice(0, 1).toUpperCase()}<i className={`presence-dot ${memberPresence}`} /></span>
              <span className="group-member-name">{name}</span>
              {member.userId === user.userId && <small>شما</small>}
            </div>;
          }) : <p className="members-empty">اعضای گروه این‌جا نمایش داده می‌شوند.</p>}
        </section>

        <div className="voice-tools">
          <details className="voice-tool-details">
            <summary><Volume2 size={16} /> افکت‌ها و کلیپ‌های صوتی <ChevronDown size={15} /></summary>
            <div className="voice-tool-content"><div><Soundboard room={roomRef.current} connected={connected} onError={setVoiceError} /></div></div>
          </details>
          <details className="voice-tool-details">
            <summary><Bell size={16} /> بات‌های صوتی <ChevronDown size={15} /></summary>
            <div className="voice-tool-content"><div><VoiceBots
              roomId={voiceRoomId}
              roomName={voiceRoomName}
              user={user}
              connected={connected}
              activeBotIds={activeBotIds}
              busyBotId={botBusyId}
              onStart={requestBotStart}
              onStop={stopBot}
              onAction={runBotAction}
            /></div></div>
          </details>
        </div>
      </aside>

      {(mobileSidebarOpen || (voicePanelOpen && window.matchMedia?.('(max-width: 980px)').matches)) && <button className="mobile-scrim" type="button" onClick={() => { setMobileSidebarOpen(false); setVoicePanelOpen(false); }} aria-label="بستن پنل" />}

      {groupDialogOpen && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !groupBusy) setGroupDialogOpen(false); }}>
        <section className="app-modal" role="dialog" aria-modal="true" aria-labelledby="create-group-title" onKeyDown={event => { if (event.key === 'Escape' && !groupBusy) setGroupDialogOpen(false); }}>
          <div className="modal-heading"><div><span className="modal-icon"><Plus size={19} /></span><h2 id="create-group-title">ساخت گروه جدید</h2></div><button className="icon-button" type="button" onClick={() => setGroupDialogOpen(false)} disabled={groupBusy} aria-label="بستن"><X size={18} /></button></div>
          <p>گروه خصوصی ساخته می‌شود و گفت‌وگوی آن بلافاصله باز خواهد شد. اتاق صوتی از همین صفحه قابل ایجاد است.</p>
          <form onSubmit={createGroup} className="create-group-form">
            <label htmlFor="group-name">نام گروه</label>
            <input id="group-name" autoFocus required maxLength={80} value={groupName} onChange={event => setGroupName(event.target.value)} placeholder="مثلاً دوستان دانشگاه" />
            <label htmlFor="group-invite">دعوت عضو با نام کاربری <span>اختیاری</span></label>
            <input id="group-invite" value={invitee} onChange={event => setInvitee(event.target.value)} placeholder="مثلاً ali_123" pattern="[a-z][a-z0-9._-]{2,23}" dir="ltr" />
            <small>عضو دعوت‌شده باید حساب ChitoTalk داشته باشد.</small>
            {groupError && <p className="form-error" role="alert">{groupError}</p>}
            <div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setGroupDialogOpen(false)} disabled={groupBusy}>انصراف</button><button className="primary-button" type="submit" disabled={groupBusy}>{groupBusy ? <span className="spinner" /> : <Plus size={17} />}{groupBusy ? 'در حال ساخت…' : 'ساخت گروه و ورود'}</button></div>
          </form>
        </section>
      </div>}

      {inviteDialogOpen && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !inviteBusy) setInviteDialogOpen(false); }}>
        <section className="app-modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="invite-member-title" onKeyDown={event => { if (event.key === 'Escape' && !inviteBusy) setInviteDialogOpen(false); }}>
          <div className="modal-heading"><div><span className="modal-icon"><Plus size={19} /></span><h2 id="invite-member-title">دعوت عضو به گروه</h2></div><button className="icon-button" type="button" onClick={() => setInviteDialogOpen(false)} disabled={inviteBusy} aria-label="بستن"><X size={18} /></button></div>
          <p>نام کاربری عضو را وارد کن. دعوت فقط در صورتی انجام می‌شود که سطح دسترسی Matrix اجازه دعوت بدهد.</p>
          <form onSubmit={inviteMember} className="create-group-form">
            <label htmlFor="invite-member-username">نام کاربری</label>
            <input id="invite-member-username" autoFocus required maxLength={24} value={inviteUsername} onChange={event => setInviteUsername(event.target.value)} placeholder="مثلاً ali_123" pattern="[a-z][a-z0-9._-]{2,23}" dir="ltr" />
            {inviteError && <p className="form-error" role="alert">{inviteError}</p>}
            <div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setInviteDialogOpen(false)} disabled={inviteBusy}>انصراف</button><button className="primary-button" type="submit" disabled={inviteBusy}>{inviteBusy ? <span className="spinner" /> : <Plus size={17} />}{inviteBusy ? 'در حال دعوت…' : 'ارسال دعوت'}</button></div>
          </form>
        </section>
      </div>}

      {pendingBot && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !botBusyId) setPendingBot(null); }}>
        <section className="app-modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="bot-confirm-title">
          <div className="modal-heading"><div><span className="modal-icon"><Radio size={19} /></span><h2 id="bot-confirm-title">افزودن بات صوتی</h2></div><button className="icon-button" type="button" onClick={() => setPendingBot(null)} disabled={Boolean(botBusyId)} aria-label="بستن"><X size={18} /></button></div>
          <p><strong>{pendingBot.name}</strong> با نام مشخص وارد اتاق می‌شود و حضورش برای همه اعضا قابل مشاهده است. این بات فقط صدای خودش را پخش می‌کند.</p>
          <div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setPendingBot(null)} disabled={Boolean(botBusyId)}>انصراف</button><button className="primary-button" type="button" onClick={() => void confirmBotStart()} disabled={Boolean(botBusyId)}>{botBusyId ? <span className="spinner" /> : <Check size={17} />}{botBusyId ? 'در حال ورود…' : 'تأیید و ورود بات'}</button></div>
        </section>
      </div>}
    </div>
  );
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(error => console.warn('ChitoTalk PWA registration failed', error));
  }, { once: true });
}

class AppErrorBoundary extends React.Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('ChitoTalk render error', error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const detail = this.state.error?.message || String(this.state.error);
    return (
      <main className="auth-screen" dir="rtl">
        <section className="auth-card" role="alert" aria-labelledby="render-error-title">
          <div className="auth-brand"><span className="brand-wordmark">Chito<span>Talk</span></span></div>
          <div className="auth-intro">
            <h1 id="render-error-title">نمایش برنامه با خطا روبه‌رو شد</h1>
            <p>نشست فعلی را تازه‌سازی کن؛ اگر مشکل ادامه داشت دوباره وارد شو.</p>
          </div>
          <p className="form-error">{detail}</p>
          <button className="auth-submit" type="button" onClick={() => window.location.reload()}>تازه‌سازی صفحه</button>
        </section>
      </main>
    );
  }
}

createRoot(document.getElementById('root')).render(<AppErrorBoundary><App /></AppErrorBoundary>);
