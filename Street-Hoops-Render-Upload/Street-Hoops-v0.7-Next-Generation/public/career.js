// Pure, testable career rules. Career is an offline 1v1 circuit, not simulated team matches.
export const ATTRIBUTES = {
  speed: 'Speed',
  acceleration: 'Acceleration',
  agility: 'Agility',
  strength: 'Strength',
  vertical: 'Vertical',
  stamina: 'Stamina',
  handling: 'Ball handling',
  three: 'Three-point',
  mid: 'Mid-range',
  free: 'Free throws',
  layup: 'Layups',
  dunk: 'Dunking',
  post: 'Post control',
  interior: 'Interior defense',
  perimeter: 'Perimeter defense',
  steal: 'Stealing',
  block: 'Blocking',
  rebound: 'Rebounding',
  iq: 'Basketball IQ',
  composure: 'Composure',
};
export const COACHES = [
  ['Maya Brooks', 'Development', 'training', 'Build good habits before chasing highlights.'],
  ['Dario Vega', 'Defense first', 'defense', 'Take away the lane.'],
  ['Leon Mercer', 'Offensive spacing', 'shooting', 'Create space before you pull up.'],
  ['Nina Sato', 'Tactical', 'decisions', 'Control the clock and protect possession.'],
  ['Isaac Cole', 'Old school', 'defense', 'No shortcuts. Finish every possession.'],
  ['Amara Reyes', 'Development', 'training', 'Consistency earns opportunities.'],
];
export const STAGES = [
  [
    'Local streetball',
    'Free agent',
    'brooklyn',
    'Jay Flash Knox',
    'easy',
    'playmaker',
    1,
    40,
    60,
    0,
    80,
  ],
  ['Academy', 'Harbor Academy', 'underground', 'Milo Grant', 'easy', 'shooter', 1, 45, 61, 1, 120],
  [
    'Amateur circuit',
    'Harbor Academy',
    'venice',
    'Andre Banks',
    'normal',
    'slasher',
    2,
    48,
    62,
    2,
    180,
  ],
  [
    'Showcase camp',
    'Metro Select',
    'barcelona',
    'Rui Costa',
    'normal',
    'playmaker',
    1,
    50,
    63,
    3,
    250,
  ],
  [
    'Semi-pro circuit',
    'Metro Comets',
    'tokyo',
    'Kenji Ito',
    'normal',
    'shooter',
    2,
    53,
    64,
    4,
    350,
  ],
  ['Pro tryout', 'Metro Comets', 'arena', 'Dante Price', 'hard', 'defender', 1, 56, 66, 5, 500],
  [
    'Professional 1v1 league',
    'Northstar Forge',
    'arena',
    'Khalil Reed',
    'hard',
    'post',
    2,
    58,
    68,
    3,
    850,
  ],
  [
    'Championship series',
    'Northstar Forge',
    'penthouse',
    'Noah King',
    'hard',
    'balanced',
    3,
    60,
    70,
    4,
    1200,
  ],
  [
    'International invitational',
    'Northstar Forge',
    'barcelona',
    'Luca Moretti',
    'hard',
    'shooter',
    3,
    63,
    72,
    2,
    1500,
  ],
  [
    'Legend tour',
    'Northstar Forge',
    'arena',
    'Victor Stone',
    'hard',
    'slasher',
    3,
    65,
    75,
    5,
    2200,
  ],
].map(([name, team, map, opponent, difficulty, style, wins, trust, ovr, coach, pay]) => ({
  name,
  team,
  map,
  opponent,
  difficulty,
  style,
  wins,
  trust,
  ovr,
  coach,
  pay,
}));
export const DRILLS = {
  three: {
    name: 'Three-point clinic',
    desc: 'Make 3 of 5 shots beyond the arc.',
    kind: 'shots',
    zone: 'three',
    attempts: 5,
    goal: 3,
    spot: [0, 1.3],
  },
  mid: {
    name: 'Mid-range clinic',
    desc: 'Make 3 of 5 mid-range shots.',
    kind: 'shots',
    zone: 'mid',
    attempts: 5,
    goal: 3,
    spot: [0, -1.7],
  },
  free: {
    name: 'Free-throw station',
    desc: 'Make 4 of 5 stationary free throws.',
    kind: 'shots',
    zone: 'free',
    attempts: 5,
    goal: 4,
    spot: [0, -0.65],
  },
  finish: {
    name: 'Finishing clinic',
    desc: 'Make 4 of 5 shots inside 2.1 m.',
    kind: 'shots',
    zone: 'finish',
    attempts: 5,
    goal: 4,
    spot: [1, -4.5],
  },
  handles: {
    name: 'Handle gauntlet',
    desc: 'Execute 6 different dribble moves and reach a 3-move combo in 45 seconds.',
    kind: 'moves',
    seconds: 45,
    goal: 6,
  },
  agility: {
    name: 'Agility course',
    desc: 'Touch six marked cones in order within 30 seconds.',
    kind: 'cones',
    seconds: 30,
    goal: 6,
  },
  defense: {
    name: 'Defensive challenge',
    desc: 'Win a 1v1 and record a steal or block.',
    kind: 'match',
  },
  passing: {
    name: 'Team passing clinic',
    desc: 'With an AI teammate, make 4 passes and record one assist in 90 seconds. B pass, N bounce, M lob.',
    kind: 'team',
    goal: 4,
    seconds: 90,
  },
};
export const CONES = [
  [-4, 3],
  [4, 2],
  [-3, -1],
  [3, -3],
  [0, -5],
  [0, 2],
];
export const SHOP = [
  { id: 'chalk', name: 'Chalk sneakers', cost: 120, slot: 'shoe', color: '#f5f0e2' },
  { id: 'ember', name: 'Ember sneakers', cost: 180, slot: 'shoe', color: '#c95539' },
  { id: 'ocean', name: 'Ocean jersey', cost: 200, slot: 'jersey', color: '#247a9d' },
  { id: 'night', name: 'Midnight jersey', cost: 260, slot: 'jersey', color: '#303c51' },
  { id: 'gold', name: 'Gold trim', cost: 320, slot: 'trim', color: '#edbc58' },
];
export const BADGES = [
  ['Quick First Step', 'acceleration', 70],
  ['Elite Handles', 'handling', 75],
  ['Deep Range', 'three', 75],
  ['Lockdown Defender', 'perimeter', 75],
  ['Posterizer', 'dunk', 80],
  ['Clutch Shooter', 'composure', 80],
];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  integer = (v, a, b, f = a) =>
    Number.isFinite(Number(v)) ? clamp(Math.round(Number(v)), a, b) : f;
