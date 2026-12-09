// GLSL for the galaxy (owner: Agent D). three r170 = WebGL2 only (GLSL ES 3.00 via three's prefix).

// ---------------------------------------------------------------------------------------------
// Nodes: camera-facing glowing sprites drawn as one InstancedMesh.
// instanceMatrix carries translation (xyz) + uniform scale (node radius).
// aInfo = (brightness, typeIndex, phase 0..1, instanceIndex)
// ---------------------------------------------------------------------------------------------
export const NODE_VERT = /* glsl */ `
attribute vec4 aInfo;
uniform float uTime;
uniform float uIntro;
uniform float uHoverA;
uniform float uHoverAAmt;
uniform float uHoverB;
uniform float uHoverBAmt;
uniform float uSelA;
uniform float uSelAAmt;
uniform float uSelB;
uniform float uSelBAmt;
uniform float uTypeVis[4];
uniform vec3 uColors[4];
uniform float uFogDensity;
uniform float uGain;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;

const float QUAD = 3.0; // quad half-extent in node radii (core disc = 1/3 of it)
const float DIM = 0.10;

void main() {
  vec3 c = instanceMatrix[3].xyz;
  float size = instanceMatrix[0][0];

  // Intro: fly out of the core with a little swirl, staggered per node.
  float p = clamp((uIntro - aInfo.z * 0.5) / 0.5, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - p, 3.0);
  float a = (1.0 - e) * 2.4;
  float cs = cos(a);
  float sn = sin(a);
  c.xz = mat2(cs, sn, -sn, cs) * c.xz;
  c *= e;

  int t = int(aInfo.y + 0.5);
  float vis = uTypeVis[t];
  float hv = (abs(aInfo.w - uHoverA) < 0.5 ? uHoverAAmt : 0.0) + (abs(aInfo.w - uHoverB) < 0.5 ? uHoverBAmt : 0.0);
  float sel = (abs(aInfo.w - uSelA) < 0.5 ? uSelAAmt : 0.0) + (abs(aInfo.w - uSelB) < 0.5 ? uSelBAmt : 0.0);
  float twinkle = 0.9 + 0.1 * sin(uTime * (1.1 + aInfo.z * 1.7) + aInfo.z * 61.0);

  float scale = size * mix(0.6, 1.0, vis) * (1.0 + 0.9 * hv + 0.45 * sel) * (0.2 + 0.8 * e);

  vec4 mv = modelViewMatrix * vec4(c, 1.0);
  mv.xy += position.xy * scale * QUAD;
  gl_Position = projectionMatrix * mv;

  float dist = -mv.z;
  float fog = exp(-uFogDensity * uFogDensity * dist * dist);

  vUv = position.xy;
  vColor = uColors[t] * aInfo.x * uGain * twinkle * (1.0 + 0.8 * hv + 0.4 * sel);
  vAlpha = mix(DIM, 1.0, vis) * fog * smoothstep(0.0, 0.25, p);
}
`;

export const NODE_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;

void main() {
  float d = length(vUv);
  if (d >= 1.0) discard;
  float core = 1.0 - smoothstep(0.27, 0.35, d);
  float halo = pow(1.0 - d, 3.0) * 0.32;
  vec3 hot = mix(vColor, vec3(1.0), 0.14);
  vec3 rgb = (core * hot + halo * vColor) * vAlpha;
  gl_FragColor = vec4(rgb, 1.0);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------------------------
// Core: fresnel + animated 3D simplex noise, pulsing.
// ---------------------------------------------------------------------------------------------
export const CORE_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vObj;
void main() {
  vObj = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

export const CORE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uPulse;
uniform vec3 uColorA;
uniform vec3 uColorB;
varying vec3 vN;
varying vec3 vV;
varying vec3 vObj;

// Ashima Arts 3D simplex noise (MIT).
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vV);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 2.4);

  float t = uTime * 0.18;
  float f = snoise(vObj * 1.15 + vec3(0.0, t, t * 0.6)) * 0.6 + snoise(vObj * 2.6 - vec3(t, 0.0, t)) * 0.4;
  f = f * 0.5 + 0.5;

  float pulse = 1.0 + uPulse * 0.14 * sin(uTime * 1.5);
  vec3 body = mix(uColorA, uColorB, smoothstep(0.25, 0.85, f)) * (0.35 + 0.65 * f);
  vec3 rim = mix(uColorA, uColorB, fres) * fres * 2.4;
  vec3 rgb = (body + rim) * pulse;
  gl_FragColor = vec4(rgb, 1.0);
  #include <colorspace_fragment>
}
`;

// Camera-facing soft glow quad (halo behind the core). uScale = half-extent in world units.
export const GLOW_VERT = /* glsl */ `
uniform float uScale;
varying vec2 vUv;
void main() {
  vUv = position.xy;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uScale;
  gl_Position = projectionMatrix * mv;
}
`;

export const GLOW_FRAG = /* glsl */ `
uniform float uTime;
uniform float uPulse;
uniform vec3 uColorA;
uniform vec3 uColorB;
varying vec2 vUv;
void main() {
  float d = length(vUv);
  if (d >= 1.0) discard;
  float g = pow(1.0 - d, 2.6);
  float pulse = 1.0 + uPulse * 0.18 * sin(uTime * 1.5);
  vec3 col = mix(uColorB, uColorA, smoothstep(0.0, 0.8, d));
  gl_FragColor = vec4(col * g * 0.55 * pulse, 1.0);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------------------------
// Star field: round soft points with a slow twinkle.
// ---------------------------------------------------------------------------------------------
export const STAR_VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uPR;
varying float vSeed;
varying float vTw;
void main() {
  vSeed = aSeed;
  vTw = 0.7 + 0.3 * sin(uTime * (0.6 + aSeed * 1.4) + aSeed * 90.0);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (1.1 + aSeed * aSeed * 2.4) * uPR;
}
`;

export const STAR_FRAG = /* glsl */ `
varying float vSeed;
varying float vTw;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.0, d);
  vec3 tint = mix(vec3(0.75, 0.8, 1.0), mix(vec3(0.7, 0.55, 1.0), vec3(0.5, 0.95, 1.0), fract(vSeed * 7.0)), step(0.7, vSeed));
  gl_FragColor = vec4(tint * a * vTw * 0.75, 1.0);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------------------------
// Selection ring (billboard).
// ---------------------------------------------------------------------------------------------
export const RING_VERT = /* glsl */ `
uniform float uScale;
varying vec2 vUv;
void main() {
  vUv = position.xy;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uScale;
  gl_Position = projectionMatrix * mv;
}
`;

export const RING_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float d = length(vUv);
  float pulse = 0.5 + 0.5 * sin(uTime * 3.0);
  float r = 0.62 + 0.03 * pulse;
  float ring = smoothstep(0.065, 0.0, abs(d - r));
  float outer = smoothstep(0.35, 0.0, abs(d - r)) * 0.18;
  float a = (ring + outer) * uAmt;
  if (a < 0.003) discard;
  gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.35) * a * 1.25, 1.0);
  #include <colorspace_fragment>
}
`;
