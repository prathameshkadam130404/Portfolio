/**
 * GLSL for the Night Studio (docs/3D-JOURNEYS.md section 18).
 *
 * Nothing in the studio is lit from outside: every light is one of the projects' own objects (a stroke,
 * a word, a lamp, a card). Up to 12 of them at a time light the painted surfaces near them, each in its
 * own colour. Surfaces carry painted lit and shade maps (./paint.ts); where no light reaches they are the
 * void. Lights draw themselves flat (core and edge) and add their halo to a separate light plate on layer
 * 1, which the post pass turns into halftone dots of the light's own colour: glow is dots, never blur.
 */

const lib = /* glsl */ `
  float aaStep(float e, float x) {
    float w = fwidth(x) * 0.75 + 1e-4;
    return smoothstep(e - w, e + w, x);
  }
  vec2 rot(vec2 v, float a) {
    float c = cos(a), s = sin(a);
    return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
  }
  float hash1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

/**
 * Shared vertex stage. A part that jumped since the last drawing is smeared: the side that trails the
 * motion is pulled back toward where the part was (uSmear: world offset to the old place; uSmearC:
 * the part's centre). Zero most of the time, one frame after a jump.
 */
export const paintVert = /* glsl */ `
  uniform vec3 uSmear;
  uniform vec3 uSmearC;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(transpose(inverse(modelMatrix))) * normal);
    float sl = length(uSmear);
    if (sl > 1e-4) {
      vec3 sd = uSmear / sl;
      vec3 fromC = w.xyz - uSmearC;
      float k = smoothstep(-0.15, 0.85, dot(normalize(fromC + sd * 1e-3), sd));
      w.xyz += uSmear * k;
    }
    vW = w.xyz;
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/**
 * Painted surface lit only by the projects' lights.
 * Bands: deep shade (hatched) / shade paint / lit paint (Ben-Day dots where the light is strongest).
 * The lit paint takes the colour of the light that reaches it; the shade paint keeps its own cool hue
 * with a little of that colour bounced in; with distance it steps down into the void in three planes.
 * Control map: R terminator bias (the brush edge), G kicker mask, B gloss.
 */
