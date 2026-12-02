# Desktop sign-in and local data

The current app uses a normal username and password and initializes Matrix Rust crypto automatically. It does not ask users to create a PIN, recovery key, or encryption identity. The browser and Linux desktop store the crypto database in password-protected IndexedDB; the Windows desktop stores its local crypto key with Windows DPAPI for the signed-in user.

The login session is held in the running app; users can sign in again after restarting it. Matrix text rooms use end-to-end encryption when the local room keys are available. Call audio is relayed through LiveKit and remains readable to the media server.
