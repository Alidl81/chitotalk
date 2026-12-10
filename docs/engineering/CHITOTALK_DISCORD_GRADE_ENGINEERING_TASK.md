# CHITOTALK — DISCORD-GRADE REALTIME COMMUNICATION, VOICE/VIDEO, ANDROID, DESKTOP & WEB ENGINEERING

## 0. MISSION AND ENGINEERING STANDARD

Act as a Principal Software Architect, Realtime Systems Engineer,
WebRTC/Media Engineer, Matrix/Synapse Engineer, Android/Tauri Engineer,
Security Engineer, Performance Engineer, and DevOps/CI-CD Engineer.

Your task is to deeply audit and materially improve the existing
**ChitoTalk** product. The goal is a reliable, privacy-conscious,
Discord-inspired communication platform with a first-class web
application, desktop applications, and an Android application.

This is a production engineering assignment, not a superficial refactor.
Understand the current system, inspect the live server and every Git
branch, establish measurable baselines, design a compatible
architecture, implement the highest-value missing capabilities, test
them, document them, and deliver the builds.

**Do not rewrite the project from scratch. Do not replace working
infrastructure just because another technology is fashionable. Do not
claim features, security, performance gains, or tests that have not
actually been verified.**

Preserve the Persian-first RTL experience, the current user data, Matrix
text encryption, the existing web application, and all unrelated
services on the VPS.

------------------------------------------------------------------------

# PHASE 1 — SKILLS FIRST (MANDATORY)

**Do not modify application source code before completing this phase.**

Discover the Codex environment’s available skills, project instructions,
installed skills, and supported skill-installation mechanism.

Identify, install where available, activate, and read the most relevant
maintained skills for:

1.  Principal software architecture, modular design, and Clean
    Architecture.
2.  Tauri 2 desktop and Android development.
3.  Android SDK, Gradle, JDK, NDK, signing, permissions, and foreground
    services.
4.  LiveKit SFU, LiveKit JavaScript SDK, LiveKit Android SDK, and
    self-hosted deployment.
5.  WebRTC signaling, ICE, STUN, TURN, RTP/RTCP, Opus, simulcast,
    adaptive streaming, and screen capture.
6.  Matrix protocol, Synapse, matrix-js-sdk, Matrix Rust crypto, E2EE,
    and device/session security.
7.  FastAPI, Python async services, and API authorization.
8.  React, Vite, TypeScript/JavaScript performance, and browser media
    APIs.
9.  Realtime systems, WebSocket lifecycle, event delivery, reconnect,
    backpressure, and distributed state.
10. Cryptography, MLS concepts, media E2EE, secure key distribution, and
    security review.
11. PostgreSQL, database performance, migrations, and operational
    safety.
12. Docker Compose, Nginx, Coturn, Linux networking, firewall
    management, and TLS.
13. PWA, service workers, installability, offline behavior, and push
    notifications.
14. GitHub Actions, cross-platform build matrices, release artifacts,
    and signing.
15. OWASP, secure authentication, authorization, privacy, and threat
    modeling.
16. Playwright, integration testing, Android testing, k6/load testing,
    and WebRTC quality testing.
17. OpenTelemetry, structured logging, metrics, tracing, and incident
    investigation.

Skill requirements: - Discover before installing; reuse suitable
installed skills. - Prefer official, reputable, maintained sources. -
Read each skill’s instructions before relying on it. - Do not install
duplicates, irrelevant packages, or untrusted scripts. - Do not pollute
the repository with skill downloads unless the project convention
requires it. - If DNS or the installer prevents installation, record the
failure honestly, use official documentation, and continue with a
written checklist. - Never claim a skill was installed if it was not.

Include the installed/reused/unavailable skill list in the final report.

------------------------------------------------------------------------

# PHASE 2 — COMPLETE GIT AND SERVER INVESTIGATION

The actual VPS checkout and its current files are the primary source of
truth. You have direct server access. Do not assume the GitHub default
branch contains the latest deployed implementation.

Inspect all of the following before editing:

- Current server checkout path and repository remote.
- Current branch, Git status, uncommitted changes, staged changes, and
  ignored files.
- All local branches and all remote-tracking branches.
- All GitHub branches and their latest commits.
- Full relevant commit history, tags, and releases.
- Differences between branches and the deployed commit.
- Existing GitHub Actions workflows and recent workflow results.
- Existing deployment configuration, environment-variable names, Docker
  Compose services, persistent volumes, certificates, and firewall
  rules.
- Existing application ports and all other processes using the VPS.

The currently observed public repository snapshot had: - Default branch:
`main`. - `main` head: `08c326f712d862843c355f47c202e0b934a193b7`. -
Other visible branches: `codex/voice-permission`,
`codex/voice-permission-copy`, and `handoff-signup-contract-tests`.

These are only investigation hints. Verify the current state again
before acting; do not rely on this snapshot if newer commits exist.

### Strict Git rules

- Do not create random, temporary, duplicate, or unnecessary branches.
- Work on the correct existing branch according to the actual repository
  and deployment workflow.
- Create a new branch only if the established workflow requires it;
  explain why in the final report.
- Never force-push, hard-reset user changes, delete branches, rewrite
  history, overwrite local work, or merge unrelated changes.
