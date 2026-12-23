import { rewardStatus, validVideo } from './store-rewards.mjs';
import { ITEMS, appearance } from '../../public/competitive.js';

export class Inventory {
  /**
   * @param {import('./sql-repository.mjs').SQLAccountsRepository} store
   * @param {import('./profiles.mjs').PlayerProfiles} profiles
   */
  constructor(store, profiles) {
    this.store = store;
    this.profiles = profiles;
  }

  /** @param {string} name @param {boolean} video */
  async rewards(name, video) {
    return rewardStatus(await this.profiles.get(name), video);
  }
  /** @param {string} name @param {string} today @param {string} [session] @param {unknown} [ticket] */
  claimBonus(name, today, session, ticket) {
    return this.store.transaction(async () => {
      const p = await this.profiles.get(name);
      const status = rewardStatus(p, !!session);
      if (today !== status.today) throw Error('New day. Reopen the store.');
      if (session !== undefined && (!session || !validVideo(session, ticket)))
        throw Error('Video offer expired.');
      if (!(session ? status.watched : status.claimed)) {
        p.storeBonus ??= {};
        p.storeBonus[session ? 'video' : 'daily'] = status.today;
        p.hc += session ? status.videoHC : status.dailyHC;
        await this.profiles.save(p);
      }
      return this.profiles.profile(name);
    });
  }
  /** @param {string} name @param {any} raw */
  cosmetic(name, raw) {
    return this.store.transaction(async () => {
      let p = await this.profiles.get(name);
      p.appearance = appearance(raw);
      await this.profiles.save(p);
      return this.profiles.profile(name);
    });
  }
  /** @param {string} name @param {unknown} id */
  purchase(name, id) {
    return this.store.transaction(async () => {
      let p = await this.profiles.get(name),
        item = ITEMS.find((i) => i.id === id);
      if (!item) throw Error('Unknown item');
      if (!p.inventory.includes(id)) {
        if (item.rank && p.rp < item.rank) throw Error('Rank requirement not met');
        if (p.hc < item.price) throw Error('Not enough Hoops Coins');
        p.hc -= item.price;
        p.inventory.push(id);
        const date = new Date().toISOString();
        await this.store.recordPurchase(name, item.id, item.price, date);
        p.purchases.unshift({ id, price: item.price, date });
        p.purchases = p.purchases.slice(0, 100);
      }
      p.equipped[item.slot] = id;
      await this.profiles.save(p);
      return this.profiles.profile(name);
    });
  }
  /** @param {string} name @param {unknown} slot */
  async unequip(name, slot) {
    if (!ITEMS.some((item) => item.slot === slot)) throw Error('Unknown equipment slot');
    return this.store.transaction(async () => {
      let p = await this.profiles.get(name);
      delete p.equipped[/** @type {string} */ (slot)];
      await this.profiles.save(p);
      return this.profiles.profile(name);
    });
  }
}
