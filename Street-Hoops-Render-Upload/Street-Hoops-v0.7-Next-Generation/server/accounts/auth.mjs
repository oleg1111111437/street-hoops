import { randomBytes, createHash } from 'node:crypto';
import { newProfile } from './profiles.mjs';
import { hashPassword, validatePassword, verifyPassword } from './passwords.mjs';
import { crazyGamesIdentity, portalAccount } from './crazygames-profile.mjs';
import { RESET_LIFETIME_MS } from './security-policy.mjs';

/** @param {string} value */
const hash = (value) => createHash('sha256').update(value).digest('hex');
const maxAuthJobs = 4;
const persistentLifetime = 30 * 86400000;
const temporaryLifetime = 12 * 3600000;

export class AuthenticationBusy extends Error {}

export class AccountError extends Error {
  /** @param {string} message @param {number} status @param {string} code */
  constructor(message, status = 400, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {unknown} value */
function normalizedName(value) {
  const name = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[a-z0-9_]{3,24}$/.test(name))
    throw new AccountError('Use 3–24 letters, numbers or underscores for your username.');
  return name;
}

/** @param {unknown} value */
function normalizedEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))
    throw new AccountError('Enter a valid email address.');
  return email;
}

/** @param {unknown} value */
function rememberChoice(value) {
  if (value !== undefined && typeof value !== 'boolean')
    throw new AccountError('Remember me must be true or false.');
  return value === true;
}

export class AuthSessions {
  #authJobs = 0;
  /** @type {Set<Promise<void>>} */
  #recoveryJobs = new Set();
  /**
   * @param {import('./sql-repository.mjs').SQLAccountsRepository} store
   * @param {import('./profiles.mjs').PlayerProfiles} profiles
   */
  constructor(store, profiles) {
    this.store = store;
    this.profiles = profiles;
  }