export const paintFrag = /* glsl */ `
  ${lib}
  uniform sampler2D uLit;
  uniform sampler2D uShade;
  uniform sampler2D uCtrl;
  uniform vec2 uRep;
  uniform float uSwap;
  uniform vec3 uLP[12];
  uniform vec3 uLC[12];
  uniform vec3 uVoid;
  uniform float uReach;
  uniform float uPx;
  uniform float uBoil;
  uniform float uGain;
  // the newspaper page: printed words, lit by their weight as the page is read
  uniform sampler2D uEmit;
  uniform float uEmitOn;
  uniform float uRead;
  uniform float uRing;
  uniform vec3 uWordCol;
  uniform vec3 uRingCol;
  uniform vec3 uInkCol;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;

  void main() {
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vW);
    vec2 uv = (uSwap > 0.5 ? vUv.yx : vUv) * uRep;
    vec3 lit = texture2D(uLit, uv).rgb;
    vec3 shd = texture2D(uShade, uv).rgb;
    // the brush edge boils on threes: the control map is read at one of three offsets
    vec4 ctrl = texture2D(uCtrl, uv + vec2(0.37, 0.21) * uBoil);

    vec3 Lsum = vec3(0.0);
    float illum = 0.0;
    float reach = 0.0;
    float kick = 0.0;
    for (int i = 0; i < 12; i++) {
      vec3 lc = uLC[i];
      float I = max(lc.r, max(lc.g, lc.b));
      if (I <= 0.0) continue;
      vec3 d = uLP[i] - vW;
      float dist = max(length(d), 1e-3);
      vec3 L = d / dist;
      // a pool, not a wash: inverse-square near the light, cut off within three reaches
      float att = 1.0 / (1.0 + dist * dist / (uReach * uReach)) * (1.0 - smoothstep(uReach * 1.5, uReach * 3.0, dist));
      float ndl = dot(N, L);
      float w = (ndl * 0.5 + 0.5) * att;
      illum += w * I;
      reach += att * I;
      Lsum += lc * w;
      kick = max(kick, ndl * att * I);
    }
    illum *= uGain;
    reach *= uGain;
    vec3 hue = Lsum / max(max(Lsum.r, max(Lsum.g, Lsum.b)), 1e-4);

    float t = illum + (ctrl.r - 0.5) * 0.3;
    vec2 fc = gl_FragCoord.xy / uPx;

    // shade is lines: diagonal hatching in the deepest band; the shade keeps its painted hue
    vec3 shade = shd * mix(vec3(1.0), hue, 0.22);
    float hatch = step(0.72, fract((fc.x + fc.y) / 5.0));
    vec3 deep = shade * 0.5 * (1.0 - 0.45 * hatch);
    vec3 col = mix(deep, shade, aaStep(0.2, t));

    // the lit paint takes the colour of the light on it
    vec3 lt = lit * mix(vec3(1.0), hue, 0.5) * 1.08;
    float b2 = aaStep(0.52, t);
    col = mix(col, lt, b2);
    // light is dots: a Ben-Day screen where the light is strongest
    vec2 cell = fract(rot(fc, 0.785) / 4.0) - 0.5;
    float dd = length(cell);
    float rad = clamp((t - 0.9) * 0.55, 0.0, 0.46);
    float aa = fwidth(dd) + 1e-4;
    float dots = (1.0 - smoothstep(rad - aa, rad + aa, dd)) * step(0.001, rad);
    col = mix(col, lt * 1.25 + hue * 0.12 * (0.4 + ctrl.b), dots * b2);

    // kicker: an edge facing a light takes its colour
    float rim = 1.0 - max(dot(N, V), 0.0);
    // only on rims that turn (rods, rings, rounded ends) or on the painted bevels: never a flat top seen low
    float curv = clamp(length(fwidth(N)) * 8.0, 0.0, 1.0);
    float k = aaStep(0.76, rim) * aaStep(0.12, kick) * max(curv, aaStep(0.97, ctrl.g));
    col = mix(col, hue * 1.15, k);

    // gloss: a painted glint where the light is strong (brass, enamel)
    float gl = aaStep(0.78, ctrl.b) * aaStep(0.85, t);
    col = mix(col, mix(lt, hue, 0.5) * 1.35, gl * 0.6);

    // the printed page: ink words, and each word's own light once it is read
    if (uEmitOn > 0.5) {
      vec4 e = texture2D(uEmit, vUv);
      col = mix(col, uInkCol * (0.4 + 0.6 * b2), e.r * 0.9);
      float row = 1.0 - vUv.y;
      float isRead = step(row, uRead);
      float lev = (step(0.3, e.g) + step(0.58, e.g) + step(0.82, e.g)) / 3.0;
      col = mix(col, uWordCol * (0.35 + 0.75 * lev), e.r * isRead * step(0.01, lev));
      col = mix(col, uRingCol, e.b * step(row, uRing));
      reach += e.r * isRead * lev * 3.0 + e.b * step(row, uRing) * 3.0;
    }

    // what no light reaches is the void, in painted steps (hue kept, never a smooth fall)
    float v = reach * 1.3 + (ctrl.r - 0.5) * 0.18;
    float vis = (aaStep(0.07, v) + aaStep(0.22, v) + aaStep(0.55, v)) / 3.0;
    col = mix(uVoid, col, vis);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * A light: flat core and edge, nothing else. uMode 0: a ribbon (across uv.y); 1: a bead (by facing);
 * 2: a panel (by distance from its border); 3: a disc (by radius). uHead and uFrom reveal it along uv.x (the order it is drawn).
 */
export const emitFrag = /* glsl */ `
  ${lib}
  uniform vec3 uCore;
  uniform vec3 uEdge;
  uniform float uHead;
  uniform float uFrom;
  uniform float uLevel;
  uniform float uBand;
  uniform float uMode;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    if (uLevel <= 0.0 || vUv.x > uHead || vUv.x < uFrom) discard;
    float a;
    if (uMode < 0.5) a = abs(vUv.y - 0.5) * 2.0;
    else if (uMode < 1.5) a = 1.0 - max(dot(normalize(vN), normalize(cameraPosition - vW)), 0.0);
    else if (uMode < 2.5) a = max(abs(vUv.x * 2.0 - 1.0), abs(vUv.y * 2.0 - 1.0));
    else a = length(vUv * 2.0 - 1.0);
    vec3 col = mix(uCore, uEdge, aaStep(uBand, a));
    gl_FragColor = vec4(col * uLevel, 1.0);
  }
