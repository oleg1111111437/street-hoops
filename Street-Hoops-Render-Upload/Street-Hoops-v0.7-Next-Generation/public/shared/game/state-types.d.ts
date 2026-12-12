import type { PlayerCommand } from './command.js';
import type { Archetype } from './config.js';
import type { GameEvent, NoticeKind } from './events.js';

export type Modifiers = Partial<
  Record<
    | 'speed'
    | 'acceleration'
    | 'strength'
    | 'vertical'
    | 'stamina'
    | 'handling'
    | 'three'
    | 'mid'
    | 'free'
    | 'finish'
    | 'defense'
    | 'steal'
    | 'block'
    | 'rebound'
    | 'passing'
    | 'composure'
    | 'iq',
    number
  >
>;

export interface GameOptions {
  seed?: number;
  target?: number;
  clock?: number;
  winByTwo?: boolean;
  makeItTakeIt?: boolean;
  practice?: boolean;
  practiceSpot?: number[] | null;
  teamSize?: number;
  types?: string[];
  modifiers?: (Modifiers | null)[];
  careerModifiers?: Modifiers | null;
}

export interface FootSupport {
  x: number;
  y: number;
  z: number;
  stance: boolean;
  yaw: number;
  swing: number;
  duration: number;
  from: number[];
  fromYaw: number;
  releasedInCycle?: boolean;
  target?: number[];
}

export interface PlayerState {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  dir: number;
  stamina: number;
  charge: number;
  charging: boolean;
  action: string;
  actionT: number;
  actionDur?: number;
  jump: number;
  jumpDur?: number;
  jumpHeight?: number;
  cool: number;
  hand: number;
  stun: number;
  type: Archetype;
  prev: PlayerCommand;
  takeover: number;
  boostT: number;
  career?: Modifiers;
  gait: number;
  gaitSpeed: number;
  brake: number;
  slide: number;
  leanX: number;
  leanZ: number;
  moveHand: number;
  moveFrom: number[] | null;
  buffer: string;
  bufferT: number;
  combo: number;
  comboT: number;
  exposure: number;
  dribblePhase: number;
  foot: (FootSupport | null)[];
  lastSkill: string;
  skillT: number;
  shootQueued: boolean;
  gatherLift: number;
  gatherDunk: boolean;
  shotSpeed?: number;
  screening?: boolean;
  stats: Record<
    | 'shots'
    | 'made'
    | 'threes'
    | 'steals'
    | 'blocks'
    | 'rebounds'
    | 'turnovers'
    | 'contested'
    | 'passes'
    | 'assists'
    | 'interceptions'
    | 'screens',
    number
  >;
}

export interface BallState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  owner: number;
  shooter: number;
  points: number;
  scored: boolean;
  age: number;
  spin?: number;
  passFrom?: number | null;
  passTo?: number | null;
}

export interface GameState {
  tick: number;
  time: number;
  score: [number, number];
  target: number;
  winByTwo: boolean;
  makeItTakeIt: boolean;
  clockMax: number;
  clock: number;
  practice: boolean;
  practiceSpot: number[] | null;
  players: PlayerState[];
  ball: BallState;
  phase: 'intro' | 'play' | 'check' | 'scored' | 'over';
  pause: number;
  next?: number;
  winner: number | null;
  event: string;
  noticeKind: NoticeKind;
  eventT: number;
  eventId: number;
  eventSeq: number;
  events: GameEvent[];
  feedback: {
    player: number;
    perfect: boolean;
    contest: number;
    timing: number;
    zone: 'finish' | 'three' | 'free' | 'mid';
    shot: string;
    label: string;
    id: number;
  } | null;
  rng: number;
  possession: number;
  assistFrom: number;
  assistTo?: number;
  assistTime?: number;
}