  /** @template T @param {() => Promise<T>} work */
  async passwordWork(work) {
    if (this.#authJobs >= maxAuthJobs)
      throw new AuthenticationBusy('Sign-in is busy. Please try again.');
    this.#authJobs++;
    try {
      return await work();
    } finally {
      this.#authJobs--;
    }
  }

  /** @param {import('./sqlite-repository.mjs').Credentials} expected */
  async assertCredentials(expected) {
    if (!(await this.store.credentialsMatch(expected)))
      throw new AccountError('Account security details changed. Please sign in again.', 401);
  }

  /** @param {string} name @param {boolean} remember */
  async issueSession(name, remember) {
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    const expires = now + (remember ? persistentLifetime : temporaryLifetime);
    await this.store.addSession(hash(token), name, now, expires, remember);
    return { token, ...(await this.details(name, expires)), remember };
  }

  /** @param {string} name @param {number} expires */
  async details(name, expires) {
    const identity = await this.store.credentialsFor(name);
    if (!identity) throw new AccountError('Account not found.', 401);
    return {
      profile: await this.profiles.profile(name),
      account: { name, email: identity.email },
      expires,
    };
  }

  /** Legacy clients keep username/password registration and bearer sessions.
   * @param {unknown} name @param {unknown} password
   */
  async login(name, password, create = false) {
    const accountName = normalizedName(name);
    if (create) return this.register(accountName, null, password, true);
    return this.signIn(accountName, password, true);
  }

  /** @param {unknown} name @param {unknown} email @param {unknown} password @param {unknown} remember */
  async registerAccount(name, email, password, remember) {
    return this.register(
      normalizedName(name),
      normalizedEmail(email),
      password,
      rememberChoice(remember),
    );
  }

  /** @param {string} name @param {string|null} email @param {unknown} password @param {boolean} remember */
  async register(name, email, password, remember) {
    validatePassword(password);
    if (await this.store.credentialsFor(name)) throw new AccountError('Account already exists.');
    if (email && (await this.store.credentialsFor(email)))
      throw new AccountError('Email is already registered.');
    const encoded = await this.passwordWork(() => hashPassword(password));
    return this.store.transaction(async () => {
      if (!(await this.store.register(name, email, encoded, newProfile(name))))
        throw new AccountError('Account or email already exists.');
      return this.issueSession(name, remember);
    });
  }

  /** @param {unknown} identifier @param {unknown} password @param {unknown} remember */
  async signIn(identifier, password, remember) {
    const input = typeof identifier === 'string' ? identifier.trim().toLowerCase() : '';
    const identity = input.includes('@') ? normalizedEmail(input) : normalizedName(input);
    const persistent = rememberChoice(remember);
    validatePassword(password);
    const row = await this.store.credentialsFor(identity);
    const encoded = await this.passwordWork(async () => {
      if (!(await verifyPassword(row, password)))
        throw new AccountError('Invalid credentials.', 401);
      return row?.scheme === 'scrypt' ? hashPassword(password) : null;
    });
    if (!row) throw new AccountError('Invalid credentials.', 401);
    return this.store.transaction(async () => {
      await this.assertCredentials(row);
      if (encoded) await this.store.replacePassword(row.name, encoded);
      return this.issueSession(row.name, persistent);
    });
  }

  /** Called only with a server-verified platform identity. No website account is linked.
   * @param {{userId:string, username:string, provider?:string}} identity */
  async signInCrazyGames(identity) {
    const { name, key } = crazyGamesIdentity(identity.userId, identity.provider);
    const display = identity.username || 'Player ' + key.slice(0, 8);
    return this.store.transaction(async () => {
      const existing = await this.store.credentialsFor(name);
      if (!existing) {
        const profile = Object.assign(newProfile(name), {
          crazyGamesKey: key,
          displayName: display,
        });
        if (!(await this.store.register(name, null, 'disabled', profile)))
          throw new AccountError('Could not create platform profile.', 409);
      } else {
        const profile = await this.profiles.get(name);
        if (
          profile.crazyGamesKey !== key ||
          existing.email !== null ||
          existing.password !== 'disabled'
        )
          throw new AccountError('Platform identity conflict.', 409);
        if (profile.displayName !== display) {
          profile.displayName = display;
          await this.profiles.save(profile);
        }
      }
      return this.issueSession(name, false);
    });
  }

  /** @param {unknown} token */
  async session(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    const row = await this.store.sessionFor(hash(token), Date.now());
    if (typeof row?.name !== 'string' || typeof row.expires !== 'number') return null;
    return { name: row.name, expires: row.expires, remember: row.remember === 1 };
  }

  /** @param {unknown} token */
  async auth(token) {
    return (await this.session(token))?.name ?? null;
  }

  /** @param {unknown} token */
  async accountSession(token) {
    const session = await this.session(token);
    return session ? this.details(session.name, session.expires) : null;
  }

  /** @param {unknown} token */
  async requireSession(token) {
    const session = await this.session(token);
    if (!session) throw new AccountError('Sign in first.', 401);
    return session;
  }

  /**
   * Recheck authorization in the same transaction as the mutation. A revoked
   * session must not authorize a write that was waiting for a database response.
   * @template T
   * @param {unknown} token
   * @param {string | undefined} expectedName
   * @param {(name: string) => Promise<T>} work
   */
  withSession(token, expectedName, work) {
    return this.store.transaction(async () => {
      const session = await this.requireSession(token);
      if (expectedName !== undefined && session.name !== expectedName)
        throw new AccountError(
          'The account changed. Reload the current account before continuing.',
          409,
          'ACCOUNT_CHANGED',
        );
      return work(session.name);
    });
  }

  /** @param {unknown} token */
  migrateSession(token) {
    return this.store.transaction(async () => {
      const session = await this.requireSession(token);
      if (portalAccount(session.name)) throw new AccountError('Use your portal to sign in.', 403);
      await this.logout(token);
      return this.issueSession(session.name, session.remember);
    });
  }

  /** @param {unknown} token @param {unknown} currentPassword @param {unknown} newPassword */
  async changePassword(token, currentPassword, newPassword) {
    const session = await this.requireSession(token);
    validatePassword(currentPassword);
    validatePassword(newPassword);
    const row = await this.store.credentialsFor(session.name);
    const encoded = await this.passwordWork(async () => {
      if (!(await verifyPassword(row, currentPassword)))
        throw new AccountError('Current password is incorrect.');
      return hashPassword(newPassword);
    });
    if (!row) throw new AccountError('Sign in first.', 401);
    return this.store.transaction(async () => {
      await this.requireSession(token);
      await this.assertCredentials(row);
      await this.store.replacePassword(row.name, encoded);
      await this.store.revokeSessions(row.name);
      await this.store.revokeResets(row.name);
      return this.issueSession(row.name, session.remember);
    });
  }

  /** @param {unknown} token @param {unknown} currentPassword @param {unknown} email */
  async changeEmail(token, currentPassword, email) {
    const session = await this.requireSession(token);
    const address = normalizedEmail(email);
    validatePassword(currentPassword);
    const row = await this.store.credentialsFor(session.name);
    await this.passwordWork(async () => {
      if (!(await verifyPassword(row, currentPassword)))
        throw new AccountError('Current password is incorrect.');
    });
    if (!row) throw new AccountError('Sign in first.', 401);
    return this.store.transaction(async () => {
      await this.requireSession(token);
      await this.assertCredentials(row);
      const owner = await this.store.credentialsFor(address);
      if (owner && owner.name !== row.name) throw new AccountError('Email is already registered.');
      if (row.email !== address) {
        await this.store.setEmail(row.name, address);
        await this.store.revokeResets(row.name);
      }
      return this.details(row.name, session.expires);
    });
  }

  /**
   * @param {unknown} email
   * @param {((message: {email: string, token: string}) => Promise<void>) | null} sendRecovery
   */
  async requestReset(email, sendRecovery) {
    if (!sendRecovery)
      throw new AccountError('Password recovery is not configured on this server yet.', 503);
    const address = normalizedEmail(email);
    if (this.#recoveryJobs.size >= 4) return;
    const token = randomBytes(32).toString('hex');
    const digest = hash(token);
    // Both lookup and delivery run after the generic response. Remote database
    // round trips must not reveal whether the address has an account.
    const job = Promise.resolve()
      .then(async () => {
        const found = await this.store.transaction(async () => {
          const row = await this.store.credentialsFor(address);
          if (!row || row.email !== address) return false;
          await this.store.addReset(digest, row, Date.now() + RESET_LIFETIME_MS);
          return true;
        });
        if (found) await sendRecovery({ email: address, token });
      })
      .catch(async () => {
        // A failed cleanup is also a storage failure; never expose or log the token.
        await this.store.revokeReset(digest).catch(() => {});
      })
      .finally(() => {
        this.#recoveryJobs.delete(job);
      });
    this.#recoveryJobs.add(job);
  }

  async flushRecovery() {
    await Promise.allSettled(this.#recoveryJobs);
  }

  /** @param {unknown} token @param {unknown} newPassword */
  async resetPassword(token, newPassword) {
    validatePassword(newPassword);
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
      throw new AccountError('Recovery link is invalid or expired.');
    const digest = hash(token);
    const reset = await this.store.resetFor(digest, Date.now());
    const row = reset ? await this.store.credentialsFor(reset.name) : null;
    if (!reset || !row || row.version !== reset.version || row.email !== reset.email)
      throw new AccountError('Recovery link is invalid or expired.');
    const encoded = await this.passwordWork(() => hashPassword(newPassword));
    return this.store.transaction(async () => {
      const current = await this.store.resetFor(digest, Date.now());
      if (!current || current.version !== row.version || current.email !== row.email)
        throw new AccountError('Recovery link is invalid or expired.');
      await this.assertCredentials(row);
      await this.store.replacePassword(row.name, encoded);
      await this.store.revokeResets(row.name);
      await this.store.revokeSessions(row.name);
      return row.name;
    });
  }

  /** @param {unknown} token */
  async logout(token) {
    if (typeof token === 'string') await this.store.revokeSession(hash(token));
  }
}
