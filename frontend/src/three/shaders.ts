// GLSL for the galaxy (owner: 3D agent). three r170 = WebGL2 only (GLSL ES 3.00 via three's prefix).
//
// Pipeline: everything is drawn opaque, in greys (+ exact red for accents), into a LOW-RES render target
// (see pixel.ts: PixelGrid). POST_FRAG then turns luminance into black / mid-grey / white with a Bayer 4x4
// ordered dither and shows the target with nearest-neighbour sampling (texelFetch). No colour, no bloom.
// Scene shaders deliberately skip <colorspace_fragment>: values are written raw (the Canvas is `linear`).
// Pure-TS twins of the shape and dither maths live in pixel.ts and are unit-tested.

/** Shared by every scene vertex shader that draws a pixel-snapped billboard. */
const PIXEL_COMMON = /* glsl */ `
uniform vec2 uRes; // render-target size in art pixels

// Moves a clip-space centre to the middle of the art pixel it falls in, so sprites never shimmer.
vec4 snapToPixel(vec4 clip) {
  vec2 ndc = clip.xy / clip.w;
  vec2 px = floor((ndc * 0.5 + 0.5) * uRes) + 0.5;
  return vec4(((px / uRes) * 2.0 - 1.0) * clip.w, clip.z, clip.w);
}
`;

const RED = "vec3(0.843, 0.098, 0.098)"; // #D71921

// ---------------------------------------------------------------------------------------------
// Nodes: one InstancedMesh. Shape per type (diamond / circle / square / triangle), drawn in the fragment
// shader on a pixel grid. instanceMatrix = translation (xyz) + uniform scale (match-score size).
// aInfo = (brightness, typeIndex, phase 0..1, instanceIndex), aFlag = 1 when due in < 3 days.
// ---------------------------------------------------------------------------------------------
export const NODE_VERT = /* glsl */ `
attribute vec4 aInfo;
attribute float aFlag;
uniform float uTime;
uniform float uIntro;
uniform float uHover;
uniform float uSel;
uniform float uTypeVis[4];
uniform float uShapeOf[4];
uniform float uFogDensity;
uniform float uCrowd;
uniform float uWaves;
uniform float uSteps;
uniform float uMinPx;
uniform float uMaxPx;
uniform float uFloorPx;
uniform float uRefDepth;
uniform float uDepthMin;
uniform float uDepthMax;
uniform float uSizeMin;
uniform float uSizeSpan;
uniform float uDimLum;
${PIXEL_COMMON}
varying vec2 vP;
varying float vRR;
varying float vLum;
varying float vShape;
varying float vHov;
varying float vSel;
varying float vUrg;
varying float vOn;

void main() {
  vec3 c = instanceMatrix[3].xyz;
  float size = instanceMatrix[0][0];
  float sizeN = clamp((size - uSizeMin) / uSizeSpan, 0.0, 1.0);

  // Intro: radial waves out of the core, each node jumping out in uSteps steps (steps() easing).
  float dn = clamp(length(c) / 22.0, 0.0, 1.0);
  float start = floor(dn * uWaves) / uWaves * 0.5;
  float p = clamp((uIntro - start) / 0.35, 0.0, 1.0);
  float e = floor(p * uSteps) / uSteps;
  vec4 mv = modelViewMatrix * vec4(c * e, 1.0);
  float depth = -mv.z;
  if (e <= 0.0 || depth < 0.2) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  int t = int(aInfo.y + 0.5);
  float visQ = floor(uTypeVis[t] * 3.0 + 0.5) / 3.0; // stepped fade
  float done = step(0.98, uIntro);
  float hov = (abs(aInfo.w - uHover) < 0.5 ? 1.0 : 0.0) * done;
  float sel = (abs(aInfo.w - uSel) < 0.5 ? 1.0 : 0.0) * done;

  // Half-size in art pixels, always k + 0.5 (mirrors nodeHalfPx() in pixel.ts).
  float base = (uMinPx + (uMaxPx - uMinPx) * sizeN) * uCrowd * (0.65 + 0.35 * visQ);
  float rr = floor(max(base * clamp(sqrt(uRefDepth / depth), uDepthMin, uDepthMax), uFloorPx)) + 0.5;
  float extent = rr + (sel > 0.5 ? 6.0 : (hov > 0.5 ? 2.0 : 0.0));

  vec4 clip = snapToPixel(projectionMatrix * mv);
  if (hov + sel > 0.5) clip.z = -0.98 * clip.w; // hovered / selected sprites draw on top
  clip.xy += position.xy * extent * (2.0 / uRes) * clip.w;
  gl_Position = clip;

  float fog = exp(-uFogDensity * uFogDensity * depth * depth);
  vP = position.xy * extent;
  vRR = rr;
  vShape = uShapeOf[t];
  vLum = min(1.0, aInfo.x * fog) * mix(uDimLum, 1.0, visQ);
  vHov = hov;
  vSel = sel;
  vUrg = aFlag;
  vOn = step(fract(uTime / 0.9), 0.62); // selection ring blinks in steps (always on when uTime = 0)
}
`;

