# ChitoTalk deployment

## Deployment model and limitations

ChitoTalk is a self-hosted group messenger. Anyone can sign up with a username, display name, and password; no invitation code is required. The client signs in with the normal Matrix username and password, then initializes the Matrix Rust crypto store automatically. Browser and Linux builds use password-protected IndexedDB; the Windows build uses a DPAPI-protected local store key. Users do not manage recovery keys in the current UI.

Text rooms created by the current client use Matrix end-to-end encryption. The server still sees room membership and event metadata, and voice media is relayed through LiveKit rather than end-to-end encrypted. The automated tests verify API authorization contracts, not a full security audit or end-to-end operation on every device and network.

The built-in sound-effects bot is visible when it joins and publishes generated audio only. It cannot subscribe to other participants or hear their audio. User audio clips stay on the user's device; arbitrary third-party bots and music playback are not supported.

## Existing VPS

The configured address is `https://chitoproject.ir:10443`, with public IPv4 `46.249.107.214`. The existing service on `chitoproject.ir:9443` is separate. ChitoTalk uses these ports:

| Protocol | Ports | Purpose |
|---|---|---|
| TCP | 10443 | Website, account API, and LiveKit signaling (`/rtc` WebSocket path) |
| TCP | 17881 | LiveKit TURN/control service |
| TCP | 5349 | TURN over TLS |
| UDP | 17882 | LiveKit media |
| UDP | 3478 | TURN |
| UDP | 49160–49200 | Relayed voice media |

Open these in both the VPS firewall and provider firewall. Do not change the DNS or routing used by the existing 9443 service. TURN/TLS on 5349 can still be blocked by networks that allow TLS only on 443. The installer does not use or modify ports 80, 443, or 9443.

A trusted certificate matching `chitoproject.ir` must already exist on the VPS. The initial install refuses to replace existing application state. Docker Compose v2 is required. Review the installer and confirm the DNS, certificate paths, and firewall rules before using it on a new server.

## Updating the existing installation

Run this on the VPS as a user with `sudo`:

```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl && \
  curl -fsSL https://raw.githubusercontent.com/Alidl81/chitotalk/main/deploy/bootstrap-vps.sh | sudo bash
```

The bootstrap installs missing host prerequisites (`git`, Docker, Docker Compose v2, Python, OpenSSL, and CA certificates), checks that the existing checkout points to the official repository, fast-forwards the `main` branch, and runs `deploy/upgrade-signup.sh`. It does not replace `/opt/chitotalk-state`, the database, Synapse signing keys, Matrix accounts, or message history. It rebuilds the API, web, and sound-bot services; those services restart briefly. LiveKit, TURN, Synapse, and PostgreSQL are not recreated by the update script.

If the VPS already has a Git checkout with local changes, the bootstrap stops rather than overwriting them. Review or commit those changes before updating.

## Installing on a new VPS

The bootstrap requires an apt-based Linux host. Ubuntu 22.04/24.04 are the reference environments. If Docker or Compose is missing on another distribution, install Docker Engine and the Compose v2 plugin from that distribution’s supported packages first. Place the trusted certificate and matching private key on the server first, and make sure the TURN hostname resolves to the VPS public IPv4. Then run the bootstrap with these environment variables set:

```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl && \
  sudo env \
    CHITOTALK_DOMAIN=chitoproject.ir \
    CHITOTALK_CERT=/path/to/fullchain.pem \
    CHITOTALK_KEY=/path/to/privkey.pem \
    CHITOTALK_PUBLIC_IP=46.249.107.214 \
    bash -c 'curl -fsSL https://raw.githubusercontent.com/Alidl81/chitotalk/main/deploy/bootstrap-vps.sh | bash'
```

Use the actual domain, certificate paths, and public IPv4 for the new host. The installer validates the certificate, DNS, local relay address, and required ports. It refuses to overwrite an existing `/opt/chitotalk-state` directory.

## Account signup