- Do not assume `main` is the correct target merely because it is the
  default branch.
- Do not push directly to `main` if the repository’s review workflow
  requires a pull request.
- If the correct branch or deployed commit cannot be established
  confidently, stop before destructive actions and report the ambiguity.

Do not clone over or replace the production checkout. Inspect the
existing repository in place.

------------------------------------------------------------------------

# PHASE 3 — READ THE ACTUAL CHITOTALK ARCHITECTURE

Read the complete relevant source files, tests, deployment files, and
project documentation. Do not base decisions on the README alone.

Important current files and areas include:

- `README.md`
- `backend/app.py`
- `backend/bot_contract.py`
- `backend/bot_service.py`
- `backend/requirements.txt`
- `backend/bot-requirements.txt`
- `frontend/src/main.jsx`
- `frontend/src/MatrixChat.jsx`
- `frontend/src/matrixClient.js`
- `frontend/src/matrixRooms.js`
- `frontend/src/Soundboard.jsx`
- `frontend/src/VoiceBots.jsx`
- `frontend/src/style.css`
- `frontend/src-tauri/`
- `frontend/package.json`
- `frontend/vite.config.js`
- `frontend/public/manifest.webmanifest`
- `frontend/public/sw.js`
- `deploy/compose.yaml`
- `deploy/nginx.conf`
- `deploy/install.sh`
- `deploy/bootstrap-vps.sh`
- `deploy/upgrade-signup.sh`
- `docs/deployment.md`
- `docs/voice-bot-development.md`
- `design-system/MASTER.md`
- `tests/`
- `.github/workflows/ci.yml`
- `.github/workflows/deploy-vps.yml`

Trace the complete lifecycle of: - Signup and authentication. - Matrix
login and session restoration. - Matrix device identity and encrypted
crypto-store persistence. - Group creation, invitations, membership, and
authorization. - Text-message send, receive, history, encryption, and
sync. - Voice-room authorization and LiveKit token generation. - LiveKit
signaling, participant state, media publication, subscription, and
disconnect. - Soundboard publication and bot lifecycle. - Desktop origin
handling, microphone permission, and storage-key protection. - Web/PWA
deployment and update behavior. - VPS startup, update, backup, rollback,
and persistent state.

### Current architecture as a starting hypothesis — verify it

The public repository currently documents:

- React + Vite frontend.
- FastAPI backend for registration, Matrix authorization, LiveKit
  tokens, and bot control.
- Matrix/Synapse for account/session/group membership and encrypted text
  rooms.
- PostgreSQL as the Synapse database.
- LiveKit for realtime voice media.
- Coturn for relay fallback.
- Tauri 2 for desktop packaging.
- Docker Compose and Nginx for VPS deployment.

The current product behavior is documented as: - Username/password
accounts. - Private groups backed by Matrix rooms. - A default text
channel per group. - One corresponding LiveKit voice room per group. -
Matrix Rust crypto for text-room E2EE. - Voice media relayed by LiveKit
with transport encryption; the current documentation does not claim
voice E2EE. - Microphone/speaker discovery and selection where
supported. - Mute, deafen, reconnect state, local soundboard clips, and
a constrained visible sound-effects bot. - No arbitrary third-party bot
uploads or music playback. - No currently documented Android package,
camera/video-call product, or screen-sharing product. - Existing Windows
NSIS and Linux AppImage/DEB desktop builds. - A working browser
application and PWA assets.

Do not assume these statements remain true without checking the actual
server checkout and current branch.

### Preserve the existing design system

Keep the Persian-first, RTL interface, the existing ChitoTalk brand,
accessible interaction states, and current design-system decisions. Do
not replace the interface with a generic Discord clone or remove
existing functionality.

------------------------------------------------------------------------

# PHASE 4 — DISCORD ENGINEERING RESEARCH AND DESIGN PRINCIPLES

Use official Discord engineering and product documentation as
architectural references. Do not copy proprietary source code, assets,
internal APIs, or branding.

Study and extract applicable principles from:

1.  Discord voice architecture: gateway/session signaling, voice
    signaling, SFU media forwarding, UDP/WebRTC, server discovery,
    failover, and regional placement.
2.  Discord’s Elixir systems: per-guild and per-session process
    isolation, message passing, event fanout, and concurrency.
3.  Discord’s Rust usage: performance-critical data structures, native
    media components, SFU work, and hot-path optimization.
4.  Discord’s Go-to-Rust Read States migration: Go’s garbage-collection
    latency behavior in one particular high-volume service, profiling,
    load testing, cache partitioning, data-structure optimization, and
    why the service was moved to Rust.
5.  Discord Go Live: client-side capture and video encoding; distinguish
    the product name “Go Live” from the Go programming language.
6.  Discord DAVE: media E2EE, MLS membership changes, WebRTC Encoded
    Transform API, dedicated Web Workers, WebAssembly, cross-platform
    compatibility, and security audits.
7.  Discord’s 2026 voice edge migration: regional SFU placement,
    Cloudflare edge, peering analysis, UDP queue behavior, CPU
    scheduling, graceful host lifecycle, and metrics-driven rollout.
8.  Discord’s message persistence and read-state architecture at scale.
9.  Discord’s 2026 incident analysis: session reconnection storms,
    bounded work, backpressure, graceful draining, and avoiding
    cascading failures.

