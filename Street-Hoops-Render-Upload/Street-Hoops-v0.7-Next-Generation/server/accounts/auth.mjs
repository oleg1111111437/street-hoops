import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { newProfile } from './profiles.mjs';

/** @param {string} s */
const hash = (s) => createHash('sha256').update(s).digest('hex');
const derivePassword = promisify(scrypt);
const maxAuthJobs = 4;
const sessionLifetime = 30 * 86400000;

export class AuthenticationBusy extends Error {}

export class AuthSessions {
  #authJobs = 0;
  /**
   * @param {import('./sqlite-repository.mjs').SQLiteAccountsRepository} store
   * @param {import('./profiles.mjs').PlayerProfiles} profiles
   */
  constructor(store, profiles) {
    this.store = store;
    this.profiles = profiles;
  }
  /** @param {unknown} name @param {unknown} password */
  async login(name, password, create = false) {
    const accountName = String(name || '')
      .trim()
      .toLowerCase();
    if (
      !/^[a-z0-9_]{3,24}$/.test(accountName) ||
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128
    )
      throw Error('Use 3–24 letters/numbers/underscore and a password of 8–128 characters.');
    const row = this.store.passwordFor(accountName);
    if (create && row) throw Error('Account already exists');
    if (this.#authJobs >= maxAuthJobs) {
      throw new AuthenticationBusy('Sign-in is busy. Please try again.');
    }

    const salt = create
      ? randomBytes(16).toString('hex')
      : String(row?.salt || 'street-hoops-dummy-salt');
    this.#authJobs++;
    let computed;
    try {
      computed = await derivePassword(password, salt, 32);
    } finally {
      this.#authJobs--;
    }

    if (create) {
      const inserted = this.store.register(
        accountName,
        salt,
        computed.toString('hex'),
        newProfile(accountName),
      );
      if (!inserted) throw Error('Account already exists');
    } else {
      const expected = typeof row?.password === 'string' ? Buffer.from(row.password, 'hex') : null;
      if (
        !expected ||
        expected.length !== computed.length ||
        !timingSafeEqual(computed, expected)
      ) {
        throw Error('Invalid credentials');
      }
    }

    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    this.store.addSession(hash(token), accountName, now, now + sessionLifetime);
    return { token, profile: this.profiles.profile(accountName) };
  }
  /** @param {unknown} token */
  session(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    const row = this.store.sessionFor(hash(token), Date.now());
    if (typeof row?.name !== 'string' || typeof row.expires !== 'number') return null;
    return { name: row.name, expires: row.expires };
  }
  /** @param {unknown} token */
  auth(token) {
    return this.session(token)?.name ?? null;
  }
  /** @param {unknown} token */
  logout(token) {
    if (typeof token === 'string') this.store.revokeSession(hash(token));
  }
}
