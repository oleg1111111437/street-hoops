import { ITEMS, appearance } from '../../public/competitive.js';

export class Inventory {
  /**
   * @param {import('./sqlite-repository.mjs').SQLiteAccountsRepository} store
   * @param {import('./profiles.mjs').PlayerProfiles} profiles
   */
  constructor(store, profiles) {
    this.store = store;
    this.profiles = profiles;
  }
  /** @param {string} name @param {any} raw */
  cosmetic(name, raw) {
    return this.store.transaction(() => {
      let p = this.profiles.get(name);
      p.appearance = appearance(raw);
      this.profiles.save(p);
      return this.profiles.profile(name);
    });
  }
  /** @param {string} name @param {unknown} id */
  purchase(name, id) {
    return this.store.transaction(() => {
      let p = this.profiles.get(name),
        item = ITEMS.find((i) => i.id === id);
      if (!item) throw Error('Unknown item');
      if (!p.inventory.includes(id)) {
        if (item.rank && p.rp < item.rank) throw Error('Rank requirement not met');
        if (p.hc < item.price) throw Error('Not enough Hoops Coins');
        p.hc -= item.price;
        p.inventory.push(id);
        const date = new Date().toISOString();
        this.store.recordPurchase(name, item.id, item.price, date);
        p.purchases.unshift({ id, price: item.price, date });
        p.purchases = p.purchases.slice(0, 100);
      }
      p.equipped[item.slot] = id;
      this.profiles.save(p);
      return this.profiles.profile(name);
    });
  }
  /** @param {string} name @param {unknown} slot */
  unequip(name, slot) {
    if (!ITEMS.some((item) => item.slot === slot)) throw Error('Unknown equipment slot');
    return this.store.transaction(() => {
      let p = this.profiles.get(name);
      delete p.equipped[/** @type {string} */ (slot)];
      this.profiles.save(p);
      return this.profiles.profile(name);
    });
  }
}