Important technical conclusions to apply:

- Discord did **not** prove that Go is universally faster. Discord moved
  a latency-sensitive Go Read States service to Rust after observing
  periodic GC-related latency spikes. Do not rewrite ChitoTalk in Go or
  Rust without profiling evidence.
- Discord uses Elixir’s lightweight process/message-passing model for
  realtime state and uses Rust in performance-sensitive components. Its
  older published SFU architecture used C++; its newer edge work
  describes a Rust-based SFU.
- ChitoTalk already uses LiveKit. LiveKit Server is written in Go and
  uses Pion WebRTC. Tune and extend the existing LiveKit architecture
  before considering a replacement.
- Discord’s native media engine and browser WebRTC are not identical
  implementations. Evaluate whether ChitoTalk’s Tauri WebView media
  behavior is reliable enough on each platform.
- Discord’s DAVE protocol is not a drop-in LiveKit setting. LiveKit
  already offers media/data E2EE, but the application must securely
  distribute and rotate keys. Evaluate LiveKit’s supported E2EE before
  attempting custom DAVE-like cryptography.
- Discord’s 2026 voice edge deployment is an infrastructure-scale
  pattern, not a reason to install a global edge network on one VPS.
  Begin with measured regional latency and reliable server placement.
- Discord’s large-scale message database choices are not automatically
  appropriate for ChitoTalk. Keep Matrix/Synapse and PostgreSQL unless
  measured constraints justify a migration.

Reference material: -
https://discord.com/blog/how-discord-handles-two-and-half-million-concurrent-voice-users-using-webrtc -
https://discord.com/blog/why-discord-is-switching-from-go-to-rust -
https://discord.com/blog/using-rust-to-scale-elixir-for-11-million-concurrent-users -
https://discord.com/blog/tracing-discords-elixir-systems-without-melting-everything -
https://discord.com/blog/bringing-dave-to-all-discord-platforms -
https://discord.com/blog/every-voice-and-video-call-on-discord-is-now-end-to-end-encrypted -
https://discord.com/blog/how-we-moved-discord-voice-to-the-edge -
https://discord.com/blog/behind-the-scenes-of-the-3-25-26-voice-outage -
https://discord.com/blog/how-discord-stores-trillions-of-messages -
https://support.discord.com/hc/en-us/articles/1500005513722-Stage-Channels-FAQ -
https://support.discord.com/hc/en-us/articles/214836687-Discord-Roles-and-Permissions -
https://support.discord.com/hc/en-us/articles/206029707-Setting-Up-Permissions-FAQ

------------------------------------------------------------------------

# PHASE 5 — STUDY LIVEKIT AND THE PERSIAN DISCORD-STYLE REFERENCE

## 5.1 LiveKit

Read the current official LiveKit documentation and inspect the version
already pinned in ChitoTalk.

Relevant documentation: -
https://docs.livekit.io/reference/internals/livekit-sfu/ -
https://docs.livekit.io/transport/self-hosting/deployment/ -
https://docs.livekit.io/transport/self-hosting/distributed/ -
https://docs.livekit.io/transport/self-hosting/ports-firewall/ -
https://docs.livekit.io/transport/media/subscribe/ -
https://docs.livekit.io/transport/media/publish/ -
https://docs.livekit.io/transport/encryption/ -
https://docs.livekit.io/transport/encryption/start/

Evaluate and implement where appropriate: - SFU-based media forwarding,
not an uncontrolled P2P mesh for group calls. - Opus audio and WebRTC
congestion control. - ICE candidate selection, UDP preference, TCP
fallback, TURN/UDP, and TURN/TLS. - Adaptive stream and dynacast for
video. - Simulcast/SVC quality layers where supported. - Track
subscription management and pausing hidden/unneeded video tracks. -
Audio processing: echo cancellation, noise suppression, automatic gain
control, voice activity detection, and device selection. - Reconnection
and participant-state recovery. - LiveKit E2EE for audio/video/data,
with secure key distribution and rotation. - Multi-node deployment only
when justified; LiveKit’s distributed self-hosted mode requires Redis,
and each room must fit on one node in that architecture. - Graceful
draining before node shutdown or deployment.

Do not add Redis, multiple SFU nodes, a new database, or another media
framework just to imitate Discord. Prove the need with load tests and a
capacity plan first.

## 5.2 Persian Discord-style project reference: Sedaamon

Review this public project as a product and architecture reference:

https://github.com/TronIsHere/sedaamon

Read its README and relevant architecture, deployment, security,
configuration, and desktop documentation.

It documents a Persian-first self-hosted application using: -
Next.js/React and Socket.IO. - MongoDB. - LiveKit. - Local disk or
S3-compatible file storage. - Tauri desktop. - Voice/video channels,
screen sharing, server/channel roles, DMs, events, watch-together, and
PWA.

Its documentation also states limitations such as early 0.x status,
single-process in-memory realtime state, and lack of text E2EE. Its
repository currently has no license file.

**Use Sedaamon only as a feature and architecture reference. Do not copy
its code, images, UI assets, or other protected material. Do not add it
as a dependency. Do not assume its maintainers’ nationality from the
product’s Persian focus.**

