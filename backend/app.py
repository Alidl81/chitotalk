"""Matrix-backed public registration, voice authorization and bot control.

Signup credentials are forwarded only to the private Synapse service.
"""
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import time
from urllib.parse import quote, urlparse

import httpx
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ConfigDict, Field
from backend.bot_contract import BOT_REGISTRY, BotManifest, bot_identity, get_bot, manifest_payload

ORIGIN = os.getenv('CHITOTALK_PUBLIC_ORIGIN', '').rstrip('/')
WINDOWS_DESKTOP_ORIGIN = 'https://tauri.localhost'
LINUX_DESKTOP_ORIGIN = 'tauri://localhost'
VITE_DEV_ORIGINS = ('http://localhost:5173', 'http://127.0.0.1:5173')
ALLOWED_ORIGINS = [origin for origin in (ORIGIN, WINDOWS_DESKTOP_ORIGIN, LINUX_DESKTOP_ORIGIN, *VITE_DEV_ORIGINS) if origin]
MATRIX_BASE = os.getenv('MATRIX_BASE_URL', '').rstrip('/')
LK_KEY = os.getenv('LIVEKIT_API_KEY', '')
LK_SECRET = os.getenv('LIVEKIT_API_SECRET', '')
LK_URL = os.getenv('LIVEKIT_PUBLIC_URL', '')
REGISTRATION_SECRET = os.getenv('SYNAPSE_REGISTRATION_SECRET', '')
LK_INTERNAL_URL = os.getenv('LIVEKIT_INTERNAL_URL', '').rstrip('/')
BOT_SERVICE_URL = os.getenv('BOT_SERVICE_URL', '').rstrip('/')
BOT_INTERNAL_SECRET = os.getenv('BOT_INTERNAL_SECRET', '')
TURN_AUTH_SECRET = os.getenv('TURN_AUTH_SECRET', '')
TURN_DOMAIN = os.getenv('TURN_DOMAIN', '')
TURN_TLS_PORT = int(os.getenv('TURN_TLS_PORT', '5349'))

app = FastAPI(title='ChitoTalk voice authorization', docs_url=None, redoc_url=None, openapi_url=None)
logger = logging.getLogger('chitotalk.signup')
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=['POST'],
    allow_headers=['Authorization', 'Content-Type'],
)

def validate_config():
    if not all((ORIGIN, MATRIX_BASE, LK_KEY, LK_SECRET, LK_URL, REGISTRATION_SECRET)):
        raise RuntimeError('Missing required ChitoTalk configuration')
    origin = urlparse(ORIGIN)
    if origin.scheme not in ('https', 'http') or not origin.netloc or origin.path or origin.query or origin.fragment:
        raise RuntimeError('CHITOTALK_PUBLIC_ORIGIN must be a valid origin')
    if origin.scheme != 'https' and origin.hostname not in ('localhost', '127.0.0.1', '::1'):
        raise RuntimeError('HTTPS is required outside localhost')
    matrix = urlparse(MATRIX_BASE)
    if matrix.scheme not in ('http', 'https') or not matrix.hostname or matrix.query or matrix.fragment or matrix.username or matrix.password:
        raise RuntimeError('Invalid MATRIX_BASE_URL')
    livekit = urlparse(LK_URL)
    if livekit.scheme not in ('ws', 'wss') or not livekit.netloc or livekit.username or livekit.password:
        raise RuntimeError('Invalid LIVEKIT_PUBLIC_URL')
    if origin.scheme == 'https' and livekit.scheme != 'wss':
        raise RuntimeError('WSS is required in production')
    if len(LK_SECRET) < 32:
        raise RuntimeError('LiveKit secret must be at least 32 characters')
    if len(REGISTRATION_SECRET) < 24:
        raise RuntimeError('Registration secret must be at least 24 characters')
    bot_values = (LK_INTERNAL_URL, BOT_SERVICE_URL, BOT_INTERNAL_SECRET)
    if any(bot_values) and not all(bot_values):
        raise RuntimeError('Incomplete ChitoBot service configuration')
    if all(bot_values):
        livekit_internal = urlparse(LK_INTERNAL_URL)
        bot_service = urlparse(BOT_SERVICE_URL)
        if livekit_internal.scheme not in ('http', 'https') or not livekit_internal.hostname or livekit_internal.path or livekit_internal.query or livekit_internal.fragment:
            raise RuntimeError('Invalid LIVEKIT_INTERNAL_URL')
        if bot_service.scheme != 'http' or not bot_service.hostname or bot_service.path or bot_service.query or bot_service.fragment:
            raise RuntimeError('Invalid BOT_SERVICE_URL')
        if len(BOT_INTERNAL_SECRET) < 32:
            raise RuntimeError('ChitoBot internal secret must be at least 32 characters')
    turn_values = (TURN_AUTH_SECRET, TURN_DOMAIN)
    if any(turn_values) and not all(turn_values):
        raise RuntimeError('Incomplete TURN credential configuration')
    if all(turn_values):
        if len(TURN_AUTH_SECRET) < 32:
            raise RuntimeError('TURN auth secret must be at least 32 characters')
        if not re.fullmatch(r'(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*', TURN_DOMAIN):
            raise RuntimeError('TURN_DOMAIN must be a DNS hostname')
        if TURN_TLS_PORT < 1 or TURN_TLS_PORT > 65535:
            raise RuntimeError('Invalid TURN_TLS_PORT')

