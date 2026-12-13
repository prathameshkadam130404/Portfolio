/**
 * GLSL for the Lit Spiral look test (docs/3D-JOURNEYS.md section 9).
 *
 * Render-target convention: every opaque surface writes alpha 0. Glow geometry
 * adds into alpha only, so after the scene pass the alpha channel is a glow plate
 * that the post pass turns into halftone dots (glows are dots, never blur).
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

export const toonVert = /* glsl */ `
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(transpose(inverse(modelMatrix))) * normal);
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/**
 * Painted toon surface lit by points sampled on the spiral.
 * Bands: deep shade (hatched) / shade map / lit map (dots in the light).
 * Control map: R threshold bias (brush-warped terminator), G kicker mask, B gloss.
 */
export const toonFrag = /* glsl */ `
  ${common}
  uniform sampler2D uLit;
  uniform sampler2D uShade;
  uniform sampler2D uCtrl;
  uniform float uFlat;
  uniform vec3 uColor;
  uniform vec3 uLP[4];
  uniform float uLI[4];
  uniform vec3 uLightCol;
  uniform vec3 uVoid;
  uniform float uReach;
  uniform float uPx;
  uniform vec3 uSunDir;
  uniform vec3 uSunCol;
  uniform float uSun;
  uniform float uAmb;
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
      shd = uColor * vec3(0.5, 0.46, 0.78);
      ctrl = vec4(0.5, 0.7, 0.3, 1.0);
    } else {
      lit = texture2D(uLit, vUv).rgb;
      shd = texture2D(uShade, vUv).rgb;
      ctrl = texture2D(uCtrl, vUv);
    }

    float illum = 0.0;
    float reach = 0.0;
    float kick = 0.0;
    for (int i = 0; i < 4; i++) {
      vec3 d = uLP[i] - vW;
      float dist = max(length(d), 1e-3);
      vec3 L = d / dist;
      float att = uLI[i] / (1.0 + dist * dist / (uReach * uReach));
      float ndl = dot(N, L);
      illum += (ndl * 0.5 + 0.5) * att;      // half-Lambert: the shade side still reads
      reach += att;
      kick = max(kick, ndl * att);
    }
    // sky fill: the painted shade shows instead of sinking to the void (off unless uAmb > 0)
    illum += uAmb * (N.y * 0.3 + 0.7);
    reach += uAmb;

    // the terminator is a brush edge, not a line: bias it by the painted control map
    float t = illum + (ctrl.r - 0.5) * 0.34;
    vec2 fc = gl_FragCoord.xy / uPx;

    // shade is lines: diagonal hatching in the deepest band
    float hatch = step(0.74, fract((fc.x + fc.y) / 5.0));
    vec3 deep = shd * 0.5 * (1.0 - 0.4 * hatch);
    vec3 col = mix(deep, shd, aaStep(0.3, t));

    // light is dots: Ben-Day screen at 45 degrees, dot radius grows with the light
    vec3 lt = lit * mix(vec3(1.0), uLightCol, 0.3);
    float b2 = aaStep(0.6, t);
    col = mix(col, lt, b2);
    vec2 cell = fract(rot(fc, 0.785) / 4.0) - 0.5;
    float dd = length(cell);
    float rad = clamp((t - 0.62) * 0.75, 0.0, 0.48);
    float aa = fwidth(dd) + 1e-4;
    float dots = (1.0 - smoothstep(rad - aa, rad + aa, dd)) * step(0.001, rad);
    col = mix(col, lt * 1.22 + uLightCol * 0.12 * (0.5 + ctrl.b), dots * b2);

    // kicker: a light-coloured line on silhouette edges that face the line
    float rim = 1.0 - max(dot(N, V), 0.0);
    float k = aaStep(0.64, rim) * aaStep(0.1, kick) * (0.35 + 0.65 * ctrl.g);
    col = mix(col, uLightCol * 1.25, k);

    // what the line does not reach sinks back into the void in painted steps (hue kept)
    float v = reach * 1.5 + (ctrl.r - 0.5) * 0.25;
    float vis = 0.16 + 0.84 * (aaStep(0.12, v) + aaStep(0.35, v) + aaStep(0.7, v)) / 3.0;
    col = mix(uVoid, col, vis);

    // a low sun behind the set rims the edges that face it, lit or not (off unless uSun > 0)
    float sk = aaStep(0.5, rim) * aaStep(0.2, dot(N, uSunDir)) * uSun;
    col = mix(col, uSunCol, sk);

    gl_FragColor = vec4(col, 0.0);
  }
