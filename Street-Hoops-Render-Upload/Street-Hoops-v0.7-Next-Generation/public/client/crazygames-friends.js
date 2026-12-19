/** @param {unknown} value */
export function roomFromInvite(value) {
  const id = /** @type {{room?: unknown}|null} */ (value)?.room;
  return typeof id === 'string' && /^[a-f0-9]{48}$/.test(id) ? id : null;
}

/** @param {{init: () => Promise<void>, game: () => any, join: (id: string) => void, instant: () => void}} options */
export function createCrazyGamesFriends({ init, game, join, instant }) {
  let sdkGame = /** @type {any} */ (null);
  let current = '';
  /** @param {unknown} params */
  const listener = (params) => {
    const id = roomFromInvite(params);
    if (id) join(id);
  };
  return {
    async start() {
      try {
        await init();
        sdkGame = game();
        if (!sdkGame) return;
        sdkGame.addJoinRoomListener?.(listener);
        const invited = roomFromInvite(sdkGame.inviteParams);
        if (invited) join(invited);
        else if (sdkGame.isInstantMultiplayer === true) instant();
      } catch {}
    },
    /** @param {{lobby: string, joinable: boolean}} lobby */
    update(lobby) {
      const key = lobby.lobby + ':' + lobby.joinable;
      if (key === current) return;
      current = key;
      try {
        sdkGame?.updateRoom?.({
          roomId: lobby.lobby,
          isJoinable: lobby.joinable,
          inviteParams: { room: lobby.lobby },
        });
      } catch {}
    },
    /** @param {string} lobby */
    link(lobby) {
      try {
        const link = sdkGame?.inviteLink?.({ room: lobby });
        return typeof link === 'string' && /^https:\/\//.test(link) ? link : '';
      } catch {
        return '';
      }
    },
    leave() {
      if (!current) return;
      current = '';
      try {
        sdkGame?.leftRoom?.();
      } catch {}
    },
    dispose() {
      this.leave();
      try {
        sdkGame?.removeJoinRoomListener?.(listener);
      } catch {}
      sdkGame = null;
    },
  };
}
