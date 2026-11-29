# ChitoTalk

ChitoTalk is a self-hosted voice and text messenger for a small group of trusted people. It is designed to be straightforward: create an account with a username and password, choose a room, and join a voice call. Video and screen sharing are currently out of scope.

> **Status:** early test build. It has not had an independent security audit or full testing across real browsers, desktop installations, networks, and calls. Do not use it for sensitive conversations or invite strangers yet.

## What the current version includes

- **Simple account flow:** sign in with a username and password. New accounts use a private invite code once during signup. There is no recovery PIN, encryption setup, device verification, or key exchange for users.
- **Text chat:** private rooms, room invitations, and ordinary messages. The server can access message content.
- **Voice rooms:** browser and Windows desktop voice calls, with the microphone muted when joining. HTTPS, WSS, and WebRTC transport security protect data while it travels; call audio is available to the server and is not end-to-end encrypted.
- **Soundboard:** users can play local audio clips into a call and bind a keyboard shortcut. Clip files stay on the user's device; sound is heard by people in that room.
- **Voice bots:** a small reviewed bot framework and a visible two-tone demo bot. It can publish sound but cannot hear other participants. Arbitrary third-party bot uploads and music playback are not implemented.
- **Windows desktop:** a Tauri 2 application with a Windows installer. The installer is unsigned and may download the WebView2 runtime if it is missing.
- **Android:** not included in this version.

## Deployment notes

The deployment is still gated as experimental. The existing VPS deployment at `chitoproject.ir:10443` uses TCP 10443, 17881, and 5349 plus UDP 17882, 3478, and 49160–49200. It does not claim or modify ports 80, 443, or 9443. The VPS operator must configure the provider firewall, DNS, and a trusted certificate. TURN/TLS on 5349 may not work on networks that only allow TLS through port 443.

For the current setup and existing-install update steps, see [deployment notes](docs/deployment.md). The update script preserves stored accounts and messages. It does not deploy itself; the VPS operator runs the command.

## Build pipeline

GitHub Actions runs frontend/backend checks, creates a web build, and attempts an x64 Windows NSIS installer. The installer is an Actions artifact; the workflow does not publish a GitHub release or deploy to the VPS. Android is not built.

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

Messages and audio use encrypted network transport, but they are not end-to-end encrypted. The server operator can access their content. Keep the service limited to people you trust, protect the VPS and its backups, and never commit passwords, access tokens, TURN secrets, certificates, or real user data. A voice bot is visible to call participants and is treated as a room member while active.