Create a comparison matrix of ChitoTalk versus Discord versus Sedaamon.
Distinguish: - Already implemented. - Partially implemented. -
Missing. - Not appropriate for ChitoTalk’s privacy/self-hosted model. -
Requires a separate product decision.

------------------------------------------------------------------------

# PHASE 6 — DISCORD-INSPIRED PRODUCT FEATURE INVENTORY

Create a feature inventory before implementation. Do not claim that a
feature exists merely because a UI control is present.

Evaluate the following capability areas.

## Community and organization

- Servers/groups.
- Channel categories.
- Multiple text channels per group.
- Voice channels and persistent voice rooms.
- Private/public channels.
- Channel ordering and organization.
- Invite links with expiry, usage limits, revocation, and permissions.
- Member directory and presence.
- Server onboarding, welcome screen, rules acceptance, and member
  screening.
- Server discovery only if it fits the product model.

## Roles and permissions

- Role hierarchy and role colors.
- Server-level permissions.
- Channel-level permission overrides.
- Per-user exceptions.
- Separate permissions for view, connect, speak, publish video, screen
  share, manage channels, invite, moderate, and administer.
- Kick, ban, timeout, mute, move, and audit history.
- Permission checks enforced on the server, not just hidden in the UI.
- Consistent mapping between ChitoTalk application permissions and
  Matrix room membership/power levels. Avoid two conflicting sources of
  truth.

## Text communication

- DMs and group DMs.
- Message history and pagination.
- Replies, edits, deletes, reactions, pins, mentions, and link previews.
- Threads and forum-style discussions where justified.
- Search.
- File/image/video attachments with previews and access control.
- Voice messages.
- Typing indicators.
- Read/unread state and mention counters.
- Polls, scheduled events, announcements, and channel-specific
  notification settings.
- Message drafts and reliable reconnect behavior.

## Voice and audio

- Persistent voice rooms and group calls.
- Mute, deafen, leave, and connection status.
- Push-to-talk and voice activity detection.
- Speaking indicators and active-speaker behavior.
- Per-user local volume.
- Microphone and speaker selection.
- Echo cancellation, noise suppression, and automatic gain control.
- Audio focus, Bluetooth routing, device changes, and background-call
  behavior on Android.
- Robust reconnect and room rejoin.
- Text chat inside voice rooms.
- Soundboard.
- Music playback only through an explicitly designed, authorized,
  visible bot/participant.
- Watch-together synchronization where appropriate.

## Video and screen sharing

- Camera publication and subscription.
- Screen/window sharing.
- Shared system audio where supported.
- Multiple concurrent screen/camera streams.
- Adaptive quality and bandwidth control.
- Track subscription based on visibility and user intent.
- Stage-style broadcasting with speakers, audience, raise-hand, and
  moderator controls.
- Platform-specific limitations clearly communicated.

## Bots and integrations

- Visible bot identity and presence.
- Explicit bot capabilities and permission scopes.
- Slash/context commands and webhooks if appropriate.
- Strictly reviewed bot registry; never execute arbitrary user-uploaded
  server code.
- Rate limits, timeouts, resource caps, and clean shutdown.
- Keep the existing publish-only sound-effects bot safety model unless a
  separately reviewed design changes it.

## Notifications and safety

- Web Push and native Android/desktop notifications.
- Per-server, per-channel, and per-conversation mute settings.
- Mention-only notifications.
- Do Not Disturb.
- Anti-spam and rate limiting.
- Audit log and moderation history.
- Account/device/session management.
- Abuse reporting and safe invite handling.

Do not implement Nitro, paid boosts, advertising, commerce, or unrelated
Discord monetization unless explicitly required. Focus on the
communication experience and reliability.

------------------------------------------------------------------------

# PHASE 7 — TARGET ARCHITECTURE FOR CHITOTALK

Design around the existing stack and preserve working infrastructure.

## 7.1 Control plane and media plane

Keep responsibilities separated:

**Control plane** - Authentication and user identity. - Matrix room
membership and authorization. - Group/channel metadata and permission
policy. - Short-lived LiveKit token issuance. - Voice-room join/leave
coordination. - Participant state, notifications, and moderation. -
Configuration and observability.

**Media plane** - LiveKit SFU for audio/video forwarding. - ICE/UDP as
the preferred transport. - TCP fallback and Coturn TURN where needed. -
Track-level subscription and quality adaptation. - Optional E2EE media
frame encryption.

Do not proxy realtime media through FastAPI or Nginx request handlers.

## 7.2 Matrix and text E2EE

Preserve Matrix/Synapse and Matrix Rust crypto for text messaging.

- Do not replace Matrix with a custom Socket.IO message database.
- Do not silently downgrade encrypted rooms.
- Preserve device identity, encrypted crypto-store persistence, and
  session restoration.
- Keep the current Windows DPAPI protection and browser/Linux protected
  storage behavior unless a security-reviewed migration is required.
- Ensure Android crypto storage is secure and recoverable across app
  restarts.
- Do not expose Matrix access tokens or crypto keys in logs.
- Test multi-device encryption, room-key sharing, device verification,
  logout, and account/session recovery.

If adding richer channels or role metadata, choose a consistent data
model that does not make Matrix and a new application database disagree
about authorization.

## 7.3 Voice/video E2EE

