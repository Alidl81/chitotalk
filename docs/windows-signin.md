# Desktop sign-in and local data

This file replaces notes for an earlier encrypted-chat prototype. Those recovery keys, device verification steps, and local crypto-store keys are not part of the current simple ChitoTalk sign-in flow.

The current app uses a normal username and password. It does not ask users to create a PIN, recovery key, or encryption identity. The login session is held in the running app; users can sign in again after restarting it. Messages and call audio use secure transport but remain readable by the server operator.
