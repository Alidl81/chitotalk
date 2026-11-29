"""Authorization boundary contract using a simulated Matrix homeserver.

This verifies authorization decisions; it does not test a real homeserver,
LiveKit, media encryption, browser devices, or the deployment environment.
"""
import base64
import hashlib
import hmac
import json
import os
import unittest

os.environ.update(CHITOTALK_PUBLIC_ORIGIN='http://localhost:8000', MATRIX_BASE_URL='http://matrix.internal:8008', LIVEKIT_API_KEY='test-key', LIVEKIT_API_SECRET='s' * 32, LIVEKIT_PUBLIC_URL='ws://localhost:7880')
import httpx
from fastapi.testclient import TestClient
from backend import app as backend

ROOM = '!room:example.org'
USER = '@alice:example.org'

class MatrixVoiceContract(unittest.TestCase):
    def setUp(self):
        self.mode = 'good'
        self.requests = []
        def handle(request):
            self.requests.append(request)
            if self.mode == 'offline':
                raise httpx.ConnectError('offline', request=request)
            if request.headers.get('authorization') != 'Bearer matrix-test-token':
                return httpx.Response(401, json={})
            if request.url.path.endswith('/account/whoami'):
                if self.mode == 'unauthorized': return httpx.Response(401, json={})
                if self.mode == 'missing_device': return httpx.Response(200, json={'user_id':USER})
                if self.mode == 'malformed': return httpx.Response(200, json=[])
                return httpx.Response(200, json={'user_id':USER,'device_id':'ALICEDEVICE'})
            if request.url.path.endswith('/joined_members'):
                if self.mode == 'not_member': return httpx.Response(200, json={'joined':{}})
                if self.mode == 'membership_denied': return httpx.Response(403, json={})
                return httpx.Response(200, json={'joined':{USER:{}}})
            if request.url.path.endswith('/state/m.room.join_rules'):
                if self.mode == 'public_room': return httpx.Response(200,json={'join_rule':'public'})
                return httpx.Response(200,json={'join_rule':'invite'})
            if request.url.path.endswith('/state/m.room.encryption'):
                if self.mode == 'plaintext_room': return httpx.Response(404,json={})
                return httpx.Response(200,json={'algorithm':'m.megolm.v1.aes-sha2'})
            return httpx.Response(404,json={})
        backend.app.state.matrix_transport = httpx.MockTransport(handle)
        self.client=TestClient(backend.app)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None,None,None)
        del backend.app.state.matrix_transport

    def issue(self, *, room=ROOM, token='matrix-test-token', origin='http://localhost:8000'):
        return self.client.post('/api/voice/token',headers={'Origin':origin,'Authorization':'Bearer '+token},json={'room_id':room})

    def test_valid_member_receives_room_scoped_signed_short_lived_token(self):
        response=self.issue()
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(len(self.requests),4)
        head, body, sig=response.json()['token'].split('.')
        expected=base64.urlsafe_b64encode(hmac.new(b's'*32,f'{head}.{body}'.encode(),hashlib.sha256).digest()).rstrip(b'=').decode()
        self.assertTrue(hmac.compare_digest(sig,expected))
        payload=json.loads(base64.urlsafe_b64decode(body+'='*(-len(body)%4)))
        self.assertEqual(payload['video']['room'],'matrix_'+hashlib.sha256(ROOM.encode()).hexdigest())
        self.assertEqual(payload['video']['canPublishSources'],['microphone'])
        self.assertLessEqual(payload['exp']-payload['nbf'],125)
        self.assertNotIn('matrix-test-token',response.text)

    def test_denied_conditions_never_issue_tokens(self):
        for mode,expected in [('unauthorized',401),('missing_device',403),('not_member',403),('membership_denied',403),('plaintext_room',403),('public_room',403),('offline',503),('malformed',503)]:
            with self.subTest(mode=mode):
                self.mode=mode
                r=self.issue()
                self.assertEqual(r.status_code,expected,r.text)
                self.assertNotIn('token',r.json())

    def test_wrong_origin_and_bad_room_are_rejected_before_contacting_matrix(self):
        self.assertEqual(self.issue(origin='https://attacker.example').status_code,403)
        self.assertEqual(self.issue(room='not-a-matrix-room').status_code,422)
        self.assertEqual(len(self.requests),0)

if __name__=='__main__': unittest.main()
