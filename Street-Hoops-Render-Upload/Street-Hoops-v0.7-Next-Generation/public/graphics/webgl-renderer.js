import { C, PI, look, mat, mul, norm, perspective } from './geometry.js';
import { BODY_PROFILES, meshData } from './meshes.js';
import { resizeCanvas } from './quality.js';
import { AthleteRenderer } from './athlete-renderer.js';

/** @typedef {{buf: WebGLBuffer, count: number}} Mesh */
/** @typedef {{col: number[], glow: number, pattern: number, verts: number[]}} MeshBatch */

export class WebGLRenderer {
  capabilities = Object.freeze({ backend: 'webgl', compact: false });

  /** @type {WebGLProgram|null} */
  program = null;
  /** @type {Record<string, WebGLUniformLocation|null>} */
  loc = {};
  attr = [0, 0];
  /** @type {Record<string, Mesh>} */
  mesh = {};
  /** @type {Record<string, Float32Array>} */
  meshGeometry = {};
  /** @type {string[]} */
  batchKeys = [];
  /** @type {import('./geometry.js').Primitive[]} */
  batches = [];
  /** @type {import('./geometry.js').Primitive[]|undefined} */
  court;
  /** @type {string|null} */
  bound = null;
  casters = new Float32Array(12);
  camera = [0, 0, 0];
  quality = 'high';
  adaptiveScale = 1;
  /** @type {AthleteRenderer|undefined} */
  athletes;

  /** @param {HTMLCanvasElement} canvas @param {WebGLRenderingContext} gl */
  constructor(canvas, gl) {
    this.canvas = canvas;
    this.gl = gl;
  }

