#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# This bootstrap intentionally fails closed until the application has passed
# security and end-to-end integration review. It never touches ports 80/443.
if [[ "${CHITOTALK_ALLOW_EXPERIMENTAL:-}" != 1 ]]; then
  printf '%s\n' 'Experimental build: production installation is disabled. Real-world signup, desktop, and voice integration have not been verified.' >&2
  exit 1
fi
[[ $EUID == 0 ]] || { echo 'Run as root.' >&2; exit 1; }
DOMAIN=${CHITOTALK_DOMAIN:-}
CERT=${CHITOTALK_CERT:-}
KEY=${CHITOTALK_KEY:-}
PUBLIC_IP=${CHITOTALK_PUBLIC_IP:-}
[[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ && "$DOMAIN" == *.* && "$DOMAIN" != *..* ]] || { echo 'Set CHITOTALK_DOMAIN to a DNS hostname.' >&2; exit 1; }
[[ -f "$CERT" && -f "$KEY" ]] || { echo 'Set CHITOTALK_CERT and CHITOTALK_KEY to an existing trusted certificate and private key.' >&2; exit 1; }
[[ -n "$PUBLIC_IP" ]] || { echo 'Set CHITOTALK_PUBLIC_IP to the public IPv4 address used by the TURN DNS name.' >&2; exit 1; }
for tool in openssl ss sha256sum ip python3 getent; do command -v "$tool" >/dev/null || { echo "Missing required utility: $tool" >&2; exit 1; }; done
python3 -c 'import ipaddress,sys; ipaddress.IPv4Address(sys.argv[1])' "$PUBLIC_IP" >/dev/null 2>&1 || { echo 'CHITOTALK_PUBLIC_IP must be a valid IPv4 address.' >&2; exit 1; }
openssl x509 -in "$CERT" -noout -checkhost "$DOMAIN" | grep -q 'does match' || { echo 'Certificate hostname mismatch.' >&2; exit 1; }
openssl x509 -in "$CERT" -noout -checkend 86400 >/dev/null || { echo 'Certificate expires within one day or is invalid.' >&2; exit 1; }
openssl verify -purpose sslserver -verify_hostname "$DOMAIN" -untrusted "$CERT" "$CERT" >/dev/null || { echo 'Certificate chain is not trusted by this host.' >&2; exit 1; }
dns_ipv4=$(getent ahostsv4 "$DOMAIN" | awk '{print $1}' | sort -u)
[[ "$dns_ipv4" == "$PUBLIC_IP" ]] || { echo 'The TURN hostname must resolve only to CHITOTALK_PUBLIC_IP.' >&2; exit 1; }
RELAY_IP=$(ip -4 route get 1.1.1.1 | awk '{for (i=1; i<=NF; i++) if ($i == "src") {print $(i+1); exit}}')
python3 -c 'import ipaddress,sys; ipaddress.IPv4Address(sys.argv[1])' "$RELAY_IP" >/dev/null 2>&1 || { echo 'Could not determine the host IPv4 relay address.' >&2; exit 1; }
ip -4 -o addr show | awk '{split($4,a,"/"); print a[1]}' | grep -Fxq "$RELAY_IP" || { echo 'TURN relay address is not assigned to a local interface.' >&2; exit 1; }
if [[ "$PUBLIC_IP" == "$RELAY_IP" ]]; then
  TURN_EXTERNAL_IP=$PUBLIC_IP
else
  TURN_EXTERNAL_IP="$PUBLIC_IP/$RELAY_IP"
fi
cert_pub=$(openssl x509 -in "$CERT" -pubkey -noout | openssl pkey -pubin -outform DER | sha256sum | cut -d' ' -f1)
key_pub=$(openssl pkey -in "$KEY" -pubout -outform DER | sha256sum | cut -d' ' -f1)
[[ "$cert_pub" == "$key_pub" ]] || { echo 'Certificate and key do not match.' >&2; exit 1; }
for port in 10443 17881 5349; do
  [[ -z "$(ss -H -lnt "( sport = :$port )")" ]] || { echo "TCP port $port is occupied; no services were changed." >&2; exit 1; }
done
for port in 17882 3478; do
  [[ -z "$(ss -H -lun "( sport = :$port )")" ]] || { echo "UDP port $port is occupied; no services were changed." >&2; exit 1; }
done
for ((port=49160; port<=49200; port++)); do
  [[ -z "$(ss -H -lun "( sport = :$port )")" ]] || { echo "TURN relay UDP port $port is occupied; no services were changed." >&2; exit 1; }
done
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
signup_code=$(openssl rand -hex 24)
bot_secret=$(openssl rand -hex 32)
turn_secret=$(openssl rand -hex 32)
cat > "$state/secrets.env" <<EOF
CHITOTALK_PUBLIC_ORIGIN=https://$DOMAIN:10443
LIVEKIT_API_KEY=$lk_key
LIVEKIT_API_SECRET=$lk_secret
LIVEKIT_PUBLIC_URL=wss://$DOMAIN:10443
SYNAPSE_REGISTRATION_SECRET=$registration_secret
CHITOTALK_SIGNUP_CODE=$signup_code
LIVEKIT_INTERNAL_URL=http://livekit:7880
BOT_SERVICE_URL=http://soundbot:18082
BOT_INTERNAL_SECRET=$bot_secret
TURN_AUTH_SECRET=$turn_secret
TURN_DOMAIN=$DOMAIN
TURN_TLS_PORT=5349
EOF
printf '%s\n' "$signup_code" > "$state/signup-code"
printf 'BOT_INTERNAL_SECRET=%s\n' "$bot_secret" > "$state/bot.env"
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
install -d -o 65534 -g 65534 -m 700 "$state/coturn"
install -o 65534 -g 65534 -m 600 "$CERT" "$state/coturn/tls.crt"
install -o 65534 -g 65534 -m 600 "$KEY" "$state/coturn/tls.key"
cat > "$state/coturn/turnserver.conf" <<EOF
listening-ip=$RELAY_IP
relay-ip=$RELAY_IP
external-ip=$TURN_EXTERNAL_IP
listening-port=3478
tls-listening-port=5349
realm=$DOMAIN
cert=/etc/coturn/tls.crt
pkey=/etc/coturn/tls.key
no-tcp
no-dtls
fingerprint
use-auth-secret
static-auth-secret=$turn_secret
min-port=49160
max-port=49200
no-multicast-peers
no-loopback-peers
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
user-quota=12
total-quota=96
max-bps=512000
bps-capacity=4000000
no-cli
EOF
chown 65534:65534 "$state/coturn/turnserver.conf"
chmod 600 "$state/coturn/turnserver.conf"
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
chmod 600 "$state/signup-code" "$state/secrets.env" "$state/bot.env" "$state/livekit.yaml" "$state/postgres.env" "$state/synapse/chitotalk.yaml"
root_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root_dir"
docker compose -f deploy/compose.yaml config --quiet
docker compose -f deploy/compose.yaml up -d --build
echo "Experimental instance started at https://$DOMAIN:10443"
echo 'Account signup requires the private invitation code; see docs/deployment.md.'
echo 'Open TCP 10443, 17881, 5349 and UDP 17882, 3478, 49160-49200 at the provider firewall.'
echo 'Coturn TURN/TLS is on TCP 5349; TURN relays use UDP 49160-49200. 5349 cannot pass firewalls that allow TLS only on TCP 443.'
echo 'Certificate must be from a trusted CA and renewed separately; copying the renewed certificate requires recreating the web container.'
