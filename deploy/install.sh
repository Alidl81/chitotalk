#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# This bootstrap intentionally fails closed until the application has passed
# security and end-to-end integration review. It never touches ports 80/443.
if [[ "${CHITOTALK_ALLOW_EXPERIMENTAL:-}" != 1 ]]; then
  printf '%s\n' 'Experimental build: production installation is disabled. Audio E2EE and integration have not been verified.' >&2
  exit 1
fi
[[ $EUID == 0 ]] || { echo 'Run as root.' >&2; exit 1; }
DOMAIN=${CHITOTALK_DOMAIN:-}
CERT=${CHITOTALK_CERT:-}
KEY=${CHITOTALK_KEY:-}
[[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ && "$DOMAIN" == *.* && "$DOMAIN" != *..* ]] || { echo 'Set CHITOTALK_DOMAIN to a DNS hostname.' >&2; exit 1; }
[[ -f "$CERT" && -f "$KEY" ]] || { echo 'Set CHITOTALK_CERT and CHITOTALK_KEY to an existing trusted certificate and private key.' >&2; exit 1; }
for tool in openssl ss sha256sum; do command -v "$tool" >/dev/null || { echo "Missing required utility: $tool" >&2; exit 1; }; done
openssl x509 -in "$CERT" -noout -checkhost "$DOMAIN" | grep -q 'does match' || { echo 'Certificate hostname mismatch.' >&2; exit 1; }
openssl x509 -in "$CERT" -noout -checkend 86400 >/dev/null || { echo 'Certificate expires within one day or is invalid.' >&2; exit 1; }
openssl verify -purpose sslserver -verify_hostname "$DOMAIN" -untrusted "$CERT" "$CERT" >/dev/null || { echo 'Certificate chain is not trusted by this host.' >&2; exit 1; }
cert_pub=$(openssl x509 -in "$CERT" -pubkey -noout | openssl pkey -pubin -outform DER | sha256sum | cut -d' ' -f1)
key_pub=$(openssl pkey -in "$KEY" -pubout -outform DER | sha256sum | cut -d' ' -f1)
[[ "$cert_pub" == "$key_pub" ]] || { echo 'Certificate and key do not match.' >&2; exit 1; }
for port in 10443 17881; do
  [[ -z "$(ss -H -lnt "( sport = :$port )")" ]] || { echo "TCP port $port is occupied; no services were changed." >&2; exit 1; }
done
[[ -z "$(ss -H -lun '( sport = :17882 )')" ]] || { echo 'UDP port 17882 is occupied; no services were changed.' >&2; exit 1; }
[[ ! -e /opt/chitotalk-state && ! -L /opt/chitotalk-state ]] || { echo 'Existing /opt/chitotalk-state found; refusing to overwrite it.' >&2; exit 1; }

if ! command -v docker >/dev/null; then
  command -v apt-get >/dev/null || { echo 'Docker missing; install Docker and Compose for this OS first.' >&2; exit 1; }
  echo 'Docker is absent. Installing Ubuntu/Debian docker.io and docker-compose-v2; Docker may change host firewall rules.' >&2
  apt-get update
  simulation=$(apt-get -s install docker.io docker-compose-v2)
  if grep -q 'packages will be REMOVED' <<<"$simulation"; then
    echo 'Docker installation would remove packages; aborting.' >&2; exit 1
  fi
  DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2
fi
docker info >/dev/null 2>&1 || { echo 'Docker daemon is not available.' >&2; exit 1; }
docker compose version >/dev/null || { echo 'Docker Compose v2 is required.' >&2; exit 1; }

state=/opt/chitotalk-state
install -d -m 700 "$state"
# The Synapse image runs as 991:991; postgres:16-alpine uses Alpine's 70:70.
install -d -o 991 -g 991 -m 700 "$state/synapse"
install -d -o 70 -g 70 -m 700 "$state/postgres"
install -m 600 "$CERT" "$state/tls.crt"
install -m 600 "$KEY" "$state/tls.key"
lk_key="CT$(openssl rand -hex 12)"
lk_secret=$(openssl rand -hex 32)
db_password=$(openssl rand -hex 32)
registration_secret=$(openssl rand -hex 32)
cat > "$state/secrets.env" <<EOF
CHITOTALK_PUBLIC_ORIGIN=https://$DOMAIN:10443
LIVEKIT_API_KEY=$lk_key
LIVEKIT_API_SECRET=$lk_secret
LIVEKIT_PUBLIC_URL=wss://$DOMAIN:10443
EOF
printf 'POSTGRES_PASSWORD=%s\n' "$db_password" > "$state/postgres.env"
cat > "$state/livekit.yaml" <<EOF
port: 7880
rtc:
  tcp_port: 17881
  udp_port: 17882
  use_external_ip: true
keys:
  $lk_key: $lk_secret
EOF
docker run --rm -v "$state/synapse:/data" -e "SYNAPSE_SERVER_NAME=$DOMAIN" -e SYNAPSE_REPORT_STATS=no matrixdotorg/synapse:v1.166.0 generate
cat > "$state/synapse/chitotalk.yaml" <<EOF
public_baseurl: "https://$DOMAIN:10443/"
enable_registration: false
registration_shared_secret: "$registration_secret"
federation_domain_whitelist: []
listeners:
  - port: 8008
    bind_addresses: ["0.0.0.0"]
    type: http
    tls: false
    x_forwarded: true
    resources:
      - names: [client]
        compress: false
database:
  name: psycopg2
  args:
    user: synapse
    password: "$db_password"
    database: synapse
    host: postgres
    cp_min: 1
    cp_max: 5
EOF
chown -R 991:991 "$state/synapse"
chmod 600 "$state/secrets.env" "$state/livekit.yaml" "$state/postgres.env" "$state/synapse/chitotalk.yaml"
root_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root_dir"
docker compose -f deploy/compose.yaml config --quiet
docker compose -f deploy/compose.yaml up -d --build
echo "Experimental instance started at https://$DOMAIN:10443"
echo 'Accounts must be created by the administrator; see docs/deployment.md.'
echo 'Open TCP 10443 and 17881 and UDP 17882 at the provider firewall. TURN/TLS is not configured.'
echo 'Certificate must be from a trusted CA and renewed separately; copying the renewed certificate requires recreating the web container.'
