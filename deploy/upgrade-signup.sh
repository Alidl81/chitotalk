#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

[[ $EUID == 0 ]] || { echo 'Run as root.' >&2; exit 1; }
command -v python3 >/dev/null || { echo 'python3 is required.' >&2; exit 1; }
command -v flock >/dev/null || { echo 'flock is required.' >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo 'Docker daemon is not available.' >&2; exit 1; }
docker compose version >/dev/null || { echo 'Docker Compose v2 is required.' >&2; exit 1; }
root_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root_dir"
state=/opt/chitotalk-state
[[ -d "$state" && ! -L "$state" && -f "$state/secrets.env" && ! -L "$state/secrets.env" && -f "$state/synapse/chitotalk.yaml" && ! -L "$state/synapse/chitotalk.yaml" ]] || { echo 'Existing state/config not found or unsafe; refusing to proceed.' >&2; exit 1; }
exec 9>"$state/.signup-upgrade.lock"
flock -n 9 || { echo 'Another signup upgrade is running.' >&2; exit 1; }

# Preserve Synapse's registration secret and every other service credential.
# Only remove the obsolete shared signup code and its root-only local copy.
python3 - "$state" <<'PY'
import os
import pathlib
import sys
import tempfile

state = pathlib.Path(sys.argv[1])
env_path = state / 'secrets.env'
code_path = state / 'signup-code'
yaml_path = state / 'synapse' / 'chitotalk.yaml'

def fail(message):
    raise SystemExit(message)

config = yaml_path.read_text(encoding='utf-8')
registration_lines = [line for line in config.splitlines() if line.strip().startswith('registration_shared_secret:')]
if len(registration_lines) != 1:
    fail('Could not safely identify the existing Synapse registration secret; no changes made.')
registration_secret = registration_lines[0].split(':', 1)[1].strip().strip('"').strip("'")
if len(registration_secret) != 64 or any(ch not in '0123456789abcdef' for ch in registration_secret):
    fail('Existing Synapse registration secret has an unexpected format; no changes made.')
contents = env_path.read_text(encoding='utf-8')
original_contents = contents
secrets = [line.split('=', 1)[1] for line in contents.splitlines() if line.startswith('SYNAPSE_REGISTRATION_SECRET=')]
if len(secrets) != 1 or secrets[0] != registration_secret:
    fail('Registration secret differs from Synapse config; no changes made.')

# Older installs advertised LiveKit at the HTTPS root even though Nginx
# proxies signaling through /rtc. Migrate only that exact root URL; preserve
# every other service setting and refuse ambiguous env files.
env_lines = contents.splitlines(keepends=True)
livekit_indexes = [index for index, line in enumerate(env_lines) if line.startswith('LIVEKIT_PUBLIC_URL=')]
if len(livekit_indexes) != 1:
    fail('Could not safely identify LIVEKIT_PUBLIC_URL; no changes made.')
livekit_index = livekit_indexes[0]
livekit_value = env_lines[livekit_index].split('=', 1)[1].strip()
if livekit_value.startswith('wss://') and livekit_value.endswith(':10443'):
    env_lines[livekit_index] = f'LIVEKIT_PUBLIC_URL={livekit_value}/rtc\n'
    contents = ''.join(env_lines)
if code_path.is_symlink():
    fail('Signup code path is a symlink; no changes made.')
if code_path.exists() and not code_path.is_file():
    fail('Signup code path is not a regular file; no changes made.')
new_content = ''.join(line for line in contents.splitlines(keepends=True) if not line.startswith('CHITOTALK_SIGNUP_CODE='))
if new_content != original_contents:
    fd, temp_name = tempfile.mkstemp(prefix='.secrets.', dir=state)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(new_content)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp_name, env_path)
    finally:
        if os.path.exists(temp_name):
            os.unlink(temp_name)
os.chmod(env_path, 0o600)
if code_path.exists():
    code_path.unlink()
print('Public signup prepared; existing accounts, messages, and service keys retained.')
PY

docker compose -f deploy/compose.yaml config --quiet
docker compose -f deploy/compose.yaml up -d --build --no-deps api web soundbot
echo 'ChitoTalk API, web, and sound-bot services rebuilt. New accounts no longer need an invitation code.'
