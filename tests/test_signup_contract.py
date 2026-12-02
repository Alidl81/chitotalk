"""Public signup contract: invitation codes are optional legacy input only."""
import hashlib
import hmac
import json
import os
import unittest

os.environ.update(
    CHITOTALK_PUBLIC_ORIGIN='http://localhost:8000',
    MATRIX_BASE_URL='http://matrix.internal:8008',
    LIVEKIT_API_KEY='test-key',
    LIVEKIT_API_SECRET='s' * 32,
    LIVEKIT_PUBLIC_URL='ws://localhost:7880',
    SYNAPSE_REGISTRATION_SECRET='r' * 64,
)

import httpx
from fastapi.testclient import TestClient
from backend import app as backend


class PublicSignupContract(unittest.TestCase):
    def setUp(self):
        self.requests = []

        def handle(request):
            self.requests.append(request)
            if request.method == 'GET' and request.url.path == '/_synapse/admin/v1/register':
                return httpx.Response(200, json={'nonce': 'signup-test-nonce'})
            if request.method == 'POST' and request.url.path == '/_synapse/admin/v1/register':
                body = json.loads(request.content)
                message = (
                    b'signup-test-nonce\x00'
                    + body.get('username', '').encode()
                    + b'\x00'
                    + body.get('password', '').encode()
                    + b'\x00notadmin'
                )
                expected = hmac.new(('r' * 64).encode(), message, hashlib.sha1).hexdigest()
                if (body.get('mac') != expected or body.get('admin') is not False
                        or body.get('displayname') != 'Alice'):
                    return httpx.Response(403, json={})
                if body.get('username') == 'existing':
                    return httpx.Response(400, json={'errcode': 'M_USER_IN_USE', 'error': 'User already exists'})
                return httpx.Response(200, json={'access_token': 'must-not-leak'})
            return httpx.Response(404, json={})

        backend.app.state.matrix_transport = httpx.MockTransport(handle)
        self.client = TestClient(backend.app)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        del backend.app.state.matrix_transport

    def signup(self, extra=None):
        payload = {
            'username': 'alice',
            'display_name': 'Alice',
            'password': 'correct-horse-battery',
        }
        if extra:
            payload.update(extra)
        return self.client.post(
            '/api/auth/register',
            headers={'Origin': 'http://localhost:8000'},
            json=payload,
        )

    def test_registration_succeeds_without_invitation_code(self):
        response = self.signup()
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json(), {'ok': True})
        self.assertNotIn('must-not-leak', response.text)
        self.assertEqual([request.method for request in self.requests], ['GET', 'POST'])


    def test_duplicate_username_returns_conflict(self):
        response = self.signup({'username': 'existing'})
        self.assertEqual(response.status_code, 409, response.text)

    def test_old_desktop_invite_field_is_accepted_but_ignored(self):
        for legacy_value in ('', 'an-old-code', 'a-wrong-code'):
            with self.subTest(legacy_value=legacy_value):
                response = self.signup({'invite_code': legacy_value})
                self.assertEqual(response.status_code, 201, response.text)

    def test_signup_config_does_not_depend_on_a_shared_invite_code(self):
        self.assertFalse(hasattr(backend, 'SIGNUP_CODE'))
        backend.validate_config()


if __name__ == '__main__':
    unittest.main()
