import { appearance } from '../competitive.js';

const { skin, hair, jersey, shorts, shoe, trim } = appearance();
export const PALETTES = [
  { jersey, trim, shorts, skin, hair, shoe },
  {
    jersey: '#f07d4f',
    trim: '#ffc08b',
    shorts: '#2c2941',
    skin: '#654332',
    hair: '#1e1b22',
    shoe: '#ffb07a',
  },
];

/** @typedef {{offset: number[], scale: number[], color?: string}} HairPart */
/** @typedef {{w: number, h: number, jaw: number, eye: number, nose: number, brow?: string, hair: HairPart[]}} FaceResource */

/** @param {number[]} offset @param {number[]} scale @param {string} [color] @returns {HairPart} */
const strand = (offset, scale, color) => ({ offset, scale, color });

export const DEFAULT_FACE = { w: 0.134, h: 0.183, jaw: 0.105, eye: 0.052, nose: 0.038 };
const defaultHair = {
  regular: [strand([0, 0.112, -0.012], [0.139, 0.085, 0.133])],
  high: [strand([0, 0.112 + (0.15 - 0.085) * 0.5, -0.012], [0.139, 0.15, 0.133])],
  fade: [strand([0, 0.112 + (0.052 - 0.085) * 0.5, -0.012], [0.139, 0.052, 0.133])],
  bald: [],
};

/** @param {number} width @param {number} height */
const sidePart = (width, height) => [
  strand([0, 0.135, -0.015], [width + 0.007, height, 0.133]),
  strand([-0.047, 0.17, 0.036], [0.086, 0.06, 0.094]),
  strand([0.108, 0.068, -0.025], [0.028, 0.07, 0.092]),
];

/** @type {Readonly<Record<string, FaceResource>>} */
export const FACE_RESOURCES = {
  putin: {
    w: 0.139,
    h: 0.177,
    jaw: 0.117,
    eye: 0.046,
    nose: 0.039,
    brow: '#938577',
    hair: [
      strand([0, 0.123, -0.047], [0.132, 0.052, 0.095]),
      strand([-0.112, 0.064, -0.037], [0.032, 0.073, 0.092]),
      strand([0.112, 0.064, -0.037], [0.032, 0.073, 0.092]),
    ],
  },
  sanchez: {
    w: 0.126,
    h: 0.194,
    jaw: 0.102,
    eye: 0.055,
    nose: 0.034,
    brow: '#302925',
    hair: sidePart(0.126, 0.09),
  },
  trump: {
    w: 0.147,
    h: 0.187,
    jaw: 0.123,
    eye: 0.057,
    nose: 0.044,
    brow: '#b59461',
    hair: [
      strand([-0.027, 0.158, 0.016], [0.162, 0.082, 0.135]),
      strand([0.049, 0.142, 0.077], [0.094, 0.05, 0.082], '#ead195'),
      strand([-0.11, 0.086, -0.035], [0.039, 0.094, 0.099]),
    ],
  },
  macron: {
    w: 0.132,
    h: 0.185,
    jaw: 0.1,
    eye: 0.053,
    nose: 0.035,
    brow: '#504135',
    hair: sidePart(0.132, 0.082),
  },
};

/** @param {string} [id] @param {string} [hairStyle] @returns {FaceResource} */
export function faceResource(id, hairStyle) {
  if (id && Object.hasOwn(FACE_RESOURCES, id)) return FACE_RESOURCES[id];
  const style = /** @type {keyof typeof defaultHair} */ (hairStyle);
  return {
    ...DEFAULT_FACE,
    hair: Object.hasOwn(defaultHair, style) ? defaultHair[style] : defaultHair.regular,
  };
}

/**
 * Preserve existing bespoke likenesses and accessories until their skinned
 * replacements exist. A bought cosmetic must not silently become the base face.
 * @param {{face?:string, hairStyle?:string, beard?:boolean, headband?:string, sleeve?:string}} palette
 */
export function usesBuiltInAthlete(palette) {
  return (
    !palette.face &&
    !palette.beard &&
    !palette.headband &&
    !palette.sleeve &&
    (!palette.hairStyle || palette.hairStyle === 'crop' || palette.hairStyle === 'bald')
  );
}
