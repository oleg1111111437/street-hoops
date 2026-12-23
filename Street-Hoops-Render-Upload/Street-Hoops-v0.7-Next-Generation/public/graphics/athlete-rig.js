import { isDunkAction } from '../shared/game/config.js';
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
  quaternionMultiply,
  rotate,
  rotationBetween,
  scale,
  subtract,
  transform,
  transformPoint,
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

const shotActions = new Set([
  'shoot',
  'pullup',
  'fadeaway',
  'stepShot',
  'hop',
  'floater',
  'layup',
  'reverse',
  'finger',
  'contactLayup',
]);

/**
 * Orient the palm, not the authoritative ball. The gather opens around the ball;
 * release rolls the shooting wrist forward while the guide hand stays outside.
 * @param {ScenePlayer} player @param {number} side
 */
function handGesture(player, side) {
  const { motion } = player;
  /** @param {number} value */
  const ease = (value) => {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
  };
  const dribble = {
    fingers: normalize([side * 0.08, -0.13, 1]),
    normal: normalize([0, -1, -0.13]),
    curl: 0.16,
    weight: 1,
  };
  const gather = {
    fingers: normalize([-side * 0.18, 0.9, 0.42]),
    normal: normalize([-side, 0.08, 0.08]),
    curl: 0.32,
    weight: 1,
  };
  /** @param {number} weight */
  const gatherGesture = (weight) => {
    if (side !== motion.hand) return { ...gather, weight };
    return {
      fingers: normalize(interpolate(dribble.fingers, gather.fingers, weight)),
      normal: normalize(interpolate(dribble.normal, gather.normal, weight)),
      curl: dribble.curl + (gather.curl - dribble.curl) * weight,
      weight: 1,
    };
  };
  if (motion.charging || (player.hasBall && motion.action === 'fake')) {
    const weight = motion.charging
      ? ease((motion.charge || 0) / 0.16)
      : Math.sin(
          Math.PI *
            Math.max(0, Math.min(1, 1 - (motion.actionT || 0) / (motion.actionDur || 0.65))),
        ) ** 2;
    return gatherGesture(weight);
  }
  if (shotActions.has(motion.action) || isDunkAction(motion.action)) {
    const progress = Math.max(
      0,
      Math.min(1, 1 - (motion.actionT || 0) / (motion.actionDur || 0.65)),
    );
    const weight = Math.sin(Math.min(1, progress / 0.3) * Math.PI * 0.5) ** 2;
    const shooting = side === motion.hand || motion.action === 'twoDunk';
    if (shooting && isDunkAction(motion.action)) {
      const hook = ease((progress - 0.05) / 0.17) * (1 - ease((progress - 0.28) / 0.2));
      return {
        fingers: normalize([side * 0.06, -0.32 - 0.55 * hook, 1 - 0.6 * hook]),
        normal: normalize([0, -1, 0.32 + hook]),
        curl: 0.24 + 0.63 * hook,
        weight: 1 - ease((progress - 0.52) / 0.36),
      };
    }
    const start = gatherGesture(
      player.releaseCharge === undefined ? 1 : ease(player.releaseCharge / 0.16),
    );
    return {
      fingers: normalize(
        interpolate(
          start.fingers,
          shooting ? [side * 0.07, -0.92, 0.38] : [side * 0.35, 0.6, 0.35],
          weight,
        ),
      ),
      normal: normalize(
        interpolate(start.normal, shooting ? [0, -0.2, 1] : [-side, 0, 0.2], weight),
      ),
      curl: start.curl + weight * ((shooting ? 0.08 : 0.16) - start.curl),
      weight: (start.weight + (1 - start.weight) * weight) * (1 - ease((progress - 0.72) / 0.28)),
    };
  }
  const grip = player.pose.grip[side === 1 ? 1 : 0];
  if (player.hasBall && grip > 0) return { ...dribble, weight: grip };
  return null;
}

