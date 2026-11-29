# ChitoTalk

ChitoTalk is an experimental, self-hosted voice-first messenger. The current scope is encrypted text and audio, plus a Windows desktop installer and browser client. Android, video, camera, and screen sharing are out of scope for this version.

> **Prototype status:** the repository is not a production release and has not passed an independent security audit or real-world end-to-end deployment and call validation. Do not use it for sensitive conversations or expose it to untrusted users. A successful build only proves that the code compiled.

## What is included

- **Web client:** React app with Matrix login, invite-only encrypted rooms, voice rooms, local soundboard clips, and keyboard shortcuts.
- **Windows desktop:** Tauri 2 wrapper. Windows protects the local Matrix crypto-store key with current-user DPAPI. The installer is unsigned and may download the WebView2 runtime if it is missing.
- **Encrypted chat:** Matrix Rust crypto store with persistent per-device storage, recovery/cross-signing setup, and SAS device/user verification flows. The client blocks sending until its own crypto identity is ready and joined remote users are verified. These flows still require integration testing against a real Synapse server. Key-backup creation is deliberately not enabled in this prototype; historical message-key recovery is therefore limited.
- **Voice:** LiveKit audio with client-side E2EE and a shared room key that users exchange out of band. Key distribution, rotation, member revocation, reconnection, and interoperability have not been validated. Removing a room member does not automatically rotate the shared voice key.
- **Voice bots:** the catalog, manifest, adapter contract, and guarded runtime support adding reviewed server-side bots. The current registered bot is a two-tone soundboard demo. The framework denies bot audio subscriptions, data, recording, and room administration. The server bot receives the room key while active, so the VPS operator is trusted for that call. Music playback is not implemented. See [voice bot development](docs/voice-bot-development.md).
- **TURN:** Coturn fallback on UDP 3478 and TCP/TLS 5349, plus UDP relay range 49160–49200. TURN/TLS on 5349 does not help networks that allow TLS only on 443. Actual public-IP, NAT, firewall, and certificate behavior still requires validation.
- **CI:** GitHub Actions runs frontend/backend checks, creates a web build, and attempts an x64 Windows NSIS installer. Uploaded artifacts are temporary CI outputs; the workflow does not publish a release or deploy to a server.

## Local checks

```sh
python -m pip install -r backend/requirements.txt
python -m unittest discover -s tests -v
cd frontend
npm ci
node --test test/*.test.js
npm run build
```

The backend tests use a simulated Matrix server. They do not prove that a real homeserver, Matrix E2EE, browser crypto store, microphone, voice call, bot, or TURN path works. The voice-bot container uses the additional dependencies in `backend/bot-requirements.txt`.

For local browser development, run `npm run dev`. By default, Vite proxies `/api` to `http://127.0.0.1:18081` and `/_matrix` to `http://127.0.0.1:8008`; override these with `CHITOTALK_DEV_API_URL` and `CHITOTALK_DEV_MATRIX_URL`. Vite does not start the API, homeserver, or LiveKit services.

## Experimental deployment

Deployment files are in `deploy/`. The installer is intentionally blocked unless `CHITOTALK_ALLOW_EXPERIMENTAL=1` is set. Do not run it on an existing VPS until the integration and security gaps are resolved. It requires a trusted certificate/key, a DNS name resolving to the VPS public IPv4, Docker Compose v2, and provider firewall changes.

The proposed public ports are TCP **10443**, **17881**, **5349**, and UDP **17882**, **3478**, **49160–49200**. The installer does not bind or modify 80, 443, 9443, or the other ports shown as occupied in the initial server screenshot. This has not been checked against the live VPS. The `chitoproject.ir:9443` application is not modified; using `chitoproject.ir:10443` requires DNS and a trusted certificate that matches the hostname. Networks restricted to TLS on 443 may not be able to use the configured TURN/TLS fallback.

See [deployment notes](docs/deployment.md) for prerequisites, limitations, and the experimental installation command. No deployment or VPS changes have been made by CI.

## Secrets and privacy

Never commit passwords, Matrix access tokens, voice keys, signing keys, TURN secrets, private certificates, or real user data. Client-side encryption does not protect against a compromised client device or a modified web client served by a compromised host. A server-side voice bot is a trusted participant for the time it is active.