`;

/** Inverted hull: constant screen width ink line. */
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

/** Tubes along the spiral: uv.x runs 0..1 along the curve. */
export const tubeVert = /* glsl */ `
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/** The lit line, behind the head: two flat bands (hot core facing the eye, gold edge). */
export const litFrag = /* glsl */ `
  ${common}
  uniform float uHead;
  uniform float uFrom; // optional: lit only from here to the head (unset = 0, the whole way)
  uniform vec3 uCore;
  uniform vec3 uEdge;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    if (vUv.x > uHead || vUv.x < uFrom) discard;
    float f = dot(normalize(vN), normalize(cameraPosition - vW));
    gl_FragColor = vec4(mix(uEdge, uCore, aaStep(0.55, f)), 0.0);
  }
`;

/** The pencil line, ahead of the head: graphite that skips on the paper tooth. */
export const pencilFrag = /* glsl */ `
  uniform float uHead;
  uniform vec3 uGraphite;
  varying vec2 vUv;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    if (vUv.x < uHead) discard;
    float s = floor(vUv.x * 1400.0);
    if (hash(s) < 0.16) discard;
    gl_FragColor = vec4(uGraphite * (0.7 + 0.6 * hash(s + 7.0)), 0.0);
  }
`;

/** Glow geometry: writes intensity into alpha only (see CustomBlending in main.ts). */
export const glowFrag = /* glsl */ `
  uniform float uHead;
  uniform float uGlow;
  uniform float uTail;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    if (uTail > 0.0 && vUv.x > uHead) discard;
    float f = max(dot(normalize(vN), normalize(cameraPosition - vW)), 0.0);
    float fall = uTail > 0.0 ? mix(0.4, 1.0, smoothstep(uHead - uTail, uHead, vUv.x)) : 1.0;
    gl_FragColor = vec4(0.0, 0.0, 0.0, f * f * uGlow * fall);
  }
`;

/** Flat unlit colour (speed lines, the nib). */
export const flatVert = /* glsl */ `
  void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
export const flatFrag = /* glsl */ `
  uniform vec3 uColor;
  void main() { gl_FragColor = vec4(uColor, 0.0); }
`;

/** Kirby dots: energy drawn as dark cores ringed with light. */
export const burstVert = /* glsl */ `
  attribute float aSize;
  uniform float uScale;
  uniform float uPx;
  uniform float uH;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale * uPx * uH / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
export const burstFrag = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uVoid;
  uniform float uCore;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float aa = fwidth(d) + 1e-4;
    if (d > 1.0 + aa) discard;
    float ring = smoothstep(uCore - aa, uCore + aa, d);
    gl_FragColor = vec4(mix(uVoid, uColor, ring), 0.0);
  }
