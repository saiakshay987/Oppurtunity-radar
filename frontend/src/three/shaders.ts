// GLSL for the galaxy (owner: FINAL-UI agent). three r170 = WebGL2 only (GLSL ES 3.00 via three's prefix).
//
// Orb positions are computed HERE, from (phase, orbit, uTime): zero CPU work and zero buffer uploads per frame.
// `orbitPos` is a line-by-line transcription of `orbitPosition` in layout.ts, fed with the tables from `orbitUniforms()`;
// layout.test.ts checks the two agree (and that this source still contains the same formula).
// Scene values are HDR (can exceed 1.0) so Bloom can pick the brightest ones; nothing is colour-converted (Canvas is `linear`).
import { ORBIT_COUNT } from "./constants";

export const RED_GLSL = "vec3(0.843, 0.098, 0.098)"; // #D71921

/** The position function, shared text so tests can assert on it. */
export const ORBIT_POS_GLSL = /* glsl */ `
const float TAU = 6.28318530718;
uniform vec4 uOrbA[${ORBIT_COUNT}]; // (radius, angular speed, cos tilt, sin tilt)
uniform vec2 uOrbB[${ORBIT_COUNT}]; // (cos roll, sin roll)

vec3 orbitPos(float phase, int orbit, float t) {
  vec4 A = uOrbA[orbit];
  vec2 B = uOrbB[orbit];
  float a = phase * TAU + A.y * t;
  float x = A.x * cos(a);
  float y = A.x * sin(a);
  float y1 = y * A.z;
  float z1 = -y * A.w;
  return vec3(x * B.x - y1 * B.y, x * B.y + y1 * B.x, z1);
}
`;

// ---------------------------------------------------------------------------------------------
// Orbs: one InstancedMesh of billboard quads. Disc + soft glow, white / grey; red core dot when due in < 3 days.
// aInfo = (phase 0..1, orbit index, radius in world units, brightness), aMeta = (type index, instance index, urgent, 0).
// ---------------------------------------------------------------------------------------------
export const NODE_VERT = /* glsl */ `
attribute vec4 aInfo;
attribute vec4 aMeta;
uniform float uTime;
uniform float uIntro;
uniform float uHover;
uniform float uHoverK;
uniform float uSel;
uniform float uClock;
uniform float uCamDist;
uniform float uTypeVis[4];
uniform float uDimLum;
uniform float uDimSize;
uniform float uHoverGrow;
${ORBIT_POS_GLSL}
varying vec2 vP;
varying float vLum;
varying float vK;
varying float vUrg;
varying float vSel;
varying float vOn;

void main() {
  int orbit = int(aInfo.y + 0.5);
  vec3 c = orbitPos(aInfo.x, orbit, uTime);

  int t = int(aMeta.x + 0.5);
  float vis = uTypeVis[t];
  float hov = abs(aMeta.y - uHover) < 0.5 ? 1.0 : 0.0;
  float sel = abs(aMeta.y - uSel) < 0.5 ? 1.0 : 0.0;

  // Intro: orbits grow in one after another, innermost first.
  float g = clamp((uIntro - float(orbit) * 0.07) / 0.5, 0.0, 1.0);
  g = g * g * (3.0 - 2.0 * g);

  float r = aInfo.z * mix(uDimSize, 1.0, vis) * g * (1.0 + uHoverGrow * uHoverK * hov);
  r *= 1.0 + 0.12 * aMeta.z;

  vec4 mv = modelViewMatrix * vec4(c, 1.0);
  float depth = -mv.z;
  const float K = 0.3333; // the disc fills this fraction of the quad's half extent; the rest is glow / the selection ring
  mv.xy += position.xy * r / K;
  gl_Position = projectionMatrix * mv;

  float depthFade = clamp(1.0 - 0.014 * (depth - uCamDist), 0.6, 1.12);
  vP = position.xy;
  vK = K;
  vLum = aInfo.w * mix(uDimLum, 1.0, vis) * depthFade * (1.0 + 0.25 * hov);
  vUrg = aMeta.z;
  vSel = sel;
  vOn = step(fract(uClock / 0.9), 0.62); // the selection ring blinks (0.9 s cycle, on for 62 %)
}
`;

