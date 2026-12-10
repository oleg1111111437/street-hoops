import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { ITEMS, division, appearance, equippedStyle } from './public/competitive.js';
import { freshProgress, ovr, earn, upgradeBuild, ARCHETYPES, CHAPTERS } from './public/progress.js';
export function seasonFor(date = new Date()) {
  let start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)),
    end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  return {
    id: start.toISOString().slice(0, 7),
    start: start.toISOString(),
    end: end.toISOString(),
  };
}
const hash = (s) => createHash('sha256').update(s).digest('hex'),
  day = () => new Date().toISOString().slice(0, 10),
  week = () => {
    let d = new Date();
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  };
export class Accounts {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(
      `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS players (name TEXT PRIMARY KEY, salt TEXT NOT NULL, password TEXT NOT NULL, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY,name TEXT NOT NULL REFERENCES players(name),expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS matches (id TEXT PRIMARY KEY, a TEXT NOT NULL,b TEXT NOT NULL,day TEXT NOT NULL,result TEXT NOT NULL); CREATE INDEX IF NOT EXISTS pair_day ON matches(a,b,day); CREATE TABLE IF NOT EXISTS team_matches(id TEXT PRIMARY KEY,day TEXT NOT NULL,result TEXT NOT NULL); CREATE TABLE IF NOT EXISTS team_pairs(id TEXT NOT NULL,a TEXT NOT NULL,b TEXT NOT NULL,day TEXT NOT NULL); CREATE INDEX IF NOT EXISTS team_pair_day ON team_pairs(a,b,day); CREATE TABLE IF NOT EXISTS solo_results(id TEXT PRIMARY KEY,name TEXT NOT NULL,result TEXT NOT NULL);`,
    );
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      let result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  get(name) {
    let r = this.db.prepare('SELECT data FROM players WHERE name=?').get(name);
    if (!r) throw Error('Account not found');
    let p = JSON.parse(r.data),
      season = seasonFor().id;
    p.progress ??= freshProgress();
    p.team ??= {
      rp: 0,
      wins: 0,
      losses: 0,
      streak: 0,
      peak: 0,
      rewardPeak: 0,
      history: [],
      seasonHistory: [],
    };
    if (!p.season) p.season = season;
    if (p.season !== season) {
      p.seasonHistory = [
        {
          season: p.season,
          rp: p.rp,
          peak: p.peak,
          division: division(p.peak),
          wins: p.wins,
          losses: p.losses,
        },
        ...(p.seasonHistory || []),
      ].slice(0, 24);
      if (p.peak >= 1200 && !p.inventory.includes('legend')) p.inventory.push('legend');
      p.team.seasonHistory = [
        {
          season: p.season,
          rp: p.team.rp,
          peak: p.team.peak,
          wins: p.team.wins,
          losses: p.team.losses,
        },
        ...p.team.seasonHistory,
      ].slice(0, 24);
      p.team.rp = Math.floor(p.team.rp * 0.6);
      p.team.wins = p.team.losses = p.team.streak = 0;
      p.team.peak = p.team.rewardPeak = p.team.rp;
      p.rp = Math.floor(p.rp * 0.6);
      p.wins = p.losses = p.streak = 0;
      p.peak = p.rp;
      p.rewardPeak = p.rp;
      p.season = season;
      this.save(p);
    }
    return p;
  }
  save(p) {
    this.db.prepare('UPDATE players SET data=? WHERE name=?').run(JSON.stringify(p), p.name);
  }
  login(name, password, create = false) {
    name = String(name || '')
      .trim()
      .toLowerCase();
    if (
      !/^[a-z0-9_]{3,24}$/.test(name) ||
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128
    )
      throw Error('Use 3–24 letters/numbers/underscore and a password of 8–128 characters.');
    let row = this.db.prepare('SELECT salt,password FROM players WHERE name=?').get(name);
    if (create) {
      if (row) throw Error('Account already exists');
      let salt = randomBytes(16).toString('hex'),
        pw = scryptSync(password, salt, 32).toString('hex');
      let p = {
        name,
        season: seasonFor().id,
        seasonHistory: [],
        rp: 0,
        hc: 0,
        wins: 0,
        losses: 0,
        streak: 0,
        peak: 0,
        inventory: [],
        equipped: {},
        appearance: appearance(),
        history: [],
        purchases: [],
        daily: {},
        weekly: {},
      };
      this.db.prepare('INSERT INTO players VALUES(?,?,?,?)').run(name, salt, pw, JSON.stringify(p));
    } else {
      let computed = scryptSync(password, row?.salt || 'street-hoops-dummy-salt', 32);
      if (!row || !timingSafeEqual(computed, Buffer.from(row.password, 'hex')))
        throw Error('Invalid credentials');
    }
    let token = randomBytes(32).toString('hex');
    this.db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
    this.db
      .prepare('INSERT INTO sessions VALUES(?,?,?)')
      .run(hash(token), name, Date.now() + 30 * 86400000);
    return { token, profile: this.profile(name) };
  }
  auth(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    return (
      this.db
        .prepare('SELECT name FROM sessions WHERE token=? AND expires>?')
        .get(hash(token), Date.now())?.name || null
    );
  }
  logout(token) {
    if (typeof token === 'string')
      this.db.prepare('DELETE FROM sessions WHERE token=?').run(hash(token));
  }
  profile(name) {
    let p = this.get(name);
    return {
      ...p,
      division: division(p.rp),
      placement: Math.max(0, 5 - p.wins - p.losses),
      seasonEnds: seasonFor().end,
      style: equippedStyle(p),
      ovr: ovr(p.progress),
      team: {
        ...p.team,
        division: division(p.team.rp),
        placement: Math.max(0, 5 - p.team.wins - p.team.losses),
      },
    };
  }
  leaders(mode = 1) {
    return this.db
      .prepare('SELECT name FROM players')
      .all()
      .map((r) => this.get(r.name))
      .map((p) => (mode === 2 ? { name: p.name, ...p.team } : p))
      .sort((a, b) => b.rp - a.rp || b.wins - a.wins)
      .slice(0, 50)
      .map((p) => ({
        name: p.name,
        rp: p.rp,
        wins: p.wins,
        losses: p.losses,
        division: division(p.rp),
      }));
  }
  cosmetic(name, raw) {
    return this.transaction(() => {
      let p = this.get(name);
      p.appearance = appearance(raw);
      this.save(p);
      return this.profile(name);
    });
  }
  purchase(name, id) {
    return this.transaction(() => {
      let p = this.get(name),
        item = ITEMS.find((i) => i.id === id);
      if (!item) throw Error('Unknown item');
      if (!p.inventory.includes(id)) {
        if (item.rank && p.rp < item.rank) throw Error('Rank requirement not met');
        if (p.hc < item.price) throw Error('Not enough Hoops Coins');
        p.hc -= item.price;
        p.inventory.push(id);
        p.purchases.unshift({ id, price: item.price, date: new Date().toISOString() });
        p.purchases = p.purchases.slice(0, 100);
      }
      p.equipped[item.slot] = id;
      this.save(p);
      return this.profile(name);
    });
  }
  unequip(name, slot) {
    if (!ITEMS.some((item) => item.slot === slot)) throw Error('Unknown equipment slot');
    return this.transaction(() => {
      let p = this.get(name);
      delete p.equipped[slot];
      this.save(p);
      return this.profile(name);
    });
  }
  pairCount(a, b) {
    return this.db
      .prepare('SELECT count(*) n FROM matches WHERE ((a=? AND b=?) OR (a=? AND b=?)) AND day=?')
      .get(a, b, b, a, day()).n;
  }
  settle(id, names, winner, score, { forfeit = false, active = [true, true] } = {}) {
    if (
      !Array.isArray(names) ||
      names.length !== 2 ||
      names[0] === names[1] ||
      ![0, 1].includes(winner)
    )
      throw Error('Invalid result');
    return this.transaction(() => {
      let prior = this.db.prepare('SELECT result FROM matches WHERE id=?').get(id);
      if (prior) return JSON.parse(prior.result);
      let p = names.map((n) => this.get(n)),
        before = p.map((x) => x.rp),
        repeat = this.pairCount(...names) >= 3;
      let expected = 1 / (1 + 10 ** ((before[1 - winner] - before[winner]) / 400)),
        delta = Math.max(
          8,
          Math.round((p[winner].wins + p[winner].losses < 5 ? 64 : 40) * (1 - expected)),
        );
      let result = [];
      for (let i = 0; i < 2; i++) {
        let x = p[i],
          win = i === winner,
          prev = x.rp,
          coins = 0,
          bonuses = [];
        if (!repeat) {
          let ratedWin = win && active[0] && active[1];
          x.rp = Math.max(0, x.rp + (win ? (ratedWin ? delta : 0) : -delta));
          if (!win || ratedWin) x[win ? 'wins' : 'losses']++;
          x.streak = win ? (ratedWin ? x.streak + 1 : x.streak) : 0;
          x.peak = Math.max(x.peak, x.rp);
          if (!forfeit && active[0] && active[1]) {
            coins = win ? 100 : 25;
            if (win && [3, 5].includes(x.streak)) {
              coins += x.streak === 3 ? 150 : 300;
              bonuses.push('Win streak');
            }
            if (
              win &&
              division(x.rp) !== division(prev) &&
              division(x.rp) !== division(x.rewardPeak || 0) &&
              x.rp > (x.rewardPeak || 0)
            ) {
              coins += 500;
              bonuses.push('Promotion');
            }
            if (x.daily.date !== day()) x.daily = { date: day(), wins: 0, claimed: false };
            if (x.weekly.date !== week()) x.weekly = { date: week(), wins: 0, claimed: false };
            if (win) {
              x.daily.wins++;
              x.weekly.wins++;
            }
            if (x.daily.wins >= 2 && !x.daily.claimed) {
              coins += 200;
              x.daily.claimed = true;
              bonuses.push('Daily: 2 wins');
            }
            if (x.weekly.wins >= 10 && !x.weekly.claimed) {
              coins += 750;
              x.weekly.claimed = true;
              bonuses.push('Weekly: 10 wins');
            }
          }
          x.rewardPeak = Math.max(x.rewardPeak || 0, x.rp);
          x.hc += coins;
          if (!forfeit && active.every(Boolean)) earn(x.progress, win ? 120 : 60);
        }
        let entry = {
          id,
          date: new Date().toISOString(),
          mode: 1,
          opponent: names[1 - i],
          score: score.join('–'),
          win,
          forfeit,
          delta: x.rp - prev,
          coins,
          division: division(x.rp),
          bonuses,
          eligible: !repeat && !forfeit && active.every(Boolean),
        };
        x.history.unshift(entry);
        x.history = x.history.slice(0, 100);
        this.save(x);
        result.push({ ...entry, profile: this.profile(x.name) });
      }
      this.db
        .prepare('INSERT INTO matches VALUES(?,?,?,?,?)')
        .run(id, ...names, day(), JSON.stringify(result));
      return result;
    });
  }
  upgradePlayer(name, key) {
    return this.transaction(() => {
      let p = this.get(name);
      if (!upgradeBuild(p.progress, key))
        throw Error('Upgrade unavailable: insufficient points or attribute limit');
      this.save(p);
      return this.profile(name);
    });
  }
  setBuild(name, type) {
    if (!ARCHETYPES.includes(type)) throw Error('Unknown play style');
    return this.transaction(() => {
      let p = this.get(name);
      p.progress.type = type;
      this.save(p);
      return this.profile(name);
    });
  }
  chooseStory(name, index, choice) {
    return this.transaction(() => {
      let p = this.get(name);
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= CHAPTERS.length ||
        index > p.progress.chapter ||
        !CHAPTERS[index].choices.some((c) => c[0] === choice)
      )
        throw Error('Chapter unavailable');
      if (p.progress.cleared.includes(index)) throw Error('Completed decisions are final');
      p.progress.choices[index] = choice;
      this.save(p);
      return this.profile(name);
    });
  }
  finishSolo(id, name, kind, index, summary, passed, stats, grade, engaged = true) {
    return this.transaction(() => {
      let previous = this.db.prepare('SELECT result FROM solo_results WHERE id=?').get(id);
      if (previous) return JSON.parse(previous.result);
      let p = this.get(name),
        g = p.progress,
        xp = 0,
        coins = 0,
        first = false;
      if (kind === 'story') {
        first = passed && !g.cleared.includes(index) && index === g.chapter;
        if (first) {
          g.cleared.push(index);
          g.chapter = Math.min(CHAPTERS.length, index + 1);
          xp = 300;
          coins = 150;
        }
      } else {
        if (g.trainingDay !== day()) {
          g.trainingDay = day();
          g.trainingXP = 0;
        }
        let best = g.drills[index];
        if (
          !best ||
          ['D', 'C', 'B', 'A', 'S'].indexOf(grade) > ['D', 'C', 'B', 'A', 'S'].indexOf(best.grade)
        )
          g.drills[index] = { grade, summary };
        xp = Math.min(
          Math.max(0, 600 - g.trainingXP),
          passed ? (grade === 'S' ? 160 : 120) : engaged ? { B: 60, C: 30, D: 0 }[grade] || 0 : 0,
        );
        g.trainingXP += xp;
      }
      if (kind === 'story' && passed && !first) xp = 0;
      for (let k of Object.keys(g.stats)) g.stats[k] += Math.max(0, Number(stats?.[k]) || 0);
      earn(g, xp);
      p.hc += coins;
      g.missions.unshift({ kind, index, summary, passed, grade, date: new Date().toISOString() });
      g.missions = g.missions.slice(0, 60);
      this.save(p);
      let result = {
        kind,
        index,
        summary,
        passed,
        grade,
        xp,
        coins,
        first,
        profile: this.profile(name),
      };
      this.db
        .prepare('INSERT INTO solo_results VALUES(?,?,?)')
        .run(id, name, JSON.stringify(result));
      return result;
    });
  }
  teamPairCount(a, b) {
    return this.db
      .prepare('SELECT count(*) n FROM team_pairs WHERE ((a=? AND b=?) OR (a=? AND b=?)) AND day=?')
      .get(a, b, b, a, day()).n;
  }
  settleTeam(
    id,
    names,
    winner,
    score,
    { forfeit = false, active = [true, true, true, true], leavers = [] } = {},
  ) {
    if (names.length !== 4 || new Set(names).size !== 4 || ![0, 1].includes(winner))
      throw Error('Invalid team result');
    return this.transaction(() => {
      let prior = this.db.prepare('SELECT result FROM team_matches WHERE id=?').get(id);
      if (prior) return JSON.parse(prior.result);
      let players = names.map((n) => this.get(n)),
        rp = [0, 1].map((t) => (players[t].team.rp + players[t + 2].team.rp) / 2),
        eligible =
          !forfeit &&
          active.every(Boolean) &&
          [0, 2].every((a) => [1, 3].every((b) => this.teamPairCount(names[a], names[b]) < 3)),
        expected = 1 / (1 + 10 ** ((rp[1 - winner] - rp[winner]) / 400)),
        result = [];
      for (let i = 0; i < 4; i++) {
        let p = players[i],
          x = p.team,
          win = i % 2 === winner,
          before = x.rp,
          delta = Math.max(8, Math.round((x.wins + x.losses < 5 ? 64 : 40) * (1 - expected))),
          coins = 0,
          bonuses = [];
        if (eligible) {
          x.rp = Math.max(0, x.rp + (win ? delta : -delta));
          x[win ? 'wins' : 'losses']++;
          x.streak = win ? x.streak + 1 : 0;
          x.peak = Math.max(x.peak, x.rp);
          coins = win ? 100 : 25;
          if (win && [3, 5].includes(x.streak)) {
            coins += x.streak === 3 ? 150 : 300;
            bonuses.push('Win streak');
          }
          if (win && division(x.rp) !== division(x.rewardPeak) && x.rp > x.rewardPeak) {
            coins += 500;
            bonuses.push('Promotion');
          }
          x.rewardPeak = Math.max(x.rewardPeak, x.rp);
          earn(p.progress, win ? 120 : 60);
        } else if (forfeit && leavers.includes(i)) {
          x.rp = Math.max(0, x.rp - delta);
          x.losses++;
          x.streak = 0;
        }
        p.hc += coins;
        let entry = {
          id,
          mode: 2,
          date: new Date().toISOString(),
          opponent: names.filter((_, j) => j % 2 !== i % 2).join(' & '),
          score: score.join('–'),
          win,
          forfeit,
          delta: x.rp - before,
          coins,
          division: division(x.rp),
          bonuses,
          eligible,
        };
        x.history.unshift(entry);
        x.history = x.history.slice(0, 100);
        this.save(p);
        result.push({ ...entry, profile: this.profile(p.name) });
      }
      this.db
        .prepare('INSERT INTO team_matches VALUES(?,?,?)')
        .run(id, day(), JSON.stringify(result));
      if (eligible)
        for (let a of [0, 2])
          for (let b of [1, 3])
            this.db
              .prepare('INSERT INTO team_pairs VALUES(?,?,?,?)')
              .run(id, names[a], names[b], day());
      return result;
    });
  }
}