`;

export const postVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/**
 * Post: misregistered plates (zero on the traveller, growing away from it),
 * halftone glow from the alpha plate, then printed-paper grain in display space.
 */
export const postFrag = /* glsl */ `
  ${common}
  uniform sampler2D tScene;
  uniform vec2 uRes;
  uniform vec2 uFocus;
  uniform float uPx;
  uniform float uMis;
  uniform vec3 uGlowCol;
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

  void main() {
    vec2 px = 1.0 / uRes;
    vec2 d = (vUv - uFocus) * vec2(uRes.x / uRes.y, 1.0);
    float m = smoothstep(0.14, 0.75, length(d)) * uMis;
    vec2 off = normalize(vec2(0.86, -0.5)) * m * px;

    vec4 c = texture2D(tScene, vUv);
    vec3 col = vec3(texture2D(tScene, vUv + off).r, c.g, texture2D(tScene, vUv - off).b);

    // glow plate -> halftone dots on a 45 degree screen, sampled at each cell centre
    float cellPx = 6.0 * uPx;
    vec2 p = rot(gl_FragCoord.xy, 0.785) / cellPx;
    vec2 cc = floor(p) + 0.5;
    vec2 cuv = rot(cc * cellPx, -0.785) * px;
    float g = clamp(texture2D(tScene, cuv + off * 0.6).a, 0.0, 1.0);
    float dist = length(p - cc);
    float rad = 0.62 * g;
    float aa = fwidth(dist) + 1e-4;
    float dotm = (1.0 - smoothstep(rad - aa, rad + aa, dist)) * step(0.025, g);
    col = mix(col, max(col, uGlowCol * (0.45 + 0.55 * g)), dotm);

    // printed paper, in display space so the tooth is the same on dark and light
    vec3 s = toSRGB(col);
    vec2 q = floor(gl_FragCoord.xy / uPx);
    float grain = hash(q) - 0.5;
    float fibre = vnoise(q * vec2(0.9, 0.08)) - 0.5;
    float mott = vnoise(gl_FragCoord.xy / (uPx * 160.0)) - 0.5;
    float dark = 1.0 - smoothstep(0.0, 0.35, dot(s, vec3(0.3, 0.55, 0.15)));
    s += (grain * 0.022 + fibre * 0.012 + mott * 0.02) * dark;
    s *= 1.0 + grain * 0.05 * (1.0 - dark);
    gl_FragColor = vec4(s, 1.0);
  }
`;

/** Paint laid flat on the ground (taxiway lines): lit from uFrom to the head, darker worn edges. */
export const paintFrag = /* glsl */ `
  uniform float uHead;
  uniform float uFrom;
  uniform vec3 uCore;
  uniform vec3 uEdge;
  varying vec2 vUv;
  void main() {
    if (vUv.x > uHead || vUv.x < uFrom) discard;
    float e = abs(vUv.y - 0.5) * 2.0;
    gl_FragColor = vec4(mix(uCore, uEdge, step(0.72, e)), 0.0);
  }
`;

/** Inset lamps as point sprites, hidden until the head has passed them; world-sized, never under uMin px. */
export const studVert = /* glsl */ `
  attribute float aT;
  uniform float uHead;
  uniform float uFrom;
  uniform float uSize;
  uniform float uMin;
  uniform float uPx;
  uniform float uH;
  uniform float uLen;
  uniform float uLead;
  uniform float uStop;
  uniform float uTime;
  varying float vK;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float d = (aT - uHead) * uLen; // world units ahead of the head (negative: behind)
    float k = 0.0;
    if (aT >= uFrom) {
      if (d <= 0.0) {
        k = 1.0 + 1.4 * exp(d * 1.3); // just passed: the lamp pops, then settles
      } else if (d < uLead && aT < uStop) {
        // follow the greens: the way ahead is lit, a pulse running forward along it
        float pulse = 1.0 - smoothstep(0.0, 0.2, fract(d * 0.22 - uTime * 1.5));
        k = (0.45 + 0.95 * pulse) * (1.0 - smoothstep(0.65, 1.0, d / uLead));
      }
    }
    vK = k;
    gl_PointSize = k > 0.01 ? clamp(uSize * k * uH / -mv.z, uMin, uMin * 11.0) * uPx : 0.0; // capped: a lamp at the lens stays a lamp
  }
`;
export const studCoreFrag = /* glsl */ `
  uniform vec3 uColor;
  varying float vK;
  void main() {
    if (length(gl_PointCoord - 0.5) > 0.5) discard;
    gl_FragColor = vec4(uColor * (0.8 + 0.3 * vK), 0.0);
  }
`;
export const studGlowFrag = /* glsl */ `
  uniform float uGlow;
  varying float vK;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float f = 1.0 - d;
    gl_FragColor = vec4(0.0, 0.0, 0.0, f * f * uGlow * min(vK, 1.8));
  }
`;