Account creation is open: a user chooses a username, display name, and password. No invitation code or administrator-provided secret is required. The web gateway rate-limits registration attempts by client IP, and Synapse remains private behind the API. Existing installations are migrated automatically by `deploy/upgrade-signup.sh`, which removes the obsolete signup-code setting while preserving the Synapse registration secret, accounts, messages, and other service keys.

Open the web app at `https://chitoproject.ir:10443` and choose **ساخت حساب**. After signup, the user is signed in automatically; future logins need only username and password. Google login is not included.

## Group and voice permissions

Matrix room membership is the access boundary for a group. New groups are private and invite-only. An invited account must accept the invitation and become a joined member before the API will issue a LiveKit token. The API also verifies the Matrix access token and device ID. Every joined member can connect, publish microphone audio, and subscribe to other participants. Matrix power levels govern room invitations and state changes.

This intentionally simplified model does not yet expose Discord-style role hierarchies or per-channel `Connect`/`Speak` overrides. Microphone permission from the browser/WebView and operating system is a separate device-level permission; it does not grant group membership.

## Desktop origins and device permissions

The Windows Tauri client uses `https://tauri.localhost`; the Linux Tauri client uses `tauri://localhost`. The FastAPI origin allow-list and Nginx Matrix CORS configuration include both desktop origins. The hosted web client uses the public HTTPS origin.

Joining a voice room requests microphone access once, then immediately stops the temporary capture so the call starts muted. If the user denies it, they can still join as a listener and retry from the microphone control. In Tauri, the WebView permission handler allows that microphone request, and OS-level privacy controls still apply. Microphone and speaker lists are read from the platform media-device API. Output-device switching depends on WebKit/WebView support for audio output selection; if the platform does not expose it, the system default speaker is used. AppImage users may need the system FUSE 2 compatibility package (`libfuse2` on older Ubuntu releases or `libfuse2t64` on Ubuntu 24.04); the DEB package is an alternative when FUSE is unavailable. Linux desktop packages require WebKitGTK 4.1 and a desktop audio/permission portal capable of providing microphone access.

## Old rooms from the previous prototype

Older encrypted rooms remain on the server and are shown when the account is joined. A device can decrypt them when its Rust crypto store contains the required room keys; without those local keys, the affected messages stay unreadable rather than being changed or silently downgraded. Existing accounts and server data are retained.

## Operational checks

```bash
sudo docker compose -f /opt/chitotalk-repo/deploy/compose.yaml ps
sudo docker compose -f /opt/chitotalk-repo/deploy/compose.yaml logs --tail 100 api web soundbot
curl --fail https://chitoproject.ir:10443/api/health
```

The health endpoint only confirms that the API process responds. It does not prove that signup, login, audio, TURN fallback, desktop microphone permissions, or bot audio works end to end. Make a real call from the actual networks and devices that will use the service.

## Desktop build artifacts

Each successful GitHub Actions run uploads:

- `windows-nsis-x64`: Windows installer (`*-setup.exe`).
- `linux-desktop-x64`: Linux AppImage and DEB packages.

Open the repository's **Actions** tab, select the successful **Build and test** run, and download the artifact for the target operating system. Artifacts are retained for 30 days. They are not automatically published as a GitHub Release.

## Automatic VPS deployment from GitHub Actions

The repository includes a `Deploy VPS` workflow. It runs only for `main` pushes after backend and frontend verification in that workflow pass. Set the repository variable `CHITOTALK_VPS_DEPLOY_ENABLED` to `true`, then configure these repository secrets once:

- `CHITOTALK_VPS_HOST` with the VPS hostname or IPv4 address.
- `CHITOTALK_VPS_USER` with a restricted SSH deployment user that can run `sudo` for Docker and `/opt/chitotalk-repo`.
- `CHITOTALK_VPS_SSH_KEY` with the private key for that user.

The remote checkout must point to `https://github.com/Alidl81/chitotalk.git`. Before rebuilding, the workflow confirms that `origin/main` equals the exact GitHub commit that triggered the run and that the checkout has no local changes. It then runs `deploy/upgrade-signup.sh`, preserving the existing state directory and Matrix data.
