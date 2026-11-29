#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

if [[ "${CHITOTALK_ALLOW_EXPERIMENTAL:-}" != 1 ]]; then
  echo 'Experimental build: upgrade disabled without CHITOTALK_ALLOW_EXPERIMENTAL=1.' >&2
  exit 1
fi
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

# Do not print secret values, regenerate an existing code, or replace other
# settings. The known generated Synapse config stores a quoted hex secret.
python3 - "$state" <<'PY'
import os
import pathlib
import re
import secrets
import sys
import tempfile

state = pathlib.Path(sys.argv[1])
env_path = state / 'secrets.env'
code_path = state / 'signup-code'
yaml_path = state / 'synapse' / 'chitotalk.yaml'

def fail(message):
    raise SystemExit(message)

config = yaml_path.read_text(encoding='utf-8')
matches = re.findall(r'^registration_shared_secret:\s*["\']?([0-9a-f]{64})["\']?\s*$', config, re.MULTILINE)
if len(matches) != 1:
    fail('Could not safely identify the existing Synapse registration secret; no changes made.')
registration_secret = matches[0]
contents = env_path.read_text(encoding='utf-8')
def value_for(key):
    values = re.findall(r'^' + re.escape(key) + r'=([^\r\n]*)$', contents, re.MULTILINE)
    if len(values) > 1:
        fail('Duplicate configuration key; no changes made.')
    return values[0] if values else None

existing_secret = value_for('SYNAPSE_REGISTRATION_SECRET')
if existing_secret is not None and existing_secret != registration_secret:
    fail('Registration secret differs from Synapse config; no changes made.')
existing_code = value_for('CHITOTALK_SIGNUP_CODE')
if existing_code is not None and not re.fullmatch(r'[0-9a-f]{48}', existing_code):
    fail('Existing signup code is not a supported generated code; no changes made.')
if code_path.is_symlink():
    fail('Signup code path is a symlink; no changes made.')
saved_code = code_path.read_text(encoding='utf-8').strip() if code_path.exists() else None
if saved_code is not None and not re.fullmatch(r'[0-9a-f]{48}', saved_code):
    fail('Stored signup code is invalid; no changes made.')
if existing_code and saved_code and existing_code != saved_code:
    fail('Stored signup codes do not match; no changes made.')
code = existing_code or saved_code or secrets.token_hex(24)

# Create the recoverable code first; a retry can reconcile it if interrupted.
if not code_path.exists():
    fd = os.open(code_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write(code + '\n')
        f.flush()
        os.fsync(f.fileno())
else:
    os.chown(code_path, 0, 0)
    os.chmod(code_path, 0o600)

new_content = contents
for key, value, existing in (
    ('SYNAPSE_REGISTRATION_SECRET', registration_secret, existing_secret),
    ('CHITOTALK_SIGNUP_CODE', code, existing_code),
):
    if existing is None:
        if new_content and not new_content.endswith('\n'):
            new_content += '\n'
        new_content += f'{key}={value}\n'
if new_content != contents:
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
print('Signup configuration prepared; existing data and keys retained.')
PY

docker compose -f deploy/compose.yaml config --quiet
docker compose -f deploy/compose.yaml up -d --build --no-deps api web soundbot
echo 'Experimental API, web, and sound-bot services rebuilt. Share the signup code privately; see docs/deployment.md.'
