import { sculptAthlete } from './athlete-sculpt.js';
import { getAthleteResource, JOINTS_PER_BATCH } from './athlete-resource.js';
import { athleteJointMatrices } from './athlete-rig.js';
import { C, mat } from './geometry.js';
import { usesBuiltInAthlete } from './characters.js';

/** @typedef {{vertices:WebGLBuffer,indices:WebGLBuffer,count:number,palette:number[],material:number}} SkinMesh */

const vertexShader = `
attribute vec3 aPosition, aNormal;
attribute vec2 aUV;
attribute vec4 aJoints, aWeights;
uniform vec4 uFabric;
uniform mat4 uJoint[24], uModel, uVP;
varying vec3 vNormal, vPosition;
varying vec2 vUV;
varying vec3 vRest;
uniform mediump float uSurface;

void main() {
  mat4 skin = uJoint[int(aJoints.x)] * aWeights.x
            + uJoint[int(aJoints.y)] * aWeights.y
            + uJoint[int(aJoints.z)] * aWeights.z
            + uJoint[int(aJoints.w)] * aWeights.w;
  vec3 rest=aPosition;
  vRest=rest;
  if(uSurface==1.0 || uSurface==2.0){
    float hem=1.0-smoothstep(.745,1.10,rest.y);
    float jersey=smoothstep(1.215,1.27,rest.y)*(1.0-smoothstep(1.30,1.46,rest.y));
    float wave=sin(rest.x*39.0+rest.y*13.0+uFabric.x)+0.4*sin(rest.x*68.0-uFabric.x);
    float weight=(hem+.46*jersey)*uFabric.y;
    rest.z+=weight*(wave*.009-uFabric.z*.014);
    rest.x+=weight*(.005*wave-uFabric.w*.011);
  }
  vec4 position = uModel * skin * vec4(rest, 1.0);
  vPosition = position.xyz;
  mat3 basis = mat3(uModel) * mat3(skin);
  vec3 c0 = cross(basis[1], basis[2]);
  vec3 c1 = cross(basis[2], basis[0]);
  vec3 c2 = cross(basis[0], basis[1]);
  // Inverse transpose, including the small axial stretch permitted by IK.
  // Only direction is needed; normalizing cancels the determinant magnitude.
  float orientation = sign(dot(basis[0], c0));
  vNormal = normalize(mat3(c0,c1,c2) * aNormal * orientation);
  vUV = aUV;
  gl_Position = uVP * position;
}`;

