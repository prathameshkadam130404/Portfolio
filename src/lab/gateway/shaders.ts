/**
 * GLSL for the gateway's night machine (docs/3D-JOURNEYS.md sections 19.6 and 19.7).
 *
 * Same contract as the other worlds: the scene pass writes alpha 0 for every surface; light that
 * glows goes to the glow layer (rgb = light colour x strength, a = strength), which the finish turns
 * into halftone dots. Glass and halos only add colour (alpha untouched).
 */

const common = /* glsl */ `
  float aaStep(float e, float x) {
    float w = fwidth(x) * 0.75 + 1e-4;
    return smoothstep(e - w, e + w, x);
  }
  vec2 rot(vec2 v, float a) {
    float c = cos(a), s = sin(a);
    return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
  }
`;

export const surfVert = /* glsl */ `
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(transpose(inverse(modelMatrix))) * normal);
    #ifdef HAS_UV
      vUv = uv;
    #else
      vUv = vec2(0.0);
    #endif
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/**
 * Painted lacquer (or flat steel when uFlat = 1), lit by four coloured points: the key lamp in the
 * orrery, the load's colour-script fill, an event flash and a spare. Shade is hatched, light is
 * Ben-Day dots, the lit edge takes the light's colour, and a cool fresnel rim draws the black
 * lacquer's silhouette whether or not a light reaches it. What no light reaches sinks to the void.
 */
export const surfFrag = /* glsl */ `
  ${common}
  uniform sampler2D uLit;
  uniform sampler2D uShade;
  uniform sampler2D uCtrl;
  uniform float uFlat;
  uniform vec3 uColor;
  uniform vec3 uLP[4];
  uniform vec3 uLC[4];
  uniform vec4 uLI;
  uniform vec4 uLR;
  uniform vec3 uVoid;
  uniform vec3 uRim;
  uniform float uRimK;
  uniform float uKickK;
  uniform float uPx;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;

  void main() {
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vW);

    vec3 lit; vec3 shd; vec4 ctrl;
    if (uFlat > 0.5) {
      lit = uColor;
      shd = uColor * vec3(0.42, 0.44, 0.66);
      ctrl = vec4(0.5, 0.8, 0.4, 1.0);
    } else {
      lit = texture2D(uLit, vUv).rgb;
      shd = texture2D(uShade, vUv).rgb;
      ctrl = texture2D(uCtrl, vUv);
    }
    // shade is cool lacquer (Lacquer to Edge), not blue: keep only a little of the paint's hue
    float sl = dot(shd, vec3(0.2126, 0.7152, 0.0722));
    shd = mix(vec3(sl), shd, 0.45) * 0.85;

    float illum = 0.0;
    float reach = 0.0;
    float kick = 0.0;
    vec3 lc = vec3(0.0);
    vec3 kc = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec3 d = uLP[i] - vW;
      float dist = max(length(d), 1e-3);
      vec3 L = d / dist;
      float att = uLI[i] / (1.0 + dist * dist / (uLR[i] * uLR[i]));
      float ndl = dot(N, L);
      illum += (ndl * 0.5 + 0.5) * att;
      reach += att;
      lc += uLC[i] * att;
      float kk = ndl * att;
      if (kk > kick) { kick = kk; kc = uLC[i]; }
    }
    lc /= max(reach, 1e-4);

    float t = illum + (ctrl.r - 0.5) * 0.34;
    vec2 fc = gl_FragCoord.xy / uPx;
    float hatch = step(0.74, fract((fc.x + fc.y) / 5.0));
    vec3 deep = shd * 0.5 * (1.0 - 0.4 * hatch);
    vec3 col = mix(deep, shd, aaStep(0.3, t));

    vec3 lt = lit * mix(vec3(1.0), lc, 0.5);
    float b2 = aaStep(0.6, t);
    col = mix(col, lt, b2);
    vec2 cell = fract(rot(fc, 0.785) / 4.0) - 0.5;
    float dd = length(cell);
    float rad = clamp((t - 0.62) * 0.75, 0.0, 0.48);
    float aa = fwidth(dd) + 1e-4;
    float dots = (1.0 - smoothstep(rad - aa, rad + aa, dd)) * step(0.001, rad);
    col = mix(col, lt * 1.22 + lc * 0.12 * (0.5 + ctrl.b), dots * b2);

    // the lit edge takes the colour of the light that makes it
    float rim = 1.0 - max(dot(N, V), 0.0);
    float k = aaStep(0.64, rim) * aaStep(0.1, kick) * (0.35 + 0.65 * ctrl.g) * uKickK;
    col = mix(col, kc * 1.2, k);

    // painted steps back into the void where no light reaches (hue kept)
    float v = reach * 1.5 + (ctrl.r - 0.5) * 0.25;
    float vis = 0.12 + 0.88 * (aaStep(0.12, v) + aaStep(0.35, v) + aaStep(0.7, v)) / 3.0;
    col = mix(uVoid, col, vis);

    // the cool fresnel rim on black lacquer: one painted band, always there
    float fr = aaStep(0.72, rim) * uRimK * (0.45 + 0.55 * ctrl.g);
    col = mix(col, uRim, fr);

    gl_FragColor = vec4(col, 0.0);
  }