@app.on_event('startup')
def startup():
    validate_config()

@app.middleware('http')
async def response_security(request: Request, call_next):
    if request.method not in ('GET', 'HEAD', 'OPTIONS') and request.headers.get('origin') not in ALLOWED_ORIGINS:
        return JSONResponse({'detail':'Origin rejected'}, status_code=403)
    response = await call_next(request)
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    return response

@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    # Validation messages must never echo password or legacy signup-field inputs.
    return JSONResponse({'detail':'Invalid request'}, status_code=422,
                        headers={'Cache-Control':'no-store'})

class SignupRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    username: str = Field(min_length=3, max_length=24)
    display_name: str = Field(min_length=1, max_length=48)
    password: str = Field(min_length=8, max_length=128)
    # Optional legacy field: older desktop clients may still send it. It is ignored.
    invite_code: str | None = Field(default=None, max_length=256)

class VoiceRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    room_id: str = Field(min_length=4, max_length=255)
    display_name: str = Field(default='', max_length=48)

class VoiceBotActionRequest(VoiceRequest):
    bot_id: str = Field(min_length=1, max_length=32, pattern=r'^[a-z][a-z0-9-]{0,31}$')
    action: str = Field(min_length=1, max_length=32, pattern=r'^[a-z][a-z0-9-]{0,31}$')

class BotRoomRequest(VoiceRequest):
    bot_id: str = Field(min_length=1, max_length=32, pattern=r'^[a-z][a-z0-9-]{0,31}$')

class BotStartRequest(BotRoomRequest):
    announcement_event_id: str = Field(min_length=2, max_length=255)

consumed_bot_announcements: dict[str, float] = {}