/** @param {boolean} derivatives */
function fragmentShader(derivatives) {
  return `${derivatives ? '#extension GL_OES_standard_derivatives : enable' : ''}
precision mediump float;
uniform sampler2D uColorMap, uRoughnessMap, uNormalMap;
uniform vec4 uFactor;
uniform vec3 uTrim;
uniform vec3 uTint, uEye, uLight, uSky;
uniform float uRoughness, uMetallic, uHasRoughness, uHasNormal, uAlphaCutoff;
varying vec3 vNormal, vPosition;
varying vec2 vUV;
varying vec3 vRest;
uniform mediump float uSurface;

const float PI = 3.14159265359;
vec3 filmic(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec4 texel = texture2D(uColorMap, vUV);
  float alpha = texel.a * uFactor.a;
  if (alpha < uAlphaCutoff) discard;
  vec3 albedo = pow(max(texel.rgb, vec3(0.001)), vec3(2.2)) * uFactor.rgb * uTint;
  float side=abs(vRest.x);
  float nearDetail=1.0-smoothstep(3.0,7.0,length(uEye-vPosition));
  if(uSurface==1.0 || uSurface==2.0){
    float stripe=uSurface==1.0 ? side+.095*(1.46-vRest.y) : side+.17*(vRest.y-.76);
    float band=uSurface==1.0 ? .162 : .211;
    float piping=1.0-smoothstep(.004,.009,abs(stripe-band));
    float panel=smoothstep(band+.006,band+.018,stripe);
    albedo=mix(albedo,albedo*.46,panel);
    albedo=mix(albedo,uTrim,piping*.86);
    float weave=sin(vRest.y*640.0)*sin(vRest.x*520.0);
    albedo*=1.0+.044*nearDetail*weave;
  }
  if(uSurface==3.0){
    float fade=smoothstep(1.79,1.93,vRest.y);
    albedo*=mix(1.65,.72,fade)+nearDetail*.14*sin(415.0*vRest.x+sin(280.0*vRest.z));
  }
  vec3 n = normalize(vNormal);
  ${
    derivatives
      ? `
  if (uHasNormal > 0.5) {
    vec3 dp1 = dFdx(vPosition), dp2 = dFdy(vPosition);
    vec2 duv1 = dFdx(vUV), duv2 = dFdy(vUV);
    vec3 tangent = dp1 * duv2.y - dp2 * duv1.y;
    tangent -= n * dot(n, tangent);
    float tangentLength = length(tangent);
    if (tangentLength > 0.00001) {
      tangent /= tangentLength;
      vec3 bitangent = normalize(cross(n, tangent)) * sign(duv1.x * duv2.y - duv1.y * duv2.x);
      vec3 mapped = texture2D(uNormalMap, vUV).xyz * 2.0 - 1.0;
      n = normalize(mat3(tangent, bitangent, n) * mapped);
    }
  }`
      : ''
  }
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(uEye - vPosition);
  vec3 l = normalize(vec3(-0.48, 0.90, 0.42));
  vec3 h = normalize(v + l);
  float nv = max(dot(n, v), 0.001), nl = max(dot(n, l), 0.0);
  vec4 rm = texture2D(uRoughnessMap, vUV);
  float rough = clamp(uRoughness * mix(1.0, rm.g, uHasRoughness), 0.12, 1.0);
  float metal = uMetallic * mix(1.0, rm.b, uHasRoughness);
  float a = rough * rough, a2 = a * a;
  float nh = max(dot(n, h), 0.0);
  float denominator = nh * nh * (a2 - 1.0) + 1.0;
  float distribution = a2 / max(PI * denominator * denominator, 0.001);
  float k = (rough + 1.0) * (rough + 1.0) / 8.0;
  float visibility = (nv / (nv * (1.0 - k) + k)) * (nl / max(nl * (1.0 - k) + k, 0.001));
  vec3 f0 = mix(vec3(0.04), albedo, metal);
  vec3 fresnel = f0 + (1.0 - f0) * pow(1.0 - max(dot(h, v), 0.0), 5.0);
  vec3 specular = distribution * visibility * fresnel / max(4.0 * nv * nl, 0.001);
  vec3 diffuse = (1.0 - fresnel) * (1.0 - metal) * albedo / PI;
  vec3 direct = (diffuse + specular) * nl * uLight * 3.1;
  vec3 ambient = albedo * mix(vec3(0.22,0.19,0.17),vec3(0.52,0.58,0.68),n.y * 0.5 + 0.5);
  // Soft court-side fill and a restrained back light separate limbs, cloth
  // folds and the athlete's silhouette without bleaching purchased colours.
  vec3 secondary = normalize(vec3(0.72, 0.38, -0.59));
  float fillFacing = max(dot(n, secondary), 0.0);
  vec3 fillTone = mix(vec3(0.67, 0.78, 0.98), uLight, 0.42);
  vec3 fill = albedo * fillTone * fillFacing * 0.29;
  float rim = pow(1.0 - nv, 3.0) * fillFacing * (0.25 + 0.75 * rough);
  vec3 edge = fillTone * rim * 0.105;
  float bounce = (1.0 - smoothstep(0.0,1.55,vPosition.y)) * max(-n.y,0.0);
  ambient += albedo * vec3(0.23,0.13,0.07) * bounce;
  ambient *= 0.62 + 0.38*smoothstep(0.0,0.45,vPosition.y);
  if(uSurface==4.0){
    float wrap=clamp((dot(n,l)+.35)/1.35,0.,1.);
    fill+=albedo*vec3(.32,.115,.06)*max(0.,wrap-nl);
    float sheen=pow(max(dot(n,h),0.),26.)*.055;
    direct+=uLight*sheen*nl;
    float socket=1.-smoothstep(.005,.022,abs(vRest.y-1.835));
    ambient*=1.-.24*socket*smoothstep(.115,.145,vRest.z);
  }
  if(uSurface==5.0)direct+=vec3(.75)*pow(max(dot(n,h),0.),80.)*nearDetail;
  vec3 color = pow(filmic(direct + ambient + fill + edge),vec3(1.0 / 2.2));
  float fog = clamp((length(uEye - vPosition) - 18.0) / 67.0, 0.0, 0.76);
  gl_FragColor = vec4(mix(color,uSky,fog),alpha);
}`;
}