export const NODE_FRAG = /* glsl */ `
uniform float uGlow;
varying vec2 vP;
varying float vLum;
varying float vK;
varying float vUrg;
varying float vSel;
varying float vOn;

void main() {
  float dn = length(vP) / vK;          // distance in orb radii: the disc ends at 1
  float aa = max(fwidth(dn), 0.001);   // one pixel, in orb radii

  float core = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, dn);
  float glow = exp(-dn * dn * 0.55) * (1.0 - smoothstep(2.3, 3.0, dn)) * uGlow;

  vec3 coreCol = vec3(vLum) * (1.05 - 0.2 * min(dn * dn, 1.0));
  float dotR = max(0.42, 1.3 * aa);    // red core dot: at least ~1.3 px
  coreCol = mix(coreCol, ${RED_GLSL}, vUrg * (1.0 - smoothstep(dotR - aa, dotR + aa, dn)));

  vec3 rgb = vec3(vLum) * glow * (1.0 - core) + coreCol * core;
  float a = core;

  // Selected: a blinking red ring around the orb (at least ~2 px thick).
  float ringW = max(0.13, 1.1 * aa);
  float ring = vSel * vOn * (1.0 - smoothstep(ringW - aa, ringW + aa, abs(dn - 2.35)));
  rgb = mix(rgb, ${RED_GLSL}, ring);
  a = max(a, ring);

  if (a < 0.004 && max(rgb.r, max(rgb.g, rgb.b)) < 0.004) discard;
  gl_FragColor = vec4(rgb, a); // premultiplied: the glow adds (a = 0), the disc and the ring replace
}
`;

// ---------------------------------------------------------------------------------------------
// Centre orb (the profile): a sphere with a soft fresnel rim + a layered halo sprite (additive).
// ---------------------------------------------------------------------------------------------
export const CORE_VERT = /* glsl */ `
uniform float uScale;
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position * uScale, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

export const CORE_FRAG = /* glsl */ `
uniform float uBoost;
varying vec3 vN;
varying vec3 vV;
void main() {
  float ndv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
  float rim = pow(1.0 - ndv, 2.4);
  float body = 0.8 + 0.2 * ndv;
  vec3 col = vec3(body) + vec3(rim) * 1.1;
  gl_FragColor = vec4(col * uBoost, 1.0);
}
`;

export const HALO_VERT = /* glsl */ `
uniform float uRadius;
varying vec2 vP;
void main() {
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uRadius;
  gl_Position = projectionMatrix * mv;
  vP = position.xy;
}
`;

export const HALO_FRAG = /* glsl */ `
uniform float uGlow;
uniform float uInner; // sphere radius / halo radius
varying vec2 vP;
void main() {
  float d = length(vP);
  float wide = pow(max(0.0, 1.0 - d), 2.6) * 0.6;
  float tight = exp(-pow(max(d - uInner, 0.0) * 6.0, 2.0)) * 0.55;
  float g = (wide + tight) * (1.0 - smoothstep(0.82, 1.0, d)) * uGlow;
  gl_FragColor = vec4(vec3(g), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Star field: sparse tiny grey dots, mostly static; a few blink slowly.
// ---------------------------------------------------------------------------------------------
export const STAR_VERT = /* glsl */ `
attribute float aSeed;
uniform float uClock;
uniform float uPx;
varying float vL;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uPx;
  float base = 0.16 + 0.34 * fract(aSeed * 7.31);
  float blinks = step(0.9, aSeed);
  vL = base * mix(1.0, 0.35 + 0.65 * (0.5 + 0.5 * sin(uClock * 0.7 + aSeed * 61.0)), blinks);
}
`;

export const STAR_FRAG = /* glsl */ `
varying float vL;
void main() {
  gl_FragColor = vec4(vec3(vL), 1.0);
}
`;