The current ChitoTalk documentation does not claim voice E2EE. Do not
imply that DTLS-SRTP transport encryption is end-to-end encryption.

Evaluate LiveKit’s supported E2EE implementation for the current
JavaScript SDK and Android SDK.

Design secure key distribution: - Use an authenticated, encrypted
channel such as an appropriately designed Matrix encrypted room event. -
Do not send room media keys in plaintext or expose them to the LiveKit
server. - Define key creation, rotation, participant join/leave
behavior, device changes, revocation, and recovery. - Ensure all clients
use compatible algorithms and versions. - Test that a server-side media
relay cannot decrypt E2EE media. - Document what remains visible to the
server (signaling, participant identity, timing, metadata, traffic
volume).

Do not attempt a custom DAVE/MLS implementation merely because Discord
uses it. DAVE is a multi-platform protocol with complex browser
transforms and audited cryptography. Prefer supported LiveKit E2EE
unless a separate security-reviewed protocol project is justified.

## 7.4 Browser performance and workers

Keep expensive work off the UI thread: - Avoid blocking the main thread
with encryption, image processing, or large message parsing. - Use Web
Workers for supported background tasks where measured beneficial. -
Evaluate WebRTC Encoded Transform only if required for a supported E2EE
design. - Consider WebAssembly only when profiling proves a real CPU or
compatibility benefit. - Avoid excessive worker count and uncontrolled
memory copies. - Maintain graceful fallback for browsers that lack
required APIs.

## 7.5 Voice quality and media scheduling

Measure and optimize: - Time to join a room. - Time to first received
audio. - RTT, jitter, packet loss, bitrate, reconnect time, and failed
ICE candidates. - CPU/RAM on API, Matrix, LiveKit, and client devices. -
Active speakers and subscription counts. - Per-track and per-room
bandwidth. - TURN usage and fallback success. - Audio quality under
packet loss, latency, and changing networks.

Use adaptive controls and bounded work. Avoid starving outgoing media
sends while processing continuous incoming packets. Use the existing
LiveKit implementation rather than building a custom UDP SFU.

## 7.6 Region and scale strategy

The current VPS is a single deployment. First optimize and measure that
environment.

Create a documented path for future: - Multiple LiveKit nodes with
Redis-backed cluster coordination. - Region-aware room placement. -
Capacity-aware routing. - Health-based node selection. - Graceful
draining and room migration/reconnect. - Shared presence/state if API
replicas are introduced. - Regional deployment and peering checks.

Do not claim global low latency from a single VPS. Do not deploy a CDN
as a substitute for a realtime media edge network. Static CDN caching
and low-latency UDP media routing are different problems.

## 7.7 Storage and attachments

If implementing general file attachments: - Keep storage private by
default. - Use generated object keys, not user-supplied paths. - Verify
file type from bytes, enforce size quotas, and scan/validate as
appropriate. - Use local storage or an S3-compatible provider through a
clean interface. - Authorize every download and preview. - Use expiring
signed URLs only where the access model supports them. - Avoid exposing
private media through public cache headers. - Use background jobs for
thumbnails/transcoding. - Do not add a new storage service without a
documented reason.

------------------------------------------------------------------------

# PHASE 8 — ANDROID, DESKTOP, AND WEB ARE ALL REQUIRED

**The web application must remain fully functional. Desktop and Android
are additional deliverables, not replacements for the web app.**

## 8.1 Preserve Tauri 2

The existing repository already uses Tauri 2. Keep it unless a tested
technical limitation makes that impossible.

Do not migrate the entire application to Electron, React Native,
Flutter, or Capacitor merely for convenience.

Read the current Tauri 2 documentation and version-compatible Android
build instructions: - https://v2.tauri.app/distribute/google-play/ -
https://v2.tauri.app/develop/plugins/develop-mobile/ -
https://v2.tauri.app/security/capabilities/

Initialize and configure the Android project using the supported Tauri
CLI. Use the existing application identifier `ir.chitoproject.chitotalk`
unless a migration is required and fully documented.

## 8.2 Android deliverables

GitHub Actions must produce: 1. Debug APK. 2. Release APK. 3. Android
App Bundle (AAB).

Use the supported Tauri commands, including the equivalent of: -
`tauri android build --apk` - `tauri android build --aab`

Verify the exact syntax against the installed Tauri CLI version.

Configure: - JDK, Android SDK, NDK, Rust Android targets, Gradle, and
reproducible dependency installation. - Android package/application ID
and version code/name. - Runtime microphone and camera permissions. -
Notification permission and notification channels. - Foreground service
behavior for active calls and screen sharing. - Audio focus, Bluetooth
routing, headset changes, lock-screen behavior, and app lifecycle. -
Deep links/invite links where supported. - Secure Matrix crypto-store
persistence. - Release signing using GitHub Secrets. - No committed
keystore, passwords, signing keys, or production secrets. - Android 16KB
memory-page compatibility where applicable. - Clear permission denial
and retry flows.

### Native media decision

The existing web UI uses `livekit-client`. Test whether Android System
WebView inside Tauri provides reliable LiveKit voice, camera, and screen
capture.

If the WebView implementation cannot provide reliable background calls,
audio routing, screen sharing, or lifecycle behavior, evaluate a small
Tauri mobile plugin using the official LiveKit Android SDK (Kotlin)
behind a clean shared frontend interface.