export class AthleteRenderer {
  /** @type {WebGLProgram|null} */
  program = null;
  /** @type {Record<string,WebGLUniformLocation|null>} */
  uniforms = {};
  /** @type {number[]} */
  attributes = [];
  /** @type {SkinMesh[]} */
  meshes = [];
  /** @type {SkinMesh[]} */
  lowMeshes = [];
  /** @type {WebGLTexture[]} */
  textures = [];
  /** @type {HTMLImageElement[]} */
  images = [];
  palette = new Float32Array(JOINTS_PER_BATCH * 16);
  pendingTextures = 0;
  textureErrors = 0;
  disposed = false;

  /** @param {WebGLRenderingContext} gl */
  constructor(gl) {
    this.gl = gl;
  }

  initialize() {
    const gl = this.gl;
    const program = gl.createProgram();
    if (!program) throw Error('Unable to allocate athlete shader');
    this.program = program;
    this.disposed = false;
    const derivatives = !!gl.getExtension('OES_standard_derivatives');
    for (const [type, source] of /** @type {[number,string][]} */ ([
      [gl.VERTEX_SHADER, vertexShader],
      [gl.FRAGMENT_SHADER, fragmentShader(derivatives)],
    ])) {
      const shader = gl.createShader(type);
      if (!shader) throw Error('Unable to allocate athlete shader stage');
      try {
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw Error(gl.getShaderInfoLog(shader) || 'Athlete shader compilation failed');
        gl.attachShader(program, shader);
      } finally {
        gl.deleteShader(shader);
      }
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program) || 'Athlete shader link failed');
    for (const name of [
      'uJoint[0]',
      'uModel',
      'uVP',
      'uEye',
      'uLight',
      'uSky',
      'uFactor',
      'uTint',
      'uTrim',
      'uSurface',
      'uFabric',
      'uRoughness',
      'uMetallic',
      'uHasRoughness',
      'uHasNormal',
      'uAlphaCutoff',
      'uColorMap',
      'uRoughnessMap',
      'uNormalMap',
    ]) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
    this.attributes = ['aPosition', 'aNormal', 'aUV', 'aJoints', 'aWeights'].map((name) =>
      gl.getAttribLocation(program, name),
    );
    const resource = getAthleteResource();
    /** @param {import('./athlete-resource.js').SkinBatch} batch */
    const upload = (batch) => {
      const vertices = gl.createBuffer();
      const indices = gl.createBuffer();
      if (!vertices || !indices) throw Error('Unable to allocate athlete geometry');
      gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
      gl.bufferData(gl.ARRAY_BUFFER, sculptAthlete(batch, resource), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, batch.indices, gl.STATIC_DRAW);
      return {
        vertices,
        indices,
        palette: batch.palette,
        material: batch.material,
        count: batch.indices.length,
      };
    };
    this.meshes = resource.batches.map(upload);
    this.lowMeshes = resource.lowBatches.map(upload);
    this.textures = resource.textures.map((image) => this.createTexture(image));
    this.whiteTexture = this.createTexture();
  }

  /** @param {import('./athlete-resource.js').AthleteTexture} [source] */
  createTexture(source) {
    const gl = this.gl;
    const texture = gl.createTexture();
    if (!texture) throw Error('Unable to allocate athlete texture');
    gl.bindTexture(gl.TEXTURE_2D, texture);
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
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (source) {
      const image = new Image();
      this.images.push(image);
      this.pendingTextures++;
      image.onload = () => {
        this.pendingTextures--;
        if (this.disposed || gl.isContextLost()) return;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        const powerOfTwo = (/** @type {number} */ n) => n > 0 && (n & (n - 1)) === 0;
        if (powerOfTwo(image.width) && powerOfTwo(image.height)) {
          // Fabric and leather deliberately tile beyond [0,1]. Preserve the
          // exported sampler; clamping here stretches one edge across the garment.
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, source.sampler?.wrapS ?? gl.REPEAT);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, source.sampler?.wrapT ?? gl.REPEAT);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        }
      };
      image.onerror = () => {
        this.pendingTextures--;
        this.textureErrors++;
      };
      image.src = `data:${source.mimeType};base64,${source.data}`;
    }
    return texture;
  }

  /** @param {import('./scene.js').SceneFrame} frame @param {import('./camera.js').CourtCamera} camera @param {Float32Array} vp @param {string} quality @param {number} adaptiveScale */
  render(frame, camera, vp, quality, adaptiveScale) {
    const gl = this.gl;
    if (!this.program || this.disposed) return;
    gl.useProgram(this.program);
    const u = this.uniforms;
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uEye, camera.eye);
    gl.uniform3fv(u.uSky, C(frame.court.theme.sky));
    gl.uniform3fv(u.uLight, C(frame.court.theme.light));
    gl.uniform1i(u.uColorMap, 0);
    gl.uniform1i(u.uRoughnessMap, 1);
    gl.uniform1i(u.uNormalMap, 2);
    const resource = getAthleteResource();
    for (const player of frame.players) {
      if (!usesBuiltInAthlete(player.palette)) continue;
      const { vx, vz, gait, dir } = player.motion;
      const moving = Math.min(1, Math.hypot(vx, vz) / 5);
      gl.uniform4fv(u.uFabric, [
        gait * Math.PI * 2 + 0.45 * Math.sin(frame.time * 3),
        0.12 + 0.78 * moving + 0.24 * player.pose.jump,
        (vx * Math.sin(dir) + vz * Math.cos(dir)) / 6,
        (vx * Math.cos(dir) - vz * Math.sin(dir)) / 6,
      ]);
      gl.uniform3fv(
        u.uTrim,
        C(player.palette.trim).map((/** @type {number} */ c) => c ** 2.2),
      );
      const matrices = athleteJointMatrices(player, frame.time);
      gl.uniformMatrix4fv(
        u.uModel,
        false,
        mat([player.x, player.pose.jump, player.z], [1, 1, 1], player.dir),
      );
      const distance = Math.hypot(
        player.x - camera.eye[0],
        camera.eye[1] - 1,
        player.z - camera.eye[2],
      );
      const meshes =
        quality === 'low' || quality === 'medium' || adaptiveScale < 0.75 || distance > 12
          ? this.lowMeshes
          : this.meshes;
      for (const mesh of meshes) {
        const material = resource.materials[mesh.material];
        if (player.palette.hairStyle === 'bald' && material.name === 'Buzz cut') continue;
        for (let i = 0; i < mesh.palette.length; i++)
          this.palette.set(matrices[mesh.palette[i]], i * 16);
        gl.uniformMatrix4fv(u['uJoint[0]'], false, this.palette);
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vertices);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices);
        for (let i = 0; i < this.attributes.length; i++) {
          const attribute = this.attributes[i];
          if (attribute < 0) continue;
          gl.enableVertexAttribArray(attribute);
          gl.vertexAttribPointer(
            attribute,
            [3, 3, 2, 4, 4][i],
            gl.FLOAT,
            false,
            64,
            [0, 12, 24, 32, 48][i],
          );
        }
        const pbr = material.pbrMetallicRoughness ?? {};
        const maps = [pbr.baseColorTexture, pbr.metallicRoughnessTexture, material.normalTexture];
        for (let unit = 0; unit < maps.length; unit++) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          const index = maps[unit]?.index;
          gl.bindTexture(
            gl.TEXTURE_2D,
            index === undefined ? (this.whiteTexture ?? null) : this.textures[index],
          );
        }
        gl.uniform4fv(u.uFactor, pbr.baseColorFactor ?? [1, 1, 1, 1]);
        let tint = [1, 1, 1];
        const name = material.name ?? '';
        if (/jersey|shorts fabric|waistband|stitching/i.test(name))
          tint = C(
            /shorts|waistband|stitching/i.test(name)
              ? player.palette.shorts
              : player.palette.jersey,
          ).map((/** @type {number} */ value) => value ** 2.2);
        if (/binding|number/i.test(name))
          tint = C(player.palette.trim).map((/** @type {number} */ value) => value ** 2.2);
        if (/sneaker leather/i.test(name))
          tint = C(player.palette.shoe).map((/** @type {number} */ value) => value ** 2.2);
        if (name === 'Skin' || name === 'Mouth') {
          const reference = [0.663, 0.392, 0.251];
          tint = C(player.palette.skin).map(
            (/** @type {number} */ value, /** @type {number} */ i) =>
              Math.min(3, (value / reference[i]) ** 1.4),
          );
        }
        if (name === 'Buzz cut')
          tint = C(player.palette.hair).map((/** @type {number} */ value) =>
            Math.max(0.1, value * 4),
          );
        gl.uniform1f(
          u.uSurface,
          name === 'Basketball jersey'
            ? 1
            : name === 'Loose shorts fabric'
              ? 2
              : name === 'Buzz cut'
                ? 3
                : name === 'Skin'
                  ? 4
                  : name === 'Eyes'
                    ? 5
                    : 0,
        );
        gl.uniform3fv(u.uTint, tint);
        gl.uniform1f(u.uRoughness, pbr.roughnessFactor ?? 1);
        gl.uniform1f(u.uMetallic, pbr.metallicFactor ?? 0);
        gl.uniform1f(u.uHasRoughness, pbr.metallicRoughnessTexture ? 1 : 0);
        gl.uniform1f(u.uHasNormal, material.normalTexture ? 1 : 0);
        gl.uniform1f(
          u.uAlphaCutoff,
          material.alphaMode === 'MASK' ? (material.alphaCutoff ?? 0.5) : 0.05,
        );
        if (material.doubleSided) gl.disable(gl.CULL_FACE);
        else {
          gl.enable(gl.CULL_FACE);
          gl.cullFace(gl.BACK);
        }
        gl.depthMask(material.alphaMode !== 'BLEND');
        gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
      }
    }
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    for (const attribute of this.attributes)
      if (attribute >= 0) gl.disableVertexAttribArray(attribute);
    gl.activeTexture(gl.TEXTURE0);
  }

  dispose(lost = false) {
    this.disposed = true;
    for (const image of this.images) {
      image.onload = null;
      image.onerror = null;
    }
    this.images = [];
    const gl = this.gl;
    if (!lost) {
      for (const mesh of [...this.meshes, ...this.lowMeshes]) {
        gl.deleteBuffer(mesh.vertices);
        gl.deleteBuffer(mesh.indices);
      }
      for (const texture of this.textures) gl.deleteTexture(texture);
      if (this.whiteTexture) gl.deleteTexture(this.whiteTexture);
      if (this.program) gl.deleteProgram(this.program);
    }
    this.meshes = [];
    this.lowMeshes = [];
    this.textures = [];
    this.whiteTexture = undefined;
    this.program = null;
  }
}