`;

/** Inverted-hull ink line, constant screen width. */
export const hullVert = /* glsl */ `
  uniform float uW;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal);
    mv.xyz += n * uW * (-mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
export const hullFrag = /* glsl */ `
  uniform vec3 uInk;
  void main() { gl_FragColor = vec4(uInk, 0.0); }
`;

/**
 * Glass, added over the scene: a fresnel edge in the glass's tint, and the lamp's reflection laid in
 * as hard painted streaks (two bands, no gradient), stronger on the side facing the lamp.
 */
export const glassFrag = /* glsl */ `
  ${common}
  uniform vec3 uTint;
  uniform vec3 uLampP;
  uniform vec3 uLampC;
  uniform float uK;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vW);
    vec3 L = normalize(uLampP - vW);
    float f = 1.0 - abs(dot(N, V));
    vec3 col = uTint * (aaStep(0.55, f) * 0.22 + aaStep(0.82, f) * 0.3);
    float sp = max(dot(reflect(-V, N), L), 0.0);
    float lampDist = length(uLampP - vW);
    float near = 1.0 / (1.0 + lampDist * lampDist / 30.0);
    col += uLampC * (aaStep(0.86, sp) * 0.18 + aaStep(0.965, sp) * 0.5) * near * 1.6;
    // facing the lamp, the glass carries a thin wash of it
    col += uLampC * max(dot(N, L), 0.0) * near * 0.05;
    gl_FragColor = vec4(col * uK, 0.0);
  }
`;

/** The lamp: three hard painted rings, hottest at the centre of the disc as seen. */
export const lampFrag = /* glsl */ `
  ${common}
  uniform vec3 uHot;
  uniform vec3 uMid;
  uniform vec3 uEdge;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    vec3 N = normalize(vN);
    vec3 V = normalize(cameraPosition - vW);
    float f = max(dot(N, V), 0.0);
    vec3 col = mix(uEdge, uMid, aaStep(0.45, f));
    col = mix(col, uHot, aaStep(0.78, f));
    gl_FragColor = vec4(col * 1.6, 0.0);
  }
`;

/** Balls: instanced. aCol is the state colour (amber, mint, magenta, Signal), aGlow how lit it is. */
export const ballVert = /* glsl */ `
  attribute vec3 aCol;
  attribute float aGlow;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  varying vec3 vCol;
  varying float vGlow;
  void main() {
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vUv = uv;
    vCol = aCol;
    vGlow = aGlow;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/** The core: the light the ball carries, a hot centre and a coloured body, cut in two bands. */
export const coreFrag = /* glsl */ `
  ${common}
  uniform vec3 uVoid;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  varying vec3 vCol;
  varying float vGlow;
  void main() {
    vec3 N = normalize(vN);
    vec3 V = normalize(cameraPosition - vW);
    float f = max(dot(N, V), 0.0);
    vec3 hot = mix(vCol, vec3(1.0, 0.97, 0.9), 0.55);
    vec3 col = mix(vCol * 0.9, hot, aaStep(0.62, f));
    col = mix(uVoid + vCol * 0.08, col * (0.6 + 1.2 * vGlow), clamp(vGlow * 2.0, 0.0, 1.0));
    gl_FragColor = vec4(col, 0.0);
  }
`;

/**
 * The frosted shell, added over the core: the core's light scattered through the frost, a cool
 * fresnel edge, and the etched key band round the equator, which the frost lights more.
 */
export const shellFrag = /* glsl */ `
  ${common}
  uniform sampler2D uEtch;
  uniform vec3 uRim;
  uniform vec3 uLampP;
  uniform vec3 uLampC;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  varying vec3 vCol;
  varying float vGlow;
  void main() {
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vW);
    float f = 1.0 - max(dot(N, V), 0.0);
    float band = step(0.42, vUv.y) * step(vUv.y, 0.58);
    float etch = band * (1.0 - texture2D(uEtch, vec2(vUv.x * 3.0, (vUv.y - 0.42) / 0.16)).r);
    vec3 col = vCol * (0.1 + 0.22 * vGlow) * (1.0 + 1.6 * etch);
    col += uRim * aaStep(0.7, f) * 0.35;
    vec3 L = normalize(uLampP - vW);
    float sp = max(dot(reflect(-V, N), L), 0.0);
    col += uLampC * aaStep(0.96, sp) * 0.45;
    gl_FragColor = vec4(col, 0.0);
  }
