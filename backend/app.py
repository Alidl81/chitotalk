"""Voice authorization service; Matrix is the identity and room authority.

No passwords, chat messages or encryption keys are handled by this service.
A Matrix access token is verified on each voice-token request. Every participant
in an encrypted Matrix room may join its associated LiveKit room.
"""
import base64
import hashlib
import hmac
import json
import os
import time
from urllib.parse import quote, urlparse

import httpx
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

ORIGIN = os.getenv('CHITOTALK_PUBLIC_ORIGIN', '').rstrip('/')
MATRIX_BASE = os.getenv('MATRIX_BASE_URL', '').rstrip('/')
LK_KEY = os.getenv('LIVEKIT_API_KEY', '')
LK_SECRET = os.getenv('LIVEKIT_API_SECRET', '')
LK_URL = os.getenv('LIVEKIT_PUBLIC_URL', '')

app = FastAPI(title='ChitoTalk voice authorization', docs_url=None, redoc_url=None, openapi_url=None)

def validate_config():
    if not all((ORIGIN, MATRIX_BASE, LK_KEY, LK_SECRET, LK_URL)):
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

@app.on_event('startup')
def startup():
    validate_config()

@app.middleware('http')
async def response_security(request: Request, call_next):
    if request.method not in ('GET', 'HEAD', 'OPTIONS') and request.headers.get('origin') != ORIGIN:
        return JSONResponse({'detail':'Origin rejected'}, status_code=403)
    response = await call_next(request)
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    return response

class VoiceRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    room_id: str = Field(min_length=4, max_length=255)

def base64url(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')

def create_livekit_token(user_id, device_id, matrix_room_id):
    now = int(time.time())
    # Avoid exposing room IDs or user IDs to the media server directly.
    room = 'matrix_' + hashlib.sha256(matrix_room_id.encode()).hexdigest()
    identity = 'device_' + hashlib.sha256((user_id+'\0'+device_id).encode()).hexdigest()
    payload = {'iss':LK_KEY, 'sub':identity, 'nbf':now-5, 'exp':now+120,
               'video':{'roomJoin':True, 'room':room, 'canPublish':True, 'canSubscribe':True,
                        'canPublishData':False, 'canPublishSources':['microphone'],
                        'roomAdmin':False, 'roomRecord':False}}
    first = base64url(json.dumps({'alg':'HS256','typ':'JWT'},separators=(',',':')).encode())
    second = base64url(json.dumps(payload,separators=(',',':')).encode())
    unsigned = first+'.'+second
    signature = hmac.new(LK_SECRET.encode(),unsigned.encode(),hashlib.sha256).digest()
    return unsigned+'.'+base64url(signature)

@app.get('/api/health')
def health():
    # Process liveness only; this does not guarantee homeserver or voice availability.
    return {'status':'ok'}

@app.post('/api/voice/token')
async def voice_token(data: VoiceRequest, authorization: str | None = Header(default=None)):
    if not authorization or not authorization.startswith('Bearer '):
        raise HTTPException(401,'Matrix access token required')
    token = authorization[7:]
    if not token or len(token)>4096 or any(c.isspace() for c in token):
        raise HTTPException(401,'Invalid access token')
    room_id = data.room_id
    if not room_id.startswith('!') or ':' not in room_id or any(ord(c)<33 for c in room_id):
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
            encryption=await client.get(f'/_matrix/client/v3/rooms/{room_path}/state/m.room.encryption',headers=headers)
            if encryption.status_code in (401,403,404):
                raise HTTPException(403,'An encrypted Matrix room is required')
            if encryption.status_code != 200:
                raise HTTPException(503,'Matrix room state unavailable')
            encryption_data=encryption.json()
            if not isinstance(encryption_data,dict):
                raise HTTPException(503,'Matrix room state unavailable')
            if encryption_data.get('algorithm') != 'm.megolm.v1.aes-sha2':
                raise HTTPException(403,'An encrypted Matrix room is required')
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
    return {'url': LK_URL, 'token': create_livekit_token(user_id,device_id,room_id)}