export const NODE_FRAG = /* glsl */ `
varying vec2 vP;
varying float vRR;
varying float vLum;
varying float vShape;
varying float vHov;
varying float vSel;
varying float vUrg;
varying float vOn;

float inShape(float shape, vec2 p, float rr) {
  vec2 a = abs(p);
  if (shape < 0.5) return step(a.x + a.y, rr);               // diamond  (hackathon)
  if (shape < 1.5) return step(dot(p, p), rr * rr);          // circle   (internship)
  if (shape < 2.5) return step(max(a.x, a.y), rr);           // square   (job)
  return step(p.y, rr) * step(-rr, p.y) * step(a.x, (rr - p.y) * 0.5); // triangle (event)
}

void main() {
  vec2 p = floor(vP + 0.5); // integer offset from the centre pixel
  float rr = vRR;
  float d2 = dot(p, p);

  if (vSel > 0.5) {
    float R = floor(rr) + 5.0;
    if (d2 >= (R - 0.5) * (R - 0.5) && d2 < (R + 0.5) * (R + 0.5)) {
      if (vOn < 0.5) discard;
      gl_FragColor = vec4(${RED}, 1.0);
      return;
    }
  }

  bool dot3 = rr > 4.0;
  float centre = vUrg * step(max(abs(p.x), abs(p.y)), dot3 ? 1.5 : 0.5);

  if (vHov > 0.5) { // inverted: black glyph on a white plate
    if (max(abs(p.x), abs(p.y)) > rr + 2.0 || d2 > (rr + 3.0) * (rr + 3.0)) discard; // plate with chamfered corners
    if (centre > 0.5) { gl_FragColor = vec4(${RED}, 1.0); return; }
    gl_FragColor = vec4(vec3(1.0 - inShape(vShape, p, rr)), 1.0);
    return;
  }

  if (inShape(vShape, p, rr) < 0.5) discard;
  if (centre > 0.5) { gl_FragColor = vec4(${RED}, 1.0); return; }
  gl_FragColor = vec4(vec3(vLum), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Core: a dithered sphere (the dither itself comes from the post pass) with dotted rings that pulse
// outward in stepped keyframes.
// ---------------------------------------------------------------------------------------------
export const CORE_VERT = /* glsl */ `
uniform float uRadiusWorld;
${PIXEL_COMMON}
varying vec2 vP;
varying float vRs;
void main() {
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float depth = max(-mv.z, 0.2);
  float focal = projectionMatrix[1][1] * uRes.y * 0.5;
  float rs = clamp(floor(uRadiusWorld * focal / depth), 5.0, 120.0);
  float extent = rs + 12.5;
  vec4 clip = snapToPixel(projectionMatrix * mv);
  clip.xy += position.xy * extent * (2.0 / uRes) * clip.w;
  gl_Position = clip;
  vP = position.xy * extent;
  vRs = rs;
}
`;

export const CORE_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vP;
varying float vRs;
const float TAU = 6.2831853;

void main() {
  vec2 p = floor(vP + 0.5);
  float r = length(p);
  float step4 = mod(floor(uTime * 2.5), 4.0);
  float tri = step4 < 2.0 ? step4 : 4.0 - step4; // 0 1 2 1: stepped keyframes
  float rs = vRs + step(1.5, tri);

  if (r <= rs) {
    vec3 n = vec3(p / rs, 0.0);
    n.z = sqrt(max(0.0, 1.0 - dot(n.xy, n.xy)));
    float l = clamp(dot(n, normalize(vec3(-0.45, 0.55, 0.7))), 0.0, 1.0);
    float lum = (0.14 + 0.86 * l) * (0.84 + 0.08 * tri);
    gl_FragColor = vec4(vec3(lum), 1.0);
    return;
  }

  // Three dotted rings, 3 px apart; the bright one hops outward one ring per step.
  float k = floor((r - vRs - 3.0) / 3.0 + 0.5);
  if (k < 0.0 || k > 2.0) discard;
  float rk = vRs + 3.0 + 3.0 * k;
  if (abs(r - rk) >= 0.5) discard;
  float n = floor(rk * TAU / 3.0);
  float u = atan(p.y, p.x) / TAU + 0.5;
  float spin = floor(uTime * 2.0) * (mod(k, 2.0) < 0.5 ? 0.5 : -0.5);
  if (fract(u * n + spin) >= 0.5) discard;
  float lit = mod(k - floor(uTime * 2.5), 3.0) < 0.5 ? 1.0 : 0.5;
  gl_FragColor = vec4(vec3(lit), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Star field: sparse single-pixel dots; a few blink on/off in steps.
// ---------------------------------------------------------------------------------------------
export const STAR_VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime;
varying float vL;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = 1.0;
  float blinks = step(0.86, aSeed);
  float on = mix(1.0, step(0.5, fract(uTime * 0.55 + aSeed * 41.0)), blinks);
  float grey = step(0.7, fract(aSeed * 13.7));
  vL = on * mix(1.0, 0.5, grey);
}
`;