`;

/** Camera-facing quads (instanced): the glow plate and the painted halos share it. */
export const spriteVert = /* glsl */ `
  attribute vec3 aCol;
  attribute vec2 aSize;
  varying vec2 vUv;
  varying vec3 vCol;
  varying float vK;
  void main() {
    vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 w = c + (right * position.x + up * position.y) * aSize.x;
    vUv = uv;
    vCol = aCol;
    vK = aSize.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }
`;
/** Glow plate: colour x strength in rgb, strength in alpha, falling off in three soft steps. */
export const glowFrag = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vCol;
  varying float vK;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float f = 1.0 - smoothstep(0.0, 1.0, r);
    float a = f * f * vK;
    gl_FragColor = vec4(vCol * a, a);
  }
`;
/** Painted halo (gw-halo.webp, a brushed ring): Ember paint added over the scene. */
export const haloFrag = /* glsl */ `
  uniform sampler2D uHalo;
  varying vec2 vUv;
  varying vec3 vCol;
  varying float vK;
  void main() {
    float h = texture2D(uHalo, vUv).r;
    gl_FragColor = vec4(vCol * h * vK, 0.0);
  }
`;

/**
 * The harp's threads: every wire is one thread, lit in its own colour taken from the cross-section of
 * ACR's line (cyan plate, cream core, gold edge, red plate, the magenta strand), so each lane reads as
 * that line pulled apart into threads. A bead of light runs up each thread on twos; a lane at work is
 * brighter. aThr: x = lane (0, 1, 2), y = height up the thread (0 at the foot), z = the thread's phase.
 * uGrow inflates the tube along its normal (0 for the thread itself, a little for its glow).
 */
export const threadVert = /* glsl */ `
  attribute vec3 aCol;
  attribute vec3 aThr;
  uniform float uGrow;
  varying vec3 vW;
  varying vec3 vN;
  varying vec3 vCol;
  varying vec3 vThr;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(transpose(inverse(modelMatrix))) * normal);
    w.xyz += vN * uGrow;
    vW = w.xyz;
    vCol = aCol;
    vThr = aThr;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const threadLight = /* glsl */ `
  uniform float uTick;
  uniform vec3 uBusy;
  uniform float uK;
  varying vec3 vW;
  varying vec3 vN;
  varying vec3 vCol;
  varying vec3 vThr;
  float busyOf(float lane) { return lane < 0.5 ? uBusy.x : lane < 1.5 ? uBusy.y : uBusy.z; }
  // the bead: a short bright run climbing the thread, one thread after another
  float beadOf() {
    float h = fract(uTick * 0.016 + vThr.z);
    return 1.0 - smoothstep(0.0, 0.07, abs(vThr.y - h));
  }
`;
export const threadFrag = /* glsl */ `
  ${threadLight}
  uniform vec3 uHot;
  void main() {
    float f = abs(dot(normalize(vN), normalize(cameraPosition - vW)));
    float busy = busyOf(vThr.x);
    float bead = beadOf();
    // the hot core faces the eye, as on ACR's line; the colour is the thread's own
    vec3 col = mix(vCol, uHot, smoothstep(0.7, 1.0, f) * 0.4 + bead * 0.55);
    gl_FragColor = vec4(col * (uK + busy * 0.5 + bead * 0.6), 0.0);
  }