`;

/**
 * A light's halo, into the light plate (layer 1): colour x strength in rgb, strength in alpha. uFlick (shared)
 * boils every halo on threes.
 */
export const haloFrag = /* glsl */ `
  uniform vec3 uColor;
  uniform float uGlow;
  uniform float uHead;
  uniform float uFrom;
  uniform float uMode;
  uniform float uFlick;
  uniform float uLevel;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    if (uGlow <= 0.0 || uLevel <= 0.0 || vUv.x > uHead || vUv.x < uFrom) discard;
    float k;
    if (uMode < 0.5) {
      k = 1.0 - abs(vUv.y - 0.5) * 2.0;
    } else if (uMode < 1.5) {
      k = max(dot(normalize(vN), normalize(cameraPosition - vW)), 0.0);
    } else if (uMode < 2.5) {
      k = 1.0 - max(abs(vUv.x * 2.0 - 1.0), abs(vUv.y * 2.0 - 1.0));
    } else {
      k = max(0.0, 1.0 - length(vUv * 2.0 - 1.0));
    }
    k = k * k * uGlow * uFlick * uLevel;
    gl_FragColor = vec4(uColor * k, k);
  }
`;

/** The page's halo: the words' weight, spread, read from the top. */
export const pageHaloFrag = /* glsl */ `
  uniform sampler2D uHalo;
  uniform float uRead;
  uniform vec3 uColor;
  uniform float uGlow;
  uniform float uFlick;
  varying vec2 vUv;
  void main() {
    float row = 1.0 - vUv.y;
    float h = texture2D(uHalo, vUv).r * step(row, uRead + 0.015) * uGlow * uFlick;
    if (h <= 0.002) discard;
    gl_FragColor = vec4(uColor * h, h);
  }
`;

/** Lamp beads as point sprites: aIdx below uCount is lit (core, edge), the rest are dark glass. */
export const lampVert = /* glsl */ `
  attribute float aIdx;
  uniform float uSize;
  uniform float uPx;
  uniform float uH;
  varying float vIdx;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = max(2.0 * uPx, uSize * uPx * uH / -mv.z);
    vIdx = aIdx;
    gl_Position = projectionMatrix * mv;
  }
`;
export const lampFrag = /* glsl */ `
  uniform float uCount;
  uniform vec3 uCore;
  uniform vec3 uEdge;
  uniform vec3 uDark;
  varying float vIdx;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float aa = fwidth(d) + 1e-4;
    if (d > 1.0 + aa) discard;
    float on = step(vIdx + 0.5, uCount);
    vec3 col = on > 0.5 ? mix(uCore, uEdge, smoothstep(0.5 - aa, 0.5 + aa, d)) : uDark * (1.0 - 0.5 * step(0.62, d));
    gl_FragColor = vec4(col, 1.0);
  }
`;
export const lampHaloFrag = /* glsl */ `
  uniform float uCount;
  uniform vec3 uColor;
  uniform float uGlow;
  uniform float uFlick;
  varying float vIdx;
  void main() {
    if (vIdx + 0.5 > uCount) discard;
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float k = (1.0 - d) * (1.0 - d) * uGlow * uFlick;
    gl_FragColor = vec4(uColor * k, k);
  }
`;

/**
 * Pencil: the studio sketched before any light. Each segment has its place in the drawing (aOrder);
 * the invisible pencil has drawn up to uDraw. The lines boil on twos (uBoilT: a new nudge per drawing).
 */
export const sketchVert = /* glsl */ `
  attribute float aOrder;
  uniform float uBoilT;
  uniform vec2 uRes;
  uniform float uPx;
  varying float vOrder;
  void main() {
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec3 q = position * 13.1 + vec3(uBoilT * 7.7);
    float h1 = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float h2 = fract(sin(dot(q, vec3(39.346, 11.135, 83.155))) * 43758.5453);
    p.xy += (vec2(h1, h2) - 0.5) * (2.4 * uPx / uRes) * p.w * step(0.5, uBoilT);
    vOrder = aOrder;
    gl_Position = p;
  }
