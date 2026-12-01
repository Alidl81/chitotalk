"""Code-defined voice-bot registry and least-privilege contract.

Registering a bot requires reviewed server code. The registry is not a dynamic
plugin loader and never accepts executable code, URLs, or media from clients.
Every server bot is publish-only: inbound media/data, room administration, and
recording are not capabilities the contract can grant.
"""
from __future__ import annotations

from dataclasses import dataclass
import re


BOT_ID_RE = re.compile(r'^[a-z][a-z0-9-]{0,31}$')
SUPPORTED_CAPABILITIES = frozenset({'audio.publish', 'soundboard.trigger'})
FORBIDDEN_CAPABILITIES = frozenset({
    'audio.subscribe', 'data.subscribe', 'data.publish', 'room.admin', 'room.record',
})


@dataclass(frozen=True)
class BotAction:
    id: str
    label: str
    capability: str


@dataclass(frozen=True)
class BotManifest:
    id: str
    name: str
    summary: str
    capabilities: frozenset[str]
    actions: tuple[BotAction, ...]

    def validate(self) -> None:
        if not BOT_ID_RE.fullmatch(self.id):
            raise ValueError(f'Invalid bot id: {self.id!r}')
        if not self.name or len(self.name) > 48 or not self.summary or len(self.summary) > 180:
            raise ValueError(f'Invalid bot display metadata for {self.id!r}')
        if self.capabilities & FORBIDDEN_CAPABILITIES:
            raise ValueError(f'Forbidden capability declared by {self.id!r}')
        if not self.capabilities <= SUPPORTED_CAPABILITIES:
            raise ValueError(f'Unsupported capability declared by {self.id!r}')
        if 'audio.publish' not in self.capabilities:
            raise ValueError(f'Server bots must publish audio: {self.id!r}')
        action_ids = set()
        for action in self.actions:
            if not re.fullmatch(r'[a-z][a-z0-9-]{0,31}', action.id) or action.id in action_ids:
                raise ValueError(f'Invalid or duplicate action in {self.id!r}')
            if not action.label or len(action.label) > 48:
                raise ValueError(f'Invalid action label in {self.id!r}')
            if action.capability not in self.capabilities:
                raise ValueError(f'Action capability not granted by {self.id!r}')
            action_ids.add(action.id)


BOT_REGISTRY: dict[str, BotManifest] = {
    'soundboard': BotManifest(
        id='soundboard',
        name='ChitoBot · Soundboard',
        summary='بات افکت صوتی داخلی که دو افکت کوتاه و ثابت منتشر می‌کند.',
        capabilities=frozenset({'audio.publish', 'soundboard.trigger'}),
        actions=(
            BotAction('welcome', 'افکت خوش‌آمد', 'soundboard.trigger'),
            BotAction('note', 'نت کوتاه', 'soundboard.trigger'),
        ),
    ),
}

for _manifest in BOT_REGISTRY.values():
    _manifest.validate()


def get_bot(bot_id: str) -> BotManifest:
    if not BOT_ID_RE.fullmatch(bot_id):
        raise KeyError(bot_id)
    return BOT_REGISTRY[bot_id]


def validate_registry(manifests: dict[str, BotManifest], adapter_ids=None) -> None:
    """Fail startup when a reviewed manifest and executable adapter diverge."""
    for bot_id, manifest in manifests.items():
        if bot_id != manifest.id:
            raise ValueError(f'Registry key does not match manifest id: {bot_id!r}')
        manifest.validate()
    if adapter_ids is not None and set(manifests) != set(adapter_ids):
        missing = sorted(set(manifests) - set(adapter_ids))
        unregistered = sorted(set(adapter_ids) - set(manifests))
        raise ValueError(f'Bot registry mismatch (missing adapters: {missing}; unregistered adapters: {unregistered})')


def bot_identity(bot_id: str, room_name: str) -> str:
    get_bot(bot_id)
    if not re.fullmatch(r'matrix_[a-f0-9]{64}', room_name):
        raise ValueError('Invalid LiveKit room name')
    return f'bot_{bot_id}_{room_name.removeprefix("matrix_")}'


def manifest_payload(manifest: BotManifest) -> dict:
    return {
        'id': manifest.id,
        'name': manifest.name,
        'summary': manifest.summary,
        'capabilities': sorted(manifest.capabilities),
        'actions': [{'id': action.id, 'label': action.label} for action in manifest.actions],
    }