def base64url(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')

def create_livekit_token(user_id, device_id, matrix_room_id, display_name=''):
    now = int(time.time())
    # Avoid exposing room IDs or user IDs to the media server directly.
    room = 'matrix_' + hashlib.sha256(matrix_room_id.encode()).hexdigest()
    identity = 'device_' + hashlib.sha256((user_id+'\0'+device_id).encode()).hexdigest()
    safe_name = ''.join(ch for ch in str(display_name).strip() if ord(ch) >= 32 and ord(ch) != 127)[:48]
    if not safe_name:
        safe_name = user_id.split(':', 1)[0].removeprefix('@')[:48] or 'ChitoTalk user'
    payload = {'iss':LK_KEY, 'sub':identity, 'name':safe_name, 'nbf':now-5, 'exp':now+120,
               'video':{'roomJoin':True, 'room':room, 'canPublish':True, 'canSubscribe':True,
                        'canPublishData':False, 'canPublishSources':['microphone'],
                        'roomAdmin':False, 'roomRecord':False}}
    first = base64url(json.dumps({'alg':'HS256','typ':'JWT'},separators=(',',':')).encode())
    second = base64url(json.dumps(payload,separators=(',',':')).encode())
    unsigned = first+'.'+second
    signature = hmac.new(LK_SECRET.encode(),unsigned.encode(),hashlib.sha256).digest()
    return unsigned+'.'+base64url(signature)

def signed_livekit_token(payload):
    first = base64url(json.dumps({'alg':'HS256','typ':'JWT'},separators=(',',':')).encode())
    second = base64url(json.dumps(payload,separators=(',',':')).encode())
    unsigned = first+'.'+second
    signature = hmac.new(LK_SECRET.encode(),unsigned.encode(),hashlib.sha256).digest()
    return unsigned+'.'+base64url(signature)

def livekit_room_name(matrix_room_id):
    return 'matrix_' + hashlib.sha256(matrix_room_id.encode()).hexdigest()

def livekit_bot_identity(bot_id, room_name):
    return bot_identity(bot_id, room_name)

def create_bot_token(room_name, manifest: BotManifest):
    now = int(time.time())
    can_publish_audio = 'audio.publish' in manifest.capabilities
    payload = {
        'iss': LK_KEY,
        'sub': livekit_bot_identity(manifest.id, room_name),
        'name': manifest.name,
        'nbf': now - 5,
        'exp': now + 120,
        'video': {
            'roomJoin': True,
            'room': room_name,
            'canPublish': can_publish_audio,
            'canSubscribe': False,
            'canPublishData': False,
            'canPublishSources': ['microphone'] if can_publish_audio else [],
            'roomAdmin': False,
            'roomRecord': False,
        },
    }
    return signed_livekit_token(payload)

def create_turn_ice_servers(user_id, device_id):
    if not TURN_AUTH_SECRET or not TURN_DOMAIN:
        return []
    # Coturn REST credentials expire after ten minutes. The username contains
    # no Matrix identifier; its suffix is a one-way device-scoped digest.
    expires = int(time.time()) + 600
    username = f'{expires}:{hashlib.sha256((user_id + chr(0) + device_id).encode()).hexdigest()[:24]}'
    password = base64.b64encode(hmac.new(TURN_AUTH_SECRET.encode(), username.encode(), hashlib.sha1).digest()).decode('ascii')
    return [{
        'urls': [
            f'turn:{TURN_DOMAIN}:3478?transport=udp',
            f'turns:{TURN_DOMAIN}:{TURN_TLS_PORT}?transport=tcp',
        ],
        'username': username,
        'credential': password,
    }]

def create_room_admin_token(room_name):
    now = int(time.time())
    return signed_livekit_token({
        'iss': LK_KEY,
        'sub': 'chitotalk_voice_control',
        'nbf': now - 5,
        'exp': now + 60,
        'video': {'roomAdmin': True, 'room': room_name},
    })

def bot_service_enabled():
    return bool(BOT_SERVICE_URL and BOT_INTERNAL_SECRET and LK_INTERNAL_URL)

async def room_control_request(room_name, method, body):
    if not LK_INTERNAL_URL:
        raise HTTPException(503, 'Voice control unavailable')
    token = create_room_admin_token(room_name)
    try:
        async with httpx.AsyncClient(base_url=LK_INTERNAL_URL, timeout=4, follow_redirects=False, trust_env=False) as client:
            response = await client.post(
                f'/twirp/livekit.RoomService/{method}',
                headers={'Authorization': 'Bearer ' + token},
                json=body,
            )
    except httpx.RequestError:
        raise HTTPException(503, 'Voice control unavailable')
    if response.status_code == 401 or response.status_code == 403:
        raise HTTPException(503, 'Voice control authorization unavailable')
    return response

async def require_voice_participant(room_name, user_id, device_id):
    response = await room_control_request(room_name, 'ListParticipants', {'room': room_name})
    if response.status_code != 200:
        raise HTTPException(503, 'Voice room is unavailable')
    try:
        participants = response.json().get('participants', [])
    except (ValueError, AttributeError):
        raise HTTPException(503, 'Voice room state unavailable')
    identity = 'device_' + hashlib.sha256((user_id+'\0'+device_id).encode()).hexdigest()
    if not any(isinstance(participant, dict) and participant.get('identity') == identity for participant in participants):
        raise HTTPException(403, 'Join the voice room before starting a bot')

async def internal_bot_request(path, payload):
    if not bot_service_enabled():
        raise HTTPException(503, 'Server voice-bot runtime is not configured')
    headers = {'Authorization': 'Bearer ' + BOT_INTERNAL_SECRET}
    try:
        async with httpx.AsyncClient(base_url=BOT_SERVICE_URL, timeout=6, follow_redirects=False, trust_env=False) as client:
            response = await client.post(path, headers=headers, json=payload)
    except httpx.RequestError:
        raise HTTPException(503, 'Server voice-bot runtime unavailable')
    if response.status_code >= 400:
        raise HTTPException(503, 'Server voice-bot request failed')
    try:
        return response.json()
    except ValueError:
        raise HTTPException(503, 'Server voice-bot response invalid')

async def stop_bot_and_revoke(room_name, bot_id):
    manifest = get_bot(bot_id)
    identity = livekit_bot_identity(manifest.id, room_name)
    bot_stopped = False
    try:
        result = await internal_bot_request('/internal/stop', {'room': room_name, 'bot_id': manifest.id})
        bot_stopped = bool(result.get('stopped'))
    except HTTPException:
        pass
    response = await room_control_request(room_name, 'RemoveParticipant', {'room': room_name, 'identity': identity})
    if response.status_code == 200 or response.status_code == 404:
        return True
    if bot_stopped:
        return True
    raise HTTPException(503, 'Server voice-bot stop could not be confirmed')

async def authorize_matrix_room(room_id, authorization):
    if not authorization or not authorization.startswith('Bearer '):
        raise HTTPException(401,'Matrix access token required')
    token = authorization[7:]
    if not token or len(token)>4096 or any(c.isspace() for c in token):
        raise HTTPException(401,'Invalid access token')
    if not re.fullmatch(r'!(?:[A-Za-z0-9_-]{43}|[^:\s]+:[^\s]+)', room_id) or any(ord(c) < 33 for c in room_id):
        raise HTTPException(422,'Invalid Matrix room ID')
    headers={'Authorization':'Bearer '+token}
    room_path=quote(room_id, safe='')
    transport = getattr(app.state, 'matrix_transport', None) # test injection only
    try:
        async with httpx.AsyncClient(base_url=MATRIX_BASE,timeout=5,follow_redirects=False,transport=transport,trust_env=False) as client:
            me=await client.get('/_matrix/client/v3/account/whoami',headers=headers)
            if me.status_code in (401,403):
                raise HTTPException(401,'Invalid Matrix access token')
            if me.status_code != 200:
                raise HTTPException(503,'Matrix authorization unavailable')
            identity=me.json()
            if not isinstance(identity, dict):
                raise HTTPException(503,'Matrix authorization unavailable')
            user_id=identity.get('user_id')
            device_id=identity.get('device_id')
            if not isinstance(user_id,str) or not user_id.startswith('@') or not isinstance(device_id,str) or not device_id:
                raise HTTPException(403,'A registered Matrix device is required')
            members=await client.get(f'/_matrix/client/v3/rooms/{room_path}/joined_members',headers=headers)
            if members.status_code in (401,403,404):
                raise HTTPException(403,'Not a member of this room')
            if members.status_code != 200:
                raise HTTPException(503,'Matrix membership unavailable')
            member_data=members.json()
            if not isinstance(member_data,dict):
                raise HTTPException(503,'Matrix membership unavailable')
            joined=member_data.get('joined')
            if not isinstance(joined,dict) or user_id not in joined:
                raise HTTPException(403,'Not a member of this room')
            rules=await client.get(f'/_matrix/client/v3/rooms/{room_path}/state/m.room.join_rules',headers=headers)
            if rules.status_code in (401,403,404):
                raise HTTPException(403,'An invite-only Matrix room is required')
            if rules.status_code != 200:
                raise HTTPException(503,'Matrix room state unavailable')
            rule_data=rules.json()
            if not isinstance(rule_data,dict):
                raise HTTPException(503,'Matrix room state unavailable')
            if rule_data.get('join_rule') != 'invite':
                raise HTTPException(403,'An invite-only Matrix room is required')
    except (httpx.RequestError, ValueError, TypeError):
        raise HTTPException(503,'Matrix authorization unavailable')
    return user_id, device_id, room_id, token

async def verify_bot_announcement(room_id, event_id, token, user_id, bot_id):
    if not event_id.startswith('$') or any(ord(c)<33 for c in event_id):
        raise HTTPException(422, 'Room announcement required')
    headers = {'Authorization': 'Bearer ' + token}
    room_path = quote(room_id, safe='')
    event_path = quote(event_id, safe='')
    transport = getattr(app.state, 'matrix_transport', None)
    try:
        async with httpx.AsyncClient(base_url=MATRIX_BASE, timeout=5, follow_redirects=False, transport=transport, trust_env=False) as client:
            response = await client.get(f'/_matrix/client/v3/rooms/{room_path}/event/{event_path}', headers=headers)
    except httpx.RequestError:
        raise HTTPException(503, 'Matrix announcement check unavailable')
    if response.status_code in (401, 403, 404):
        raise HTTPException(403, 'A recent room announcement is required')
    if response.status_code != 200:
        raise HTTPException(503, 'Matrix announcement check unavailable')
    try:
        event = response.json()
    except ValueError:
        raise HTTPException(503, 'Matrix announcement check unavailable')
    now_ms = int(time.time() * 1000)
    timestamp = event.get('origin_server_ts') if isinstance(event, dict) else None
    content = event.get('content') if isinstance(event, dict) else None
    if (not isinstance(event, dict) or event.get('event_id') != event_id or event.get('room_id') != room_id
            or event.get('sender') != user_id or event.get('type') != 'm.room.message'
            or not isinstance(content, dict) or content.get('msgtype') != 'm.notice'
            or content.get('org.chitotalk.bot_id') != bot_id
            or content.get('org.chitotalk.action') != 'start'
            or not isinstance(content.get('body'), str) or not content.get('body').strip()
            or not isinstance(timestamp, int) or timestamp > now_ms + 5000 or now_ms - timestamp > 120_000):
        raise HTTPException(403, 'A recent room announcement is required')
    expired = [used for used, deadline in consumed_bot_announcements.items() if deadline <= time.monotonic()]
    for used in expired:
        consumed_bot_announcements.pop(used, None)
    if event_id in consumed_bot_announcements:
        raise HTTPException(409, 'Room announcement already used')
    if len(consumed_bot_announcements) >= 4096:
        raise HTTPException(503, 'Announcement capacity unavailable')
    consumed_bot_announcements[event_id] = time.monotonic() + 120

@app.get('/api/health')
def health():
    # Process liveness only; this does not guarantee homeserver or voice availability.
    return {'status':'ok'}

@app.post('/api/auth/register', status_code=201)
async def register(data: SignupRequest):
    # Public signup uses Synapse's registration shared secret only on the server.
    # No invitation code is required; old desktop invite_code values are ignored.
    try:
        password_bytes = data.password.encode('utf-8')
    except UnicodeError:
        raise HTTPException(422, 'Invalid request')
    if not re.fullmatch(r'[a-z][a-z0-9._-]{2,23}', data.username):
        raise HTTPException(422, 'Invalid request')
    name = data.display_name.strip()
    if not name or any(ord(c) < 32 or ord(c) == 127 for c in name):
        raise HTTPException(422, 'Invalid request')
    if '\x00' in data.password or len(password_bytes) > 512:
        raise HTTPException(422, 'Invalid request')

    transport = getattr(app.state, 'matrix_transport', None)
    try:
        async with httpx.AsyncClient(
            base_url=MATRIX_BASE,
            timeout=10,
            follow_redirects=False,
            transport=transport,
            trust_env=False,
        ) as client:
            nonce_response = await client.get('/_synapse/admin/v1/register')
            if nonce_response.status_code != 200:
                logger.warning(
                    'Synapse registration nonce endpoint returned HTTP %s',
                    nonce_response.status_code,
                )
                raise HTTPException(503, 'Registration service is temporarily unavailable')
            nonce_data = nonce_response.json()
            nonce = nonce_data.get('nonce') if isinstance(nonce_data, dict) else None
            if not isinstance(nonce, str) or not nonce or len(nonce) > 512 or '\x00' in nonce:
                logger.warning('Synapse returned an invalid registration nonce')
                raise HTTPException(503, 'Registration service is temporarily unavailable')

            message = (nonce + '\x00' + data.username + '\x00' + data.password + '\x00notadmin').encode('utf-8')
            mac = hmac.new(REGISTRATION_SECRET.encode('utf-8'), message, hashlib.sha1).hexdigest()
            result = await client.post('/_synapse/admin/v1/register', json={
                'nonce': nonce,
                'username': data.username,
                'displayname': name,
                'password': data.password,
                'admin': False,
                'mac': mac,
            })

            if result.status_code not in (200, 201):
                try:
                    synapse_error = result.json()
                except (ValueError, TypeError):
                    synapse_error = {}
                errcode = synapse_error.get('errcode') if isinstance(synapse_error, dict) else None

                if errcode == 'M_USER_IN_USE':
                    raise HTTPException(409, 'Username already exists')
                if errcode == 'M_INVALID_USERNAME':
                    raise HTTPException(422, 'Invalid username')
                if errcode == 'M_INVALID_PASSWORD':
                    raise HTTPException(422, 'Invalid password')
                if result.status_code in (400, 409):
                    logger.info('Synapse rejected signup with error code %s', errcode or 'unknown')
                    raise HTTPException(409, 'Unable to register')

                logger.warning('Synapse registration returned HTTP %s', result.status_code)
                raise HTTPException(503, 'Registration service is temporarily unavailable')
    except HTTPException:
        raise
    except httpx.RequestError as exc:
        logger.warning('Synapse registration request failed (%s)', type(exc).__name__)
        raise HTTPException(503, 'Registration service is temporarily unavailable')
    except (ValueError, TypeError, UnicodeError) as exc:
        logger.warning('Synapse registration response was invalid (%s)', type(exc).__name__)
        raise HTTPException(503, 'Registration service is temporarily unavailable')

    return {'ok': True}

@app.post('/api/voice/token')
async def voice_token(data: VoiceRequest, authorization: str | None = Header(default=None)):
    user_id, device_id, room_id, _ = await authorize_matrix_room(data.room_id, authorization)
    return {'url': LK_URL, 'token': create_livekit_token(user_id,device_id,room_id,data.display_name),
            'ice_servers': create_turn_ice_servers(user_id, device_id)}

@app.post('/api/voice/bots/catalog')
async def voice_bot_catalog(data: VoiceRequest, authorization: str | None = Header(default=None)):
    await authorize_matrix_room(data.room_id, authorization)
    return {'bots': [manifest_payload(bot) for bot in BOT_REGISTRY.values()]}

@app.post('/api/voice/bots/{bot_id}/start')
async def start_registered_bot(bot_id: str, data: BotStartRequest, authorization: str | None = Header(default=None)):
    if data.bot_id != bot_id:
        raise HTTPException(422, 'Bot identifier mismatch')
    try:
        manifest = get_bot(bot_id)
    except KeyError:
        raise HTTPException(404, 'Bot is not registered')
    user_id, device_id, room_id, matrix_token = await authorize_matrix_room(data.room_id, authorization)
    room_name = livekit_room_name(room_id)
    await require_voice_participant(room_name, user_id, device_id)
    await verify_bot_announcement(room_id, data.announcement_event_id, matrix_token, user_id, bot_id)
    payload = {
        'room': room_name,
        'bot_id': manifest.id,
        'identity': livekit_bot_identity(manifest.id, room_name),
        'url': LK_INTERNAL_URL.replace('http://', 'ws://', 1).replace('https://', 'wss://', 1),
        'token': create_bot_token(room_name, manifest),
    }
    return await internal_bot_request('/internal/start', payload)

@app.post('/api/voice/bots/{bot_id}/stop')
async def stop_registered_bot(bot_id: str, data: BotRoomRequest, authorization: str | None = Header(default=None)):
    if data.bot_id != bot_id:
        raise HTTPException(422, 'Bot identifier mismatch')
    try:
        get_bot(bot_id)
    except KeyError:
        raise HTTPException(404, 'Bot is not registered')
    _, _, room_id, _ = await authorize_matrix_room(data.room_id, authorization)
    return {'stopped': await stop_bot_and_revoke(livekit_room_name(room_id), bot_id)}

@app.post('/api/voice/bots/{bot_id}/heartbeat')
async def registered_bot_heartbeat(bot_id: str, data: BotRoomRequest, authorization: str | None = Header(default=None)):
    if data.bot_id != bot_id:
        raise HTTPException(422, 'Bot identifier mismatch')
    try:
        get_bot(bot_id)
    except KeyError:
        raise HTTPException(404, 'Bot is not registered')
    user_id, device_id, room_id, _ = await authorize_matrix_room(data.room_id, authorization)
    room_name = livekit_room_name(room_id)
    try:
        await require_voice_participant(room_name, user_id, device_id)
    except HTTPException as exc:
        if exc.status_code == 403:
            await stop_bot_and_revoke(room_name, bot_id)
            return {'active': False}
        raise
    result = await internal_bot_request('/internal/heartbeat', {'room': room_name, 'bot_id': bot_id})
    if not result.get('active'):
        await stop_bot_and_revoke(room_name, bot_id)
    return {'active': bool(result.get('active'))}

@app.post('/api/voice/bots/{bot_id}/action')
async def invoke_registered_bot(bot_id: str, data: VoiceBotActionRequest, authorization: str | None = Header(default=None)):
    if data.bot_id != bot_id:
        raise HTTPException(422, 'Bot identifier mismatch')
    try:
        manifest = get_bot(bot_id)
    except KeyError:
        raise HTTPException(404, 'Bot is not registered')
    if data.action not in {action.id for action in manifest.actions}:
        raise HTTPException(422, 'Action is not declared by this bot')
    user_id, device_id, room_id, _ = await authorize_matrix_room(data.room_id, authorization)
    room_name = livekit_room_name(room_id)
    await require_voice_participant(room_name, user_id, device_id)
    return await internal_bot_request('/internal/action', {'room': room_name, 'bot_id': bot_id, 'action': data.action})
