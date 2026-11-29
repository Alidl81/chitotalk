"""Internal voice-bot runtime implementing the code-defined bot contract.

This service is reachable only on the private Docker network. It accepts a
single-use key handoff from the authorization API, keeps no room-key database,
and starts only registered adapters. Every adapter inherits the publish-only,
no-subscribe LiveKit lifecycle; client media never enters this service.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import math
import os
import re
import secrets
import struct
import time
from dataclasses import dataclass, field

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from livekit import rtc
from bot_contract import BOT_REGISTRY, bot_identity, get_bot, validate_registry

BOT_INTERNAL_SECRET = os.getenv('BOT_INTERNAL_SECRET', '')
SAMPLE_RATE = 48_000
FRAME_SAMPLES = 960  # 20 ms at 48 kHz
HEARTBEAT_TIMEOUT = 45
MAX_SESSION_SECONDS = 30 * 60
HANDOFF_TTL = 30
MAX_HANDOFFS = 4096
ROOM_RE = re.compile(r'^matrix_[a-f0-9]{64}$')
IDENTITY_RE = re.compile(r'^bot_[a-z][a-z0-9-]{0,31}_[a-f0-9]{64}$')

app = FastAPI(title='ChitoTalk internal soundboard', docs_url=None, redoc_url=None, openapi_url=None)


class StartRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    room: str = Field(min_length=71, max_length=71)
    bot_id: str = Field(min_length=1, max_length=32, pattern=r'^[a-z][a-z0-9-]{0,31}$')
    identity: str = Field(min_length=70, max_length=102)
    url: str = Field(min_length=8, max_length=512)
    token: str = Field(min_length=32, max_length=4096)
    key: str = Field(min_length=64, max_length=64)


class RoomRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    room: str = Field(min_length=71, max_length=71)
    bot_id: str = Field(min_length=1, max_length=32, pattern=r'^[a-z][a-z0-9-]{0,31}$')


class ActionRequest(RoomRequest):
    action: str = Field(min_length=1, max_length=32, pattern=r'^[a-z][a-z0-9-]{0,31}$')


@dataclass
class BotSession:
    bot_id: str
    room: rtc.Room
    source: rtc.AudioSource
    track: rtc.LocalAudioTrack
    started_at: float
    last_heartbeat: float
    tone_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    stop_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    last_tone_at: float = 0.0
    monitor_task: asyncio.Task | None = None
    stopping: bool = False


sessions: dict[tuple[str, str], BotSession] = {}
starting_sessions: dict[tuple[str, str], asyncio.Event] = {}
sessions_lock = asyncio.Lock()
used_handoffs: dict[str, float] = {}


def check_internal(authorization: str | None) -> None:
    if not BOT_INTERNAL_SECRET or not authorization or not authorization.startswith('Bearer '):
        raise HTTPException(403, 'Internal request rejected')
    supplied = authorization[7:]
    if not hmac.compare_digest(supplied, BOT_INTERNAL_SECRET):
        raise HTTPException(403, 'Internal request rejected')


def check_room(room: str, bot_id: str, identity: str | None = None) -> None:
    if not ROOM_RE.fullmatch(room):
        raise HTTPException(422, 'Invalid room')
    try:
        manifest = get_bot(bot_id)
    except KeyError:
        raise HTTPException(404, 'Bot is not registered')
    expected_identity = bot_identity(manifest.id, room)
    if identity is not None and (not IDENTITY_RE.fullmatch(identity) or identity != expected_identity):
        raise HTTPException(422, 'Invalid bot identity')


def consume_handoff(handoff: str | None) -> None:
    if not handoff or len(handoff) != 43 or not re.fullmatch(r'[A-Za-z0-9_-]{43}', handoff):
        raise HTTPException(403, 'One-time key handoff required')
    now = time.monotonic()
    expired = [key for key, deadline in used_handoffs.items() if deadline <= now]
    for key in expired:
        used_handoffs.pop(key, None)
    marker = hashlib.sha256(handoff.encode()).hexdigest()
    if marker in used_handoffs:
        raise HTTPException(409, 'Handoff already consumed')
    if len(used_handoffs) >= MAX_HANDOFFS:
        raise HTTPException(503, 'Handoff capacity unavailable')
    used_handoffs[marker] = now + HANDOFF_TTL


async def stop_session(room: str, bot_id: str) -> bool:
    session_key = (room, bot_id)
    async with sessions_lock:
        starting = starting_sessions.get(session_key)
        if starting:
            starting.set()
        session = sessions.pop(session_key, None)
    if not session:
        return starting is not None
    async with session.stop_lock:
        session.stopping = True
        if session.monitor_task and session.monitor_task is not asyncio.current_task():
            session.monitor_task.cancel()
            try:
                await session.monitor_task
            except asyncio.CancelledError:
                pass
        try:
            session.source.clear_queue()
        except Exception:
            pass
        try:
            await session.room.disconnect()
        finally:
            try:
                await session.source.aclose()
            except Exception:
                pass
    return True


async def monitor_session(room: str, bot_id: str, session: BotSession) -> None:
    try:
        while not session.stopping:
            await asyncio.sleep(2)
            now = time.monotonic()
            if now - session.last_heartbeat > HEARTBEAT_TIMEOUT or now - session.started_at > MAX_SESSION_SECONDS:
                await stop_session(room, bot_id)
                return
    except asyncio.CancelledError:
        raise


def tone_samples(freq: int, sample_offset: int, count: int, total: int) -> bytes:
    values = []
    for i in range(sample_offset, min(sample_offset + count, total)):
        t = i / SAMPLE_RATE
        envelope = min(1.0, t / 0.025, max(0.0, (total / SAMPLE_RATE - t) / 0.06))
        values.append(int(5000 * envelope * math.sin(2 * math.pi * freq * t)))
    return struct.pack('<' + 'h' * len(values), *values)


async def play_tone(session: BotSession, tone: str) -> None:
    now = time.monotonic()
    if session.stopping:
        raise HTTPException(409, 'Soundboard is stopping')
    if now - session.last_tone_at < 0.45:
        raise HTTPException(429, 'Please wait before playing another tone')
    session.last_tone_at = now
    freq, duration = (660, 0.45) if tone == 'welcome' else (440, 0.32)
    total = int(SAMPLE_RATE * duration)
    async with session.tone_lock:
        if session.stopping:
            raise HTTPException(409, 'Soundboard is stopping')
        for offset in range(0, total, FRAME_SAMPLES):
            if session.stopping:
                session.source.clear_queue()
                return
            count = min(FRAME_SAMPLES, total - offset)
            frame = rtc.AudioFrame(
                data=tone_samples(freq, offset, count, total),
                sample_rate=SAMPLE_RATE,
                num_channels=1,
                samples_per_channel=count,
            )
            await session.source.capture_frame(frame)
        await session.source.wait_for_playout()


class BotAdapter:
    """Base action lifecycle; future handlers must declare actions in the manifest."""

    async def invoke(self, session: BotSession, action: str) -> None:
        raise HTTPException(422, 'Action is not implemented by this bot')


class SoundboardAdapter(BotAdapter):
    async def invoke(self, session: BotSession, action: str) -> None:
        if action not in {item.id for item in BOT_REGISTRY['soundboard'].actions}:
            raise HTTPException(422, 'Action is not declared by this bot')
        await play_tone(session, action)


# Register reviewed server-side handler code by manifest ID. A manifest alone
# cannot load modules or grant a capability that this runtime does not support.
BOT_ADAPTERS: dict[str, BotAdapter] = {'soundboard': SoundboardAdapter()}
validate_registry(BOT_REGISTRY, BOT_ADAPTERS)


@app.post('/internal/start')
async def start_bot(
    data: StartRequest,
    authorization: str | None = Header(default=None),
    x_chitotalk_key_handoff: str | None = Header(default=None),
):
    check_internal(authorization)
    check_room(data.room, data.bot_id, data.identity)
    consume_handoff(x_chitotalk_key_handoff)
    if not re.fullmatch(r'[a-f0-9]{64}', data.key):
        raise HTTPException(422, 'Invalid voice key')
    manifest = get_bot(data.bot_id)
    if 'audio.publish' not in manifest.capabilities:
        data.key = ''
        raise HTTPException(403, 'Bot lacks the required audio.publish capability')
    adapter = BOT_ADAPTERS.get(manifest.id)
    if adapter is None:
        data.key = ''
        raise HTTPException(503, 'Registered bot handler is unavailable')
    session_key = (data.room, data.bot_id)
    starting = asyncio.Event()
    async with sessions_lock:
        if session_key in sessions:
            data.key = ''
            return {'active': True}
        if session_key in starting_sessions:
            data.key = ''
            raise HTTPException(409, 'Soundboard is already starting')
        starting_sessions[session_key] = starting

    try:
        # The SDK gets the same UTF-8 passphrase bytes as the JS ExternalE2EEKeyProvider.
        # Clear Python request references immediately after handing it to the SDK.
        key_buffer = bytearray(data.key.encode('utf-8'))
        data.key = ''
        e2ee = rtc.E2EEOptions(
            key_provider_options=rtc.KeyProviderOptions(shared_key=bytes(key_buffer))
        )
        for i in range(len(key_buffer)):
            key_buffer[i] = 0
        del key_buffer
        room = rtc.Room()
        source = rtc.AudioSource(sample_rate=SAMPLE_RATE, num_channels=1, queue_size_ms=500)
        track = rtc.LocalAudioTrack.create_audio_track('ChitoBot soundboard', source)
        if starting.is_set():
            await source.aclose()
            return {'active': False}
        await room.connect(data.url, data.token, rtc.RoomOptions(auto_subscribe=False, encryption=e2ee))
        if starting.is_set():
            await room.disconnect()
            await source.aclose()
            return {'active': False}
        options = rtc.TrackPublishOptions()
        options.source = rtc.TrackSource.SOURCE_MICROPHONE
        await room.local_participant.publish_track(track, options)
        if starting.is_set():
            await room.disconnect()
            await source.aclose()
            return {'active': False}
        now = time.monotonic()
        session = BotSession(bot_id=manifest.id, room=room, source=source, track=track, started_at=now, last_heartbeat=now)
        async with sessions_lock:
            if starting.is_set():
                await room.disconnect()
                await source.aclose()
                return {'active': False}
            sessions[session_key] = session
            session.monitor_task = asyncio.create_task(monitor_session(data.room, manifest.id, session))
        return {'active': True}
    except Exception:
        room_to_close = locals().get('room')
        source_to_close = locals().get('source')
        if room_to_close is not None:
            try:
                await room_to_close.disconnect()
            except Exception:
                pass
        if source_to_close is not None:
            try:
                await source_to_close.aclose()
            except Exception:
                pass
        raise HTTPException(503, 'Soundboard could not join the voice room')
    finally:
        # Drop Python references; the SDK retains only the live E2EE key required
        # to encrypt this participant's outbound frames.
        if 'e2ee' in locals():
            del e2ee
        data.key = ''
        async with sessions_lock:
            if starting_sessions.get(session_key) is starting:
                starting_sessions.pop(session_key, None)


@app.post('/internal/heartbeat')
async def heartbeat(data: RoomRequest, authorization: str | None = Header(default=None)):
    check_internal(authorization)
    check_room(data.room, data.bot_id)
    async with sessions_lock:
        session = sessions.get((data.room, data.bot_id))
        if not session or session.stopping:
            return {'active': False}
        session.last_heartbeat = time.monotonic()
    return {'active': True}


@app.post('/internal/action')
async def action(data: ActionRequest, authorization: str | None = Header(default=None)):
    check_internal(authorization)
    check_room(data.room, data.bot_id)
    manifest = get_bot(data.bot_id)
    if data.action not in {item.id for item in manifest.actions}:
        raise HTTPException(422, 'Action is not declared by this bot')
    adapter = BOT_ADAPTERS.get(manifest.id)
    if adapter is None:
        raise HTTPException(503, 'Registered bot handler is unavailable')
    async with sessions_lock:
        session = sessions.get((data.room, data.bot_id))
    if not session:
        raise HTTPException(409, 'Bot is not active')
    await adapter.invoke(session, data.action)
    return {'accepted': True}


@app.post('/internal/stop')
async def stop(data: RoomRequest, authorization: str | None = Header(default=None)):
    check_internal(authorization)
    check_room(data.room, data.bot_id)
    return {'stopped': await stop_session(data.room, data.bot_id)}


@app.on_event('shutdown')
async def shutdown():
    async with sessions_lock:
        session_keys = list(sessions)
        for starting in starting_sessions.values():
            starting.set()
    for room, bot_id in session_keys:
        await stop_session(room, bot_id)
