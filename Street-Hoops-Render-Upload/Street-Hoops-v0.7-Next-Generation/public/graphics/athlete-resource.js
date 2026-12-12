import { athleteAsset } from '../assets/athlete.js';
import { athleteLowDetail } from '../assets/athlete-low.js';
import { multiply, transform } from './rig-math.js';

/** @typedef {{name:string, parent:number, translation:number[], rotation:number[], inverseBind:number[]}} AthleteBone */
/** @typedef {{bone:number, path:string, times:number[], values:number[], interpolation?:string}} AnimationChannel */
/** @typedef {{name:string, channels:AnimationChannel[]}} AthleteClip */
/** @typedef {{name?:string, pbrMetallicRoughness?:{baseColorFactor?:number[],metallicFactor?:number,roughnessFactor?:number,baseColorTexture?:{index:number},metallicRoughnessTexture?:{index:number}},normalTexture?:{index:number},alphaMode?:string,alphaCutoff?:number,doubleSided?:boolean}} AthleteMaterial */
/** @typedef {{mimeType:string,data:string,sampler?:{wrapS?:number,wrapT?:number}}} AthleteTexture */
/** @typedef {{version:number,height:number,vertices:string,primitives:{material:number,indices:string,componentType:number}[],bones:AthleteBone[],materials:AthleteMaterial[],textures:AthleteTexture[],animations:AthleteClip[]}} AthleteAsset */
/** @typedef {{material:number, palette:number[], vertices:Float32Array, indices:Uint16Array}} SkinBatch */

// 24 matrices fit within WebGL 1's minimum vertex-uniform budget, including VP/model.
export const JOINTS_PER_BATCH = 24;
export const ATHLETE_VERTEX_FLOATS = 16;
export const source = /** @type {AthleteAsset} */ (athleteAsset);

/** @param {string} encoded */
export function decodeBytes(encoded) {
  const raw = atob(encoded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * A material may refer to all finger/face bones. Split its triangles into small
 * palettes instead of dropping those weights or requiring vertex textures.
 * @param {Float32Array} vertices
 * @param {Uint16Array|Uint32Array} indices
 * @param {number} material
 * @returns {SkinBatch[]}
 */
export function partitionSkin(vertices, indices, material) {
  /** @type {SkinBatch[]} */
  const batches = [];
  /** @type {number[]} */
  let palette = [];
  /** @type {Map<number,number>} */
  let vertexMap = new Map();
  /** @type {number[]} */
  let data = [];
  /** @type {number[]} */
  let triangles = [];
  const flush = () => {
    if (!triangles.length) return;
    batches.push({
      material,
      palette,
      vertices: new Float32Array(data),
      indices: new Uint16Array(triangles),
    });
    palette = [];
    vertexMap = new Map();
    data = [];
    triangles = [];
  };
  for (let i = 0; i < indices.length; i += 3) {
    const ids = [indices[i], indices[i + 1], indices[i + 2]];
    const joints = new Set(palette);
    for (const id of ids) {
      const offset = id * ATHLETE_VERTEX_FLOATS;
      for (let j = 0; j < 4; j++)
        if (vertices[offset + 12 + j] > 0) joints.add(vertices[offset + 8 + j]);
    }
    if (joints.size > JOINTS_PER_BATCH || vertexMap.size + 3 >= 65535) flush();
    for (const id of ids) {
      const offset = id * ATHLETE_VERTEX_FLOATS;
      for (let j = 0; j < 4; j++) {
        const bone = vertices[offset + 8 + j];
        if (vertices[offset + 12 + j] > 0 && !palette.includes(bone)) palette.push(bone);
      }
    }
    for (const id of ids) {
      let packed = vertexMap.get(id);
      if (packed === undefined) {
        packed = vertexMap.size;
        vertexMap.set(id, packed);
        const offset = id * ATHLETE_VERTEX_FLOATS;
        const vertex = Array.from(vertices.subarray(offset, offset + ATHLETE_VERTEX_FLOATS));
        for (let j = 0; j < 4; j++) vertex[8 + j] = Math.max(0, palette.indexOf(vertex[8 + j]));
        data.push(...vertex);
      }
      triangles.push(packed);
    }
  }
  flush();
  return batches;
}

/** @type {ReturnType<typeof decodeAthlete>|undefined} */
let cached;

function decodeAthlete() {
  if (source.version !== 1) throw Error('Unsupported built-in athlete format');
  const vertices = new Float32Array(decodeBytes(source.vertices).buffer);
  let ground = Infinity;
  for (let i = 1; i < vertices.length; i += ATHLETE_VERTEX_FLOATS)
    ground = Math.min(ground, vertices[i]);
  const batches = source.primitives.flatMap((primitive) => {
    const bytes = decodeBytes(primitive.indices);
    const indices =
      primitive.componentType === 5123
        ? new Uint16Array(bytes.buffer)
        : new Uint32Array(bytes.buffer);
    return partitionSkin(vertices, indices, primitive.material);
  });
  const lowVertices = new Float32Array(decodeBytes(athleteLowDetail.vertices).buffer);
  const lowBatches = athleteLowDetail.primitives.flatMap((primitive) => {
    const bytes = decodeBytes(primitive.indices);
    const indices =
      primitive.componentType === 5123
        ? new Uint16Array(bytes.buffer)
        : new Uint32Array(bytes.buffer);
    return partitionSkin(lowVertices, indices, primitive.material);
  });
  /** @type {Float32Array[]} */
  const bind = [];
  for (const bone of source.bones) {
    const local = transform(bone.translation, bone.rotation);
    bind.push(bone.parent < 0 ? local : multiply(bind[bone.parent], local));
  }
  return {
    ...source,
    vertices,
    ground,
    batches,
    lowVertices,
    lowBatches,
    bind,
    names: new Map(source.bones.map((bone, index) => [bone.name, index])),
    clips: new Map(source.animations.map((clip) => [clip.name.toLowerCase(), clip])),
  };
}

export function getAthleteResource() {
  return (cached ??= decodeAthlete());
}
