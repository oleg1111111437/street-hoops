import { scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Algorithm, hash, verify } from '@node-rs/argon2';

const deriveLegacy = promisify(scrypt);
const options = Object.freeze({
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
});

/** @param {unknown} password @returns {asserts password is string} */
export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128)
    throw Error('Use a password of 8–128 characters.');
}

/** @param {string} password */
export function hashPassword(password) {
  return hash(password, options);
}

/**
 * @param {import('./sqlite-repository.mjs').Credentials | null} row
 * @param {string} password
 */
export async function verifyPassword(row, password) {
  if (!row) {
    // Unknown accounts still perform bounded password work.
    await hashPassword(password);
    return false;
  }
  if (row.scheme === 'argon2id') {
    try {
      return await verify(row.password, password);
    } catch {
      return false;
    }
  }
  const actual = await deriveLegacy(password, row.salt, 32);
  const expected = /^[a-f0-9]{64}$/i.test(row.password) ? Buffer.from(row.password, 'hex') : null;
  return expected !== null && timingSafeEqual(actual, expected);
}