export const STAR_FRAG = /* glsl */ `
varying float vL;
void main() {
  if (vL < 0.01) discard;
  gl_FragColor = vec4(vec3(vL), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Orbit lines: single-pixel points (dotted orbits, dashed guide circles), faded with depth.
// ---------------------------------------------------------------------------------------------
export const ORBIT_VERT = /* glsl */ `
attribute float aLum;
uniform float uFogDensity;
varying float vL;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = 1.0;
  vL = aLum * exp(-uFogDensity * uFogDensity * mv.z * mv.z);
}
`;

export const ORBIT_FRAG = STAR_FRAG;

// ---------------------------------------------------------------------------------------------
// Post pass: 1-bit Bayer 4x4 ordered dither of the luminance (optional mid-grey second tone),
// nearest-neighbour upscale of the low-res target, optional round-dot mask. Red passes through.
// uCell = device pixels per art pixel (an integer), so cells line up with device pixels exactly.
// ---------------------------------------------------------------------------------------------
export const POST_VERT = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const POST_FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform vec2 uRT;
uniform float uCell;
uniform float uTwoTone;
uniform float uDots;
uniform float uDotRadius;
uniform vec3 uMid;
uniform vec3 uRed;

const float BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);

void main() {
  vec2 cellF = gl_FragCoord.xy / uCell;
  ivec2 t = min(ivec2(floor(cellF)), ivec2(uRT) - 1);
  vec4 c = texelFetch(uTex, t, 0);

  if (uDots > 0.5) {
    vec2 f = fract(cellF) - 0.5;
    if (dot(f, f) > uDotRadius * uDotRadius) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  }
  if (c.r - max(c.g, c.b) > 0.3) { gl_FragColor = vec4(uRed, 1.0); return; } // the one accent colour

  float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  float th = (BAYER[(t.y & 3) * 4 + (t.x & 3)] + 0.5) / 16.0;
  vec3 o;
  if (uTwoTone > 0.5) {
    if (lum < 0.5) o = (lum * 2.0 > th) ? uMid : vec3(0.0);
    else o = ((lum - 0.5) * 2.0 > th) ? vec3(1.0) : uMid;
  } else {
    o = vec3(lum > th ? 1.0 : 0.0);
  }
  gl_FragColor = vec4(o, 1.0);
}
`;
