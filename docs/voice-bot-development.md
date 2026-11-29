# Voice bot development contract

ChitoTalk has a small, reviewed server-bot framework. A bot can join a voice room only after a room member explicitly adds it. The current framework is intentionally audio-only and publish-only. It does not load uploaded code, install arbitrary packages, subscribe to other participants, publish data, record rooms, or administer rooms.

## What is available now

- The catalog and action UI are manifest-driven. Every listed bot declares its identity, summary, allowed capabilities, and action IDs in `backend/bot_contract.py`.
- A matching implementation is registered in `backend/bot_service.py`. The service checks at startup that each manifest has exactly one adapter and that no adapter exists without a manifest.
- A bot gets a separate LiveKit identity for each voice room and a short-lived token with `canSubscribe=false`, `canPublishData=false`, no room administration, and no recording permission. The RTC client also disables automatic subscriptions.
- The adapter runtime publishes audio frames only. It is not given an API to receive participants' audio.
- The initial bot is `soundboard`, which publishes two generated tones. User audio files and local soundboard clips stay on the user's device.
- The member who adds a server bot sees that it becomes a participant. The bot's runtime and the VPS operator can access the shared voice E2EE key while the bot is active. Therefore, a server bot is a trusted room participant and can publish audio, but it cannot hear other people through this framework.

This is not a public bot marketplace. Do not accept bot source code, URLs, or package names from users. Adding executable server code changes the trusted computing base and requires code review, dependency review, permission review, and a rebuild/redeploy.

## Add a reviewed bot

1. Add a `BotManifest` entry to `BOT_REGISTRY` in `backend/bot_contract.py`. Choose a stable lowercase ID, a short user-facing description, only supported capabilities, and a small fixed list of actions. Validate the manifest. Unsupported capabilities fail validation.
2. Implement a `BotAdapter` in `backend/bot_service.py`. Keep it publish-only. Validate every action against the manifest before doing work, bound CPU/memory/time, limit output duration and request frequency, and release queued frames and resources when the session stops.
3. Add the adapter under the same ID in `BOT_ADAPTERS`. Startup validation fails if the manifest and adapter maps do not match.
4. The room panel renders action IDs from the catalog. If the bot needs a custom control, add a typed, narrowly scoped UI action and corresponding server validation; never accept arbitrary command strings or external URLs.
5. Add contract tests for the manifest, allowed token claims, action validation, rate limits, session cleanup, and failure handling. Verify two real clients can hear the bot while the bot cannot subscribe, including after reconnect and stop.

The available capabilities are deliberately narrow:

| Capability | Meaning | Available now |
| --- | --- | --- |
| `audio.publish` | Publish audio to the room | Yes |
| `soundboard.trigger` | Trigger an action that emits a bounded sound effect | Yes |
| `audio.subscribe` | Receive another participant's audio | No; rejected |
| `data.publish` / `data.subscribe` | Send or receive room data | No; rejected |
| `room.admin` / `room.record` | Change room state or record participants | No; rejected |

## Music bot boundary

The registry and adapter interface provide a place to add a music bot later, but music playback is not implemented. A future bot would need an explicitly reviewed audio-source adapter and provider-specific legal/technical review. It must continue to use the same explicit add flow, visible participant identity, publish-only LiveKit token, session limits, and stop behavior. Any design that lets it subscribe to the room, store the room key, or fetch arbitrary user-supplied URLs needs a separate security decision and must not silently broaden this contract.

The current bot control service hands the room key to the server-side runtime because LiveKit audio E2EE must be produced by the bot. That makes the host trusted while the bot runs. The key is not retained in a database, but zeroization in a managed runtime cannot guarantee erasure from every copy, crash dump, swap, or process memory snapshot.
