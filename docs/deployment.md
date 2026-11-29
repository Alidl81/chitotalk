# ChitoTalk deployment

## Current behavior and limits

This is an early test build, not a production release. It has not passed an independent security audit or full real-network call testing. Use it only with trusted people.

Signup and login use a username and password. Signup also needs the private invite code once; users never handle Matrix, encryption keys, recovery codes, PINs, or device verification. Messages and audio are protected in transit with HTTPS/WSS and WebRTC's normal secure transport. They are not end-to-end encrypted: the server operator can access message and call content. Do not use it for sensitive conversations.

The soundboard demo bot is visible when it joins and publishes generated audio only. It cannot subscribe to other participants or hear their audio. User audio clips stay on the user's device; music playback and arbitrary third-party bots are not implemented.

## Existing VPS

The configured address is `https://chitoproject.ir:10443`, with public IPv4 `46.249.107.214`. The existing service on `chitoproject.ir:9443` is separate. ChitoTalk uses these ports:

| Protocol | Ports | Purpose |
|---|---|---|
| TCP | 10443 | Website, account API, and LiveKit signaling |
| TCP | 17881 | LiveKit TURN/control service |
| TCP | 5349 | TURN over TLS |
| UDP | 17882 | LiveKit media |
| UDP | 3478 | TURN |
| UDP | 49160–49200 | Relayed voice media |

Open these in both the VPS firewall and provider firewall. Do not change the DNS or routing used by the existing 9443 service. TURN/TLS on 5349 can still be blocked by networks that allow TLS only on 443. The installer does not use or modify ports 80, 443, or 9443.

A trusted certificate matching `chitoproject.ir` must already exist on the VPS. The initial install is gated by `CHITOTALK_ALLOW_EXPERIMENTAL=1`, requires Docker Compose v2, and refuses to replace existing application state. Read the full installer before using it on a new server.

## Updating the existing installation

After the updated `main` branch is available on GitHub, update the VPS checkout and rebuild only the app services:

```bash
cd /opt/chitotalk-repo
sudo git pull --ff-only origin main
sudo env CHITOTALK_ALLOW_EXPERIMENTAL=1 bash deploy/upgrade-signup.sh
```

The script preserves the existing database and Synapse keys, prepares a signup code in the protected state directory if needed, then rebuilds the API, web app, and sound-bot image. Those services restart briefly; the database, chat history, LiveKit, and TURN configuration stay in place. Do not run `deploy/install.sh` on an existing VPS.

The signup code is stored only on the VPS with root-only permissions. Read it directly on the VPS and share it privately with your friend:

```bash
sudo cat /opt/chitotalk-state/signup-code
```

Open `https://chitoproject.ir:10443`, choose **ساخت حساب**, and enter a username, a display name, a password, its confirmation, and the invite code. The user chooses their own login credentials. There is no pre-created default account. After signup, future logins need only username and password. Google login is not included; it needs a Google Cloud OAuth client and a configured callback, so it is not the simplest first version.

The invite code is a shared signup gate, not an encryption key. Anyone who has it can register while it remains active. Keep it private and avoid putting it in screenshots or public logs. Nginx limits signup attempts; this is still not an individual, one-use invitation system.

## Old rooms from the previous prototype

The previous build created end-to-end-encrypted rooms. The simplified client does not ask users to set up encryption and cannot read those old encrypted rooms, so it hides them instead of changing them or showing unreadable messages. Create new rooms in the updated client. Existing accounts and server data are retained.

## Operational checks

```bash
sudo docker compose -f /opt/chitotalk-repo/deploy/compose.yaml ps
sudo docker compose -f /opt/chitotalk-repo/deploy/compose.yaml logs --tail 100 api web soundbot
curl --fail https://chitoproject.ir:10443/api/health
```

The health endpoint only confirms that the API process responds. It does not prove that signup, login, audio, TURN fallback, Windows installation, or bot audio works end to end. A real call should be checked from the user's actual networks and devices before relying on it.
