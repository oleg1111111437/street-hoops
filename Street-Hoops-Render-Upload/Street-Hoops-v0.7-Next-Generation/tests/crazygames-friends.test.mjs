import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrazyGamesFriends, roomFromInvite } from '../public/client/crazygames-friends.js';
const lobby = 'a'.repeat(48);
test('friends SDK uses actual lobby ID, updates joinability and honors launch invite', async () => {
  /** @type {any[]} */
  const calls = [];
  /** @type {(value:unknown)=>void} */
  let listener = () => {};
  const sdk = {
    inviteParams: { room: lobby },
    isInstantMultiplayer: true,
    addJoinRoomListener: (/** @type {(value:unknown)=>void} */ l) => {
      listener = l;
    },
    removeJoinRoomListener: () => calls.push('remove'),
    updateRoom: (/** @type {unknown} */ value) => calls.push(value),
    leftRoom: () => calls.push('left'),
    inviteLink: () => 'https://example.test/invite',
  };
  const friends = createCrazyGamesFriends({
    init: async () => {},
    game: () => sdk,
    join: (id) => calls.push(id),
    instant: () => calls.push('instant'),
  });
  await friends.start();
  friends.update({ lobby, joinable: true });
  friends.update({ lobby, joinable: true });
  assert.equal(friends.link(lobby), 'https://example.test/invite');
  listener({ room: 'bad' });
  assert.equal(roomFromInvite({ room: 'bad' }), null);
  friends.update({ lobby, joinable: false });
  friends.dispose();
  assert.deepEqual(calls, [
    lobby,
    { roomId: lobby, isJoinable: true, inviteParams: { room: lobby } },
    { roomId: lobby, isJoinable: false, inviteParams: { room: lobby } },
    'left',
    'remove',
  ]);
  const instant = createCrazyGamesFriends({
    init: async () => {},
    game: () => ({ ...sdk, inviteParams: null }),
    join: (id) => calls.push(id),
    instant: () => calls.push('instant'),
  });
  await instant.start();
  assert.equal(calls.at(-1), 'instant');
});
