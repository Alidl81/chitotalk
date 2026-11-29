# ChitoTalk

ChitoTalk is an experimental, self-hosted, voice-first communication project. It contains no video, camera, or screen-sharing functionality.

> **Status: prototype; not ready for production or sensitive conversations.** This repository contains work in progress, not a verified secure messenger or a finished installable Windows/Android product. No independent security audit or real end-to-end deployment and call validation has been completed. Do not expose it as a trusted service or use real confidential data.

## Current design

- Matrix/Synapse handles identity, invite-only rooms and encrypted chat.
- The web client uses the Matrix JavaScript SDK for message encryption. Device verification, secure recovery and reliable history restoration are incomplete; logging out and in can create a new device that cannot read earlier messages.
- LiveKit transports audio. The web client attempts client-side media encryption using a manually shared key. Key authentication, safe automated distribution and rekeying are incomplete. Removed users may remain in an existing call and retain the old key; token expiration alone does not disconnect them. There has been no real two-client E2EE validation.
- A control service checks Matrix identity, device, room membership, invite-only rules, and encryption state before issuing a short-lived LiveKit join token. This check does not continuously revoke an active session.
- A basic Soundboard is present in the web prototype. A full bot platform, Windows application, Android application, device verification, automatic key rotation, TURN/TLS fallback, and complete secure provisioning are not implemented.
- The web server can deliver modified client code; client E2EE by itself does not protect against a compromised deployment server or compromised endpoint.

The project uses open-source components; cryptographic and media functionality must be reviewed and tested in the integrated application, not assumed secure because individual libraries provide it.

## Local checks

Run the following against the relevant locally installed Python and Node.js dependencies:

```sh
python -m pip install -r backend/requirements.txt
python -m unittest discover -s tests -v
cd frontend
npm ci
node --test test/*.test.js
npm run build
```

The backend authorization tests simulate a Matrix server with mocked responses. Passing them is **not** evidence of a successful real Matrix/Synapse deployment, microphone access, voice call, E2EE, reconnection, or compatibility with any game or operating system.

For local browser development, `npm run dev` proxies `/api` to `http://127.0.0.1:18081` and `/_matrix` to `http://127.0.0.1:8008`. Override these with `CHITOTALK_DEV_API_URL` and `CHITOTALK_DEV_MATRIX_URL` if your services use different addresses. Vite does not start the API, Synapse, or LiveKit services.

## Experimental deployment only

The deployment files are under `deploy/`. The installer is deliberately blocked unless explicitly opted into experimental mode; it is **not a production one-command installer**. Do not run it on an existing VPS until the deployment has undergone integration and security review.

The current proposed public ports are TCP **10443**, TCP **17881**, and UDP **17882**. These do not overlap the ports the project owner reported as occupied, but actual availability and provider firewalls must be checked on the server. It intentionally does not modify ports 80 or 443 or existing Xray/Caddy services. Docker may change host firewall behavior.

A real deployment would also require a DNS name pointing to the VPS and a certificate/key trusted by client devices; certificate issuance and renewal are not automated. The caller must provision accounts with the administrator tooling. TURN/TLS is absent and connections can fail on restrictive networks. A server backup and restore procedure has not been verified. See the deployment documentation for the current draft and caveats.

## Privacy and secrets

Do not commit production keys, passwords, access tokens, device keys, private certificates or live user data. Public repository visibility does not mean accounts or calls are public, and does not make an incomplete deployment safe. Use a separate test server and test accounts until all requirements are verified.
