import { poseFor } from './motion.js';
import { renderScale } from './performance.js';
// Original procedural art and WebGL lighting. No external assets or libraries.
const PI = Math.PI,
  TAU = PI * 2;
const colorCache = new Map();
const C = (h) => {
  if (Array.isArray(h)) return h;
  if (colorCache.has(h)) return colorCache.get(h);
  let n = parseInt(h.replace('#', ''), 16),
    v = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  if (colorCache.size < 512) colorCache.set(h, v);
  return v;
};
const sub = (a, b) => a.map((v, i) => v - b[i]),
  dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0),
  cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ],
  norm = (a) => {
    let l = Math.hypot(...a) || 1;
    return a.map((v) => v / l);
  };
function mul(a, b) {
  let o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function perspective(f, aspect, n, far) {
  let t = 1 / Math.tan(f / 2);
  return new Float32Array([
    t / aspect,
    0,
    0,
    0,
    0,
    t,
    0,
    0,
    0,
    0,
    (far + n) / (n - far),
    -1,
    0,
    0,
    (2 * far * n) / (n - far),
    0,
  ]);
}
function look(eye, target) {
  let z = norm(sub(eye, target)),
    x = norm(cross([0, 1, 0], z)),
    y = cross(z, x);
  return new Float32Array([
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, eye),
    -dot(y, eye),
    -dot(z, eye),
    1,
  ]);
}
function mat(pos, scale, ry = 0) {
  let c = Math.cos(ry),
    s = Math.sin(ry);
  return new Float32Array([
    c * scale[0],
    0,
    -s * scale[0],
    0,
    0,
    scale[1],
    0,
    0,
    s * scale[2],
    0,
    c * scale[2],
    0,
    ...pos,
    1,
  ]);
}
function segMat(a, b, r1, r2 = r1) {
  let y = norm(sub(b, a)),
    x = norm(cross(Math.abs(y[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0], y)),
    z = cross(x, y),
    l = Math.hypot(...sub(b, a));
  return new Float32Array([
    ...x.map((v) => v * r1),
    0,
    ...y.map((v) => (v * l) / 2),
    0,
    ...z.map((v) => v * r2),
    0,
    ...a.map((v, i) => (v + b[i]) / 2),
    1,
  ]);
}
const BODY_PROFILES = {
  torso: [
    [0, 0.87, 0.82],
    [0.12, 0.93, 0.87],
    [0.31, 0.84, 0.83],
    [0.58, 0.98, 0.99],
    [0.83, 1.14, 1.03],
    [1, 0.85, 0.77],
  ],
  upperArm: [
    [0, 0.85, 0.86],
    [0.17, 1.12, 1.02],
    [0.45, 1.08, 0.94],
    [0.76, 0.86, 0.81],
    [1, 0.68, 0.7],
  ],
  forearm: [
    [0, 0.89, 0.86],
    [0.23, 1.12, 1.0],
    [0.57, 0.82, 0.83],
    [1, 0.58, 0.67],
  ],
  thigh: [
    [0, 1.08, 1.0],
    [0.2, 1.12, 0.98],
    [0.55, 0.95, 0.9],
    [0.85, 0.78, 0.78],
    [1, 0.7, 0.72],
  ],
  calf: [
    [0, 0.8, 0.85],
    [0.2, 1.03, 1.05],
    [0.45, 1.09, 1.1],
    [0.72, 0.7, 0.76],
    [1, 0.51, 0.63],
  ],
  shorts: [
    [0, 1.08, 1.02],
    [0.25, 1.02, 0.98],
    [0.72, 0.91, 0.93],
    [1, 0.98, 0.96],
  ],
  neck: [
    [0, 1.12, 1.02],
    [0.4, 0.92, 0.89],
    [0.82, 0.81, 0.82],
    [1, 0.87, 0.84],
  ],
};
function meshData(kind, low = false) {
  let arr = [],
    tri = (a, b, c, na, nb, nc) => {
      for (let [p, n] of [
        [a, na],
        [b, nb],
        [c, nc],
      ])
        arr.push(...p, ...n);
    },
    quad = (a, b, c, d, na, nb = na, nc = na, nd = na) => {
      tri(a, b, c, na, nb, nc);
      tri(a, c, d, na, nc, nd);
    };
  if (BODY_PROFILES[kind]) {
    let rows = BODY_PROFILES[kind],
      n = low ? 8 : 18;
    let at = (i, j) => {
      let [t, rx, rz] = rows[i],
        a = (j / n) * TAU;
      return [Math.cos(a) * rx, t * 2 - 1, Math.sin(a) * rz];
    };
    let normal = (i, j) => {
      let a = (j / n) * TAU,
        r = rows[i],
        q = rows[Math.min(rows.length - 1, i + 1)],
        p = rows[Math.max(0, i - 1)],
        dy = Math.max(0.001, 2 * (q[0] - p[0]));
      return norm([
        Math.cos(a) / r[1],
        -((q[1] - p[1]) * Math.cos(a) ** 2 + (q[2] - p[2]) * Math.sin(a) ** 2) / dy,
        Math.sin(a) / r[2],
      ]);
    };
    for (let i = 0; i < rows.length - 1; i++)
      for (let j = 0; j < n; j++)
        quad(
          at(i, j),
          at(i, j + 1),
          at(i + 1, j + 1),
          at(i + 1, j),
          normal(i, j),
          normal(i, j + 1),
          normal(i + 1, j + 1),
          normal(i + 1, j),
        );
    for (let j = 0; j < n; j++) {
      tri([0, -1, 0], at(0, j + 1), at(0, j), [0, -1, 0], [0, -1, 0], [0, -1, 0]);
      let i = rows.length - 1;
      tri([0, 1, 0], at(i, j), at(i, j + 1), [0, 1, 0], [0, 1, 0], [0, 1, 0]);
    }
  } else if (kind === 'box') {
    for (let [n, u, v] of [
      [
        [1, 0, 0],
        [0, 0, -1],
        [0, 1, 0],
      ],
      [
        [-1, 0, 0],
        [0, 0, 1],
        [0, 1, 0],
      ],
      [
        [0, 1, 0],
        [1, 0, 0],
        [0, 0, -1],
      ],
      [
        [0, -1, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      [
        [0, 0, 1],
        [1, 0, 0],
        [0, 1, 0],
      ],
      [
        [0, 0, -1],
        [-1, 0, 0],
        [0, 1, 0],
      ],
    ]) {
      let p = (a, b) => n.map((k, i) => k + u[i] * a + v[i] * b);
      quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), n);
    }
  } else if (kind === 'sphere') {
    let rows = low ? 7 : 16,
      cols = low ? 12 : 24;
    let f = (i, j) => {
      let a = (i / rows) * PI,
        b = (j / cols) * TAU;
      return [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
    };
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        let a = f(i, j),
          b = f(i + 1, j),
          c = f(i + 1, j + 1),
          d = f(i, j + 1);
        quad(a, b, c, d, a, b, c, d);
      }
  } else if (kind === 'cylinder') {
    for (let j = 0, n = low ? 9 : 18; j < n; j++) {
      let a = (j / n) * TAU,
        b = ((j + 1) / n) * TAU,
        A = [Math.cos(a), 0, Math.sin(a)],
        B = [Math.cos(b), 0, Math.sin(b)],
        p = (n, y) => [n[0], y, n[2]];
      quad(p(A, -1), p(B, -1), p(B, 1), p(A, 1), A, B, B, A);
      tri([0, 1, 0], p(A, 1), p(B, 1), [0, 1, 0], [0, 1, 0], [0, 1, 0]);
      tri([0, -1, 0], p(B, -1), p(A, -1), [0, -1, 0], [0, -1, 0], [0, -1, 0]);
    }
  }
  return new Float32Array(arr);
}
export const THEMES = {
  tokyo: {
    name: 'Neon Tokyo',
    tag: 'ROOFTOP / NIGHT',
    sky: '#171a38',
    floor: '#273b52',
    paint: '#455079',
    line: '#d8ebff',
    accent: '#46e9ec',
    accent2: '#ff538f',
    wall: '#252845',
    light: '#9cc2ff',
    ground: '#202539',
  },
  brooklyn: {
    name: 'Brooklyn Street',
    tag: 'STREET / GOLDEN HOUR',
    sky: '#f6aa82',
    floor: '#667278',
    paint: '#aa664d',
    line: '#f9e4d4',
    accent: '#f5ab63',
    accent2: '#efcc84',
    wall: '#6b494a',
    light: '#ffe3c3',
    ground: '#5c5556',
  },
  barcelona: {
    name: 'Barcelona Rooftop',
    tag: 'ROOFTOP / SUNSET',
    sky: '#d898a5',
    floor: '#776e75',
    paint: '#976055',
    line: '#fff1d2',
    accent: '#f6c26c',
    accent2: '#e7b5cf',
    wall: '#8c615f',
    light: '#ffddb5',
    ground: '#735f69',
  },
  venice: {
    name: 'Venice Beach',
    tag: 'BEACH / SUNSET',
    sky: '#edbc9a',
    floor: '#5999a5',
    paint: '#c67a54',
    line: '#fff4d8',
    accent: '#ffcf7e',
    accent2: '#ff946e',
    wall: '#787772',
    light: '#ffe5c5',
    ground: '#caa17d',
  },
  underground: {
    name: 'Underground Arena',
    tag: 'INDUSTRIAL / NIGHT',
    sky: '#272d31',
    floor: '#444b4c',
    paint: '#66514c',
    line: '#e6d9c2',
    accent: '#ffb34f',
    accent2: '#c74b37',
    wall: '#343c41',
    light: '#ffcba1',
    ground: '#303639',
  },
  penthouse: {
    name: 'Luxury Penthouse',
    tag: 'SKYLINE / BLUE HOUR',
    sky: '#7182a6',
    floor: '#6d6260',
    paint: '#344453',
    line: '#f4e3c2',
    accent: '#f2d6a0',
    accent2: '#9dbad5',
    wall: '#364c62',
    light: '#e6ecff',
    ground: '#5a6572',
  },
  arena: {
    name: 'Professional Arena',
    tag: 'INDOOR / CHAMPIONSHIP',
    sky: '#1c2531',
    floor: '#b69068',
    paint: '#345c8f',
    line: '#f8ebd4',
    accent: '#58a8ff',
    accent2: '#cddbf1',
    wall: '#253442',
    light: '#f0f3ff',
    ground: '#353844',
  },
  winter: {
    name: 'Winter Court',
    tag: 'SNOW / TWILIGHT',
    sky: '#9eb7d1',
    floor: '#49657d',
    paint: '#708ea3',
    line: '#edf6ff',
    accent: '#b5edff',
    accent2: '#e7b989',
    wall: '#667f9a',
    light: '#deedff',
    ground: '#e1e9ed',
  },
};
Object.assign(THEMES, {
  nyroof: {
    name: 'New York Rooftop',
    tag: 'ROOFTOP / BLUE HOUR',
    sky: '#6f8397',
    floor: '#5d6469',
    paint: '#803f43',
    line: '#efe6d5',
    accent: '#e1b178',
    accent2: '#9cafb9',
    wall: '#4d5158',
    light: '#e5d6c3',
    ground: '#414d59',
  },
  university: {
    name: 'University Arena',
    tag: 'INDOOR / COLLEGE SERIES',
    sky: '#202a38',
    floor: '#c2a17a',
    paint: '#6e263b',
    line: '#f6ead3',
    accent: '#b94d5f',
    accent2: '#e2ba78',
    wall: '#33343d',
    light: '#fff0df',
    ground: '#34343b',
  },
  rain: {
    name: 'Rainy Night Court',
    tag: 'STREET / RAIN',
    sky: '#293846',
    floor: '#394955',
    paint: '#414653',
    line: '#d0dfdf',
    accent: '#9dc9ce',
    accent2: '#e3ae72',
    wall: '#303b47',
    light: '#b8d5ef',
    ground: '#27323d',
  },
  coastal: {
    name: 'Mediterranean Coastal Court',
    tag: 'COAST / MORNING',
    sky: '#98c8de',
    floor: '#749097',
    paint: '#bb8b62',
    line: '#faf4df',
    accent: '#e8c08d',
    accent2: '#5f8c9d',
    wall: '#c0b7a3',
    light: '#fff4db',
    ground: '#b4b29e',
  },
});

const PALETTES = [
  {
    jersey: '#e8f4ed',
    trim: '#23d9b8',
    shorts: '#263b43',
    skin: '#a96440',
    hair: '#241c1c',
    shoe: '#effcf4',
  },
  {
    jersey: '#f07d4f',
    trim: '#ffc08b',
    shorts: '#2c2941',
    skin: '#654332',
    hair: '#1e1b22',
    shoe: '#ffb07a',
  },
];
export class Renderer {
  constructor(canvas, software = false) {
    this.canvas = canvas;
    if (software) return new SoftwareRenderer(canvas);
    const gl = (this.gl = canvas.getContext('webgl', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: true,
    }));
    if (!gl) return new SoftwareRenderer(canvas);
    let vert = `attribute vec3 aPos,aNormal; attribute vec2 aUV; varying vec2 vUV; uniform mat4 uModel,uVP; varying vec3 vN,vP; void main(){vUV=aUV;vec4 p=uModel*vec4(aPos,1.);vP=p.xyz; vec3 a=uModel[0].xyz,b=uModel[1].xyz,c=uModel[2].xyz;vN=normalize(a*aNormal.x/max(dot(a,a),.000001)+b*aNormal.y/max(dot(b,b),.000001)+c*aNormal.z/max(dot(c,c),.000001));gl_Position=uVP*p;}`;
    let frag = `precision mediump float;uniform vec3 uColor,uSky,uLight,uEye;uniform float uGlow,uAlpha,uPattern,uTextured;uniform sampler2D uTexture;varying vec2 vUV;varying vec3 vN,vP;void main(){vec3 n=normalize(vN);vec3 l=normalize(vec3(-.48,.9,.42));float diff=max(dot(n,l),0.);float back=max(dot(n,normalize(vec3(.8,.35,-.65))),0.);vec3 h=normalize(l+normalize(uEye-vP));float spec=pow(max(dot(n,h),0.),25.);vec3 base=uColor;if(uTextured>.5)base*=texture2D(uTexture,vUV).rgb;vec3 linearBase=pow(max(base,vec3(.001)),vec3(2.2));vec3 viewDir=normalize(uEye-vP);float gloss=uPattern>.5?.40:.12;float rough=uPattern>.5?48.:18.;float fresnel=pow(1.-max(dot(n,viewDir),0.),5.);vec3 lit=linearBase*(.38+diff*.76+back*.16)*mix(vec3(1.),pow(uLight,vec3(1.2)),.32);lit+=vec3(.11)*pow(max(dot(n,h),0.),rough)*gloss+linearBase*uGlow+vec3(.035)*fresnel;vec3 c=pow(max(lit,vec3(0.)),vec3(1./2.2));if(uPattern>0.5){float grout=step(.985,fract(vP.x*2.35+floor(vP.z*6.)*.5))+step(.986,fract(vP.z*6.));float grain=sin(vP.x*92.+sin(vP.z*3.)*1.7)*.016+sin(vP.x*21.+vP.z*.7)*.024;c*=.97+grain-grout*.11;vec3 reflected=reflect(-viewDir,n);float glare=pow(max(dot(reflected,l),0.),24.);c+=uLight*(.055*glare+.032*fresnel);}float fog=clamp((length(uEye-vP)-18.)/67.,0.,.76);c=mix(c,uSky,fog);gl_FragColor=vec4(clamp(c,0.,1.),uAlpha);}`;
    let shader = (type, src) => {
      let sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    let pr = (this.program = gl.createProgram());
    gl.attachShader(pr, shader(gl.VERTEX_SHADER, vert));
    gl.attachShader(pr, shader(gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    this.loc = {};
    for (let k of [
      'uModel',
      'uVP',
      'uColor',
      'uSky',
      'uLight',
      'uEye',
      'uGlow',
      'uAlpha',
      'uPattern',
      'uTextured',
      'uTexture',
    ])
      this.loc[k] = gl.getUniformLocation(pr, k);
    this.attr = ['aPos', 'aNormal', 'aUV'].map((k) => gl.getAttribLocation(pr, k));
    this.mesh = {};
    for (let k of [
      'box',
      'sphere',
      'cylinder',
      'sphereLow',
      'cylinderLow',
      ...Object.keys(BODY_PROFILES),
      ...Object.keys(BODY_PROFILES).map((k) => k + 'Low'),
    ]) {
      let d = meshData(k.replace('Low', ''), k.endsWith('Low')),
        buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
      this.mesh[k] = { buf, count: d.length / 6, data: d };
    }
    this.whiteTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.whiteTexture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([255, 255, 255, 255]),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.camera = [0, 5.6, 13];
    this.target = [0, 1, -2];
    this.yaw = 0;
    this.quality = 'high';
    this.setTheme('tokyo');
  }
  setTheme(k) {
    this.theme = THEMES[k] || THEMES.tokyo;
    this.themeKey = k;
    this.neighborhood = false;
    this.buildCourt();
    this.batchCourt();
  }
  add(kind, pos, scale, col, ry = 0, glow = 0, pattern = 0) {
    this.scene.push({ kind, m: mat(pos, scale, ry), col: C(col), glow, pattern });
  }
  addSeg(a, b, r, col, glow = 0) {
    this.scene.push({ kind: 'cylinder', m: segMat(a, b, r), col: C(col), glow });
  }
  buildCourt() {
    let t = this.theme;
    this.scene = [];
    this.crowd = [];
    this.netImpulse = -10;
    this.lastNetEvent = -1;
    let box = (p, s, c, y = 0, g = 0, pattern = 0) => this.add('box', p, s, c, y, g, pattern);
    let line = (a, b, c = t.line, w = 0.024) => {
      let dx = b[0] - a[0],
        dz = b[1] - a[1],
        l = Math.hypot(dx, dz);
      box(
        [(a[0] + b[0]) / 2, 0.014, (a[1] + b[1]) / 2],
        [w, 0.009, l / 2],
        c,
        Math.atan2(dx, dz),
        0.13,
      );
    };
    let arc = (x, z, r, a, b, c = t.line, n = 52) => {
      for (let i = 0; i < n; i++) {
        let p = a + ((b - a) * i) / n,
          q = a + ((b - a) * (i + 1)) / n;
        line(
          [x + Math.cos(p) * r, z + Math.sin(p) * r],
          [x + Math.cos(q) * r, z + Math.sin(q) * r],
          c,
        );
      }
    };
    box([0, -0.34, 0], [12, 0.28, 11], t.ground);
    box([0, -0.055, 0], [7.55, 0.055, 8.0], t.floor, 0, 0, 1);
    box([0, -0.004, -4.18], [2.43, 0.006, 3.54], t.paint);
    for (let x of [-7.2, 7.2]) line([x, -7.7], [x, 7.7]);
    for (let z of [-7.7, 7.7]) line([-7.2, z], [7.2, z]);
    for (let x of [-2.45, 2.45]) line([x, -7.7], [x, -0.65]);
    line([-2.45, -0.65], [2.45, -0.65]);
    arc(0, -0.65, 1.75, 0, PI);
    arc(0, -0.65, 1.75, PI, TAU, t.line, 32);
    arc(0, -5.75, 6.15, 0.06, PI - 0.06);
    for (let x of [-6.14, 6.14]) line([x, -7.7], [x, -5.39]);
    arc(0, -5.75, 1.25, 0, PI);
    line([-7.2, 7.1], [7.2, 7.1], t.accent, 0.04);
    for (let x of [-7.8, 7.8]) {
      box([x, 0.04, 0], [0.12, 0.08, 8.4], t.accent, 0, 0.4);
      for (let z = -8; z <= 8; z += 2) {
        box([x, 0.68, z], [0.045, 0.68, 0.045], t.wall);
        box([x, 1.35, z], [0.055, 0.035, 0.055], t.accent, 0, 0.4);
      }
      box([x, 1.27, 0], [0.025, 0.025, 8], t.accent, 0, 0.2);
      box([x, 0.34, 0], [0.025, 0.025, 8], t.wall);
    }
    // Hoop, support, padding and glass-colored board.
    box([0, 1.65, -7.12], [0.15, 1.65, 0.16], '#334353');
    box([0, 0.53, -7.12], [0.27, 0.53, 0.27], t.accent);
    box([0, 3.44, -6.69], [0.105, 0.1, 0.55], '#7a8c9f');
    box([0, 3.43, -6.22], [0.96, 0.56, 0.052], '#b4d7e1');
    box([0, 3.43, -6.151], [0.91, 0.51, 0.015], '#577b8b');
    for (let x of [-0.92, 0.92]) box([x, 3.43, -6.126], [0.025, 0.54, 0.017], '#e8f2f4');
    for (let y of [2.91, 3.95]) box([0, y, -6.126], [0.94, 0.025, 0.018], '#e8f2f4');
    for (let x of [-0.3, 0.3]) box([x, 3.22, -6.123], [0.018, 0.22, 0.02], '#e8f2f4');
    for (let y of [3.0, 3.44]) box([0, y, -6.123], [0.32, 0.018, 0.02], '#e8f2f4');
    box([0, 3.05, -6.02], [0.13, 0.035, 0.18], '#f97642');
    for (let j = 0; j < 32; j++) {
      let a = (j / 32) * TAU,
        b = ((j + 1) / 32) * TAU;
      this.addSeg(
        [Math.cos(a) * 0.23, 3.05, -5.75 + Math.sin(a) * 0.23],
        [Math.cos(b) * 0.23, 3.05, -5.75 + Math.sin(b) * 0.23],
        0.021,
        '#ff7542',
        0.15,
      );
    }
    // Architectural scenery: seeded skyline, window grids, roof accents and arena lights.
    let seed = 761;
    let rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (
      let j = 0;
      j <
      (['venice', 'underground', 'arena', 'university', 'coastal'].includes(this.themeKey)
        ? 0
        : 18);
      j++
    ) {
      let x = (j - 8.5) * 3.9,
        z = -13 - rnd() * 14,
        h = 3 + rnd() * (['tokyo', 'nyroof', 'rain'].includes(this.themeKey) ? 14 : 7),
        w = 1.2 + rnd() * 0.7;
      let color =
        this.themeKey === 'tokyo'
          ? j % 3 === 0
            ? '#344367'
            : '#27344f'
          : this.themeKey === 'brooklyn'
            ? '#765153'
            : '#996f74';
      box([x, h / 2 - 1, z], [w, h / 2, 1.5], color);
      box([x, h - 1, z], [w + 0.08, 0.09, 1.57], t.wall);
      for (let yy = 0.5; yy < h - 1.6; yy += 1.2)
        for (let xx = -w + 0.28; xx < w - 0.1; xx += 0.65) {
          if (rnd() > 0.24)
            box(
              [x + xx, yy, z + 1.51],
              [0.17, 0.29, 0.02],
              rnd() > 0.5 ? t.accent2 : '#526477',
              0,
              this.themeKey === 'tokyo' ? 0.35 : 0,
            );
        }
      if (j % 3 === 0) box([x, h - 0.97, z + 1.51], [w * 0.83, 0.055, 0.025], t.accent, 0, 0.6);
    }
    for (let x of [-9, 9]) {
      for (let z of [-6, 3]) {
        box([x, 2.4, z], [0.045, 2.4, 0.045], '#4b5360');
        box([x, 4.85, z], [0.55, 0.13, 0.22], '#617087');
        box([x, 4.72, z], [0.48, 0.035, 0.16], '#f5f2d8', 0, 0.9);
      }
      for (let z = -7; z < 6; z += 2.9) {
        box([x, 0.2, z], [0.7, 0.16, 1.1], t.wall);
        box([x, 0.4, z], [0.58, 0.08, 1.04], t.accent2, 0, 0.08);
      }
    }
    if (this.themeKey === 'tokyo') {
      for (let x of [-9, 9]) {
        box([x, 2, -9], [1.3, 1.05, 0.1], t.wall);
        for (let j = 0; j < 5; j++)
          box(
            [x + (j - 2) * 0.4, 2, -8.88],
            [0.12, 0.7, 0.018],
            j % 2 ? t.accent2 : t.accent,
            0,
            0.8,
          );
      }
    }
    if (['venice', 'coastal'].includes(this.themeKey)) {
      box([0, -0.52, -23], [32, 0.1, 14], '#5296b4');
      box([0, -0.22, -11], [25, 0.14, 3.8], '#d2b18a');
      for (let j = 0; j < 14; j++) {
        let z = -16 - j * 1.7;
        box([0, -0.38, z], [25, 0.018, 0.045], '#b3d5d8', 0, 0.12);
      }
      for (let x of [-10.7, -6.8, 7.5, 11.3]) {
        let z = -10 - Math.abs(x) * 0.15,
          h = 4.4 + rnd();
        this.addSeg([x, 0, z], [x + 0.4, h, z], 0.13, '#9b7955');
        for (let j = 0; j < 8; j++) {
          let a = (j / 8) * TAU;
          this.addSeg(
            [x + 0.4, h, z],
            [x + 0.4 + Math.cos(a) * 1.75, h - 0.46, z + Math.sin(a) * 1.75],
            0.13,
            j % 2 ? '#608664' : '#477961',
          );
        }
      }
      this.add('sphere', [-14, 6, -34], [2.5, 2.5, 2.5], '#ffd9a1', 0, 0.7);
      if (this.themeKey === 'coastal') {
        for (let x of [-14, -9, 9, 14]) {
          box([x, 1.8, -12], [2, 1.8, 1.3], '#ded4bf');
          box([x, 3.7, -12], [2.2, 0.15, 1.5], '#ad765a');
          for (let j of [-1, 0, 1]) box([x + j * 1.1, 2.5, -10.65], [0.28, 0.6, 0.04], '#65848d');
        }
        for (let j = 0; j < 7; j++) box([(j - 3) * 2.8, 0.18, -9.9], [1.3, 0.28, 0.25], '#d2c8b3');
      }
    }
    if (['underground', 'arena', 'university'].includes(this.themeKey)) {
      let arena = this.themeKey !== 'underground';
      box([0, 5, -12], [14, 5, 0.3], t.wall);
      for (let x of [-12, 12]) box([x, 5, -1], [0.3, 5, 11.5], t.wall);
      for (let x = -12; x <= 12; x += 4) {
        box([x, 5, -11.6], [0.26, 5, 0.27], arena ? '#40546a' : '#5c5e59');
        box([x, 8, -2], [0.14, 0.2, 9.3], '#434e5d');
        box([x, 7.75, -1], [0.11, 0.07, 6.7], t.accent, 0, 0.5);
      }
      for (let row = 0; row < (arena ? 5 : 3); row++) {
        let z = -9.2 - row * 0.7,
          y = 0.45 + row * 0.54;
        box([0, y - 0.17, z], [6.8, 0.22, 0.35], t.wall);
        for (let j = 0; j < 17; j++) {
          let x = (j - 8) * 0.77;
          box(
            [x, y + 0.05, z],
            [0.32, 0.11, 0.29],
            this.themeKey === 'university' ? '#6e263b' : arena ? '#355c91' : '#614b3f',
          );
          if (rnd() > 0.25) {
            let c = ['#405b70', '#c9a175', '#d8ddd8', '#e17d54', '#627e85'][Math.floor(rnd() * 5)];
            this.crowd.push({
              x,
              y: y + 0.13,
              z,
              color: c,
              skin: rnd() > 0.5 ? '#a46748' : '#d7a480',
              phase: rnd() * TAU,
            });
          }
        }
      }
      if (arena) {
        box([0, 6.5, -11.55], [4, 0.88, 0.12], '#111e33');
        for (let x of [-3.4, 3.4]) box([x, 6.5, -11.39], [0.4, 0.64, 0.04], t.accent, 0, 0.8);
        box([0, 6.52, -11.38], [2.6, 0.12, 0.04], t.accent, 0, 0.9);
        box([0, 6.1, -11.38], [1.7, 0.06, 0.04], t.accent2, 0, 0.55);
      } else {
        for (let y of [5.4, 6.1]) this.addSeg([-11.5, y, -10.9], [11.5, y, -10.9], 0.12, '#946d52');
        for (let x of [-8, 8]) box([x, 3.3, -11.55], [1.8, 0.95, 0.08], '#5b4135');
      }
    }
    if (this.themeKey === 'winter') {
      for (let x of [-8.7, 8.7])
        for (let z = -7; z < 7; z += 2.6)
          this.add('sphere', [x, 0.16, z], [0.77, 0.16, 0.9], '#edf5ff');
      for (let x of [-11, -8, 8, 11]) {
        let z = -10.3 - Math.abs(x) * 0.15;
        this.addSeg([x, 0, z], [x, 3.5, z], 0.14, '#5e6267');
        for (let j = 0; j < 4; j++) {
          let y = 1.1 + j * 0.73,
            r = 1.2 - j * 0.2;
          this.add('sphere', [x, y, z], [r, 0.56, r], '#466d70');
          this.add('sphere', [x, y + 0.28, z], [r * 0.89, 0.35, r * 0.89], '#d9e7ed');
        }
      }
    }
    if (['penthouse', 'nyroof'].includes(this.themeKey)) {
      for (let x of [-8.7, 8.7]) {
        for (let j = 0; j < 5; j++) {
          let z = -7.4 + j * 3.1;
          box([x, 1.05, z], [0.045, 0.95, 1.45], '#7196aa');
          box([x, 2.02, z], [0.075, 0.045, 1.51], '#d9c19a');
        }
        for (let z of [-5, 1, 6]) {
          box([x * 0.98, 0.4, z], [0.42, 0.4, 0.7], '#9c8b7b');
          this.add('sphere', [x * 0.98, 1.15, z], [0.48, 0.65, 0.55], '#537e70');
        }
      }
    }
    if (this.themeKey === 'brooklyn' || this.themeKey === 'barcelona') {
      let bar = this.themeKey === 'barcelona';
      for (let side of [-1, 1]) {
        let x = side * 10.8;
        box([x, 2.25, -11.2], [2.45, 2.25, 1.1], bar ? '#b98b78' : '#875a50');
        for (let j = 0; j < 3; j++) {
          let xx = x + (j - 1) * 1.38;
          box([xx, 2.8, -10.08], [0.39, 0.72, 0.035], bar ? '#5c727c' : '#2f4249');
          box([xx, 2, -10.02], [0.48, 0.07, 0.28], t.accent2);
          if (bar) {
            box([xx, 1.8, -9.76], [0.53, 0.1, 0.06], '#665f62');
            for (let i = 0; i < 5; i++)
              box([xx + (i - 2) * 0.19, 2.14, -9.77], [0.018, 0.28, 0.018], '#665f62');
          }
        }
        if (bar) box([x, 4.5, -11.2], [2.54, 0.15, 1.15], '#daaa7b');
        else
          for (let j = 0; j < 6; j++)
            box([x, 1.0 + j * 0.27, -10.06], [2.42, 0.018, 0.018], '#5e4242');
      }
    }
    if (this.themeKey === 'nyroof') {
      for (let x of [-11, 11]) {
        box([x, 1.25, 4], [1.2, 1.25, 1.4], '#5d636b');
        for (let j = 0; j < 6; j++)
          box([x + (j - 2.5) * 0.33, 1.1, 5.43], [0.06, 0.75, 0.03], '#333d47');
        box([x, 2.6, 4], [1.4, 0.15, 1.55], '#7a858c');
      }
      for (let x of [-5, 5]) {
        box([x, 2, -9.6], [2, 0.06, 0.05], '#b8b1a3', 0, 0.15);
        for (let z = -8; z <= 8; z += 2)
          box([x > 0 ? 8.3 : -8.3, 1.7, z], [0.06, 0.8, 0.06], '#626b74');
      }
    }
    if (this.themeKey === 'rain') {
      for (let j = 0; j < 14; j++) {
        let x = ((j % 7) - 3) * 2.3,
          z = j < 7 ? -8.1 : 8.1;
        box([x, 0.024, z], [0.82, 0.008, 0.28], '#687987', 0, 0.08, 1);
      }
      for (let x of [-9.7, 9.7]) {
        box([x, 1.8, -9.7], [1.4, 1.8, 0.1], '#394551');
        box([x, 2, -9.56], [1.05, 0.48, 0.02], t.accent2, 0, 0.7);
      }
    }
  }
  batchCourt() {
    const gl = this.gl;
    for (let key of this.batchKeys || []) {
      gl.deleteBuffer(this.mesh[key].buf);
      delete this.mesh[key];
    }
    let groups = new Map();
    for (let o of this.scene) {
      let key = JSON.stringify([o.col, o.glow || 0, o.pattern || 0]);
      if (!groups.has(key))
        groups.set(key, { col: o.col, glow: o.glow || 0, pattern: o.pattern || 0, verts: [] });
      let a = groups.get(key).verts,
        m = o.m,
        d = this.mesh[o.kind].data;
      let sx = m[0] ** 2 + m[1] ** 2 + m[2] ** 2,
        sy = m[4] ** 2 + m[5] ** 2 + m[6] ** 2,
        sz = m[8] ** 2 + m[9] ** 2 + m[10] ** 2;
      for (let i = 0; i < d.length; i += 6) {
        let x = d[i],
          y = d[i + 1],
          z = d[i + 2],
          nx = d[i + 3] / sx,
          ny = d[i + 4] / sy,
          nz = d[i + 5] / sz,
          n = norm([
            m[0] * nx + m[4] * ny + m[8] * nz,
            m[1] * nx + m[5] * ny + m[9] * nz,
            m[2] * nx + m[6] * ny + m[10] * nz,
          ]);
        a.push(
          m[0] * x + m[4] * y + m[8] * z + m[12],
          m[1] * x + m[5] * y + m[9] * z + m[13],
          m[2] * x + m[6] * y + m[10] * z + m[14],
          ...n,
        );
      }
    }
    this.batchKeys = [];
    this.scene = [];
    let i = 0;
    for (let g of groups.values()) {
      let key = 'static' + i++,
        buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g.verts), gl.STATIC_DRAW);
      this.mesh[key] = { buf, count: g.verts.length / 6 };
      this.batchKeys.push(key);
      this.scene.push({
        kind: key,
        m: mat([0, 0, 0], [1, 1, 1]),
        col: g.col,
        glow: g.glow,
        pattern: g.pattern,
      });
    }
    this.bound = null;
  }
  draw(kind, m, color, glow = 0, alpha = 1, pattern = 0) {
    if (
      (['sphere', 'cylinder'].includes(kind) || BODY_PROFILES[kind]) &&
      (this.quality === 'low' ||
        this.adaptiveScale < 0.75 ||
        Math.hypot(m[12] - this.camera[0], m[13] - this.camera[1], m[14] - this.camera[2]) > 14)
    )
      kind += 'Low';
    let gl = this.gl,
      l = this.loc,
      mesh = this.mesh[kind];
    if (this.bound !== kind) {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
      gl.enableVertexAttribArray(this.attr[0]);
      gl.enableVertexAttribArray(this.attr[1]);
      gl.vertexAttribPointer(this.attr[0], 3, gl.FLOAT, false, 24, 0);
      gl.vertexAttribPointer(this.attr[1], 3, gl.FLOAT, false, 24, 12);
      gl.disableVertexAttribArray(this.attr[2]);
      gl.vertexAttrib2f(this.attr[2], 0, 0);
      this.bound = kind;
    }
    gl.uniform1f(l.uTextured, 0);
    gl.uniformMatrix4fv(l.uModel, false, m);
    gl.uniform3fv(l.uColor, color);
    gl.uniform1f(l.uGlow, glow);
    gl.uniform1f(l.uAlpha, alpha);
    gl.uniform1f(l.uPattern, pattern);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }
  obj(kind, p, s, c, y = 0, g = 0, a = 1) {
    this.draw(kind, mat(p, s, y), C(c), g, a);
  }
  segment(a, b, r, c, rz = r) {
    this.draw('cylinder', segMat(a, b, r, rz), C(c));
  }
  shadow(x, z, r) {
    let gl = this.gl;
    gl.depthMask(false);
    for (let i = 3; i >= 1; i--)
      this.obj(
        'sphere',
        [x, 0.025, z],
        [(r * i) / 3, 0.008, (r * 0.7 * i) / 3],
        '#101520',
        0,
        0,
        0.12,
      );
    gl.depthMask(true);
  }
  player(p, time, ball, local, style) {
    let pal = { ...PALETTES[p.id % 2], ...style };
    let pose = poseFor(p, ball),
      j = pose.points,
      dir = p.dir,
      cs = Math.cos(dir),
      sn = Math.sin(dir);
    let P = (x, y, z) => [p.x + cs * x + sn * z, y + pose.jump, p.z - sn * x + cs * z];
    let E = (v, sc, c) => this.obj('sphere', P(...v), sc, c, dir);
    let S = (a, b, r, c, rz = r) => this.segment(P(...a), P(...b), r, c, rz);
    let M = (kind, a, b, r, c, rz = r) => this.draw(kind, segMat(P(...a), P(...b), r, rz), C(c));
    this.shadow(p.x, p.z, 0.49);
    {
      let [hx, hy, hz] = j.pelvis;
      let center = (a, b, t = 0.5) => a.map((v, i) => v + (b[i] - v) * t);
      let off = (v, x, y, z) => [v[0] + x, v[1] + y, v[2] + z];
      M('torso', off(j.pelvis, 0, -0.015, 0), off(j.chest, 0, 0.095, 0), 0.237, pal.jersey, 0.157);
      E(j.pelvis, [0.232, 0.119, 0.155], pal.shorts);
      E(off(j.chest, 0, 0.07, 0), [0.241, 0.09, 0.139], pal.jersey);
      M('torso', off(j.pelvis, 0, -0.005, 0), off(j.pelvis, 0, 0.065, 0), 0.238, pal.trim, 0.158);
      M('neck', off(j.chest, 0, 0.095, 0), off(j.head, 0, -0.118, 0), 0.093, pal.skin, 0.092);
      let face = {
        putin: {
          w: 0.139,
          h: 0.177,
          jaw: 0.117,
          forehead: 0.045,
          eye: 0.046,
          nose: 0.039,
          brow: '#938577',
        },
        sanchez: {
          w: 0.126,
          h: 0.194,
          jaw: 0.102,
          forehead: 0.09,
          eye: 0.055,
          nose: 0.034,
          brow: '#302925',
        },
        trump: {
          w: 0.147,
          h: 0.187,
          jaw: 0.123,
          forehead: 0.12,
          eye: 0.057,
          nose: 0.044,
          brow: '#b59461',
        },
        macron: {
          w: 0.132,
          h: 0.185,
          jaw: 0.1,
          forehead: 0.082,
          eye: 0.053,
          nose: 0.035,
          brow: '#504135',
        },
      }[pal.face] || {
        w: 0.134,
        h: 0.183,
        jaw: 0.105,
        forehead: 0.085,
        eye: 0.052,
        nose: 0.038,
        brow: pal.hair,
      };
      E(j.head, [face.w, face.h, 0.124], pal.skin);
      E(off(j.head, 0, -0.074, 0.039), [face.jaw, 0.095, 0.099], pal.skin);
      if (pal.face === 'putin') {
        E(off(j.head, 0, 0.123, -0.047), [0.132, 0.052, 0.095], pal.hair);
        for (let side of [-1, 1])
          E(off(j.head, side * 0.112, 0.064, -0.037), [0.032, 0.073, 0.092], pal.hair);
      } else if (pal.face === 'trump') {
        E(off(j.head, -0.027, 0.158, 0.016), [0.162, 0.082, 0.135], pal.hair);
        E(off(j.head, 0.049, 0.142, 0.077), [0.094, 0.05, 0.082], '#ead195');
        E(off(j.head, -0.11, 0.086, -0.035), [0.039, 0.094, 0.099], pal.hair);
      } else if (pal.face === 'sanchez' || pal.face === 'macron') {
        E(off(j.head, 0, 0.135, -0.015), [face.w + 0.007, face.forehead, 0.133], pal.hair);
        E(off(j.head, -0.047, 0.17, 0.036), [0.086, 0.06, 0.094], pal.hair);
        E(off(j.head, 0.108, 0.068, -0.025), [0.028, 0.07, 0.092], pal.hair);
      } else if (pal.hairStyle !== 'bald') {
        let ht = pal.hairStyle === 'high' ? 0.15 : pal.hairStyle === 'fade' ? 0.052 : 0.085;
        E(off(j.head, 0, 0.112 + (ht - 0.085) * 0.5, -0.012), [0.139, ht, 0.133], pal.hair);
      }
      if (pal.headband) E(off(j.head, 0, 0.071, 0), [0.142, 0.022, 0.132], pal.headband);
      if (pal.beard) E(off(j.head, 0, -0.116, 0.065), [0.102, 0.045, 0.089], pal.hair);
      E(off(j.head, 0, -0.064, 0.131), [0.047, 0.008, 0.009], '#60423b');
      E(off(j.head, 0, 0.005, 0.124), [face.nose, 0.052, 0.045], pal.skin);
      for (let side of [-1, 1]) {
        E(off(j.head, side * face.eye, 0.037, 0.111), [0.022, 0.013, 0.012], '#dbd0c0');
        E(off(j.head, side * face.eye, 0.037, 0.123), [0.01, 0.012, 0.006], '#30282b');
        E(off(j.head, side * (face.eye + 0.003), 0.063, 0.113), [0.029, 0.007, 0.011], face.brow);
        E(off(j.head, side * 0.138, -0.01, 0), [0.027, 0.058, 0.035], pal.skin);
      }
      E(off(j.chest, 0, 0.02, 0.15), [0.105, 0.025, 0.022], pal.trim);
      if (this.quality !== 'low' && !this.software) {
        for (let side of [-1, 1]) {
          S(
            off(j.pelvis, side * 0.206, 0.07, 0.015),
            off(j.chest, side * 0.226, -0.025, 0.018),
            0.012,
            pal.trim,
          );
          S(
            off(j.chest, side * 0.1, 0.11, 0.14),
            off(j.neck, side * 0.07, -0.12, 0.1),
            0.011,
            pal.trim,
          );
        }
      }
      let number = p.id + 1;
      let segs = { 1: [1, 2], 2: [0, 1, 6, 4, 3], 3: [0, 1, 6, 2, 3], 4: [5, 6, 1, 2] },
        coords = [
          [
            [-0.044, 0.074],
            [0.044, 0.074],
          ],
          [
            [0.044, 0.074],
            [0.044, 0],
          ],
          [
            [0.044, 0],
            [0.044, -0.074],
          ],
          [
            [-0.044, -0.074],
            [0.044, -0.074],
          ],
          [
            [-0.044, 0],
            [-0.044, -0.074],
          ],
          [
            [-0.044, 0.074],
            [-0.044, 0],
          ],
          [
            [-0.044, 0],
            [0.044, 0],
          ],
        ];
      if (this.quality !== 'low') {
        let pos = center(j.pelvis, j.chest, 0.63);
        for (let n of segs[number] || segs[1]) {
          let [a, b] = coords[n];
          S(off(pos, a[0], a[1], 0.165), off(pos, b[0], b[1], 0.165), 0.009, pal.trim);
        }
      }
      for (let tag of ['L', 'R']) {
        let h = j['hip' + tag],
          k = j['knee' + tag],
          f = j['ankle' + tag],
          sh = j['shoulder' + tag],
          el = j['elbow' + tag],
          hand = j['hand' + tag];
        let footYaw = pose.jump > 0.01 ? dir : (p.foot?.[tag === 'R' ? 1 : 0]?.yaw ?? dir),
          fd = footYaw - dir,
          shoePoint = (x, y, z) =>
            off(f, Math.cos(fd) * x + Math.sin(fd) * z, y, -Math.sin(fd) * x + Math.cos(fd) * z),
          shoe = (v, sc, c) => this.obj('sphere', P(...v), sc, c, footYaw);
        let cuff = center(h, k, 0.78);
        M('shorts', h, cuff, 0.116, pal.shorts, 0.11);
        M('shorts', center(h, k, 0.69), cuff, 0.118, pal.trim, 0.112);
        M('thigh', cuff, k, 0.086, pal.skin, 0.083);
        E(k, [0.064, 0.075, 0.069], pal.skin);
        M('calf', k, f, 0.081, pal.skin, 0.083);
        E(f, [0.084, 0.11, 0.083], '#edf1ee');
        shoe(shoePoint(0, -0.027, 0.069), [0.105, 0.073, 0.19], pal.shoe);
        shoe(shoePoint(0, -0.065, 0.07), [0.106, 0.032, 0.19], '#30313b');
        if (!this.software && (this.quality === 'high' || this.quality === 'ultra')) {
          shoe(shoePoint(0, -0.006, 0.115), [0.076, 0.042, 0.085], pal.trim);
          for (let l = 0; l < 3; l++)
            S(
              shoePoint(-0.047, 0.021, 0.065 + l * 0.038),
              shoePoint(0.047, 0.021, 0.065 + l * 0.038),
              0.006,
              '#e3ddd2',
            );
        }
        E(sh, [0.096, 0.104, 0.091], pal.skin);
        S(center(j.chest, sh, 0.56), center(j.chest, sh, 0.86), 0.102, pal.trim, 0.083);
        M('upperArm', sh, el, 0.087, pal.sleeve && tag === 'R' ? pal.sleeve : pal.skin, 0.082);
        E(el, [0.058, 0.064, 0.061], pal.skin);
        M('forearm', el, hand, 0.071, pal.skin, 0.065);
        E(hand, [0.058, 0.08, 0.045], pal.skin);
      }
    }
    if (local || this.isTeam) {
      for (let j = 0, n = this.software ? 12 : 20; j < n; j++) {
        let a = (j / n) * TAU,
          b = ((j + 1) / n) * TAU;
        this.segment(
          [p.x + Math.cos(a) * 0.44, 0.037, p.z + Math.sin(a) * 0.44],
          [p.x + Math.cos(b) * 0.44, 0.037, p.z + Math.sin(b) * 0.44],
          local ? 0.024 : 0.012,
          local ? '#f4f4ce' : p.id % 2 === this.localTeam ? '#4af5d0' : '#f18a64',
        );
      }
    }
  }
  // Dynamic details use bounded geometry so Low remains viable on laptop hardware.
  net(s) {
    let b = s.ball;
    if (s.eventId !== this.lastNetEvent && s.event.includes('BUCKET')) {
      this.lastNetEvent = s.eventId;
      this.netImpulse = s.time;
    }
    let age = s.time - (this.netImpulse ?? -10),
      impulse = age >= 0 && age < 1.3 ? Math.exp(-age * 3.1) * Math.sin(age * 16) : 0;
    let contact =
      b.owner < 0 && Math.hypot(b.x, b.z + 5.75) < 0.34 && b.y > 2.65 && b.y < 3.12 ? 0.08 : 0;
    let n = this.software || this.quality === 'low' ? 8 : 12;
    for (let j = 0; j < n; j++) {
      let a = (j / n) * TAU,
        q = a + TAU / n;
      let pt = (angle, r, y) => [Math.cos(angle) * r, y, -5.75 + Math.sin(angle) * r];
      let low = 0.155 + contact + 0.035 * impulse,
        drop = 2.7 - 0.035 * Math.abs(impulse);
      this.segment(pt(a, 0.23, 3.035), pt(q, low, drop), 0.008, '#d7e5df');
      this.segment(pt(q, 0.23, 3.035), pt(a, low, drop), 0.008, '#d7e5df');
    }
  }
  markersDraw() {
    for (let m of this.markers || []) {
      let c = m.done ? '#516c6d' : m.active ? '#f0bd68' : '#61919b';
      this.obj('cylinder', [m.x, 0.035, m.z], [0.36, 0.018, 0.36], c, 0, m.active ? 0.4 : 0);
      if (!m.done) {
        this.obj('cylinder', [m.x, 0.13, m.z], [0.12, 0.1, 0.12], c, 0, m.active ? 0.4 : 0);
        this.obj('sphere', [m.x, 0.245, m.z], [0.08, 0.04, 0.08], c, 0, 0.25);
      }
    }
  }
  environment(s) {
    let time = s.time,
      t = this.theme;
    if (this.neighborhood) {
      for (let j = 0; j < 3; j++) {
        let x = -9 + ((time * (0.8 + j * 0.2) + j * 6) % 18),
          z = -10.3;
        this.obj('box', [x, 0.32, z], [0.75, 0.28, 0.36], ['#637e8a', '#a45a43', '#bcb7a5'][j]);
        this.obj('box', [x, 0.69, z], [0.4, 0.15, 0.32], '#667d87');
      }
      return;
    }
    let count = this.software
      ? Math.min(this.quality === 'low' ? 6 : 14, this.crowd.length)
      : this.quality === 'low'
        ? Math.min(12, this.crowd.length)
        : this.quality === 'medium'
          ? Math.min(30, this.crowd.length)
          : this.crowd.length;
    for (let j = 0; j < count; j++) {
      let k = this.crowd[j],
        a = Math.sin(time * 1.7 + k.phase),
        cheer = s.phase === 'scored' || s.phase === 'over',
        up = cheer ? 0.14 * Math.abs(a) : 0.025 * a;
      this.obj('sphere', [k.x, k.y + 0.24 + up, k.z], [0.165, 0.225, 0.14], k.color);
      this.obj('sphere', [k.x, k.y + 0.51 + up, k.z], [0.095, 0.115, 0.095], k.skin);
      if (cheer && j % 3 === 0 && this.quality !== 'low') {
        for (let side of [-1, 1])
          this.segment(
            [k.x + side * 0.12, k.y + 0.36 + up, k.z],
            [k.x + side * 0.24, k.y + 0.69 + up + 0.04 * a, k.z + 0.07],
            0.045,
            k.skin,
          );
      }
    }
    if (['brooklyn', 'barcelona', 'tokyo'].includes(this.themeKey)) {
      for (let j = 0; j < 2; j++) {
        let x = -16 + ((time * (1.9 + j * 0.35) + j * 15) % 32),
          z = -10.1 - j * 0.8;
        this.obj('box', [x, 0.24, z], [0.76, 0.22, 0.33], j ? '#596d7d' : '#964b45');
        this.obj('box', [x - 0.09, 0.54, z], [0.4, 0.13, 0.29], '#6b8795');
        for (let side of [-1, 1])
          this.obj(
            'box',
            [x + side * 0.65, 0.24, z + 0.32],
            [0.09, 0.07, 0.025],
            side > 0 ? '#fff0b0' : '#b74232',
            0,
            0.6,
          );
      }
    }
    if (this.themeKey === 'winter' && this.quality !== 'low') {
      for (let i = 0; i < 18; i++) {
        let x = ((i * 3.19 + time * 0.19) % 20) - 10,
          z = ((i * 5.13) % 17) - 9,
          y = 5 - ((time * 0.48 + i * 0.63) % 5);
        this.obj('sphere', [x, y, z], [0.026, 0.026, 0.026], '#edf7ff', 0, 0.3);
      }
    }
    if (this.themeKey === 'rain' && this.quality !== 'low') {
      let count = this.software ? 8 : this.quality === 'ultra' ? 48 : 24;
      for (let i = 0; i < count; i++) {
        let x = ((i * 3.13 + time * 0.6) % 18) - 9,
          z = ((i * 4.97) % 18) - 9,
          y = 5 - ((time * 4.1 + i * 0.83) % 5);
        this.segment([x, y, z], [x - 0.025, y - 0.18, z + 0.018], 0.004, '#a1bdcc');
      }
    }
  }
  // Five career destinations face a small walkable central plaza.
  setNeighborhood(locations) {
    this.theme = THEMES.barcelona;
    this.themeKey = 'barcelona';
    this.neighborhood = true;
    this.scene = [];
    this.crowd = [];
    let box = (p, s, c, y = 0, g = 0, pat = 0) => this.add('box', p, s, c, y, g, pat);
    box([0, -0.25, 0], [40, 0.13, 40], '#84918c', 0, 0, 1);
    box([0, -0.12, 0], [12, 0.12, 12], '#8c8981', 0, 0, 1);
    box([0, -0.007, -10.25], [9.2, 0.015, 0.9], '#49555e');
    for (let x = -8; x <= 8; x += 2) box([x, 0.012, -10.25], [0.5, 0.008, 0.026], '#d2c4a3');
    for (let j = 0; j < 14; j++) {
      let x = (j - 6.5) * 3.9,
        z = -17 - ((j * 7) % 7),
        h = 4 + ((j * 19) % 8),
        w = 1.5;
      let c = ['#8c7a79', '#727b82', '#9c8680', '#697b86'][j % 4];
      box([x, h / 2 - 0.15, z], [w, h / 2, 1.45], c);
      box([x, h - 0.1, z], [w + 0.08, 0.14, 1.52], '#6b737b');
      for (let yy = 1.4; yy < h - 0.6; yy += 1.25)
        for (let xx of [-0.88, 0, 0.88])
          box([x + xx, yy, z + 1.47], [0.23, 0.33, 0.018], j % 3 ? '#aab6b7' : '#dbc6a0', 0, 0.05);
    }
    box([0, -0.015, 0], [9, 0.025, 9], '#697f7e', 0, 0, 1);
    box([0, 0.005, 0], [2.7, 0.015, 8.8], '#aaa195');
    box([0, 0.012, 0], [8.8, 0.015, 2.4], '#aaa195');
    for (let [i, h] of locations.entries()) {
      let z = h.z < -5 ? -11.0 : h.z > 5 ? 11.0 : h.z,
        x = h.x < -5 ? -11.0 : h.x > 5 ? 11.0 : h.x;
      let along = Math.abs(x) > 10,
        ry = along ? PI / 2 : 0;
      box(
        [x, 1.9, z],
        along ? [1.6, 1.9, 2.25] : [2.25, 1.9, 1.6],
        ['#ac8a72', '#6e8190', '#b9ac92', '#62787b', '#a39387'][i],
      );
      box([x, 3.84, z], along ? [1.75, 0.12, 2.4] : [2.4, 0.12, 1.75], '#43535c');
      box([x, 3.58, z], along ? [1.68, 0.045, 2.31] : [2.31, 0.045, 1.68], '#d4c6b7');
      let dx = h.x - x,
        dz = h.z - z,
        norm = Math.hypot(dx, dz) || 1,
        ux = dx / norm,
        uz = dz / norm;
      let face = [x + ux * 1.66, 0, z + uz * 1.66];
      box([face[0], 0.95, face[2]], [0.64, 0.95, 0.08], '#263b45', ry);
      box([face[0], 2.65, face[2]], [1.45, 0.31, 0.1], h.color, ry, 0.2);
      box([face[0] + ux * 0.18, 2.35, face[2] + uz * 0.18], [1.67, 0.07, 0.29], '#384c56', ry, 0.1);
      box([face[0] + ux * 0.3, 0.08, face[2] + uz * 0.3], [0.9, 0.08, 0.28], '#cabcae', ry);
      for (let j of [-1, 1])
        box(
          [face[0] + (along ? 0 : j * 0.66), 0.95, face[2] + (along ? j * 0.66 : 0)],
          [0.035, 0.95, 0.1],
          '#beccd0',
          ry,
        );
      for (let j of [-1, 1])
        box(
          [face[0] + (along ? 0 : j * 1.38), 1.75, face[2] + (along ? j * 1.38 : 0)],
          [0.44, 0.65, 0.065],
          '#93b4b8',
          ry,
          0.04,
        );
      this.add('cylinder', [h.x, 0.015, h.z], [0.68, 0.016, 0.68], h.color, 0, 0.15);
    }
    for (let x of [-4.6, 4.6])
      for (let z of [-4.4, 4.4]) {
        box([x, 0.13, z], [0.63, 0.13, 0.63], '#52695c');
        this.addSeg([x, 0.2, z], [x, 2.3, z], 0.085, '#735d4b');
        this.add('sphere', [x, 2.5, z], [0.63, 0.69, 0.65], '#647d61');
        this.add('sphere', [x - 0.4, 2.36, z + 0.13], [0.49, 0.53, 0.49], '#708861');
        this.add('sphere', [x + 0.39, 2.39, z - 0.16], [0.52, 0.62, 0.48], '#4f6e54');
        this.add('sphere', [x, 2.91, z], [0.43, 0.44, 0.43], '#768c65');
        box([x + 1.15, 0.28, z], [0.55, 0.09, 0.26], '#8b7461');
        box([x + 1.15, 0.13, z], [0.43, 0.08, 0.19], '#536575');
      }
    for (let x of [-8, 8])
      for (let z of [-5, 5]) {
        box([x, 1.8, z], [0.04, 1.8, 0.04], '#485962');
        box([x, 3.65, z], [0.28, 0.07, 0.24], '#ffe5b1', 0, 0.55);
      }
    if (this.gl) this.batchCourt();
  }
  worldLabel(x, y, z) {
    let w = this.canvas.clientWidth,
      h = this.canvas.clientHeight,
      forward = norm(sub(this.target, this.camera)),
      right = norm(cross(forward, [0, 1, 0])),
      up = cross(right, forward),
      q = sub([x, y, z], this.camera),
      d = dot(q, forward);
    if (d < 0.4) return null;
    let f = h / (2 * Math.tan(PI / 6.2));
    return [w / 2 + (dot(q, right) * f) / d, h / 2 - (dot(q, up) * f) / d, d];
  }
  ball(b, time) {
    this.shadow(b.x, b.z, 0.18);
    this.obj(
      'sphere',
      [b.x, b.y, b.z],
      [0.12, 0.12, 0.12],
      this.ballStyle?.ball || '#e88b44',
      b.spin || time * 3,
    );
    for (let ring = 0; ring < 2; ring++) {
      for (let j = 0, n = this.software ? 10 : 16; j < n; j++) {
        let a = (j / n) * TAU,
          beta = ((j + 1) / n) * TAU;
        let point = (q) => {
          let u = Math.cos(q) * 0.121,
            v = Math.sin(q) * 0.121,
            ang = b.spin || time * 3,
            c = Math.cos(ang),
            s = Math.sin(ang);
          return ring === 0
            ? [b.x + u * c, b.y + v, b.z - u * s]
            : [b.x + v * s, b.y + u, b.z + v * c];
        };
        this.segment(point(a), point(beta), 0.006, this.ballStyle?.seam || '#623c29');
      }
    }
  }
  render(s, local = 0, style) {
    let elapsed = Math.min(
      0.1,
      Math.max(0.001, (performance.now() - (this.lastRender || performance.now() - 16.7)) / 1000),
    );
    this.lastRender = performance.now();
    let cameraBlend = 1 - Math.exp(-elapsed * 5.4);
    this.renderTime = s.time;
    this.isTeam = s.players.length === 4;
    this.localTeam = local % 2;
    this.ballStyle =
      style?.[s.ball.owner >= 0 ? s.ball.owner : s.ball.shooter >= 0 ? s.ball.shooter : local] ||
      {};
    let gl = this.gl,
      c = this.canvas,
      ratio = renderScale(
        this.quality,
        devicePixelRatio,
        c.clientWidth,
        c.clientHeight,
        this.adaptiveScale || 1,
        false,
      ),
      w = Math.max(1, Math.floor(c.clientWidth * ratio)),
      h = Math.max(1, Math.floor(c.clientHeight * ratio));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    gl.viewport(0, 0, w, h);
    let sky = C(this.theme.sky);
    gl.clearColor(...sky, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let p = s.players[local] || s.players[0],
      x = p.x * 0.48,
      z = Math.max(4.0, p.z + 6.6),
      desired = [x + Math.sin(this.yaw) * 4.5, 4.9 + Math.abs(this.yaw) * 0.5, z];
    let tar = [p.x * 0.37, 1.45, Math.max(-4.2, p.z - 3.1)];
    if (s.players.length === 4) {
      desired = [p.x * 0.22 + Math.sin(this.yaw) * 3.5, 8.4, 11.8 + p.z * 0.2];
      tar = [0, 1.1, -1.7];
    }
    if (this.neighborhood) {
      desired = [p.x + Math.sin(this.yaw) * 4, 5.2, p.z + 7.7];
      tar = [p.x, 1.0, p.z - 1.6];
    }
    if (this.preview) {
      let a = this.preview.angle || 0,
        z = this.preview.zoom || 3.7;
      desired = [p.x + Math.sin(a) * z, 1.65, p.z + Math.cos(a) * z];
      tar = [p.x - (this.preview.hero ? 0.7 : 0.65), 1.02, p.z];
    }
    this.camera = this.camera.map((v, i) => v + (desired[i] - v) * cameraBlend);
    this.target = this.target.map((v, i) => v + (tar[i] - v) * cameraBlend);
    gl.uniformMatrix4fv(
      this.loc.uVP,
      false,
      mul(perspective(PI / 3.1, w / h, 0.08, 115), look(this.camera, this.target)),
    );
    gl.uniform3fv(this.loc.uEye, this.camera);
    gl.uniform3fv(this.loc.uSky, sky);
    gl.uniform3fv(this.loc.uLight, C(this.theme.light));
    for (let o of this.scene) this.draw(o.kind, o.m, o.col, o.glow || 0, 1, o.pattern || 0);
    this.environment(s);
    this.markersDraw();
    if (!this.neighborhood) this.net(s);
    s.players.forEach((p) => {
      if (!s.practice || p.id === 0) this.player(p, s.time, s.ball, p.id === local, style?.[p.id]);
    });
    if (!this.neighborhood) this.ball(s.ball, s.time);
  }
}

// CPU perspective fallback: same 3D coordinates, camera and animations; simplified lighting.
class SoftwareRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    if (!this.ctx) throw Error('No supported graphics context');
    this.camera = [0, 5.6, 13];
    this.target = [0, 1, -2];
    this.yaw = 0;
    this.quality = 'medium';
    this.software = true;
    this.setTheme('tokyo');
  }
  setTheme(k) {
    this.theme = THEMES[k] || THEMES.tokyo;
    this.themeKey = k;
    this.neighborhood = false;
    this.buildCourt();
  }
  project(p) {
    let q = sub(p, this.camera),
      d = dot(q, this.forward);
    if (d <= 0.12) return null;
    return [
      this.w / 2 + (dot(q, this.right) * this.f) / d,
      this.h / 2 - (dot(q, this.up) * this.f) / d,
      d,
    ];
  }
  point(m, x, y, z) {
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
  }
  color(c, light = 1, a = 1) {
    return `rgba(${c.map((v) => Math.max(0, Math.min(255, Math.round(v * light * 255)))).join(',')},${a})`;
  }
  draw(kind, m, col, glow = 0, alpha = 1, pattern = 0) {
    const center = [m[12], m[13], m[14]],
      p = this.project(center);
    if (!p) return;
    let r = this.f / p[2],
      sx = Math.hypot(m[0], m[1], m[2]),
      sy = Math.hypot(m[4], m[5], m[6]),
      sz = Math.hypot(m[8], m[9], m[10]);
    if (
      p[0] < -r * (sx + sy + sz) - 30 ||
      p[0] > this.w + r * (sx + sy + sz) + 30 ||
      p[1] < -r * (sx + sy + sz) - 30 ||
      p[1] > this.h + r * (sx + sy + sz) + 30
    )
      return;
    this.queue.push({ kind, m, col, glow, alpha, depth: p[2], p, r, sx, sy, sz });
  }
  drawObject(o) {
    let ctx = this.ctx;
    if (o.kind === 'triangle') {
      let pts = o.points;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.closePath();
      ctx.fillStyle = this.color(o.col, o.light);
      ctx.fill();
      return;
    }
    let { kind, m, col, glow, alpha, p, r, sx, sy, sz } = o;
    let fog = Math.min(0.65, Math.max(0, (p[2] - 22) / 75));
    col = col.map((v, i) => v * (1 - fog) + C(this.theme.sky)[i] * fog);
    if (kind === 'sphere') {
      let rx = Math.max(0.6, r * Math.max(sx, sz) * 0.87),
        ry = Math.max(0.6, r * sy);
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], rx, ry, 0, 0, TAU);
      if (rx > 3 && ry > 3 && alpha > 0.9 && this.quality !== 'low') {
        let rr = Math.max(rx, ry),
          g = ctx.createRadialGradient(
            p[0] - rx * 0.28,
            p[1] - ry * 0.32,
            0,
            p[0] + rx * 0.1,
            p[1] + ry * 0.12,
            rr * 1.14,
          );
        g.addColorStop(0, this.color(col, 1.23 + glow * 0.2, alpha));
        g.addColorStop(0.52, this.color(col, 0.97 + glow * 0.16, alpha));
        g.addColorStop(1, this.color(col, 0.55, alpha));
        ctx.fillStyle = g;
      } else ctx.fillStyle = this.color(col, 0.92 + glow * 0.3, alpha);
      ctx.fill();
      return;
    }
    if (BODY_PROFILES[kind]) {
      let rows = BODY_PROFILES[kind],
        outline = [],
        left = [],
        right = [];
      for (let [t, rx, rz] of rows) {
        let a = this.project(this.point(m, 0, t * 2 - 1, 0)),
          px = this.project(this.point(m, rx, t * 2 - 1, 0)),
          pz = this.project(this.point(m, 0, t * 2 - 1, rz));
        if (!a || !px || !pz) return;
        let bottom = this.project(this.point(m, 0, -1, 0)),
          top = this.project(this.point(m, 0, 1, 0));
        if (!bottom || !top) return;
        let dx = top[0] - bottom[0],
          dy = top[1] - bottom[1],
          len = Math.hypot(dx, dy) || 1,
          nx = dy / len,
          ny = -dx / len,
          w = Math.max(
            0.5,
            Math.hypot(
              (px[0] - a[0]) * nx + (px[1] - a[1]) * ny,
              (pz[0] - a[0]) * nx + (pz[1] - a[1]) * ny,
            ),
          );
        left.push([a[0] - nx * w, a[1] - ny * w]);
        right.push([a[0] + nx * w, a[1] + ny * w]);
      }
      outline = left.concat(right.reverse());
      ctx.beginPath();
      ctx.moveTo(...outline[0]);
      for (let point of outline.slice(1)) ctx.lineTo(...point);
      ctx.closePath();
      let a = left[Math.floor(left.length / 2)],
        b = right[Math.floor(right.length / 2)];
      if (this.quality !== 'low' && Math.hypot(a[0] - b[0], a[1] - b[1]) > 3) {
        let g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
        g.addColorStop(0, this.color(col, 0.69, alpha));
        g.addColorStop(0.4, this.color(col, 1.12, alpha));
        g.addColorStop(1, this.color(col, 0.78, alpha));
        ctx.fillStyle = g;
      } else ctx.fillStyle = this.color(col, 0.94, alpha);
      ctx.fill();
      return;
    }
    if (kind === 'cylinder') {
      let a = this.project(this.point(m, 0, -1, 0)),
        b = this.project(this.point(m, 0, 1, 0));
      if (!a || !b) return;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineWidth = Math.max(0.65, r * (sx + sz) * 0.87);
      ctx.lineCap = 'round';
      if (this.quality !== 'low' && ctx.lineWidth > 4) {
        let dx = b[0] - a[0],
          dy = b[1] - a[1],
          l = Math.hypot(dx, dy) || 1,
          mx = (a[0] + b[0]) / 2,
          my = (a[1] + b[1]) / 2,
          wx = ((dy / l) * ctx.lineWidth) / 2,
          wy = ((-dx / l) * ctx.lineWidth) / 2,
          g = ctx.createLinearGradient(mx - wx, my - wy, mx + wx, my + wy);
        g.addColorStop(0, this.color(col, 0.65, alpha));
        g.addColorStop(0.38, this.color(col, 1.12 + glow * 0.3, alpha));
        g.addColorStop(1, this.color(col, 0.77, alpha));
        ctx.strokeStyle = g;
      } else ctx.strokeStyle = this.color(col, 0.91 + glow * 0.4, alpha);
      ctx.stroke();
      return;
    }
    // Cull the three back-facing box faces; project eight vertices once instead of 24+.
    let corners = [],
      depths = [],
      projected = [];
    for (let x of [-1, 1])
      for (let y of [-1, 1])
        for (let z of [-1, 1]) {
          let v = this.point(m, x, y, z),
            q = sub(v, this.camera),
            d = dot(q, this.forward);
          corners.push(v);
          depths.push(d);
          projected.push(
            d > 0.16
              ? [
                  this.w / 2 + (dot(q, this.right) * this.f) / d,
                  this.h / 2 - (dot(q, this.up) * this.f) / d,
                  d,
                ]
              : null,
          );
        }
    let eye = sub(this.camera, [m[12], m[13], m[14]]),
      lx = dot(eye, [m[0], m[1], m[2]]) / (sx * sx || 1),
      ly = dot(eye, [m[4], m[5], m[6]]) / (sy * sy || 1),
      lz = dot(eye, [m[8], m[9], m[10]]) / (sz * sz || 1);
    let faces = [
        [0, 1, 3, 2],
        [4, 6, 7, 5],
        [0, 4, 5, 1],
        [2, 3, 7, 6],
        [0, 2, 6, 4],
        [1, 5, 7, 3],
      ],
      visible = [lx < -1, lx > 1, ly < -1, ly > 1, lz < -1, lz > 1],
      lights = [0.75, 0.9, 0.48, 1.12, 0.68, 0.94];
    let polys = [];
    for (let i = 0; i < 6; i++) {
      if (!visible[i] && visible.some(Boolean)) continue;
      let ids = faces[i],
        pts;
      if (ids.every((j) => projected[j])) pts = ids.map((j) => projected[j]);
      else {
        let clipped = [],
          near = 0.16;
        for (let k = 0; k < 4; k++) {
          let j = ids[k],
            n = ids[(k + 1) % 4],
            a = corners[j],
            b = corners[n],
            da = depths[j],
            db = depths[n];
          if (da >= near) clipped.push(a);
          if (da >= near !== db >= near) {
            let q = (near - da) / (db - da);
            clipped.push(a.map((v, k) => v + (b[k] - v) * q));
          }
        }
        pts = clipped.map((v) => this.project(v));
      }
      if (pts.length < 3 || pts.some((v) => !v)) continue;
      let d = pts.reduce((a, b) => a + b[2], 0) / pts.length;
      polys.push({ pts, d, i });
    }
    polys.sort((a, b) => b.d - a.d);
    for (let { pts, i } of polys) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let q of pts.slice(1)) ctx.lineTo(q[0], q[1]);
      ctx.closePath();
      ctx.fillStyle = this.color(col, lights[i] + glow * 0.4, alpha);
      ctx.fill();
    }
  }
  shadow(x, z, r) {
    let p = this.project([x, 0.025, z]);
    if (!p) return;
    let a = this.project([x + r, 0.025, z]),
      b = this.project([x, 0.025, z + r]);
    if (!a || !b) return;
    let ctx = this.ctx;
    ctx.beginPath();
    ctx.ellipse(
      p[0],
      p[1],
      Math.max(1, Math.abs(a[0] - p[0])),
      Math.max(1, Math.abs(b[1] - p[1])),
      0,
      0,
      TAU,
    );
    let rx = Math.max(1, Math.abs(a[0] - p[0]));
    let grad = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], rx);
    grad.addColorStop(0, '#06132270');
    grad.addColorStop(1, '#06132200');
    ctx.fillStyle = grad;
    ctx.fill();
  }
  render(s, local = 0, style) {
    let elapsed = Math.min(
      0.1,
      Math.max(0.001, (performance.now() - (this.lastRender || performance.now() - 16.7)) / 1000),
    );
    this.lastRender = performance.now();
    let cameraBlend = 1 - Math.exp(-elapsed * 5.4);
    this.renderTime = s.time;
    this.isTeam = s.players.length === 4;
    this.localTeam = local % 2;
    this.ballStyle =
      style?.[s.ball.owner >= 0 ? s.ball.owner : s.ball.shooter >= 0 ? s.ball.shooter : local] ||
      {};
    let c = this.canvas,
      ctx = this.ctx,
      ratio = renderScale(
        this.quality,
        devicePixelRatio,
        c.clientWidth,
        c.clientHeight,
        this.adaptiveScale || 1,
        true,
      ),
      w = Math.max(1, Math.floor(c.clientWidth * ratio)),
      h = Math.max(1, Math.floor(c.clientHeight * ratio));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    this.w = w;
    this.h = h;
    let p = s.players[local] || s.players[0],
      desired = [
        p.x * 0.48 + Math.sin(this.yaw) * 4.5,
        4.9 + Math.abs(this.yaw) * 0.5,
        Math.max(4, p.z + 6.6),
      ],
      tar = [p.x * 0.37, 1.45, Math.max(-4.2, p.z - 3.1)];
    if (s.players.length === 4) {
      desired = [p.x * 0.22 + Math.sin(this.yaw) * 3.5, 8.4, 11.8 + p.z * 0.2];
      tar = [0, 1.1, -1.7];
    }
    if (this.neighborhood) {
      desired = [p.x + Math.sin(this.yaw) * 4, 5.2, p.z + 7.7];
      tar = [p.x, 1.0, p.z - 1.6];
    }
    if (this.preview) {
      let a = this.preview.angle || 0,
        z = this.preview.zoom || 3.7;
      desired = [p.x + Math.sin(a) * z, 1.65, p.z + Math.cos(a) * z];
      tar = [p.x - (this.preview.hero ? 0.7 : 0.65), 1.02, p.z];
    }
    this.camera = this.camera.map((v, i) => v + (desired[i] - v) * cameraBlend);
    this.target = this.target.map((v, i) => v + (tar[i] - v) * cameraBlend);
    this.forward = norm(sub(this.target, this.camera));
    this.right = norm(cross(this.forward, [0, 1, 0]));
    this.up = cross(this.right, this.forward);
    this.f = h / (2 * Math.tan(PI / 6.2)); // Cache static ground and distant scenery when the camera is steady. Near objects remain depth-sorted with players.
    let key = [w, h, this.quality, this.themeKey, ...this.camera, ...this.target]
      .map((v) => (typeof v === 'number' ? Math.round(v * 100) : v))
      .join('|');
    if (this.cachedScene !== this.scene) {
      this.cachedScene = this.scene;
      this.backdropKey = '';
      this.backdropObjects = this.scene.filter((o) => o.m[13] <= 0.09 || o.m[14] < -9);
      this.nearObjects = this.scene.filter((o) => o.m[13] > 0.09 && o.m[14] >= -9);
    }
    if (!this.backdrop) {
      this.backdrop = document.createElement('canvas');
      this.backdropKey = '';
    }
    if (this.backdrop.width !== w || this.backdrop.height !== h) {
      this.backdrop.width = w;
      this.backdrop.height = h;
      this.backdropKey = '';
    }
    if (this.backdropKey !== key) {
      let bg = this.backdrop.getContext('2d', { alpha: false });
      this.ctx = bg;
      let grad = bg.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, this.theme.sky);
      grad.addColorStop(1, this.theme.ground);
      bg.fillStyle = grad;
      bg.fillRect(0, 0, w, h);
      this.queue = [];
      for (let o of this.backdropObjects)
        if (o.m[13] <= 0.09) {
          this.draw(o.kind, o.m, o.col, o.glow || 0);
          let q = this.queue.pop();
          if (q) this.drawObject(q);
        }
      for (let o of this.backdropObjects)
        if (o.m[13] > 0.09) this.draw(o.kind, o.m, o.col, o.glow || 0);
      this.queue.sort((a, b) => b.depth - a.depth);
      for (let o of this.queue) this.drawObject(o);
      this.ctx = ctx;
      this.backdropKey = key;
    }
    ctx.drawImage(this.backdrop, 0, 0);
    this.queue = [];
    for (let o of this.nearObjects) this.draw(o.kind, o.m, o.col, o.glow || 0);
    this.environment(s);
    this.markersDraw();
    if (!this.neighborhood) this.net(s);
    s.players.forEach((p) => {
      if (!s.practice || p.id === 0) this.player(p, s.time, s.ball, p.id === local, style?.[p.id]);
    });
    if (!this.neighborhood) this.ball(s.ball, s.time);
    this.queue.sort((a, b) => b.depth - a.depth);
    for (let o of this.queue) this.drawObject(o);
  }
}
// Reuse procedural geometry and articulated animation methods without invoking WebGL constructor.
Object.setPrototypeOf(SoftwareRenderer.prototype, Renderer.prototype);
