// Only joined ordinary rooms are shown. Historical encrypted rooms are kept
// on the server and are not silently downgraded by the simple client.
export function joinedRooms(client) {
  return client.getRooms().filter(room => room.getMyMembership() === 'join' && !room.hasEncryptionStateEvent());
}
