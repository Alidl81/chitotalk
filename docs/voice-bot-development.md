# Voice bot development

ChitoTalk's small, reviewed voice-bot framework lets a member add a registered bot to a room. The framework is audio-only and publish-only. It does not load uploaded code, install arbitrary packages, subscribe to other participants, publish data, record rooms, or administer rooms.

## Current contract

- Every bot has an entry in `backend/bot_contract.py` with its name, description, allowed capabilities, and fixed actions.
- Each entry has one reviewed implementation in `backend/bot_service.py`; the service checks the registry at startup.
- A bot has a separate visible identity per voice room and a short-lived token with `canSubscribe=false`, `canPublishData=false`, no room administration, and no recording permission.
- The current `soundboard` demo publishes two generated tones. Local user clips stay on the user's device.
- A bot can publish into the call but cannot hear other people through this framework. The VPS still handles normal call media as part of operating the service.

This is not a public bot marketplace. Do not accept bot source code, URLs, or package names from users. Adding executable server code changes the trusted codebase and requires review of code, dependencies, permissions, and resource limits.

## Add a reviewed bot

1. Add a `BotManifest` entry in `backend/bot_contract.py` using a stable lowercase ID, a short user-facing description, supported capabilities, and a small fixed list of actions.
2. Implement a matching adapter in `backend/bot_service.py`. Keep it publish-only, validate actions, bound CPU, memory, duration, and request rate, and release queued frames and resources when the session stops.
3. Register the adapter under the same ID. Startup validation rejects mismatched manifest and adapter maps.
4. Add narrowly scoped UI actions where needed. Never accept arbitrary command strings or external URLs.
5. Review token claims, action validation, rate limits, cleanup, and failure behavior. Verify the sound is heard by room members and the bot cannot subscribe to their audio.

| Capability | Meaning | Available |
|---|---|---|
| `audio.publish` | Send audio to the room | Yes |
| `soundboard.trigger` | Play a bounded sound effect | Yes |
| `audio.subscribe` | Receive other participants' audio | No |
| `data.publish` / `data.subscribe` | Send or receive room data | No |
| `room.admin` / `room.record` | Control or record a room | No |

## Music bot boundary

The registry provides a place for a future music bot, but music playback is not implemented. A future adapter needs an explicitly reviewed audio source and provider-specific legal and technical review. It must remain visible, publish-only, session-limited, and stoppable. Do not give it arbitrary URLs or the ability to hear other participants without a separate design review.