/** @param {Float32Array} matrix @param {number[]} pivot @param {number[]} rotation */
function rotateAround(matrix, pivot, rotation) {
  const result = multiply(transform([0, 0, 0], rotation), matrix);
  result.set(add(pivot, rotate(rotation, subtract(positionOf(matrix), pivot))), 12);
  return result;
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
  // Captured gait supplies the stride. This small additive layer makes braking
  // and a crossover move the rib cage as well as the hand, without moving feet.
  const torsoTilt = quaternionBlend(
    [0, 0, 0, 1],
    rotationBetween([0, 1, 0], subtract(points.chest, points.pelvis)),
    0.58,
  );
  /** @param {string} root @param {number[]} rotation */
  const rotateBranch = (root, rotation) => {
    const rootId = id(root);
    const pivot = positionOf(world[rootId]);
    const branch = new Set([rootId]);
    for (let i = rootId; i < bones.length; i++) {
      if (branch.has(bones[i].parent)) branch.add(i);
      if (branch.has(i)) world[i] = rotateAround(world[i], pivot, rotation);
    }
  };
  rotateBranch('Spine', torsoTilt);
  // A separate rib-cage rotation keeps the pelvis anchored during cuts.
  const m = player.motion;
  const speed = Math.hypot(m.vx, m.vz);
  const drive = Math.min(1, speed / 5);
  const swing = Math.sin(m.gait * Math.PI * 2);
  const quiet = (1 - drive) * (1 - Math.min(1, player.pose.jump * 3));
  const inhale = Math.sin(time * 2.35 + player.id * 1.6) * quiet;
  const lateral = (Math.cos(m.dir) * m.vx - Math.sin(m.dir) * m.vz) / Math.max(1, speed);
  const carry = m.charging ? 0.25 : player.hasBall ? 0.62 : 1;
  const twist = drive * carry * (0.104 * swing - 0.085 * lateral);
  const dip = 0.019 * inhale + drive * 0.025 * Math.cos(m.gait * Math.PI * 4);
  rotateBranch(
    'Spine2',
    quaternionMultiply(
      [0, Math.sin(twist / 2), 0, Math.cos(twist / 2)],
      [Math.sin(dip / 2), 0, 0, Math.cos(dip / 2)],
    ),
  );
  // The athlete keeps looking towards play instead of nodding with every cut.
  rotateBranch(
    'Neck',
    quaternionBlend(
      [0, 0, 0, 1],
      [-torsoTilt[0], -torsoTilt[1], -torsoTilt[2], torsoTilt[3]],
      0.42,
    ),
  );
  const [headYaw, headPitch] = player.headAim;
  const gaze = quaternionMultiply(
    [0, Math.sin(headYaw / 2), 0, Math.cos(headYaw / 2)],
    [Math.sin(headPitch / 2), 0, 0, Math.cos(headPitch / 2)],
  );
  rotateBranch(
    'Head',
    quaternionMultiply([0, -Math.sin(twist * 0.36), 0, Math.cos(twist * 0.36)], gaze),
  );
  /** @param {string} name */
  const currentPoint = (name) => positionOf(world[id(name)]);
  /** @param {string} name @param {string} child @param {number[]} start @param {number[]} end */
  const fit = (name, child, start, end) => {
    world[id(name)] = fitSegment(bind[id(name)], restPoint(name), restPoint(child), start, end);
  };
  /** @type {Set<number>} */
  const inherited = new Set();
  /** @type {Map<string,{normal:number[],curl:number}>} */
  const handCurls = new Map();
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
    const pitch = player.footPitch[footIndex];
    const footRotation = transform(
      [0, 0, 0],
      quaternionMultiply(
        [0, Math.sin(footYaw / 2), 0, Math.cos(footYaw / 2)],
        [Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)],
      ),
    );
    const foot = multiply(footRotation, bind[id(prefix + 'Foot')]);
    foot.set(ankle, 12);
    world[id(prefix + 'Foot')] = foot;
    inherited.add(id(prefix + 'ToeBase'));
    inherited.add(id(prefix + 'Toe_End'));

    const motion = player.motion;
    const side = tag === 'R' ? 1 : -1;
    const ballHand = player.pose.grip[footIndex] > 0;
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
      const forearmSkin = multiply(
        world[id(prefix + 'ForeArm')],
        bones[id(prefix + 'ForeArm')].inverseBind,
      );
      let hand = multiply(forearmSkin, bind[id(prefix + 'Hand')]);
      const gesture = handGesture(player, side);
      if (gesture) {
        const restFinger = subtract(restPoint(prefix + 'HandMiddle1'), restPoint(prefix + 'Hand'));
        const restWidth = subtract(
          restPoint(prefix + 'HandIndex1'),
          restPoint(prefix + 'HandPinky1'),
        );
        const restNormal = scale(normalize(cross(restFinger, restWidth)), side);
        const origin = positionOf(hand);
        const currentFinger = normalize(
          subtract(
            transformPoint(forearmSkin, add(restPoint(prefix + 'Hand'), restFinger)),
            origin,
          ),
        );
        const currentNormal = normalize(
          subtract(
            transformPoint(forearmSkin, add(restPoint(prefix + 'Hand'), restNormal)),
            origin,
          ),
        );
        const forward = rotate(bodyRotation, gesture.fingers);
        const wantedNormal = rotate(bodyRotation, gesture.normal);
        const normal = normalize(
          subtract(wantedNormal, scale(forward, dot(wantedNormal, forward))),
        );
        const align = rotationBetween(currentFinger, forward);
        const alignedNormal = rotate(align, currentNormal);
        const twist = Math.atan2(
          dot(cross(alignedNormal, normal), forward),
          dot(alignedNormal, normal),
        );
        const twistRotation = [...scale(forward, Math.sin(twist / 2)), Math.cos(twist / 2)];
        hand = rotateAround(
          hand,
          origin,
          quaternionBlend([0, 0, 0, 1], quaternionMultiply(twistRotation, align), gesture.weight),
        );
        handCurls.set(prefix, { normal, curl: gesture.curl * gesture.weight });
      }
      world[id(prefix + 'Hand')] = hand;
      for (let bone = 0; bone < bones.length; bone++)
        if (bones[bone].name.startsWith(prefix + 'Hand') && bones[bone].name !== prefix + 'Hand')
          inherited.add(bone);
    }
  }
  for (let i = 0; i < bones.length; i++) {
    if (!inherited.has(i)) continue;
    const parent = bones[i].parent;
    if (parent >= 0) {
      const skin = multiply(world[parent], bones[parent].inverseBind);
      world[i] = multiply(skin, bind[i]);
      const finger = /^(Left|Right)Hand(Index|Middle|Ring|Pinky)([123])$/.exec(bones[i].name);
      const curl = finger && handCurls.get(finger[1]);
      if (finger && curl) {
        const child = names.get(bones[i].name.slice(0, -1) + (Number(finger[3]) + 1));
        if (child !== undefined) {
          const origin = positionOf(world[i]);
          const direction = normalize(
            subtract(transformPoint(skin, positionOf(bind[child])), origin),
          );
          const axis = normalize(cross(direction, curl.normal));
          const angle = curl.curl * (finger[3] === '1' ? 0.35 : finger[3] === '2' ? 1 : 0.65);
          world[i] = rotateAround(world[i], origin, [
            ...scale(axis, Math.sin(angle / 2)),
            Math.cos(angle / 2),
          ]);
        }
      }
    }
  }
  return world.map((matrix, i) => multiply(matrix, bones[i].inverseBind));
}