`;
/** The threads' light in the glow plate: soft across the inflated tube, stronger where a bead runs. */
export const threadGlowFrag = /* glsl */ `
  ${threadLight}
  uniform float uGlowK;
  void main() {
    float f = max(dot(normalize(vN), normalize(cameraPosition - vW)), 0.0);
    // kept low: a few dots along the thread, never enough to break the line into beads
    float a = f * f * uK * uGlowK * (1.0 + busyOf(vThr.x) * 0.9 + beadOf() * 1.6);
    gl_FragColor = vec4(vCol * a, a);
  }
`;

/** Haze cards: the lamp's light in the air, a few per cent of Amber, soft at the edges and the end. */
export const hazeVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
export const hazeFrag = /* glsl */ `
  uniform vec3 uCol;
  uniform float uK;
  varying vec2 vUv;
  void main() {
    float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
    float along = (1.0 - vUv.y) * smoothstep(0.0, 0.08, vUv.y);
    float a = smoothstep(0.0, 0.7, across) * along;
    gl_FragColor = vec4(uCol * a * uK, 0.0);
  }
`;

export const postVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/**
 * The finish: the Mint and Magenta plates drift out of register on what moves (and with the view's
 * turn), the glow plate prints as halftone dots in each light's own colour, then paper grain.
 */
export const finishFrag = /* glsl */ `
  ${common}
  uniform sampler2D tScene;
  uniform sampler2D tGlow;
  uniform vec2 uRes;
  uniform vec2 uFocus;
  uniform float uPx;
  uniform float uMis;
  uniform float uSpeed;
  uniform vec3 uPlateA;
  uniform vec3 uPlateB;
  uniform vec3 uVoid;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  vec3 toSRGB(vec3 c) {
    c = max(c, 0.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }

  void main() {
    vec2 px = 1.0 / uRes;
    vec2 d = (vUv - uFocus) * vec2(uRes.x / uRes.y, 1.0);
    float m = min(smoothstep(0.16, 0.8, length(d)) * uMis + uSpeed * 3.0, 2.0 + uSpeed * 3.0) * uPx;
    vec2 off = normalize(vec2(0.86, -0.5)) * m * px;

    vec3 c0 = texture2D(tScene, vUv).rgb;
    float l0 = lum(c0);
    float la = lum(texture2D(tScene, vUv + off).rgb);
    float lb = lum(texture2D(tScene, vUv - off).rgb);
    vec3 col = c0;
    col += uPlateA * max(la - l0, 0.0) * 0.55;
    col += uPlateB * max(lb - l0, 0.0) * 0.55;

    // the glow plate as halftone: a 45 degree screen, each dot in its light's colour
    float cellPx = 5.0 * uPx;
    vec2 p = rot(gl_FragCoord.xy, 0.785) / cellPx;
    vec2 cc = floor(p) + 0.5;
    vec2 cuv = rot(cc * cellPx, -0.785) * px;
    vec4 g = texture2D(tGlow, cuv);
    float a = clamp(g.a, 0.0, 1.0);
    vec3 gc = g.rgb / max(g.a, 1e-3);
    float dist = length(p - cc);
    float rad = 0.66 * sqrt(a);
    float aa = fwidth(dist) + 1e-4;
    float dotm = (1.0 - smoothstep(rad - aa, rad + aa, dist)) * step(0.05, a);
    col = mix(col, max(col, gc * (0.5 + 0.7 * a)), dotm);
    // under the dots, the faintest even wash of the same light, so a glow is never a hole
    col += texture2D(tGlow, vUv).rgb * 0.06;

    vec3 s = toSRGB(col);
    vec2 q = floor(gl_FragCoord.xy / uPx);
    float grain = hash(q) - 0.5;
    float fibre = vnoise(q * vec2(0.9, 0.08)) - 0.5;
    float mott = vnoise(gl_FragCoord.xy / (uPx * 160.0)) - 0.5;
    float dark = 1.0 - smoothstep(0.0, 0.35, lum(s));
    s += (grain * 0.02 + fibre * 0.01 + mott * 0.018) * dark;
    s *= 1.0 + grain * 0.05 * (1.0 - dark);
    gl_FragColor = vec4(s, 1.0);
  }
`;
