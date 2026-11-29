# Windows Matrix local storage

The Windows desktop build creates one random 32-byte Matrix Rust crypto-store key for each `cryptoDatabasePrefix`. Rust protects each key with Windows DPAPI using the current Windows user scope. It does not set the machine-wide DPAPI flag. The encrypted key is stored under Tauri's per-user local app-data directory, typically:

```text
%LOCALAPPDATA%\ir.chitoproject.chitotalk\matrix-crypto\<SHA-256-of-cryptoDatabasePrefix>.dpapi
```

The prefix is hashed so the filename does not expose the homeserver or Matrix user. The key is returned to the local Tauri frontend only when the main window is at the packaged app origin (or the configured local Vite development origin). A missing file creates a new key. An unreadable or malformed existing file is kept and causes Matrix initialization to fail; it is never silently replaced.

The key is bound to the Windows user profile and has no recovery copy. Moving the key file to another Windows profile, losing DPAPI profile material, or deleting the file while its IndexedDB database remains can make that local crypto store unusable. Matrix messages and room keys are not backed up by this mechanism.

The web client uses the Matrix password as the Matrix SDK's `storagePassword` input for that login only. It does not store the password or access token. The Windows client uses the DPAPI-protected `storageKey` instead.

Because the web database is opened with the current Matrix password, changing that account password does not re-key an existing browser database. A user who still knows the old password can use the current session to remove this device and clear its local crypto store before changing passwords, but that can discard room keys that exist only in that store. If the old password is lost, the current web client has no supported safe password-rotation path for the existing database. A Matrix Recovery Key restores Secret Storage/cross-signing material; it does not decrypt or re-key the locally password-protected IndexedDB. Do not delete the old database and assume the Recovery Key will restore historical room keys unless a separately trusted Matrix key backup is available.

## Matrix identity and recovery status

Before enabling chat, the client creates or unlocks Secret Storage, runs the SDK cross-signing bootstrap, verifies that the current device is signed, and requires the user to save and confirm a generated Recovery Key on first setup. Recovery material is held in memory only. Cross-signing uploads use Matrix UI authentication; this prototype prompts for the account password when the homeserver requests it and fails if another UI-authentication stage is required.

The client sets `OnlySignedDevicesIsolationMode` before starting Matrix sync. It also stops message sends unless every joined remote user in the room has a cross-signing identity verified with the in-app SAS flow. Users compare the same seven emoji or three numbers on both devices, then explicitly confirm, report a mismatch, or cancel. A verification request is not shown as successful until the SDK verifier promise resolves and the request reaches its completed phase.

This prototype can inspect and restore an existing backup only when the SDK says its signature is trusted and its decryption key matches. It does not create a new backup: the current SDK's `resetKeyBackup()` implementation deletes all existing backup versions before creating another, so calling it cannot meet the requirement to preserve an existing or untrusted backup. Without a trusted matching backup, losing the local crypto store can make historical room keys unavailable. Secret Storage/cross-signing recovery does not by itself recover those room keys.

## Reset and recovery

The in-app **Remove this device and local keys** action first removes the Matrix device with password confirmation, stops the client, and clears the IndexedDB store for that exact crypto database prefix. It deletes only the corresponding DPAPI key file after that store clear succeeds. If clearing the store or deleting the key file fails, the UI reports that local cleanup was not confirmed and the key is retained when the store clear failed.

If the app can no longer initialize because a key is unavailable or unreadable, use another trusted Matrix session to remove the affected device. Then clear this app's WebView site data (including IndexedDB) and delete the matching `.dpapi` file under the path above before signing in again. The filename is the lowercase hexadecimal SHA-256 of the exact crypto database prefix, which includes the server origin, Matrix user ID, and device ID. Without a Matrix key backup, previously stored room keys may not be recoverable.

These are prototype safeguards. They do not establish a production security claim: the complete web and Windows lifecycle, recovery, account-password changes, backup compatibility, and multi-device verification still need independent testing and review.