Do not build two unrelated applications. Keep one product and a
maintainable shared UI/API contract.

For Android screen sharing, evaluate the native MediaProjection flow and
required foreground-service notification. Do not assume browser
`getDisplayMedia()` is sufficient on Android.

## 8.3 Desktop deliverables

Preserve and test: - Windows NSIS installer. - Linux AppImage. - Linux
DEB.

Evaluate macOS packaging as an additional target only if the existing
code and CI can support it reliably.

Verify: - Microphone permissions. - Audio device selection. - Background
voice-call behavior. - Native notifications. - Deep links. - Auto-update
behavior if implemented. - Matrix crypto storage. - Installer signing
where configured.

## 8.4 Web/PWA deliverables

Keep the current web application working at its existing address.

Verify: - Normal browser operation. - HTTPS and secure media
permissions. - PWA manifest, icons, service worker, and
installability. - Responsive desktop/tablet/mobile layouts. - Browser
media compatibility. - Reconnect and session restore. - Service-worker
update behavior. - Private API, Matrix, and media traffic are not cached
insecurely. - No breaking changes to current URLs, login, or group data.

The web build must remain a separate required CI job.

------------------------------------------------------------------------

# PHASE 9 — SERVER PORTS, FIREWALL, AND PRODUCTION SAFETY

You have access to the VPS. Inspect actual commands and configuration
files before changing networking.

Read: - `docs/deployment.md` - `deploy/compose.yaml` -
`deploy/nginx.conf` - `deploy/install.sh` - `deploy/bootstrap-vps.sh` -
The actual generated LiveKit and Coturn configuration under the
persistent state directory. - Current Docker Compose status. -
`ss -lntup` - `ufw status` if UFW is installed. - `nft list ruleset` or
the active firewall backend. - Existing iptables rules where relevant. -
Provider firewall rules if accessible.

The repository documentation currently identifies these ChitoTalk ports:

| Protocol |        Port | Documented purpose                                   |
|----------|------------:|------------------------------------------------------|
| TCP      |       10443 | Public web/API and LiveKit signaling through `/rtc`  |
| TCP      |       17881 | LiveKit TCP media fallback (verify generated config) |
| TCP      |        5349 | TURN/TLS                                             |
| UDP      |       17882 | LiveKit UDP media/mux (verify generated config)      |
| UDP      |        3478 | TURN/UDP                                             |
| UDP      | 49160–49200 | TURN relay range                                     |

**These values are a starting point, not permission to blindly open
ports. Verify the actual generated configuration and active listeners.**

Strict networking rules: - Open only ports genuinely required by the
current ChitoTalk configuration. - Apply rules to both the VPS firewall
and provider firewall only where needed and available. - Back up
existing firewall rules before changes. - Preserve the SSH management
port and the current SSH session. - Never flush or replace the entire
firewall ruleset. - Never expose internal API, Synapse, PostgreSQL, or
LiveKit control ports directly to the public internet. - Do not change
DNS, routing, certificates, or ports owned by unrelated services. - The
existing service on port `9443` is separate. **Do not modify, stop,
proxy over, or reconfigure it.** - Do not claim ownership of ports 80 or
443. Preserve their existing services and routing. - Check for port
collisions before binding or exposing anything. - If the provider
firewall cannot be changed through available access, report the exact
manual rule required.

Keep the current ChitoTalk deployment isolated from all other
applications on the VPS.

## Persistent data and deployment safety

The repository documentation identifies `/opt/chitotalk-state` as the
persistent state directory and `/opt/chitotalk-repo` as the expected
checkout path. Verify the real paths before using them.

Never delete, recreate, truncate, or replace: - Matrix/Synapse data. -
PostgreSQL data. - Matrix signing keys. - User accounts. - Encrypted
message history. - Device/crypto stores. - Existing secrets. - Uploads
or other persistent state.

Before any production migration or deployment: 1. Inspect the exact
change. 2. Back up relevant configuration and persistent data. 3. Verify
backup integrity. 4. Run tests against a disposable environment. 5.
Prepare a rollback plan. 6. Avoid unnecessary service restarts.

Do not run destructive migrations or restart production services without
explicit approval if downtime or user-visible disruption is expected.
Non-destructive inspection is allowed.

------------------------------------------------------------------------

# PHASE 10 — GITHUB ACTIONS AND RELEASE ENGINEERING

Inspect and preserve the existing workflows: -
`.github/workflows/ci.yml` - `.github/workflows/deploy-vps.yml`

Extend CI so it validates and produces all required deliverables.

Required jobs: 1. Frontend tests and web/PWA build. 2. Backend
authorization and security tests. 3. Matrix/crypto contract tests where
feasible. 4. LiveKit integration tests in a disposable environment where
feasible. 5. Windows desktop NSIS installer. 6. Linux AppImage and DEB.
7. Android debug APK. 8. Android signed release APK when signing secrets
exist. 9. Android AAB. 10. Static analysis, type checks, lint,
dependency/security checks, and artifact validation.

Use the existing lockfiles and pin actions/dependencies appropriately.
Cache Node, Rust, Gradle, and Android dependencies where safe.

