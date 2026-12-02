// Only joined groups are shown. Rust crypto is initialized before sync, so
// encrypted rooms remain first-class groups in the workspace.
export function joinedRooms(client) {
  return client.getRooms().filter(room => room.getMyMembership() === 'join');
}