`;
export const sketchFrag = /* glsl */ `
  uniform float uDraw;
  uniform vec3 uGraphite;
  varying float vOrder;
  void main() {
    if (vOrder > uDraw) discard;
    gl_FragColor = vec4(uGraphite, 1.0);
  }
`;

/** The pencil guide line on the floor: graphite that skips on the tooth, drawn up to uDraw. */
export const guideFrag = /* glsl */ `
  uniform float uDraw;
  uniform vec3 uGraphite;
  varying vec2 vUv;
  float h(float n) { return fract(sin(n * 91.345) * 47453.5453); }
  void main() {
    if (vUv.x > uDraw) discard;
    float a = abs(vUv.y - 0.5) * 2.0;
    if (a > 0.55 + 0.45 * h(floor(vUv.x * 2400.0))) discard;
    float skip = step(0.28, h(floor(vUv.x * 900.0) + 3.0));
    if (skip < 0.5 && a > 0.2) discard;
    gl_FragColor = vec4(uGraphite * (0.75 + 0.5 * h(floor(vUv.x * 5000.0))), 1.0);
  }
`;

/**
 * Post: misregistered plates (zero at the focus, growing away from it), the light plate as halftone dots
 * in each light's own colour, one inverted frame on an impact, then printed-paper grain.
 */
export const postFrag = /* glsl */ `
  ${lib}
  uniform sampler2D tScene;
  uniform sampler2D tGlow;
  uniform vec2 uRes;
  uniform vec2 uFocus;
  uniform float uPx;
  uniform float uMis;
  uniform float uImpact;
  uniform vec3 uCoreCol;
  uniform vec3 uVoidCol;
  varying vec2 vUv;

  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash1(i), hash1(i + vec2(1, 0)), u.x), mix(hash1(i + vec2(0, 1)), hash1(i + vec2(1, 1)), u.x), u.y);
  }
  vec3 toSRGB(vec3 c) {
    c = max(c, 0.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }

  void main() {
    vec2 px = 1.0 / uRes;
    vec2 d = (vUv - uFocus) * vec2(uRes.x / uRes.y, 1.0);
    float m = smoothstep(0.14, 0.75, length(d)) * uMis;
    vec2 off = normalize(vec2(0.86, -0.5)) * m * px;

    vec4 c = texture2D(tScene, vUv);
    vec3 col = vec3(texture2D(tScene, vUv + off).r, c.g, texture2D(tScene, vUv - off).b);
    col += uVoidCol * (1.0 - clamp(c.a, 0.0, 1.0)); // where nothing was drawn, the room's black

    // the light plate -> halftone dots on a 45 degree screen, each in its light's colour
    float cellPx = 6.0 * uPx;
    vec2 p = rot(gl_FragCoord.xy, 0.785) / cellPx;
    vec2 cc = floor(p) + 0.5;
    vec2 cuv = rot(cc * cellPx, -0.785) * px;
    vec4 g4 = texture2D(tGlow, cuv + off * 0.6);
    float g = clamp(g4.a, 0.0, 1.0);
    vec3 gh = g4.rgb / max(g4.a, 1e-3);
    float dist = length(p - cc);
    float rad = 0.64 * sqrt(g);
    float aa = fwidth(dist) + 1e-4;
    float dotm = (1.0 - smoothstep(rad - aa, rad + aa, dist)) * step(0.03, g);
    col = mix(col, max(col, gh * (0.55 + 0.5 * g)), dotm);

    // an impact: one drawing in two flat colours, the light gone black and the dark gone light
    if (uImpact > 0.5) {
      float l = dot(col, vec3(0.3, 0.55, 0.15));
      col = mix(uCoreCol, uVoidCol, step(0.06, l));
    }

    vec3 s = toSRGB(col);
    vec2 q = floor(gl_FragCoord.xy / uPx);
    float grain = hash1(q) - 0.5;
    float fibre = vnoise(q * vec2(0.9, 0.08)) - 0.5;
    float mott = vnoise(gl_FragCoord.xy / (uPx * 160.0)) - 0.5;
    float dark = 1.0 - smoothstep(0.0, 0.35, dot(s, vec3(0.3, 0.55, 0.15)));
    s += (grain * 0.02 + fibre * 0.01 + mott * 0.016) * dark;
    s *= 1.0 + grain * 0.05 * (1.0 - dark);
    gl_FragColor = vec4(s, 1.0);
  }
`;