Upload downloadable artifacts with clear names and useful retention
periods, for example: - `chito-web-pwa` - `chito-windows-installer` -
`chito-linux-appimage-deb` - `chito-android-debug-apk` -
`chito-android-release-apk` - `chito-android-aab`

Release signing: - Use GitHub Secrets for signing material. - Never
commit keystores or credentials. - If signing secrets are unavailable,
clearly label outputs as unsigned and document the exact secret names
needed. - Do not silently replace the signing identity of an existing
Android installation.

Deployment workflow: - Preserve its current safety gates and SSH-secret
model. - Deploy only a verified intended branch/commit. - Do not bypass
tests or deploy from arbitrary branches. - Verify the deployed commit
and service health. - Do not automatically publish a public release
unless the existing release process requires it.

------------------------------------------------------------------------

# PHASE 11 — SECURITY AND PRIVACY REVIEW

Perform a threat-model-driven audit covering:

- Authentication and account enumeration.
- Password hashing and session lifecycle.
- Matrix token and device authorization.
- Group membership and channel visibility.
- Role hierarchy and permission overrides.
- LiveKit token scope and expiration.
- Voice-room authorization and revocation.
- E2EE key generation, storage, rotation, and distribution.
- Bot identity, capabilities, and token scope.
- CORS and allowed desktop/mobile origins.
- CSRF where relevant.
- Rate limits and abuse protection.
- WebSocket/Matrix sync abuse and reconnect storms.
- File validation and private storage.
- TLS, certificate renewal, and secret management.
- Logs, metrics, and trace redaction.
- Backups and recovery.
- Android local crypto-store protection.
- Screen-capture and microphone consent.

Do not log passwords, access tokens, Matrix keys, LiveKit secrets, E2EE
media keys, TURN credentials, private message content, or signed URLs.

Preserve the current privacy promise for encrypted text. Clearly
distinguish: - Transport encryption. - Matrix text E2EE. - LiveKit media
E2EE. - Metadata visible to the server.

Do not claim that the service operator cannot access voice or text
unless the implementation and tests prove it.

------------------------------------------------------------------------

# PHASE 12 — TESTING AND BENCHMARKING

Establish a reproducible baseline before changes and compare it with the
final implementation.

## Functional tests

Test: - Signup, login, logout, session restore, and multiple devices. -
Group creation, invite, accept, reject, and membership changes. -
Encrypted text send/receive, history, and key sharing. - Permissions for
owner/admin/member and unauthorized users. - Voice join/leave, mute,
deafen, device selection, and reconnect. - Soundboard and bot capability
boundaries. - Android and desktop media permissions. - Browser/PWA
install and normal web operation. - Video, screen share, and stage
behavior if implemented. - Notifications and unread state. -
Upgrade/rollback without data loss.

## Realtime and media tests

Use multiple independent clients: - At least two browser clients. -
Desktop plus browser. - Android plus browser. - Several participants in
one voice room. - Multiple concurrent rooms.

Test: - UDP success. - TCP fallback. - TURN/UDP and TURN/TLS fallback. -
NAT-restricted networks. - High latency, jitter, packet loss, and
bandwidth constraints. - Wi-Fi to cellular transitions. - Device
disconnect/reconnect. - App backgrounding, screen lock, and resume on
Android. - Screen-share stop/start and foreground notification. - Camera
and microphone permission denial. - Audio focus and Bluetooth changes. -
E2EE participant join/leave and key rotation.

## Performance measurements

Record: - API p50/p95/p99 latency. - Matrix sync and message delivery
latency. - Time to first message after reconnect. - Voice room join
time. - Time to first received audio. - RTT, jitter, packet loss,
bitrate, and reconnect success. - CPU, RAM, network, and disk usage. -
Active LiveKit participants and rooms. - TURN relay usage. -
WebView/main-thread responsiveness. - Android battery and background
behavior where measurable.

Use k6 for HTTP/API load where appropriate. Use suitable WebRTC/LiveKit
load-test tooling for media. Do not pretend HTTP load tests validate
audio quality.

Never load-test production with destructive traffic or real user data.
Use a disposable environment or an explicitly approved controlled test.

Do not claim performance gains from one sample or a synthetic loopback
measurement. Use repeated runs and explain test conditions.

------------------------------------------------------------------------

# PHASE 13 — IMPLEMENTATION ORDER

Follow this order, adapting it to findings:

1.  Install/reuse relevant skills and read their instructions.
2.  Audit all Git branches, commit histories, current server checkout,
    and deployment.
3.  Establish current architecture and feature inventory.
4.  Establish functional and performance baselines.
5.  Identify root causes and security risks.
6.  Write a concise architecture decision record and staged
    implementation plan.
7.  Stabilize authentication, authorization, Matrix sync, and current
    voice behavior.
8.  Improve group/channel structure and a consistent role/permission
    model.
9.  Improve realtime message state, unread/read state, reconnect, and
    notifications.
10. Improve voice quality, device handling, reconnect, and media
    observability.
11. Implement camera/video and screen sharing using LiveKit where
    technically supported.
12. Evaluate and implement LiveKit media E2EE with secure key
    distribution if compatible with all target clients.
13. Implement stage-style rooms, richer soundboard/bot behavior, and
    other high-value Discord-inspired features in a staged way.
14. Add Android support using Tauri 2 and native plugins only where
    required.
