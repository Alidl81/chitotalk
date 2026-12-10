# ChitoTalk Android packaging

Android uses the existing ChitoTalk Tauri identifier, shared Vite app, and
installed Android System WebView. The Tauri CLI pinned in the npm lockfile
generates the Android project during CI. The Rust mobile and desktop entry
points share the same initialization. Windows retains its existing DPAPI
implementation. Matrix text encryption still uses the browser-side Matrix
Rust crypto store. Existing encrypted device history is a compatibility
requirement.

The Android job builds ARM64 debug APK, release APK, and AAB artifacts.
An unsigned file has an explicit `-unsigned` suffix. For a signed main
build, set `CHITOTALK_ANDROID_KEYSTORE_BASE64`,
`CHITOTALK_ANDROID_STORE_PASSWORD`, `CHITOTALK_ANDROID_KEY_ALIAS`, and
`CHITOTALK_ANDROID_KEY_PASSWORD`. Reuse the production signing identity
for upgrades. Packaging-only pushes do not run the VPS deployment job.

Verify Android before advertising functional support. On a physical
device, test installation, login, a second Matrix device and key sharing,
message history after process restart, microphone permission denial and
retry, voice with another browser, Bluetooth and headset changes,
backgrounding, and resume after switching networks. Compare the encrypted
room event type and decrypted text on the two devices. Never paste device
keys or log private traffic. Camera, screen capture, foreground calls,
Android notifications and media E2EE remain outside this packaging change.
