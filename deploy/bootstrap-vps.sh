#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

[[ $EUID == 0 ]] || { echo 'Run this bootstrap with sudo.' >&2; exit 1; }
command -v apt-get >/dev/null || { echo 'This bootstrap requires an apt-based Linux host.' >&2; exit 1; }

REPO_URL=${CHITOTALK_REPO_URL:-https://github.com/Alidl81/chitotalk.git}
REPO_DIR=${CHITOTALK_REPO_DIR:-/opt/chitotalk-repo}
STATE_DIR=/opt/chitotalk-state

case "$REPO_URL" in
  https://github.com/Alidl81/chitotalk.git|git@github.com:Alidl81/chitotalk.git) ;;
  *) echo 'CHITOTALK_REPO_URL must point to the official ChitoTalk repository.' >&2; exit 1 ;;
esac

apt-get update
packages=(ca-certificates curl git openssl python3)
if ! command -v docker >/dev/null; then
  apt-cache show docker-compose-v2 >/dev/null 2>&1 || { echo 'Docker Compose v2 is not available in this host's apt repositories. Install Docker Engine and the Compose v2 plugin first.' >&2; exit 1; }
  packages+=(docker.io docker-compose-v2)
elif ! docker compose version >/dev/null 2>&1; then
  apt-cache show docker-compose-v2 >/dev/null 2>&1 || { echo 'Docker Compose v2 is missing and is not available in this host's apt repositories.' >&2; exit 1; }
  packages+=(docker-compose-v2)
fi
DEBIAN_FRONTEND=noninteractive apt-get install -y "${packages[@]}"

if command -v systemctl >/dev/null 2>&1; then
  systemctl enable --now docker
fi
docker info >/dev/null 2>&1 || { echo 'Docker daemon is not available after installation.' >&2; exit 1; }
docker compose version >/dev/null 2>&1 || { echo 'Docker Compose v2 is required.' >&2; exit 1; }

if git -C "$REPO_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if ! git config --global --get-all safe.directory | grep -Fxq "$REPO_DIR"; then
    git config --global --add safe.directory "$REPO_DIR"
  fi
  current_origin=$(git -C "$REPO_DIR" remote get-url origin)
  case "$current_origin" in
    https://github.com/Alidl81/chitotalk.git|git@github.com:Alidl81/chitotalk.git) ;;
    *) echo "The existing repository at $REPO_DIR has a different origin; refusing to replace it." >&2; exit 1 ;;
  esac
  git -C "$REPO_DIR" fetch --prune origin main
  git -C "$REPO_DIR" checkout main
  git -C "$REPO_DIR" pull --ff-only origin main
else
  [[ ! -e "$REPO_DIR" && ! -L "$REPO_DIR" ]] || { echo "The path $REPO_DIR already exists and is not a Git checkout." >&2; exit 1; }
  install -d -m 755 "$(dirname "$REPO_DIR")"
  git clone --branch main --depth 1 "$REPO_URL" "$REPO_DIR"
fi

if [[ -d "$STATE_DIR" ]]; then
  bash "$REPO_DIR/deploy/upgrade-signup.sh"
else
  : "${CHITOTALK_DOMAIN:?For a new server, set CHITOTALK_DOMAIN before running this bootstrap.}"
  : "${CHITOTALK_CERT:?For a new server, set CHITOTALK_CERT to the trusted certificate path.}"
  : "${CHITOTALK_KEY:?For a new server, set CHITOTALK_KEY to the private key path.}"
  : "${CHITOTALK_PUBLIC_IP:?For a new server, set CHITOTALK_PUBLIC_IP to the public IPv4 address.}"
  CHITOTALK_DOMAIN="$CHITOTALK_DOMAIN" \
  CHITOTALK_CERT="$CHITOTALK_CERT" \
  CHITOTALK_KEY="$CHITOTALK_KEY" \
  CHITOTALK_PUBLIC_IP="$CHITOTALK_PUBLIC_IP" \
    bash "$REPO_DIR/deploy/install.sh"
fi
