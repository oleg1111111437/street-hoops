import { getAthleteResource } from './athlete-resource.js';
import {
  add,
  cross,
  dot,
  fitSegment,
  interpolate,
  multiply,
  normalize,
  positionOf,
  quaternionBlend,
  rotate,
  scale,
  subtract,
  transform,
} from './rig-math.js';

/** @typedef {import('./athlete-resource.js').AnimationChannel} AnimationChannel */
/** @typedef {import('./scene.js').ScenePlayer} ScenePlayer */

/** @param {AnimationChannel} channel @param {number} time */
function sampleChannel(channel, time) {
  const { times, values, path } = channel;
  const width = path === 'rotation' ? 4 : 3;
  let high = 1;
  while (high < times.length - 1 && times[high] < time) high++;
  const low = Math.max(0, high - 1);
  const start = values.slice(low * width, low * width + width);
  if (times.length === 1) return start;
  const end = values.slice(high * width, high * width + width);
  const t =
    channel.interpolation === 'STEP'
      ? 0
      : Math.max(0, Math.min(1, (time - times[low]) / Math.max(1e-6, times[high] - times[low])));
  return path === 'rotation' ? quaternionBlend(start, end, t) : interpolate(start, end, t);
}

/** @param {string} name @param {number} phase */
function sampleClip(name, phase) {
  const resource = getAthleteResource();
  const clip = resource.clips.get(name);
  const translations = resource.bones.map((bone) => bone.translation);
  const rotations = resource.bones.map((bone) => bone.rotation);
  if (clip) {
    const duration = Math.max(...clip.channels.map((channel) => channel.times.at(-1) ?? 0));
    const time = (((phase % 1) + 1) % 1) * duration;
    for (const channel of clip.channels) {
      if (channel.bone < 0 || channel.bone >= resource.bones.length) continue;
      if (channel.path === 'translation') translations[channel.bone] = sampleChannel(channel, time);
      if (channel.path === 'rotation') rotations[channel.bone] = sampleChannel(channel, time);
    }
  }
  return { translations, rotations };
}

/**
 * Distance-driven walk/run blend with directional clips. The server still owns
 * movement, foot contacts and the ball. Captured motion supplies the body rhythm.
 * @param {ScenePlayer} player @param {number} time
 */
export function sampleAthleteMotion(player, time) {
  const motion = player.motion;
  const speed = Math.hypot(motion.vx, motion.vz);
  const phase = motion.gait;
  const forward = Math.sin(motion.dir) * motion.vx + Math.cos(motion.dir) * motion.vz;
  const sideways = Math.cos(motion.dir) * motion.vx - Math.sin(motion.dir) * motion.vz;
  const idle = sampleClip('idle', time / 3.2);
  const walk = sampleClip('walk', phase);
  const run = sampleClip('run', phase);
  const running = Math.max(0, Math.min(1, (speed - 1.8) / 3.5));
  const movement = Math.max(0, Math.min(1, speed / 0.65));
  const backwards = forward < 0 ? sampleClip('walk backwards', phase) : null;
  const lateral = sampleClip(sideways >= 0 ? 'strafe right' : 'strafe left', phase);
  // Continuous directional weights: at the forward/back branch boundary the
  // longitudinal weight is zero, and at the left/right boundary lateral is zero.
  // Selecting a clip at 45 degrees used to apply a 70% blend in one frame.
  const lateralWeight =
    Math.abs(sideways) / Math.max(0.0001, Math.abs(forward) + Math.abs(sideways));
  return {
    translations: idle.translations.map((value, i) => {
      const stride = interpolate(walk.translations[i], run.translations[i], running);
      const directed = interpolate(
        backwards ? backwards.translations[i] : stride,
        lateral.translations[i],
        lateralWeight,
      );
      return interpolate(value, directed, movement);
    }),
    rotations: idle.rotations.map((value, i) => {
      const stride = quaternionBlend(walk.rotations[i], run.rotations[i], running);
      const directed = quaternionBlend(
        backwards ? backwards.rotations[i] : stride,
        lateral.rotations[i],
        lateralWeight,
      );
      return quaternionBlend(value, directed, movement);
    }),
  };
}