15. Preserve and improve Windows/Linux desktop builds.
16. Keep the web/PWA fully working.
17. Extend GitHub Actions to build web, desktop, and Android outputs.
18. Verify ports, firewall rules, TLS, and deployment safety.
19. Run tests, network simulations, and benchmarks.
20. Review every diff for regressions and security issues.
21. Update architecture/deployment/build documentation.
22. Commit and push to the correct existing branch according to
    repository policy.

Do not stop after writing an architecture document. Implement the
justified changes. If a feature is too large or depends on missing
credentials/infrastructure, implement the safe foundation, document the
remaining work, and do not claim it is complete.

------------------------------------------------------------------------

# PHASE 14 — REQUIRED DOCUMENTATION

Create or update a detailed engineering document, for example:

`docs/engineering/CHITOTALK_DISCORD_GRADE_IMPLEMENTATION.md`

Document: 1. Repository/branch audit. 2. Existing architecture and
feature inventory. 3. Discord and Sedaamon research findings. 4.
Architecture decisions and tradeoffs. 5. Matrix text E2EE design. 6.
LiveKit voice/video/SFU architecture. 7. Media E2EE and key management.
8. Android, desktop, and web architecture. 9. Roles and permission
model. 10. Network ports and firewall rules. 11. Deployment, backups,
and rollback. 12. GitHub Actions artifacts and signing secrets. 13.
Tests and benchmark methodology. 14. Measured before/after results. 15.
Known limitations and next phases.

Use architecture diagrams where helpful. Distinguish current
implementation from planned work.

------------------------------------------------------------------------

# FINAL ACCEPTANCE CRITERIA

The assignment is not complete unless:

- [ ] Relevant skills were investigated and prepared.
- [ ] All local and remote Git branches and histories were inspected.
- [ ] The actual deployed commit and correct working branch were
  identified.
- [ ] No unnecessary branches were created.
- [ ] The existing ChitoTalk architecture was fully understood.
- [ ] Matrix text E2EE and existing user data were preserved.
- [ ] Existing groups and voice-room behavior still work.
- [ ] Server-side membership and permission checks are enforced.
- [ ] Voice reliability and media quality are measured.
- [ ] Video and screen sharing are implemented and tested, or clearly
  documented as blocked by a real platform/infrastructure limitation.
- [ ] Media E2EE is correctly implemented and tested, or explicitly
  documented as not yet enabled.
- [ ] Android debug APK and AAB builds are produced.
- [ ] Release APK signing is configured when secrets are available.
- [ ] Windows and Linux desktop packages continue to build.
- [ ] The web application and PWA continue to build and work.
- [ ] Android microphone/camera/notification/background behavior is
  tested.
- [ ] Required ChitoTalk ports are verified and opened only when
  necessary.
- [ ] Ports 80, 443, 9443, SSH, and unrelated services remain untouched.
- [ ] Persistent Matrix/PostgreSQL/user data are preserved.
- [ ] GitHub Actions publishes downloadable artifacts.
- [ ] Automated tests pass.
- [ ] Benchmarks are reproducible and honestly reported.
- [ ] Documentation and rollback instructions are complete.
- [ ] Changes are committed and pushed to the correct existing branch
  without destructive Git operations.

------------------------------------------------------------------------

# FINAL REPORT

Provide a professional report with:

1.  **Repository Audit:** all branches, latest commits, deployed commit,
    selected branch, and Git status.
2.  **Skills:** installed, reused, failed, and unavailable skills.
3.  **Current-State Findings:** actual architecture, feature gaps,
    security issues, and performance bottlenecks.
4.  **Discord Research:** applicable architectural principles, including
    Go/Rust/Elixir, SFU, DAVE, Web Workers/WASM, edge placement, and
    graceful draining.
5.  **Sedaamon Comparison:** useful ideas, limitations, and what was
    deliberately not copied.
6.  **Architecture Implemented:** Matrix, FastAPI, LiveKit, Coturn,
    permissions, media, storage, and state handling.
7.  **Files Changed:** paths and reasons.
8.  **Dependencies:** additions/upgrades, versions, and reasons.
9.  **Android:** APK/AAB locations, signing state, runtime tests, and
    known limitations.
10. **Desktop:** Windows/Linux (and macOS if implemented) artifact
    locations and tests.
11. **Web/PWA:** build and browser verification.
12. **Ports and Server:** verified listeners, firewall changes,
    preserved services, and any provider-firewall limitation.
13. **Testing:** unit, integration, Matrix, LiveKit, Android, desktop,
    browser, and security results.
14. **Performance:** repeated before/after measurements with test
    conditions.
15. **GitHub Actions:** workflow changes and artifact links.
16. **Git Delivery:** branch, commit SHA, push status, and confirmation
    that no unnecessary branches were created.
17. **Remaining Work:** missing secrets, infrastructure, external
    approvals, and unimplemented features.

**FINAL INSTRUCTION:** Treat ChitoTalk as a long-term, privacy-conscious
communication product. Engineer it with the reliability, media quality,
responsiveness, security, cross-platform consistency, and
maintainability expected from a serious Discord-inspired platform. Keep
the current web application healthy, deliver desktop and Android builds,
preserve the existing server data and unrelated services, and never
substitute superficial code changes for measured engineering.
