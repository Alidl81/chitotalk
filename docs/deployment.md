# ChitoTalk experimental deployment

**Not a production release.** This configuration is an integration prototype; installation is disabled by default. Do not use it for sensitive conversations. The prototype attempts client-side voice E2EE with a manually shared key; key management, rekeying, revocation and the integrated media path require independent validation. Verify actual chat E2EE and identity verification behavior before relying on it. LiveKit provides encrypted transport even where media E2EE is not enabled; the server can access media without E2EE.

Server bots follow a code-defined manifest and adapter contract. A bot is explicitly added to a room after the client sends an encrypted Matrix announcement and the homeserver confirms the event. Each bot has a per-room LiveKit identity and capability list. The only currently registered bot is the `soundboard` demo, displayed as `ChitoBot · Soundboard`; its capabilities are `audio.publish` and `soundboard.trigger`, and it publishes two locally generated tones. Its LiveKit token grants `canPublish=true`, `canPublishSources=["microphone"]`, `canSubscribe=false`, `canPublishData=false`, `roomAdmin=false`, and `roomRecord=false`; the Python RTC client also sets `auto_subscribe=False`. The service has no inbound audio reader. While any server bot runs, the API and bot process temporarily handle the shared voice key and the VPS operator can access it; this is not privacy from the host. Custom audio files stay on the user's device and are not sent to the bot. Bots stop when the controller leaves, loses Matrix/voice access, or stops renewing its 45-second lease; the maximum session is 30 minutes. The self-hosted LiveKit `RemoveParticipant` operation disconnects an active bot; its internal-only 120-second join token is not revoked by LiveKit and expires on its own.

To add a future server bot, a maintainer must add a reviewed `BotManifest` in `backend/bot_contract.py`, add a corresponding server-side adapter in `backend/bot_service.py`, and add/update the room UI action renderer for its declared actions. The manifest lists its code ID, description, capabilities and actions; actions outside that list are rejected. The current contract supports only `audio.publish` and `soundboard.trigger`. It rejects audio/data subscriptions, data publishing, room administration and recording. A new media source or capability requires an explicit code change and review of the generated LiveKit token. This is not a user-uploadable plugin system: arbitrary third-party bots, music provider integration and music playback are not implemented.

## Prerequisites

- A DNS name pointing to the public IPv4 of this VPS, plus that exact IPv4 as `CHITOTALK_PUBLIC_IP`. The existing `chitoproject.ir:9443` service must remain unchanged. This draft publishes TCP 10443, 17881 and 5349, plus UDP 17882, 3478 and 49160-49200; it does not bind 9443. Use `chitoproject.ir` only if it resolves to this public IPv4 and the trusted certificate covers that exact hostname. Coturn runs in host networking and maps its relay address to the detected host route address; if the VPS is behind NAT, the provider/router must forward TCP 5349 and UDP 3478 and UDP 49160-49200 to that address without changing ports. Use only a single public IPv4 for the configured hostname in this draft. Do not change the existing service's DNS or routing configuration; ChitoTalk would be reached at `https://chitoproject.ir:10443`.
- A trusted CA full-chain certificate and matching private key already present on the server. This installer does not obtain or renew certificates. Since 80 and 443 are occupied, HTTP-01 and TLS-ALPN-01 are not assumed available; DNS-01 or an existing trusted certificate is an option. Never use a self-signed certificate or bypass certificate validation for the web client.
- Root shell access; Ubuntu/Debian; Docker and Docker Compose v2. If Docker is absent, the experimental installer attempts to install `docker.io` and `docker-compose-v2` with apt after checking for package removals. Docker can change packet-filtering behavior, so an existing VPS needs its firewall rules reviewed; the installer does not edit Caddy, Xray, UFW, or existing listening services.
- TCP 10443, 17881 and 5349, and UDP 17882, 3478 and 49160-49200 available on the server and permitted at the provider firewall. Port conflicts fail installation. Coturn provides TURN/UDP on 3478 and TURN/TLS on 5349, using the `chitoproject.ir` certificate and ten-minute TURN REST credentials. It relays media over UDP 49160-49200. Networks that permit TLS only on TCP 443 can still block this fallback; this setup does not occupy or route through 443. TURN requires direct public-IP reachability or a port-preserving NAT mapping for the relay range.

DNS, certificate files, exact resources, and real-world network access must be confirmed by the server operator. A working secure-context microphone requires a valid HTTPS origin.

## Experimental setup only

After checking the entire repository and resolving the security gaps, the operator may run this in the repository checkout:

```bash
sudo env CHITOTALK_ALLOW_EXPERIMENTAL=1 \
  CHITOTALK_DOMAIN='chitoproject.ir' \
  CHITOTALK_PUBLIC_IP='203.0.113.10' \
  CHITOTALK_CERT='/absolute/path/fullchain.pem' \
  CHITOTALK_KEY='/absolute/path/privkey.pem' \
  bash deploy/install.sh
```

Do not expose an experimental installation to untrusted users. This installer refuses to overwrite `/opt/chitotalk-state`; if it fails partway through, inspect state and logs rather than blindly rerunning it. It writes secrets under that root-only directory. Docker must be running. The documented command does not alter ports 22, 80, 443, 2053, 8043, 8082, 8443, 8444, or 9443.

Registration is disabled. A trusted server administrator may create each Matrix account interactively once Synapse has started (choose non-admin for ordinary users):

```bash
sudo docker compose -f deploy/compose.yaml exec synapse \
  register_new_matrix_user http://localhost:8008 -c /data/chitotalk.yaml
```

The registration secret is in the restricted Synapse config; do not share it. Registration by the public is disabled. Restrict room membership to invited, trusted accounts and check that clients actually use encrypted rooms.

The example IP above is a placeholder; set the server's real public IPv4. The installer verifies that the hostname resolves to that IP, checks the TLS certificate against the hostname and CA trust, discovers the host-side IPv4 relay address, and refuses occupied listener/relay ports. The Coturn container uses host networking, so it has no static container IP or Docker port mappings. If NAT is involved, the operator must forward the exact UDP ports unchanged and verify the public address mapping. Certificates and TURN configuration are copied for the unprivileged Coturn UID/GID 65534 with mode 600; update both Coturn certificate copies after renewal, then recreate the Coturn container.

Check service state and liveness:

```bash
sudo docker compose -f deploy/compose.yaml ps
sudo docker compose -f deploy/compose.yaml logs --tail 100
curl --fail https://chitoproject.ir:10443/api/health
```

The liveness endpoint is not an end-to-end test. Test login, encryption state, device verification, two-way audio, reconnection, TURN/UDP and TURN/TLS reachability from actual client networks, and bot publish-only behavior before relying on them. The web client obtains ten-minute TURN credentials from the authenticated voice-token endpoint and passes both `turn:<domain>:3478?transport=udp` and `turns:<domain>:5349?transport=tcp` to LiveKit JS through `Room.connect`'s `rtcConfig.iceServers`. Confirm these paths reach the server and that UDP relay ports 49160-49200 are forwarded unchanged. TCP/TLS 5349 does not handle networks that allow TLS only on 443. Server room signing keys and database must be backed up securely; client E2EE key backups require separate design and testing. No automatic backup, high availability, renewal, or failover is included.

The web and LiveKit certificates are copied into `/opt/chitotalk-state`. After independent renewal, install the updated fullchain and matching private key with mode 600 there and recreate the web container to reload them. Also update `/opt/chitotalk-state/coturn/tls.crt` and `tls.key` with files owned by 65534:65534 and mode 600, then recreate Coturn. Validate the chain and host name first. Monitor certificate expiration.
