/** @param {import('../accounts.mjs').Accounts} accounts */
export function createAccountServices(accounts) {
  return {
    auth: {
      accountFor: accounts.auth.bind(accounts),
      sessionFor: accounts.session.bind(accounts),
      login: accounts.login.bind(accounts),
      logout: accounts.logout.bind(accounts),
    },
    economy: {
      profile: accounts.profile.bind(accounts),
      matchmakingProfiles: accounts.matchmakingProfiles,
      rolloverSeason: accounts.rolloverSeason,
      leaders: accounts.leaders.bind(accounts),
      upgradePlayer: accounts.upgradePlayer.bind(accounts),
      setBuild: accounts.setBuild.bind(accounts),
      chooseStory: accounts.chooseStory.bind(accounts),
      purchase: accounts.purchase.bind(accounts),
      unequip: accounts.unequip.bind(accounts),
      cosmetic: accounts.cosmetic.bind(accounts),
      blockedPairs: accounts.blockedPairs,
      stageResult: accounts.stageResult,
      replayResult: accounts.replayResult,
      settleTeam: accounts.settleTeam.bind(accounts),
      settle: accounts.settle.bind(accounts),
      finishSolo: accounts.finishSolo.bind(accounts),
    },
  };
}
