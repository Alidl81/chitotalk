"""Voice-bot manifest checks; executable plugins are never accepted at runtime."""
import base64
import hashlib
import hmac
import json
import os
import time
import unittest

os.environ.update(
    CHITOTALK_PUBLIC_ORIGIN='http://localhost:8000',
    MATRIX_BASE_URL='http://matrix.internal:8008',
    LIVEKIT_API_KEY='test-key',
    LIVEKIT_API_SECRET='s' * 32,
    LIVEKIT_PUBLIC_URL='ws://localhost:7880',
    CHITOTALK_SIGNUP_CODE='c' * 48,
    SYNAPSE_REGISTRATION_SECRET='r' * 64,
)
from backend import app as backend
from backend.bot_contract import (
    BOT_REGISTRY,
    BotAction,
    BotManifest,
    FORBIDDEN_CAPABILITIES,
    SUPPORTED_CAPABILITIES,
    bot_identity,
    manifest_payload,
    validate_registry,
)


ROOM = 'matrix_' + 'a' * 64


class VoiceBotContract(unittest.TestCase):
    def test_registered_bots_follow_publish_only_contract(self):
        self.assertIn('soundboard', BOT_REGISTRY)
        for bot_id, manifest in BOT_REGISTRY.items():
            with self.subTest(bot_id=bot_id):
                manifest.validate()
                self.assertIn('audio.publish', manifest.capabilities)
                self.assertLessEqual(manifest.capabilities, SUPPORTED_CAPABILITIES)
                self.assertTrue(manifest.capabilities.isdisjoint(FORBIDDEN_CAPABILITIES))
                self.assertEqual(set(manifest_payload(manifest)), {
                    'id', 'name', 'summary', 'capabilities', 'actions',
                })

    def test_manifest_rejects_subscribe_and_record_capabilities(self):
        for capability in ('audio.subscribe', 'data.subscribe', 'room.record'):
            with self.subTest(capability=capability):
                manifest = BotManifest(
                    id='example',
                    name='Example',
                    summary='A reviewed example bot.',
                    capabilities=frozenset({'audio.publish', capability}),
                    actions=(),
                )
                with self.assertRaises(ValueError):
                    manifest.validate()

    def test_manifest_rejects_actions_outside_granted_capabilities(self):
        manifest = BotManifest(
            id='example',
            name='Example',
            summary='A reviewed example bot.',
            capabilities=frozenset({'audio.publish'}),
            actions=(BotAction('play', 'Play', 'soundboard.trigger'),),
        )
        with self.assertRaises(ValueError):
            manifest.validate()

    def test_identity_is_scoped_to_registered_bot_and_voice_room(self):
        self.assertEqual(bot_identity('soundboard', ROOM), 'bot_soundboard_' + 'a' * 64)
        with self.assertRaises(KeyError):
            bot_identity('not-registered', ROOM)
        with self.assertRaises(ValueError):
            bot_identity('soundboard', 'matrix_not-a-room-hash')

    def test_manifest_and_adapter_registries_must_match(self):
        validate_registry(BOT_REGISTRY, BOT_REGISTRY)
        with self.assertRaises(ValueError):
            validate_registry(BOT_REGISTRY, {})

    def test_livekit_bot_token_is_room_scoped_and_publish_only(self):
        token = backend.create_bot_token(ROOM, BOT_REGISTRY['soundboard'])
        head, body, signature = token.split('.')
        expected = base64.urlsafe_b64encode(
            hmac.new(b's' * 32, f'{head}.{body}'.encode(), hashlib.sha256).digest()
        ).rstrip(b'=').decode()
        self.assertTrue(hmac.compare_digest(signature, expected))
        payload = json.loads(base64.urlsafe_b64decode(body + '=' * (-len(body) % 4)))
        self.assertEqual(payload['video']['room'], ROOM)
        self.assertFalse(payload['video']['canSubscribe'])
        self.assertFalse(payload['video']['canPublishData'])
        self.assertFalse(payload['video']['roomAdmin'])
        self.assertFalse(payload['video']['roomRecord'])
        self.assertEqual(payload['video']['canPublishSources'], ['microphone'])

    def test_turn_credentials_are_short_lived_and_device_scoped(self):
        previous = (backend.TURN_AUTH_SECRET, backend.TURN_DOMAIN, backend.TURN_TLS_PORT)
        backend.TURN_AUTH_SECRET = 't' * 32
        backend.TURN_DOMAIN = 'voice.example.org'
        backend.TURN_TLS_PORT = 5349
        try:
            before = int(time.time())
            result = backend.create_turn_ice_servers('@alice:example.org', 'DEVICE1')
            after = int(time.time())
        finally:
            backend.TURN_AUTH_SECRET, backend.TURN_DOMAIN, backend.TURN_TLS_PORT = previous
        self.assertEqual(len(result), 1)
        server = result[0]
        expiry, suffix = server['username'].split(':', 1)
        self.assertTrue(before + 600 <= int(expiry) <= after + 600)
        self.assertEqual(suffix, hashlib.sha256(b'@alice:example.org\0DEVICE1').hexdigest()[:24])
        expected_password = base64.b64encode(
            hmac.new(b't' * 32, server['username'].encode(), hashlib.sha1).digest()
        ).decode()
        self.assertEqual(server['credential'], expected_password)
        self.assertEqual(server['urls'], [
            'turn:voice.example.org:3478?transport=udp',
            'turns:voice.example.org:5349?transport=tcp',
        ])


if __name__ == '__main__':
    unittest.main()
