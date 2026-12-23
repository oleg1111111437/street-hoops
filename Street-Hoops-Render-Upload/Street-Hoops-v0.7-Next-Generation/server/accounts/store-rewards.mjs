import { createHmac, randomBytes } from 'node:crypto';
import { day } from './calendar.mjs';

// A short-lived permit binds one SDK attempt to the current session.
// It does not certify playback. Only enable for low-value cosmetic rewards.
const key = randomBytes(32);
/** @param {string} session @param {number} expires */
function sign(session, expires) {
  return createHmac('sha256', key)
    .update(JSON.stringify([session, expires, day()]))
    .digest('hex');
}
/** @param {string} session */
export function issueVideo(session) {
  const expires = Date.now() + 300000;
  return { expires, id: sign(session, expires) };
}
/** @param {string} session @param {any} ticket */
export function validVideo(session, ticket) {
  return (
    Number.isSafeInteger(ticket?.expires) &&
    ticket.expires > Date.now() &&
    ticket.id === sign(session, ticket.expires)
  );
}
/** @param {any} p @param {boolean} video */
export function rewardStatus(p, video) {
  const today = day();
  return {
    today,
    dailyHC: 100,
    videoHC: video ? 50 : 0,
    claimed: p.storeBonus?.daily === today,
    watched: p.storeBonus?.video === today,
  };
}