const text = (v, f = '', n = 50) => (typeof v === 'string' ? v.trim().slice(0, n) || f : f);
const choose = (v, values, f) => (values.includes(v) ? v : f);
const color = (v, f) => (typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v) ? v : f);
export function createCareer(p = {}) {
  return {
    version: 1,
    profile: {
      name: text(p.name, 'Rookie'),
      nickname: text(p.nickname, 'The Rookie'),
      nationality: text(p.nationality, 'Unspecified'),
      age: integer(p.age, 16, 45, 19),
      height: integer(p.height, 165, 225, 193),
      weight: integer(p.weight, 55, 150, 87),
      wingspan: integer(p.wingspan, 165, 245, 200),
      position: choose(p.position, ['PG', 'SG', 'SF', 'PF', 'C'], 'SG'),
      type: choose(
        p.type,
        ['balanced', 'shooter', 'slasher', 'defender', 'playmaker', 'post'],
        'balanced',
      ),
      characterId: '',
      skin: color(p.skin, '#a96440'),
      hair: color(p.hair, '#241c1c'),
      jersey: color(p.jersey, '#e8f4ed'),
      shoe: color(p.shoe, '#effcf4'),
    },
    attributes: Object.fromEntries(Object.keys(ATTRIBUTES).map((k) => [k, 60])),
    stage: 0,
    stageWins: 0,
    day: 1,
    condition: 100,
    xp: 0,
    points: 0,
    money: 0,
    trust: 50,
    rep: 0,
    wins: 0,
    losses: 0,
    drills: 0,
    drillWins: 0,
    stats: {
      shots: 0,
      made: 0,
      threes: 0,
      steals: 0,
      blocks: 0,
      rebounds: 0,
      turnovers: 0,
      contested: 0,
    },
    inventory: [],
    equipped: {},
    history: [],
    lastDialogue: '',
    dialogueDay: 0,
    commitment: '',
    champion: false,
    contract: null,
    pendingOffer: false,
    updated: Date.now(),
  };
}
export function overall(c) {
  return Math.floor(
    Object.values(c.attributes).reduce((a, b) => a + b, 0) / Object.keys(ATTRIBUTES).length,
  );
}
export function unlockedBadges(c) {
  return BADGES.filter((b) => c.attributes[b[1]] >= b[2]);
}
export function currentStage(c) {
  return STAGES[c.stage];
}
export function requirements(c) {
  let s = currentStage(c);
  return { wins: c.stageWins >= s.wins, trust: c.trust >= s.trust, ovr: overall(c) >= s.ovr };
}
export function grantXP(c, amount) {
  c.xp += amount;
  let n = Math.floor(c.xp / 100);
  c.xp %= 100;
  c.points += n * 5;
}
export function upgrade(c, key, amount = 1) {
  if (!Object.hasOwn(ATTRIBUTES, key) || !Number.isInteger(amount) || amount < 1 || amount > 10)
    return false;
  let n = Math.min(amount, 99 - c.attributes[key], c.points);
  if (n <= 0) return false;
  c.points -= n;
  c.attributes[key] += n;
  return true;
}
export function cosmetics(c) {
  let s = {
    skin: c.profile.skin,
    hair: c.profile.hair,
    jersey: c.profile.jersey,
    shoe: c.profile.shoe,
  };
  for (let id of Object.values(c.equipped)) {
    let item = SHOP.find((i) => i.id === id);
    if (item) s[item.slot] = item.color;
  }
  return s;
}
export function purchase(c, id) {
  let item = SHOP.find((i) => i.id === id);
  if (!item) return false;
  if (!c.inventory.includes(id)) {
    if (c.money < item.cost) return false;
    c.money -= item.cost;
    c.inventory.push(id);
  }
  c.equipped[item.slot] = id;
  return true;
}
export function modifiers(c) {
  let a = c.attributes,
    scale = (v) => 0.85 + (v - 60) * 0.006;
  return {
    speed: scale(a.speed),
    acceleration: scale((a.acceleration + a.agility) / 2) + (a.acceleration >= 70 ? 0.035 : 0),
    stamina: scale(a.stamina) * (0.72 + (0.28 * (c.condition ?? 100)) / 100),
    shoot: scale((a.mid + a.three + a.composure) / 3),
    three: scale(a.three) + (a.three >= 75 ? 0.04 : 0),
    mid: scale(a.mid),
    free: scale(a.free),
    finish: scale((a.layup + a.dunk + a.vertical) / 3) + (a.dunk >= 80 ? 0.045 : 0),
    defense: scale((a.perimeter + a.interior) / 2) + (a.perimeter >= 75 ? 0.035 : 0),
    steal: scale(a.steal),
    block: scale(a.block),
    rebound: scale(a.rebound),
    handling: scale(a.handling) + (a.handling >= 75 ? 0.04 : 0),
    strength: scale(a.strength),
    vertical: scale(a.vertical),
    iq: scale(a.iq),
    post: scale(a.post),
    composure: scale(a.composure) + (a.composure >= 80 ? 0.04 : 0),
  };
}
function addHistory(c, event) {
  c.history.unshift({ day: c.day, ...event });
  c.history = c.history.slice(0, 60);
  c.day++;
  c.updated = Date.now();
}
export function recordMatch(c, s, { drill = false, forfeit = false } = {}) {
  if (!forfeit && s.phase !== 'over') throw Error('Match must finish before recording');
  let p = s.players[0].stats,
    win = !forfeit && s.winner === 0,
    stage = currentStage(c),
    accuracy = p.shots ? p.made / p.shots : 0,
    def = p.steals + p.blocks + p.rebounds,
    coach = COACHES[stage.coach];
  let delta = win ? 5 : -3;
  delta += accuracy >= 0.55 ? 2 : accuracy < 0.25 && p.shots >= 3 ? -3 : 0;
  delta += Math.min(3, def);
  delta -= Math.min(4, p.turnovers || 0);
  if (coach[2] === 'defense') delta += def >= 2 ? 3 : -2;
  if (coach[2] === 'shooting') delta += accuracy >= 0.55 ? 3 : -2;
  if (coach[2] === 'decisions') delta += (p.turnovers || 0) <= 1 ? 2 : -2;
  if (c.commitment === 'defense') delta += def >= 2 ? 3 : -3;
  if (c.commitment === 'results') delta += win ? 3 : -2;
  if (c.commitment === 'shooting') delta += accuracy >= 0.5 ? 3 : -3;
  if (c.commitment !== 'training') c.commitment = '';
  let passed = drill && win && p.steals + p.blocks >= 1;
  if (drill) {
    c.drills++;
    if (passed) c.drillWins++;
    grantXP(c, forfeit ? 0 : passed ? 180 : 60);
    c.trust = clamp(c.trust + (passed ? 5 : forfeit ? -4 : -1), 0, 100);
  } else {
    c[win ? 'wins' : 'losses']++;
    if (win) c.stageWins++;
    c.trust = clamp(c.trust + (forfeit ? -6 : delta), 0, 100);
    for (let k of Object.keys(c.stats)) c.stats[k] += Math.max(0, Number(p[k]) || 0);
    grantXP(c, forfeit ? 0 : (win ? 250 : 100) + Math.min(100, p.made * 10 + def * 10));
    c.rep += win ? 10 : 2;
    c.money += forfeit ? 0 : win ? stage.pay : Math.floor(stage.pay * 0.15);
    if (c.contract && win) c.money += c.contract.bonus;
  }
  let feedback = forfeit
    ? 'Finish what you start.'
    : accuracy < 0.4 && p.shots > 2
      ? 'Your shot selection needs work. Create separation before releasing.'
      : (p.turnovers || 0) > 2
        ? 'Protect the ball and manage the shot clock.'
        : def < 1
          ? 'Stay between the ball and basket. Look for a clean contest.'
          : win
            ? 'Good decisions and competitive effort. Keep building on this.'
            : 'Strong moments, but consistency matters. Get back to practice.';
  c.condition = Math.max(25, (c.condition ?? 100) - (forfeit ? 4 : drill ? 9 : 15));
  addHistory(c, {
    kind: drill ? 'drill' : 'match',
    title: drill ? 'Defensive challenge' : stage.name,
    win: drill ? passed : win,
    score: s.score.join('–'),
    feedback,
    forfeit,
    coach: coach[0],
  });
  return { win: drill ? passed : win, feedback, coach: coach[0] };
}
export function recordDrill(c, id, passed, summary, forfeit = false) {
  let d = DRILLS[id];
  if (!d || d.kind === 'match') throw Error('Invalid drill');
  c.drills++;
  if (passed) {
    c.drillWins++;
    grantXP(c, 190);
    c.money += 35;
    c.trust = clamp(c.trust + 5 + (c.commitment === 'training' ? 3 : 0), 0, 100);
    if (c.commitment === 'training') c.commitment = '';
  } else {
    grantXP(c, forfeit ? 0 : 50);
    c.trust = clamp(c.trust - (forfeit ? 4 : 1), 0, 100);
  }
  let feedback = passed
    ? 'Good session. Your practice is earning development points.'
    : 'Not there yet. Slow down, focus on technique and try again.';
  c.condition = Math.max(25, (c.condition ?? 100) - (forfeit ? 3 : 9));
  addHistory(c, {
    kind: 'drill',
    title: d.name,
    win: !!passed,
    score: text(summary, '', 100),
    coach: COACHES[currentStage(c).coach][0],
    feedback,
  });
  return feedback;
}
export function recover(c) {
  if ((c.condition ?? 100) >= 100) return false;
  c.condition = Math.min(100, (c.condition ?? 100) + 32);
  addHistory(c, {
    kind: 'recovery',
    title: 'Recovery day',
    win: true,
    feedback: 'Physical condition restored. No XP or currency awarded.',
  });
  return true;
}
export function advanceStage(c) {
  if (c.champion || !Object.values(requirements(c)).every(Boolean)) return false;
  if (c.stage === STAGES.length - 1) {
    c.champion = true;
    c.money += 3000;
    c.rep += 100;
    addHistory(c, {
      kind: 'milestone',
      title: 'Legend tour champion',
      win: true,
      feedback: 'You earned your place in the Street Hoops Hall of Fame.',
    });
    return true;
  }
  c.stage++;
  c.stageWins = 0;
  c.rep += 15;
  c.trust = Math.max(48, c.trust - 4);
  c.pendingOffer = c.stage >= 4;
  addHistory(c, {
    kind: 'milestone',
    title: 'Promoted: ' + currentStage(c).name,
    win: true,
    feedback: 'New competition unlocked. Your agent is reviewing your opportunities.',
  });
  return true;
}
export function acceptContract(c) {
  if (!c.pendingOffer) return false;
  let s = currentStage(c);
  c.contract = { team: s.team, bonus: Math.floor(s.pay * 0.25), signedDay: c.day };
  c.money += s.pay;
  c.pendingOffer = false;
  addHistory(c, {
    kind: 'contract',
    title: 'Signed ' + s.team,
    win: true,
    feedback: 'Signing bonus received. Earn a bonus for each career win.',
  });
  return true;
}
export function talk(c, choice) {
  if (c.dialogueDay === c.day || !['training', 'defense', 'results', 'shooting'].includes(choice))
    return false;
  c.dialogueDay = c.day;
  c.commitment = choice;
  c.lastDialogue = {
    training: 'Meet me on the practice court. I expect a completed drill.',
    defense: 'Show me two defensive plays in the next match.',
    results: 'Make your next performance count.',
    shooting: 'Aim for at least 50% shooting in your next match.',
  }[choice];
  return true;
}
export function validateSave(raw) {
  if (!raw || raw.version !== 1 || !raw.profile || !raw.attributes)
    throw Error('Not a Street Hoops career save');
  let c = createCareer(raw.profile);
  for (let k of Object.keys(ATTRIBUTES)) c.attributes[k] = integer(raw.attributes[k], 60, 99, 60);
  for (let k of [
    'day',
    'xp',
    'points',
    'money',
    'rep',
    'wins',
    'losses',
    'drills',
    'drillWins',
    'stageWins',
    'dialogueDay',
    'updated',
  ])
    c[k] = integer(
      raw[k],
      k === 'day' ? 1 : 0,
      k === 'updated' ? Number.MAX_SAFE_INTEGER : k === 'xp' ? 99 : 10000000,
      c[k],
    );
  c.condition = integer(raw.condition, 25, 100, 100);
  c.stage = integer(raw.stage, 0, STAGES.length - 1);
  c.trust = integer(raw.trust, 0, 100, 50);
  for (let k of Object.keys(c.stats)) c.stats[k] = integer(raw.stats?.[k], 0, 10000000);
  c.inventory = SHOP.filter(
    (i) => Array.isArray(raw.inventory) && raw.inventory.includes(i.id),
  ).map((i) => i.id);
  for (let i of SHOP)
    if (c.inventory.includes(i.id) && raw.equipped?.[i.slot] === i.id) c.equipped[i.slot] = i.id;
  c.history = (Array.isArray(raw.history) ? raw.history : [])
    .slice(0, 60)
    .filter((h) => h && typeof h === 'object')
    .map((h) => ({
      day: integer(h.day, 1, 10000000),
      kind: choose(h.kind, ['match', 'drill', 'milestone', 'contract', 'recovery'], 'milestone'),
      title: text(h.title, 'Event', 100),
      score: text(h.score, '', 100),
      feedback: text(h.feedback, '', 300),
      coach: text(h.coach, '', 80),
      win: !!h.win,
      forfeit: !!h.forfeit,
    }));
  c.lastDialogue = text(raw.lastDialogue, '', 250);
  c.commitment = choose(raw.commitment, ['', 'training', 'defense', 'results', 'shooting'], '');
  c.champion = !!raw.champion && c.stage === STAGES.length - 1;
  c.pendingOffer = !!raw.pendingOffer && c.stage >= 4;
  if (
    raw.contract &&
    c.stage >= 4 &&
    STAGES.some((s) => s.team === raw.contract.team && s.name !== 'Local streetball')
  )
    c.contract = {
      team: raw.contract.team,
      bonus: integer(raw.contract.bonus, 0, 550),
      signedDay: integer(raw.contract.signedDay, 1, c.day),
    };
  return c;
}
// Drills consume real simulation events and positions, not menu clicks.
export function startDrill(id) {
  let d = DRILLS[id];
  if (!d || d.kind === 'match') throw Error('Invalid drill');
  return {
    id,
    start: 0,
    attempts: 0,
    made: 0,
    pending: null,
    lastShot: 0,
    lastMade: 0,
    lastAction: '',
    moves: [],
    combo: 0,
    cone: 0,
    done: false,
    passed: false,
    summary: '',
  };
}
export function tickDrill(r, s) {
  if (r.done) return r;
  let d = DRILLS[r.id],
    p = s.players[0],
    stats = p.stats,
    finish = (pass, summary) => {
      r.done = true;
      r.passed = pass;
      r.summary = summary;
    };
  if (d.kind === 'shots') {
    if (stats.shots > r.lastShot) {
      r.lastShot = stats.shots;
      r.attempts++;
      r.pending = { valid: s.feedback?.zone === d.zone, settled: false };
    }
    if (stats.made > r.lastMade) {
      r.lastMade = stats.made;
      if (r.pending?.valid && !r.pending.settled) r.made++;
      if (r.pending) r.pending.settled = true;
    }
    if (
      r.attempts >= d.attempts &&
      (s.ball.owner === 0 || s.phase === 'scored' || s.phase === 'check' || s.ball.age > 4) &&
      !p.charging
    )
      finish(r.made >= d.goal, `${r.made}/${r.attempts} valid makes`);
    else if (s.time >= 120) finish(false, `${r.made}/${r.attempts} valid makes · time expired`);
  } else if (d.kind === 'moves') {
    if (p.action !== r.lastAction) {
      if (p.lastSkill === p.action && p.skillT > 0 && !r.moves.includes(p.action))
        r.moves.push(p.action);
      r.lastAction = p.action;
    }
    r.combo = Math.max(r.combo, p.comboT > 0 ? p.combo : 0);
    if (r.moves.length >= d.goal && r.combo >= 3)
      finish(true, `${r.moves.length} moves · combo ${r.combo}`);
    else if (s.time >= d.seconds) finish(false, `${r.moves.length} moves · combo ${r.combo}`);
  } else if (d.kind === 'team') {
    if (stats.passes >= d.goal && stats.assists >= 1)
      finish(true, `${stats.passes} passes · ${stats.assists} assists`);
    else if (s.time >= d.seconds)
      finish(false, `${stats.passes} passes · ${stats.assists} assists`);
  } else {
    let c = CONES[r.cone];
    if (c && Math.hypot(p.x - c[0], p.z - c[1]) < 0.65) r.cone++;
    if (r.cone >= d.goal) finish(true, `${r.cone}/${d.goal} checkpoints · ${s.time.toFixed(1)}s`);
    else if (s.time >= d.seconds) finish(false, `${r.cone}/${d.goal} checkpoints`);
  }
  return r;
}

export const HUB = [
  { name: 'Training Academy', tab: 'training', x: -6.6, z: -6.6, color: '#4bafad' },
  { name: 'Competition Arena', tab: 'home', x: 0, z: -8.1, color: '#e4ae65' },
  { name: "Coach's Office", tab: 'coach', x: 6.6, z: -6.6, color: '#be996b' },
  { name: 'Pro Shop & Agent', tab: 'agent', x: -8.1, z: 4.7, color: '#879ac3' },
  { name: 'Player Apartment', tab: 'appearance', x: 8.1, z: 4.7, color: '#c58b72' },
];
