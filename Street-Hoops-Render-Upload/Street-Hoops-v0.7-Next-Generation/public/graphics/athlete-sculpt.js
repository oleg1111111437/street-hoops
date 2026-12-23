/** @param {number} x */
const bell = (x) => Math.exp(-x * x);
/** @param {number} x */
const fade = (x) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** Shape along a rest-pose bone, tapering to zero at both joints.
 * @param {Float32Array} data @param {number} i @param {Float32Array} from @param {Float32Array} to @param {number} peak @param {number} amount */
function muscle(data, i, from, to, peak, amount) {
  const x = data[i] - from[12],
    y = data[i + 1] - from[13],
    z = data[i + 2] - from[14];
  const dx = to[12] - from[12],
    dy = to[13] - from[13],
    dz = to[14] - from[14];
  const t = (x * dx + y * dy + z * dz) / (dx * dx + dy * dy + dz * dz);
  if (t <= 0 || t >= 1) return;
  const scale = amount * bell((t - peak) / 0.31) * fade(t * 6) * fade((1 - t) * 6);
  data[i] += scale * (x - t * dx);
  data[i + 1] += scale * (y - t * dy);
  data[i + 2] += scale * (z - t * dz);
}
/** One-time rest mesh pass for both LODs. Never edit shared source data or joint weights.
 * @param {import('./athlete-resource.js').SkinBatch} batch
 * @param {ReturnType<typeof import('./athlete-resource.js').getAthleteResource>} resource */
export function sculptAthlete(batch, resource) {
  const name = resource.materials[batch.material].name || '';
  if (!/^(Skin|Skin details|Mouth|Buzz cut|Basketball jersey|Jersey number)/.test(name))
    return batch.vertices;
  const data = batch.vertices.slice();
  const { bones, bind, names } = resource;
  const chains = bones.map((b, k) => {
    const child = b.name.replace(/(ForeArm|Arm|Leg)$/, (v) =>
      v === 'Arm' ? 'ForeArm' : v === 'ForeArm' ? 'Hand' : 'Foot',
    );
    const j = names.get(child);
    if (j === undefined || !/^(Left|Right)(Arm|ForeArm|Leg)$/.test(b.name)) return null;
    return {
      a: bind[k],
      b: bind[j],
      fore: b.name.endsWith('ForeArm'),
      calf: b.name.endsWith('Leg'),
    };
  });
  for (let i = 0; i < data.length; i += 16) {
    const x = data[i],
      y = data[i + 1],
      z = data[i + 2],
      side = Math.abs(x);
    if (name === 'Buzz cut') {
      const top = fade((y - 1.855) / 0.085);
      data[i] *= 1 + 0.09 * top;
      data[i + 1] += 0.024 * top;
      data[i + 2] += (z - 0.045) * 0.06 * top;
    } else if (/jersey/i.test(name)) {
      const chest = bell((y - 1.515) / 0.125);
      data[i] *= 1 + 0.085 * chest;
      data[i + 2] += (z - 0.028) * (0.095 * chest + 0.025);
    } else if (y > 1.705 && side < 0.13) {
      const jaw = bell((y - 1.748) / 0.047);
      const cheek =
        bell((y - 1.797) / 0.023) * bell((side - 0.045) / 0.027) * fade((z - 0.085) / 0.05);
      data[i] *= 1 + 0.073 * jaw + 0.045 * cheek;
      data[i + 2] += 0.004 * cheek + 0.006 * jaw * fade((z - 0.1) / 0.05);
    } else if (name === 'Skin') {
      for (let j = 0; j < 4; j++) {
        const bone = chains[batch.palette[data[i + 8 + j]]];
        if (bone && data[i + 12 + j] > 0)
          muscle(
            data,
            i,
            bone.a,
            bone.b,
            bone.fore || bone.calf ? 0.32 : 0.48,
            (bone.calf ? 0.105 : bone.fore ? 0.12 : 0.16) * data[i + 12 + j],
          );
      }
    }
  }
  return data;
}
