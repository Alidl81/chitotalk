# ChitoTalk

ChitoTalk is a self-hosted group messenger with text chat and live voice rooms. Its desktop-first interface follows a familiar Discord-style workspace: groups on the side, the group's text channel in the center, and voice controls and members beside it.

## Product behavior

- **Accounts:** anyone can create an account with a username, display name, and password. No invitation code is required. Signup requests are rate-limited at the web gateway.
- **Groups:** create a private group, optionally invite an existing ChitoTalk user, and open the group's chat immediately. Each group is backed by a Matrix room.
- **Text chat:** Rust-backed Matrix end-to-end encryption, room invitations, message history loading, member list, and presence. The default text channel is **گفت‌وگو**.
- **Voice rooms:** each group has a corresponding LiveKit voice room. The room is created automatically when the first member connects. Chat navigation remains available while connected to voice.
- **Audio devices:** microphone and speaker discovery, input/output selection where supported, microphone permission on activation, mute, deafen, and reconnect state.
- **Soundboard:** users can play local audio clips into a call and bind keyboard shortcuts. Clip files stay on the user's device; sound is heard by people in that room.
- **Voice bots:** a built-in, visible sound-effects bot can publish generated audio but cannot subscribe to or hear other participants. Arbitrary third-party bot uploads and music playback are not supported.
- **Desktop:** Windows NSIS installer and Linux AppImage/DEB packages are built by GitHub Actions. The Windows installer is unsigned; Linux packages are not signed.
- **Web:** the same workspace runs in a supported modern browser over HTTPS.
- **Android and video/screen sharing:** not included.

## Architecture

- React + Vite frontend.
- Matrix/Synapse for accounts, group membership, invitations, and text messages.
- LiveKit for real-time voice media.
- FastAPI for signup, room membership authorization, and short-lived LiveKit access tokens.
- Tauri 2 for Windows and Linux desktop packages.

The voice room is mapped to its group's Matrix room ID. The API checks the user's Matrix session, device ID, room membership, and invite-only join rule before issuing a short-lived voice token. The media room name is derived from a hash of the Matrix room ID.

The interface rules, layout tokens, motion system, and release acceptance checks are documented in [the master design system](design-system/MASTER.md).

## Deployment

The web app is configured at `https://chitoproject.ir:10443`. LiveKit signaling uses the same host through the `/rtc` WebSocket path; desktop builds use the same endpoint. ChitoTalk uses TCP 10443, 17881, and 5349 plus UDP 17882, 3478, and 49160–49200. It does not claim or modify ports 80, 443, or 9443. The VPS operator must configure DNS, the provider firewall, and a trusted certificate. TURN/TLS on 5349 may not work on networks that only allow TLS through port 443.

For the existing VPS, the update bootstrap installs missing host prerequisites, updates the Git checkout, and rebuilds the app services without replacing stored accounts or messages:

```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl && \
  curl -fsSL https://raw.githubusercontent.com/Alidl81/chitotalk/main/deploy/bootstrap-vps.sh | sudo bash
```

For installation on a new VPS, set `CHITOTALK_DOMAIN`, `CHITOTALK_CERT`, `CHITOTALK_KEY`, and `CHITOTALK_PUBLIC_IP` before running the bootstrap. See [deployment notes](docs/deployment.md) for the exact process, port requirements, and operational checks.

## Build and verification

GitHub Actions runs frontend tests, the web build, backend authorization tests, a Windows NSIS build, and Linux AppImage/DEB builds. Desktop packages are uploaded as workflow artifacts; the workflow does not automatically publish a GitHub Release or deploy to the VPS.

The automated backend tests verify authorization contracts using a simulated Matrix service. They do not replace a real Matrix/LiveKit deployment test, microphone/speaker checks on every target OS, or an independent security audit. Test a real call from the networks and devices that will use the service before relying on it.

## Development

```sh
python -m pip install -r backend/requirements.txt
python -m unittest discover -s tests -v
cd frontend
npm ci
node --test test/*.test.js
npm run build
```

For local browser development, run `npm run dev`. By default, Vite proxies `/api` to `http://127.0.0.1:18081` and `/_matrix` to `http://127.0.0.1:8008`; override these with `CHITOTALK_DEV_API_URL` and `CHITOTALK_DEV_MATRIX_URL`. Vite does not start the API or media services.

## Privacy and account safety

Text rooms created by the current client use Matrix Rust crypto for end-to-end message encryption. Browser and Linux clients keep the crypto store in password-protected IndexedDB; Windows stores its local store key with the signed-in Windows profile. The server still sees room membership and message metadata, and voice media is relayed through LiveKit rather than end-to-end encrypted. A voice bot is visible to call participants and is treated as a room participant while active. Protect the VPS and its backups, and never commit passwords, access tokens, TURN secrets, certificates, or real user data.
