# ChitoTalk experimental deployment

**Not a production release.** This configuration is an integration prototype; installation is disabled by default. Do not use it for sensitive conversations. The prototype attempts client-side voice E2EE with a manually shared key; key management, rekeying, revocation and the integrated media path require completion and independent validation before relying on them. Verify actual chat E2EE and identity verification behavior in the client before relying on it. LiveKit provides encrypted transport even where media E2EE is not enabled; the server can access media without E2EE.

## Prerequisites

- A DNS name pointing to the public IPv4 of this VPS. The existing `chitoproject.ir:9443` service must remain unchanged. This draft publishes ChitoTalk only on TCP 10443 and 17881, and UDP 17882; it does not bind 9443. The hostname `chitoproject.ir` can be used for ChitoTalk only if it already points to this VPS and a valid certificate for that name is available. Do not change the existing service's DNS or routing configuration; ChitoTalk would be reached at `https://chitoproject.ir:10443`.
- A trusted CA full-chain certificate and matching private key already present on the server. This installer does not obtain or renew certificates. Since 80 and 443 are occupied, HTTP-01 and TLS-ALPN-01 are not assumed available; DNS-01 or an existing trusted certificate is an option. Never use a self-signed certificate or bypass certificate validation for the web client.
- Root shell access; Ubuntu/Debian; Docker and Docker Compose v2. If Docker is absent, the experimental installer attempts to install `docker.io` and `docker-compose-v2` with apt after checking for package removals. Docker can change packet-filtering behavior, so an existing VPS needs its firewall rules reviewed; the installer does not edit Caddy, Xray, UFW, or existing listening services.
- TCP 10443 and 17881, and UDP 17882 available on the server and permitted at the provider firewall. Port conflicts fail installation. UDP is the primary media path, TCP is a fallback; TURN/TLS is **not** configured, so restrictive networks may fail.

DNS, certificate files, exact resources, and real-world network access must be confirmed by the server operator. A working secure-context microphone requires a valid HTTPS origin.

## Experimental setup only

After checking the entire repository and resolving the security gaps, the operator may run this in the repository checkout:

```bash
sudo env CHITOTALK_ALLOW_EXPERIMENTAL=1 \
  CHITOTALK_DOMAIN='example.org' \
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

Check service state and liveness:

```bash
sudo docker compose -f deploy/compose.yaml ps
sudo docker compose -f deploy/compose.yaml logs --tail 100
curl --fail https://example.org:10443/api/health
```

The liveness endpoint is not an end-to-end test. Test login, encryption state, device verification, two-way audio, reconnection, and port reachability from actual client networks. Server room signing keys and database must be backed up securely; client E2EE key backups require separate design and testing. No automatic backup, high availability, renewal, or failover is included.

Certificates are copied into `/opt/chitotalk-state`. After independent renewal, install the updated fullchain and matching private key with mode 600 there and recreate the web container to reload them. Validate the chain and host name first. Monitor certificate expiration.
