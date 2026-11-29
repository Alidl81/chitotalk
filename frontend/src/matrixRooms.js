const VOICE_ENCRYPTION_ALGORITHM = 'm.megolm.v1.aes-sha2';

// Keep this small read-only helper outside the crypto SDK bundle so the voice
// application can list its rooms without downloading Matrix crypto WASM first.
export function encryptedRooms(client) {
  return client.getRooms().filter(room => {
    if (room.getMyMembership() !== 'join') return false;
    const encryption = room.currentState.getStateEvents('m.room.encryption', '');
    const joinRule = room.currentState.getStateEvents('m.room.join_rules', '');
    return encryption?.getContent()?.algorithm === VOICE_ENCRYPTION_ALGORITHM
      && joinRule?.getContent()?.join_rule === 'invite';
  });
}