  initialize() {
    if (this.program) return;
    try {
      this.createResources();
      this.athletes = new AthleteRenderer(this.gl);
      this.athletes.initialize();
      this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  createResources() {
    const gl = this.gl;
    let vert = `attribute vec3 aPos,aNormal; uniform mat4 uModel,uVP; varying vec3 vN,vP; void main(){vec4 p=uModel*vec4(aPos,1.);vP=p.xyz; vec3 a=uModel[0].xyz,b=uModel[1].xyz,c=uModel[2].xyz;vN=normalize(a*aNormal.x/max(dot(a,a),.000001)+b*aNormal.y/max(dot(b,b),.000001)+c*aNormal.z/max(dot(c,c),.000001));gl_Position=uVP*p;}`;
    let frag = `
precision mediump float;
uniform vec3 uColor,uSky,uLight,uEye;
uniform vec3 uCasters[4];
uniform float uGlow,uAlpha,uPattern;
varying vec3 vN,vP;
void main() {
  vec3 n=normalize(vN),l=normalize(vec3(-.48,.9,.42));
  vec3 viewDir=normalize(uEye-vP),h=normalize(l+viewDir);
  float diff=max(dot(n,l),0.);
  float back=max(dot(n,normalize(vec3(.8,.35,-.65))),0.);
  float fresnel=pow(1.-max(dot(n,viewDir),0.),5.);
  bool wood=uPattern>.5&&uPattern<1.5;
  bool asphalt=uPattern>1.5&&uPattern<2.5;
  bool concrete=uPattern>2.5&&uPattern<3.5;
  bool wet=uPattern>3.5;
  vec3 base=uColor;
  if(wood) {
    float joints=step(.987,fract(vP.x*2.35))+step(.994,fract(vP.z*.65+floor(vP.x*2.35)*.37));
    float grain=sin(vP.z*48.+sin(vP.x*8.)*.7)*.009+sin(vP.x*17.+vP.z*.5)*.014;
    base*=.98+grain-joints*.065;
  } else if(asphalt||wet) {
    float aggregate=fract(vP.x*43.7)*fract(vP.z*37.1);
    float patches=sin(vP.x*.73)*sin(vP.z*.51)*.014;
    base*=.975+aggregate*.045+patches;
  } else if(concrete) {
    float mineral=fract(vP.x*21.3)*fract(vP.z*27.9);
    base*=.985+mineral*.03;
  }
  vec3 linearBase=pow(max(base,vec3(.001)),vec3(2.2));
  float gloss=wet?.38:wood?.22:.045;
  float rough=wet?64.:wood?42.:16.;
  vec3 lit=linearBase*(.38+diff*.76+back*.16)*mix(vec3(1.),pow(uLight,vec3(1.2)),.32);
  lit+=uLight*.15*pow(max(dot(n,h),0.),rough)*gloss+linearBase*uGlow;
  lit+=uLight*fresnel*(wet?.045:.012);
  // Project the four silhouettes along the key light. Penumbra grows with lift.
  if(uPattern>.5 && n.y>.8){
    vec2 p=vP.xz;
    float shade=0.;
    for(int i=0;i<4;i++){
      vec3 caster=uCasters[i];
      vec2 axis=vec2(.53,-.47);
      vec2 q=p-caster.xy-axis*caster.z;
      float along=clamp(dot(q,axis)/dot(axis,axis),0.,1.8);
      float d=length(q-axis*along);
      float blur=.12+.14*(along+caster.z);
      float width=.14+.12*smoothstep(.35,1.1,along);
      shade=max(shade,(1.-smoothstep(width*.32,width+blur,d))*(.46-.18*caster.z));
    }
    vec2 pool=p-vec2(0.,-3.8);
    float key=1./(1.+.045*dot(pool,pool));
    float sidelight=1./(1.+.16*pow(abs(abs(p.x)-6.),2.)+.058*p.y*p.y);
    lit*=mix(vec3(.69,.77,.91),vec3(1.43,1.27,1.09),key);
    lit+=vec3(.014,.028,.052)*sidelight;
    if(wet||wood){
      vec3 reflected=reflect(-viewDir,n);
      vec2 ceiling=p+reflected.xz*(6./max(reflected.y,.16));
      vec2 strip=vec2(abs(ceiling.x)-5.,mod(ceiling.y+4.,8.)-4.);
      strip.y+=wet?.09*sin(63.*p.y+sin(11.*p.x)):0.;
      float shine=1./(1.+dot(strip*vec2(1.6,4.),strip*vec2(1.6,4.)));
      lit+=uLight*shine*(wet?.44:.16);
    }
    lit*=1.-shade;
  }
  vec3 color=pow(max(lit,vec3(0.)),vec3(1./2.2));
  float fog=clamp((length(uEye-vP)-18.)/67.,0.,.76);
  color=mix(color,uSky,fog);
  gl_FragColor=vec4(clamp(color,0.,1.),uAlpha);
}`;
    const program = gl.createProgram();
    if (!program) throw Error('Unable to allocate WebGL program');
    this.program = program;
    /** @param {number} type @param {string} source */
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      if (!shader) throw Error('Unable to allocate WebGL shader');
      try {
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw Error(gl.getShaderInfoLog(shader) || 'WebGL shader compilation failed');
        gl.attachShader(program, shader);
      } finally {
        gl.deleteShader(shader);
      }
    };
    compile(gl.VERTEX_SHADER, vert);
    compile(gl.FRAGMENT_SHADER, frag);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program) || 'WebGL program link failed');
    gl.useProgram(program);
    this.loc = {};
    for (let k of [
      'uCasters[0]',
      'uModel',
      'uVP',
      'uColor',
      'uSky',
      'uLight',
      'uEye',
      'uGlow',
      'uAlpha',
      'uPattern',
    ])
      this.loc[k] = gl.getUniformLocation(program, k);
    this.attr = ['aPos', 'aNormal'].map((k) => gl.getAttribLocation(program, k));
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
      if (!buf) throw Error('Unable to allocate WebGL geometry buffer');
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
      this.mesh[k] = { buf, count: d.length / 6 };
      this.meshGeometry[k] = d;
    }
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  /** @param {import('./geometry.js').Primitive[]} objects */
  batchCourt(objects) {
    const gl = this.gl;
    for (let key of this.batchKeys || []) {
      gl.deleteBuffer(this.mesh[key].buf);
      delete this.mesh[key];
    }
    /** @type {Map<string, MeshBatch>} */
    const groups = new Map();
    for (let o of objects) {
      let key = JSON.stringify([o.col, o.glow || 0, o.pattern || 0]);
      let group = groups.get(key);
      if (!group) {
        group = { col: o.col, glow: o.glow, pattern: o.pattern, verts: [] };
        groups.set(key, group);
      }
      let a = group.verts,
        m = o.m,
        d = this.meshGeometry[o.kind];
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
    this.batches = [];
    let i = 0;
    for (let g of groups.values()) {
      let key = 'static' + i++,
        buf = gl.createBuffer();
      if (!buf) throw Error('Unable to allocate WebGL geometry buffer');
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g.verts), gl.STATIC_DRAW);
      this.mesh[key] = { buf, count: g.verts.length / 6 };
      this.batchKeys.push(key);
      this.batches.push({
        kind: key,
        m: mat([0, 0, 0], [1, 1, 1]),
        col: g.col,
        glow: g.glow,
        alpha: 1,
        pattern: g.pattern,
      });
    }
    this.bound = null;
  }
  /** @param {string} kind @param {Float32Array} m @param {number[]} color */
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
      this.bound = kind;
    }
    gl.uniformMatrix4fv(l.uModel, false, m);
    gl.uniform3fv(l.uColor, color);
    gl.uniform1f(l.uGlow, glow);
    gl.uniform1f(l.uAlpha, alpha);
    gl.uniform1f(l.uPattern, pattern);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }
  /** @param {number} x @param {number} z @param {number} r */
  shadow(x, z, r) {
    let gl = this.gl;
    gl.depthMask(false);
    for (let i = 3; i >= 1; i--)
      this.draw(
        'sphere',
        mat([x, 0.025, z], [(r * i) / 3, 0.008, (r * 0.7 * i) / 3]),
        C('#101520'),
        0,
        0.12,
      );
    gl.depthMask(true);
  }

  /** @param {import('./scene.js').SceneFrame} frame @param {import('./camera.js').CourtCamera} camera @param {string} quality @param {number} adaptiveScale */
  render(frame, camera, quality, adaptiveScale) {
    const gl = this.gl;
    if (!this.program || gl.isContextLost()) return;
    gl.useProgram(this.program);
    this.camera = camera.eye;
    this.quality = quality;
    this.adaptiveScale = adaptiveScale;
    if (this.court !== frame.court.objects) {
      this.batchCourt(frame.court.objects);
      this.court = frame.court.objects;
    }
    const { w, h } = this.resize(quality, adaptiveScale);
    gl.viewport(0, 0, w, h);
    const sky = C(frame.court.theme.sky);
    gl.clearColor(sky[0], sky[1], sky[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const vp = mul(perspective(PI / 3.1, w / h, 0.08, 115), look(camera.eye, camera.target));
    gl.uniformMatrix4fv(this.loc.uVP, false, vp);
    gl.uniform3fv(this.loc.uEye, camera.eye);
    gl.uniform3fv(this.loc.uSky, sky);
    gl.uniform3fv(this.loc.uLight, C(frame.court.theme.light));
    this.casters.fill(60);
    for (let i = 0; i < 4; i++) {
      const p = frame.players[i];
      this.casters[3 * i + 2] = p?.pose.jump ?? 0;
      if (p) {
        this.casters[3 * i] = p.x;
        this.casters[3 * i + 1] = p.z;
      }
    }
    gl.uniform3fv(this.loc['uCasters[0]'], this.casters);
    for (const o of this.batches) this.draw(o.kind, o.m, o.col, o.glow, 1, o.pattern);
    for (const o of frame.objects) {
      if ('radius' in o) this.shadow(o.x, o.z, o.radius);
      else this.draw(o.kind, o.m, o.col, o.glow, o.alpha, o.pattern);
    }
    this.athletes?.render(frame, camera, vp, quality, adaptiveScale);
    this.bound = null;
  }

  /** @param {string} quality @param {number} adaptiveScale */
  resize(quality, adaptiveScale) {
    return resizeCanvas(this.canvas, quality, adaptiveScale, false);
  }

  onContextLost = (/** @type {Event} */ event) => {
    event.preventDefault();
    this.athletes?.dispose(true);
    this.athletes = undefined;
    // The browser invalidates every handle. They must not be deleted on restoration.
    this.forgetResources();
  };

  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    const gl = this.gl;
    this.athletes?.dispose();
    this.athletes = undefined;
    for (const mesh of Object.values(this.mesh)) gl.deleteBuffer(mesh.buf);
    if (this.program) {
      if (!gl.isContextLost() && gl.getParameter(gl.CURRENT_PROGRAM) === this.program)
        gl.useProgram(null);
      gl.deleteProgram(this.program);
    }
    this.forgetResources();
  }

  forgetResources() {
    this.program = null;
    this.loc = {};
    this.mesh = {};
    this.meshGeometry = {};
    this.court = undefined;
    this.batches = [];
    this.batchKeys = [];
    this.bound = null;
  }
}
