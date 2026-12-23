import { SQLiteAccountsRepository } from './server/accounts/sqlite-repository.mjs';
import { PlayerProfiles } from './server/accounts/profiles.mjs';
import { AuthSessions } from './server/accounts/auth.mjs';
import { Inventory } from './server/accounts/inventory.mjs';
import { Settlements } from './server/accounts/settlements.mjs';

export { AccountError, AuthenticationBusy } from './server/accounts/auth.mjs';
export { seasonFor } from './server/accounts/calendar.mjs';

export class Accounts {
  /** @param {string | import('./server/accounts/sql-repository.mjs').SQLAccountsRepository} file */
  constructor(file) {
    this.store = typeof file === 'string' ? new SQLiteAccountsRepository(file) : file;
    this.ready = this.store.ready;
    const profiles = new PlayerProfiles(this.store);
    const auth = new AuthSessions(this.store, profiles);
    const inventory = new Inventory(this.store, profiles);
    this.settlements = new Settlements(this.store, profiles);
    const { solo, ranked } = this.settlements;
    this.stageResult = this.settlements.stage.bind(this.settlements);
    this.recoverResults = this.settlements.recover.bind(this.settlements);
    this.replayResult = this.settlements.replay.bind(this.settlements);
    this.get = profiles.get.bind(profiles);
    this.profile = profiles.profile.bind(profiles);
    this.matchmakingProfiles = profiles.matchmakingProfiles.bind(profiles);
    this.rolloverSeason = profiles.rolloverSeason.bind(profiles);
    this.leaders = profiles.leaders.bind(profiles);
    this.save = profiles.save.bind(profiles);
    this.login = auth.login.bind(auth);
    this.session = auth.session.bind(auth);
    this.auth = auth.auth.bind(auth);
    this.logout = auth.logout.bind(auth);
    this.registerAccount = auth.registerAccount.bind(auth);
    this.signIn = auth.signIn.bind(auth);
    this.signInCrazyGames = auth.signInCrazyGames.bind(auth);
    this.accountSession = auth.accountSession.bind(auth);
    this.withSession = auth.withSession.bind(auth);
    this.migrateSession = auth.migrateSession.bind(auth);
    this.changePassword = auth.changePassword.bind(auth);
    this.changeEmail = auth.changeEmail.bind(auth);
    this.requestReset = auth.requestReset.bind(auth);
    this.resetPassword = auth.resetPassword.bind(auth);
    this.flushRecovery = auth.flushRecovery.bind(auth);
    this.updateSettings = profiles.updateSettings.bind(profiles);
    this.cosmetic = inventory.cosmetic.bind(inventory);
    this.claimBonus = inventory.claimBonus.bind(inventory);
    this.rewards = inventory.rewards.bind(inventory);
    this.purchase = inventory.purchase.bind(inventory);
    this.unequip = inventory.unequip.bind(inventory);
    this.upgradePlayer = solo.upgradePlayer.bind(solo);
    this.setBuild = solo.setBuild.bind(solo);
    this.chooseStory = solo.chooseStory.bind(solo);
    this.blockedPairs = ranked.blockedPairs.bind(ranked);
    this.pairCount = ranked.pairCount.bind(ranked);
    this.teamPairCount = ranked.teamPairCount.bind(ranked);
  }
  get db() {
    if (!(this.store instanceof SQLiteAccountsRepository))
      throw Error('Direct SQLite access is unavailable for remote accounts.');
    return this.store.db;
  }
  async close() {
    await this.flushRecovery();
    await this.store.close();
  }
  /**
   * @param {string} id @param {readonly string[]} names @param {number} winner
   * @param {readonly number[]} score
   * @param {{ forfeit?: boolean, active?: readonly boolean[], leavers?: readonly number[] }} [options]
   */
  settle(id, names, winner, score, { forfeit = false, active = [true, true], leavers = [] } = {}) {
    return this.settlements.settle({
      kind: 'ranked',
      teamSize: 1,
      id,
      names,
      winner,
      score,
      forfeit,
      active,
      leavers,
    });
  }
  /**
   * @param {string} id @param {readonly string[]} names @param {number} winner
   * @param {readonly number[]} score
   * @param {{ forfeit?: boolean, active?: readonly boolean[], leavers?: readonly number[] }} [options]
   */
  settleTeam(
    id,
    names,
    winner,
    score,
    { forfeit = false, active = [true, true, true, true], leavers = [] } = {},
  ) {
    return this.settlements.settle({
      kind: 'ranked',
      teamSize: 2,
      id,
      names,
      winner,
      score,
      forfeit,
      active,
      leavers,
    });
  }
  /**
   * @param {string} id @param {string} name @param {'story'|'training'} kind
   * @param {number|string} index @param {string} summary @param {boolean} passed
   * @param {Record<string, number>} stats @param {string} grade
   */
  async finishSolo(id, name, kind, index, summary, passed, stats, grade, engaged = true) {
    const receipt = await this.settlements.settle({
      kind,
      id,
      names: [name],
      index,
      summary,
      passed,
      stats,
      grade,
      engaged,
    });
    return receipt[0];
  }
}