/** @param {number[]} start @param {number[]} target @param {number} upper @param {number} lower @param {number[]} hint */
function jointBetween(start, target, upper, lower, hint) {
  const delta = subtract(target, start);
  const distance = Math.max(0.0001, Math.hypot(...delta));
  const direction = scale(delta, 1 / distance);
  const stretch = Math.min(1.035, Math.max(1, distance / (upper + lower - 0.001)));
  upper *= stretch;
  lower *= stretch;
  const along = Math.max(
    0,
    Math.min(upper, (upper * upper - lower * lower + distance * distance) / (2 * distance)),
  );
  let perpendicular = subtract(hint, scale(direction, dot(hint, direction)));
  if (Math.hypot(...perpendicular) < 0.0001) perpendicular = cross(direction, [1, 0, 0]);
  return add(
    add(start, scale(direction, along)),
    scale(normalize(perpendicular), Math.sqrt(Math.max(0, upper * upper - along * along))),
  );
}

/**
 * Retarget the built-in skeleton, then solve its limbs to authoritative contacts.
 * This function has no cache keyed by mutable game state and is safe on frozen
 * local states and sparse network projections alike.
 * @param {ScenePlayer} player @param {number} time
 */
export function athleteJointMatrices(player, time) {
  const resource = getAthleteResource();
  const { bones, bind, names } = resource;
  const sampled = sampleAthleteMotion(player, time);
  /** @type {Float32Array[]} */
  const animated = [];
  for (let i = 0; i < bones.length; i++) {
    const local = transform(sampled.translations[i], sampled.rotations[i]);
    animated.push(bones[i].parent < 0 ? local : multiply(animated[bones[i].parent], local));
  }
  /** @param {string} name */
  const id = (name) => {
    const found = names.get(name);
    if (found === undefined) throw Error(`Missing built-in athlete joint: ${name}`);
    return found;
  };
  /** @param {string} name */
  const restPoint = (name) => positionOf(bind[id(name)]);
  const points = player.pose.points;
  /** @param {string} prefix @param {string} tag */
  const ankleTarget = (prefix, tag) => {
    const ankle = [...points['ankle' + tag]];
    ankle[1] += restPoint(prefix + 'Foot')[1] - resource.ground - 0.1 + 0.003;
    return ankle;
  };
  const pelvis = positionOf(animated[id('Hips')]);
  let hipHeight = points.pelvis[1] + 0.12;
  // Lower the pelvis before solving a long supporting stride; never pull a
  // planted ankle away from its world-space support to preserve leg length.
  for (const [prefix, tag] of [
    ['Left', 'R'],
    ['Right', 'L'],
  ]) {
    const restHip = restPoint(prefix + 'UpLeg');
    const restKnee = restPoint(prefix + 'Leg');
    const restFoot = restPoint(prefix + 'Foot');
    const length =
      Math.hypot(...subtract(restHip, restKnee)) + Math.hypot(...subtract(restKnee, restFoot));
    const target = ankleTarget(prefix, tag);
    const reach = Math.min(length * 0.94, Math.hypot(target[0] - restHip[0], target[2]));
    hipHeight = Math.min(
      hipHeight,
      target[1] + Math.sqrt(Math.max(0, (length * 0.985) ** 2 - reach ** 2)),
    );
  }
  const lean = [points.chest[0] * 0.28, 0, points.chest[2] * 0.28];
  const yaw = player.pose.yaw;
  const bodyRotation = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
  const offset = [-pelvis[0] + lean[0], hipHeight - pelvis[1], -pelvis[2] + lean[2]];
  const body = transform(offset, bodyRotation);
  /** @type {Float32Array[]} */
  const world = animated.map((matrix) => multiply(body, matrix));
  /** @param {string} name */
  const currentPoint = (name) => positionOf(world[id(name)]);
  /** @param {string} name @param {string} child @param {number[]} start @param {number[]} end */
  const fit = (name, child, start, end) => {
    world[id(name)] = fitSegment(bind[id(name)], restPoint(name), restPoint(child), start, end);
  };
  /** @type {Set<number>} */
  const inherited = new Set();
  for (const [prefix, tag, footIndex] of /** @type {[string,string,number][]} */ ([
    ['Left', 'R', 1],
    ['Right', 'L', 0],
  ])) {
    const hip = currentPoint(prefix + 'UpLeg');
    const ankle = ankleTarget(prefix, tag);
    const upper = Math.hypot(...subtract(restPoint(prefix + 'Leg'), restPoint(prefix + 'UpLeg')));
    const lower = Math.hypot(...subtract(restPoint(prefix + 'Foot'), restPoint(prefix + 'Leg')));
    // Keep knee flexion forward in the athlete's own facing direction. A noisy
    // near-straight captured knee must not reverse the IK bend plane.
    const hint = rotate(bodyRotation, [0, 0, 1]);
    const knee = jointBetween(hip, ankle, upper, lower, hint);
    fit(prefix + 'UpLeg', prefix + 'Leg', hip, knee);
    fit(prefix + 'Leg', prefix + 'Foot', knee, ankle);
    const footYaw = player.footYaw[footIndex] - player.dir;
    const footRotation = transform([0, 0, 0], [0, Math.sin(footYaw / 2), 0, Math.cos(footYaw / 2)]);
    const foot = multiply(footRotation, bind[id(prefix + 'Foot')]);
    foot.set(ankle, 12);
    world[id(prefix + 'Foot')] = foot;
    inherited.add(id(prefix + 'ToeBase'));
    inherited.add(id(prefix + 'Toe_End'));

    const motion = player.motion;
    const side = tag === 'R' ? 1 : -1;
    const ballHand = motion.hand === side;
    const action = motion.action && motion.action !== 'idle';
    const controlled =
      action || motion.charging || (motion.slide || 0) > 0.2 || (player.hasBall && ballHand);
    if (controlled) {
      const shoulder = currentPoint(prefix + 'Arm');
      const desiredHand = points['hand' + tag];
      let wrist = add(desiredHand, scale(normalize(subtract(shoulder, desiredHand)), 0.065));
      const armLength = Math.hypot(
        ...subtract(restPoint(prefix + 'ForeArm'), restPoint(prefix + 'Arm')),
      );
      const forearmLength = Math.hypot(
        ...subtract(restPoint(prefix + 'Hand'), restPoint(prefix + 'ForeArm')),
      );
      const reach = subtract(wrist, shoulder);
      const reachLimit = (armLength + forearmLength) * 1.025;
      if (Math.hypot(...reach) > reachLimit)
        wrist = add(shoulder, scale(normalize(reach), reachLimit));
      const elbow = jointBetween(
        shoulder,
        wrist,
        armLength,
        forearmLength,
        subtract(points['elbow' + tag], shoulder),
      );
      fit(prefix + 'Arm', prefix + 'ForeArm', shoulder, elbow);
      fit(prefix + 'ForeArm', prefix + 'Hand', elbow, wrist);
      inherited.add(id(prefix + 'Hand'));
      for (let bone = 0; bone < bones.length; bone++)
        if (bones[bone].name.startsWith(prefix + 'Hand')) inherited.add(bone);
    }
  }
  for (let i = 0; i < bones.length; i++) {
    if (!inherited.has(i)) continue;
    const parent = bones[i].parent;
    if (parent >= 0) {
      const skin = multiply(world[parent], bones[parent].inverseBind);
      world[i] = multiply(skin, bind[i]);
    }
  }
  return world.map((matrix, i) => multiply(matrix, bones[i].inverseBind));
}
