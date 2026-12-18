import { clamp, isDunkAction } from './config.js';
import { emit, PLAY_STOP_NOTICES, say } from './events.js';
import { resetPossession } from './possession.js';
import { otherTeam, sameTeam, teamOf } from './roster.js';

/** @param {import('./state.js').GameState} s @param {number} who @param {import('./events.js').PlayStopReason} reason */
export function check(s, who, reason) {
  if (s.practice) who = 0;
  else if (
    !sameTeam(who, s.possession) &&
    (reason === 'outOfBounds' || reason === 'shotClock') &&
    s.ball.owner >= 0
  )
    s.players[s.possession].stats.turnovers++;
  s.phase = 'check';
  s.pause = 1.15;
  s.next = who;
  s.ball.owner = -1;
  s.players.forEach((p) => {
    p.charging = false;
    p.charge = 0;
  });
  emit(s, { type: 'PlayStopped', reason, next: who });
  say(s, PLAY_STOP_NOTICES[reason], 1.4);
}

/** @param {import('./state.js').GameState} s @param {number} winner */
export function finishMatch(s, winner) {
  if (s.phase === 'over') return;
  s.phase = 'over';
  s.winner = winner;
  return emit(s, { type: 'MatchFinished', winner, score: [...s.score] });
}

/** @param {import('./state.js').GameState} s */
export function score(s) {
  let b = s.ball,
    i = b.shooter;
  if (i < 0 || b.scored) return;
  b.scored = true;
  s.score[teamOf(i)] += b.points;
  if (
    s.assistFrom >= 0 &&
    s.assistTo === i &&
    s.assistTime !== undefined &&
    s.time - s.assistTime < 5
  ) {
    s.players[s.assistFrom].stats.assists++;
  }
  s.assistFrom = -1;
  s.players[i].stats.made++;
  if (b.points === 3) s.players[i].stats.threes++;
  s.players[i].takeover = clamp(s.players[i].takeover + 18, 0, 100);
  emit(s, { type: 'ShotScored', player: i, team: teamOf(i), points: b.points });
  const dunk = s.feedback?.player === i && isDunkAction(s.feedback.shot);
  say(s, `+${b.points}  ·  ${dunk ? 'DUNK' : 'BUCKET'}`, 1.8, 'score');
  if (
    !s.practice &&
    s.score[teamOf(i)] >= s.target &&
    (!s.winByTwo || s.score[teamOf(i)] - s.score[otherTeam(i)] >= 2)
  ) {
    finishMatch(s, teamOf(i));
    say(s, 'GAME OVER', 20);
    return;
  }
  s.phase = 'scored';
  s.pause = 0.9;
  s.next = s.makeItTakeIt ? teamOf(i) : otherTeam(i);
}

/** @param {import('./state.js').GameState} s @param {number} dt */
export function advanceClock(s, dt) {
  if (s.phase === 'over') return false;
  if (s.phase === 'intro') {
    s.pause -= dt;
    if (s.pause <= 0) {
      s.phase = 'play';
      say(s, 'CHECK BALL', 1.2);
    }
    return false;
  }
  if (s.phase === 'check') {
    s.pause -= dt;
    if (s.pause <= 0) {
      resetPossession(s, s.next ?? s.possession);
      s.phase = 'play';
      say(s, 'CHECK BALL', 0.8);
    }
    return false;
  }
  if (!s.practice) {
    s.clock -= dt;
    if (s.clock <= 0) {
      s.clock = 0;
      if (!(s.ball.owner < 0 && s.ball.shooter >= 0 && s.ball.age < 2.1 && !s.ball.scored)) {
        check(s, otherTeam(s.possession), 'shotClock');
        return false;
      }
    }
  }
  return true;
}

/** @param {import('./state.js').GameState} s @param {number} dt */
export function advanceScorePause(s, dt) {
  // Finish airborne recovery during the score pause without accepting input
  // or advancing the match clock. A fast dunk must not freeze at the rim.
  if (s.feedback?.player === s.ball.shooter && isDunkAction(s.feedback.shot)) {
    const p = s.players[s.ball.shooter];
    p.jump = Math.max(0, p.jump - dt);
    p.actionT = Math.max(0, p.actionT - dt);
    if (!p.actionT) p.action = 'idle';
  }
  s.pause -= dt;
  if (s.pause <= 0) check(s, s.next ?? s.possession, 'checkBall');
}
