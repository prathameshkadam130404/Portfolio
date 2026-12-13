/**
 * Governor world (docs/3D-JOURNEYS.md section 16): the night line, drawn in mezzotint.
 *
 * A mezzotint plate is rocked until it would print solid velvet black, and the picture is scraped and
 * burnished out of it, dark to light. So every surface here starts as plate black and is worked up only
 * where a light reaches it: the headlamp (all the model can see: its context), the backlit quota clock
 * once the gauge is on, the signal lamps, the lamp in the signal box. Tone is grained by the rocked
 * ground in the darks and half-tones, smooth where fully burnished, with scraper strokes between. The
 * signal lamps are the only colour: their light tints what it falls on (colour wiped into the plate),
 * and their halos are scraped out of the ground around them rather than blurred.
 *
 * Colours are linear and every surface writes alpha 0; the finish pass converts to display values.
 * Halos and the headlamp beam add light directly (additive blending), so their colour survives.
 */

const common = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  vec2 rot(vec2 v, float a) {
    float c = cos(a), s = sin(a);
    return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
  }
  float aaStep(float e, float x) {
    float w = fwidth(x) * 0.75 + 1e-4;
    return smoothstep(e - w, e + w, x);
  }
  /** A line of half-width w (in the units of d), antialiased by the screen rate of d. */
  float aaLine(float d, float w) {
    float a = fwidth(d) + 1e-5;
    return 1.0 - smoothstep(w - a, w + a, abs(d));
  }
  /** The rocked ground: the rocker's rows of pits crossed at three angles over a fine stipple (mean ~0.5). */
  float rocker(vec2 fc) {
    float g = vnoise(rot(fc, 0.35) * vec2(1.0, 0.26));
    g += vnoise(rot(fc, 1.42) * vec2(1.0, 0.26) + 17.0);
    g += vnoise(rot(fc, 2.47) * vec2(1.0, 0.26) + 41.0);
    return mix(g / 3.0, hash(floor(fc)), 0.42);
  }
  uniform vec3 uRamp[5];
  /** Plate black, rocked plate, burr, half-burnished, burnished paper: the tones of the print. */
  vec3 ramp(float t) {
    if (t < 0.1) return mix(uRamp[0], uRamp[1], t / 0.1);
    if (t < 0.3) return mix(uRamp[1], uRamp[2], (t - 0.1) / 0.2);
    if (t < 0.62) return mix(uRamp[2], uRamp[3], (t - 0.3) / 0.32);
    return mix(uRamp[3], uRamp[4], clamp((t - 0.62) / 0.38, 0.0, 1.0));
  }
  /** Light (linear luminance) to printed tone, grained by the rocked ground and the scraper's strokes. */
  float printTone(float lum, vec2 fc, float rough) {
    float t = 1.0 - exp(-lum * 2.3);
    float amp = (0.03 + 0.62 * t * (1.0 - t)) * rough;
    float g = (rocker(fc) - 0.5) * 2.0;
    float ang = 0.5 + 1.4 * vnoise(fc / 380.0);
    float strokes = (vnoise(rot(fc, ang) * vec2(0.035, 0.85)) - 0.5) * smoothstep(0.42, 0.75, t) * (1.0 - smoothstep(0.88, 1.0, t));
    return clamp(t + g * amp + strokes * 0.16 * rough, 0.0, 1.0);
  }
`;

/** Shared by every surface (instancing for the sleepers). */
export const surfVert = /* glsl */ `
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
      m = m * instanceMatrix;
    #endif
    vec4 w = m * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(m) * normal);
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/**
 * Every surface of the world. Lights: the headlamp (a spot along the line), up to NL lamps (signals,
 * the box, the coaches; each can face one way, as a signal lamp does), and the dial, a backlit face that
 * lights what stands round it and rims the edges that face it. Patterns: 1 register page, 2 brick,
 * 3 the dial's face, 4 the ground, 5 ballast. A part of the line (rails, ballast) is worked up behind
 * the head (uTrail) and only scored ahead of it (uScored).
 */
export const surfFrag = /* glsl */ `
  ${common}
  uniform float uPx;
  uniform vec3 uHL[3]; // headlamp: position, direction, (power, cos inner, cos outer)
  uniform vec3 uLP[NL];
  uniform vec3 uLC[NL];
  uniform vec3 uLF[NL];
  uniform vec4 uDialL; // dial light: power, radius, height
  uniform vec3 uTint;
  uniform float uAlb;
  uniform float uGloss;
  uniform float uShine;
  uniform float uRough;
  uniform vec3 uEmit;
  uniform float uKick;
  uniform float uReveal;
  uniform float uPattern;
  uniform float uTrail;
  uniform float uScored;
  uniform float uHeadT;
  uniform vec4 uP0;
  uniform vec4 uP1;
  uniform vec4 uP2;
  uniform vec3 uInkCol;
  uniform vec3 uRuleCol;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;

  void addLight(vec3 N, vec3 V, vec3 L, vec3 c, float wrap, inout vec3 diff, inout vec3 spec) {
    float ndl = dot(N, L);
    diff += c * max(ndl * (1.0 - wrap) + wrap, 0.0);
    vec3 H = normalize(L + V);
    float fr = 0.18 + 0.82 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
    spec += c * pow(max(dot(N, H), 0.0), uShine) * fr * smoothstep(-0.05, 0.1, ndl);
  }

  void main() {
    vec2 fc = gl_FragCoord.xy / uPx;
    // a thing being scraped into the picture: it comes through the grain
    if (uReveal < 0.999 && rocker(fc * 0.6 + 3.0) > uReveal * 1.3 - 0.15) discard;
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vW);
    vec3 alb = uTint * uAlb;
    vec3 emit = uEmit;
    float rough = uRough;
    float ink = 0.0;
    bool selfLit = false;

    if (uPattern > 0.5 && uPattern < 1.5) {
      // a register page: ruled, a margin, one entry per row; the newest is being written
      float rows = uP0.x;
      float rowF = (1.0 - vUv.y) * rows;
      float k = floor(rowF);
      float ry = fract(rowF);
      float rule = aaLine(fract(rowF + 0.5) - 0.5, 0.03) * step(0.03, vUv.y) * step(vUv.y, 0.97);
      float margin = aaLine(vUv.x - 0.14, 0.004);
      alb = mix(alb, uRuleCol * uAlb, max(rule, margin) * 0.9);
      float x = (vUv.x - 0.17) / 0.8;
      float full = 0.35 + 0.55 * hash(vec2(k, uP0.w));
      float len = k < floor(uP0.y) ? full : (k < uP0.y ? full * fract(uP0.y) : 0.0);
      float wob = 0.12 * sin(x * 150.0 + k * 3.0) * vnoise(vec2(x * 40.0, k)) + 0.05 * sin(x * 37.0 + k);
      float lift = step(0.28, vnoise(vec2(x * 26.0, k * 7.0 + uP0.w)));
      float stroke = aaLine(ry - 0.56 - wob, 0.07) * step(0.0, x) * step(x, len) * lift;
      // the checkpoint: one entry boxed
      float boxed = step(abs(k - uP0.z), 0.5) * step(0.0, uP0.z);
      float frame = max(aaLine(ry - 0.1, 0.05), aaLine(ry - 0.92, 0.05)) * step(0.155, vUv.x) * step(vUv.x, 0.955);
      frame = max(frame, max(aaLine(vUv.x - 0.155, 0.004), aaLine(vUv.x - 0.955, 0.004)) * step(0.1, ry) * step(ry, 0.92));
      alb = mix(alb, uInkCol, max(stroke, frame * boxed));
    } else if (uPattern > 1.5 && uPattern < 2.5) {
      // brick in running bond; the mortar lies back in shadow
      float course = vW.y / 0.11;
      float ci = floor(course);
      float h = (vW.x + vW.z) / 0.26 + 0.5 * mod(ci, 2.0);
      float mortar = max(aaStep(0.4, abs(fract(course) - 0.5)), aaStep(0.44, abs(fract(h) - 0.5)));
      alb *= (0.75 + 0.5 * hash(vec2(floor(h), ci))) * (1.0 - 0.55 * mortar);
    } else if (uPattern > 2.5 && uPattern < 3.5) {
      // the quota clock: a backlit face, scraped out of the plate clockwise from twelve. Ahead of the
      // train it stays dark, its engraving only scored in (light lines in the ground); behind the train,
      // the quota used, it is burnished up to paper and the engraving prints in ink.
      selfLit = true;
      float R = uP1.y;
      vec2 q = vW.xz;
      float rr = length(q);
      float r = rr / R;
      float a = fract(atan(q.x, -q.y) / 6.2831853);
      float g = rocker(fc * 0.8);
      float on = uP0.x * smoothstep(-0.015, 0.015, uP0.y * 1.04 - a + (g - 0.5) * 0.05);
      float used = 1.0 - smoothstep(uP2.x - 0.006, uP2.x + 0.002, a + (g - 0.5) * 0.008);
      // burnished hardest just behind the train, the older quota worked less: a sweep, not a block
      float sweep = 0.3 + 0.7 * exp(-max(uP2.x - a, 0.0) * 3.2);
      float body = 0.7 + 0.42 * smoothstep(0.25, 0.97, r);
      emit += vec3(on * body * (0.075 + 0.56 * used * sweep));
      rough = mix(0.45, 1.25, smoothstep(0.8, 1.0, r)) * mix(1.25, 1.0, used);
      // the engraving, in world units so it holds its weight at every distance
      float arcW = 6.2831853 * rr;
      float d1 = (fract(a * 100.0 + 0.5) - 0.5) / 100.0 * arcW;
      float d5 = (fract(a * 20.0 + 0.5) - 0.5) / 20.0 * arcW;
      float d10 = (fract(a * 10.0 + 0.5) - 0.5) / 10.0 * arcW;
      float e = aaLine(d1, 0.011) * step(0.905, r) * step(r, 0.95);
      e = max(e, aaLine(d5, 0.022) * step(0.87, r) * step(r, 0.95));
      e = max(e, aaLine(d10, 0.055) * step(0.8, r) * step(r, 0.95));
      e = max(e, aaLine(rr - 0.966 * R, 0.024));
      e = max(e, aaLine(rr - 0.95 * R, 0.008));
      e = max(e, aaLine(rr - 0.79 * R, 0.008));
      e = max(e, aaLine(rr - 0.71 * R, 0.008));
      // the bands, never by colour: CRUISE clear, ECONOMY hatched, WIND-DOWN cross-hatched, CHECKPOINT solid
      if (r > 0.71 && r < 0.79) {
        float hA = aaStep(0.33, abs(fract((q.x + q.y) / 0.13) - 0.5));
        float hB = aaStep(0.33, abs(fract((q.x - q.y) / 0.13) - 0.5));
        float band = a < uP1.z ? 0.0 : a < uP1.w ? hA : a < uP0.z ? max(hA, hB) : 1.0;
        e = max(e, band * 0.9);
      }
      float dv = min(min(abs(a - uP1.z), abs(a - uP1.w)), min(abs(a - uP0.z), min(a, 1.0 - a)));
      e = max(e, aaLine(dv * arcW, 0.032) * step(0.71, r) * step(r, 0.966));
      // the reset at twelve: a wedge outside the scale
      float tri = step(abs(q.x), (rr - 0.965 * R) * 0.9 + 0.001) * step(0.966 * R, rr) * step(rr, 1.0 * R) * step(q.y, 0.0);
      e = max(e, tri);
      // engine-turned rings in the middle of the face
      e = max(e, 0.12 * aaStep(0.38, abs(fract(rr / 0.085) - 0.5)) * step(0.12, r) * (1.0 - smoothstep(0.56, 0.64, r)));
      // the forecast: a dashed hand where the burn runs the quota dry
      float fore = 0.0;
      if (uP1.x > 0.0) {
        float ad = uP0.w * 6.2831853;
        vec2 dir = vec2(sin(ad), -cos(ad));
        float along = dot(q, dir);
        float across = dot(q, vec2(-dir.y, dir.x));
        float dash = step(0.42, fract(along / 0.42));
        fore = uP1.x * aaLine(across, 0.05) * step(0.32, along) * step(along, 0.78 * R) * dash;
        fore = max(fore, uP1.x * aaLine(length(q - dir * 0.82 * R) - 0.15, 0.035));
      }
      ink = max(e * used, fore) * on;
      // ahead, the lines are only scored: a pale burr in the dark ground
      emit += vec3(0.2 * e * (1.0 - used) * on);
      // before the gauge is on, the face is only scored into the plate
      emit += vec3(0.02) * aaLine(rr - 0.966 * R, 0.03) * (1.0 - on);
    } else if (uPattern > 3.5 && uPattern < 4.5) {
      // the ground: the plate as it was wiped, never evenly
      alb *= 0.7 + 0.6 * vnoise(vW.xz * 0.21);
    } else if (uPattern > 4.5 && uPattern < 5.5) {
      // ballast: loose stones, each catching the light on its own face
      vec2 p = vW.xz * 17.0;
      vec2 cell = floor(p + vnoise(p * 0.5) * 1.6);
      alb *= 0.55 + 0.8 * hash(cell);
      N = normalize(N + vec3(hash(cell + 3.1) - 0.5, 0.0, hash(cell + 7.7) - 0.5) * 0.7);
    } else if (uPattern > 5.5) {
      // a lit window strip: panes of lamplight between the frames (uP0.x panes)
      float u = fract(vUv.x * uP0.x);
      float pane = aaStep(0.09, u) * (1.0 - aaStep(0.91, u)) * aaStep(0.12, vUv.y) * (1.0 - aaStep(0.88, vUv.y));
      emit *= pane * (0.8 + 0.4 * hash(vec2(floor(vUv.x * uP0.x), uP0.y)));
    }

    vec3 diff = vec3(0.0);
    vec3 spec = vec3(0.0);
    if (uHL[2].x > 0.0) {
      vec3 d = uHL[0] - vW;
      float dist = max(length(d), 1e-3);
      vec3 L = d / dist;
      float cone = smoothstep(uHL[2].z, uHL[2].y, dot(-L, uHL[1]));
      addLight(N, V, L, vec3(uHL[2].x * cone / (1.0 + dist * dist * 0.022)), 0.2, diff, spec);
    }
    for (int i = 0; i < NL; i++) {
      vec3 col = uLC[i];
      if (col.r + col.g + col.b < 1e-4) continue;
      vec3 d = uLP[i] - vW;
      float dist = max(length(d), 1e-3);
      vec3 L = d / dist;
      float f = dot(uLF[i], uLF[i]) > 0.0 ? 0.14 + 0.86 * smoothstep(-0.3, 0.8, dot(-L, uLF[i])) : 1.0;
      addLight(N, V, L, col * f / (1.0 + dist * dist * 0.5), 0.12, diff, spec);
    }
    float kick = 0.0;
    if (uDialL.x > 0.0 && !selfLit) {
      vec2 q = vW.xz;
      float r = length(q);
      vec2 qn = r > uDialL.y ? q * (uDialL.y / r) : q;
      vec3 d = vec3(qn.x, uDialL.z, qn.y) - vW;
      float dist = length(d);
      vec3 L = dist > 1e-3 ? d / dist : vec3(0.0, -1.0, 0.0);
      float a = uDialL.x / (1.0 + dist * dist * 0.3);
      addLight(N, V, L, vec3(a), 0.45, diff, spec);
      // the kicker: edges that turn toward the lit face are burnished to a line
      float rim = 1.0 - max(dot(N, V), 0.0);
      kick = aaStep(0.6, rim) * smoothstep(0.05, 0.35, dot(N, L)) * a * uKick;
    }

    vec3 lit = diff * alb + spec * uGloss + emit + vec3(kick);
    if (uTrail > 0.0 || uScored > 0.0) {
      float behind = 1.0 - smoothstep(uHeadT - 0.0015, uHeadT, vUv.x);
      lit += vec3(mix(uScored, uTrail, behind));
    }
    float lum = dot(lit, vec3(0.2126, 0.7152, 0.0722));
    float tg = printTone(lum, fc, rough);
    vec3 col = ramp(tg);
    // the colour of the light that worked this tone up (the lamps' colours; white keeps the plate's own)
    vec3 hue = min(lit / max(lum, 1e-4), vec3(2.6));
    col *= mix(vec3(1.0), hue, smoothstep(0.03, 0.35, tg));
    col = mix(col, uInkCol, ink);
    // far off, the ground goes back into the night
    float far = smoothstep(28.0, 120.0, length(vW - cameraPosition));
    col = mix(col, ramp(0.05 + (rocker(fc) - 0.5) * 0.04), far);
    gl_FragColor = vec4(col, 0.0);
  }
`;

/** A signal lens (instanced, its colour per instance; black = unlit glass). */
export const lensVert = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vCol;
  void main() {
    vUv = uv;
    vCol = vec3(0.0);
    #ifdef USE_INSTANCING_COLOR
      vCol = instanceColor;
    #endif
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
      m = m * instanceMatrix;
    #endif
    gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0);
  }
`;
export const lensFrag = /* glsl */ `
  uniform vec3 uDark;
  varying vec2 vUv;
  varying vec3 vCol;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float lit = step(0.01, vCol.r + vCol.g + vCol.b);
    // unlit: dark glass with a pale glint high on it
    vec3 dark = uDark * (0.55 + 0.5 * (1.0 - r));
    dark += vec3(0.06) * (1.0 - smoothstep(0.0, 0.2, length(vUv - vec2(0.36, 0.67))));
    // lit: the colour, its filament running white at the centre
    vec3 on = vCol * (1.5 + 1.8 * (1.0 - r * r));
    on = mix(on, vec3(max(on.r, max(on.g, on.b))), 0.4 * pow(1.0 - r, 3.0));
    vec3 col = mix(dark, on, lit);
    col *= 1.0 - 0.65 * smoothstep(0.84, 0.97, r);
    gl_FragColor = vec4(col, 0.0);
  }
`;

/** A small lamp (headlamp, markers, the coaches' indicators, the box lamp): flat bright colour. */
export const bulbVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
export const bulbFrag = /* glsl */ `
  uniform vec3 uColor;
  uniform float uRadial;
  varying vec2 vUv;
  void main() {
    float r = clamp(length(vUv - 0.5) * 2.0, 0.0, 1.0);
    float k = mix(2.0, 1.4 + 1.6 * (1.0 - r * r), uRadial);
    gl_FragColor = vec4(uColor * k, 0.0);
  }
`;

/**
 * Halos: camera-facing quads (instanced), one per lit lamp. A signal lamp throws its light one way, so
 * its halo is strongest seen from in front. Scraped, not blurred: the outer halo breaks into the grain.
 */
export const haloVert = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aCol;
  attribute float aSize;
  attribute vec3 aFace;
  varying vec2 vQ;
  varying vec3 vCol;
  void main() {
    vec3 toCam = normalize(cameraPosition - aPos);
    float f = dot(aFace, aFace) > 0.0 ? 0.45 + 0.55 * smoothstep(-0.15, 0.9, dot(toCam, aFace)) : 1.0;
    vec4 mv = viewMatrix * vec4(aPos, 1.0);
    mv.xyz += normalize(-mv.xyz) * min(0.4, aSize * 0.45);
    mv.xy += position.xy * aSize * mix(0.65, 1.0, f);
    vQ = position.xy * 2.0;
    vCol = aCol * f;
    gl_Position = projectionMatrix * mv;
  }
`;
export const haloFrag = /* glsl */ `
  ${common}
  uniform float uPx;
  varying vec2 vQ;
  varying vec3 vCol;
  void main() {
    float r = length(vQ);
    if (r > 1.0) discard;
    float h = exp(-r * r * 11.0) * 1.1 + pow(1.0 - r, 2.6) * 0.42;
    float g = rocker(gl_FragCoord.xy / uPx);
    float keep = smoothstep(g - 0.2, g + 0.2, h * 1.45);
    gl_FragColor = vec4(vCol * h * mix(0.18, 1.0, keep), 0.0);
  }
`;

/** The headlamp's beam in the night air: a cone, brightest at the lamp, thinning at its edges. */
export const beamVert = /* glsl */ `
  uniform float uLen;
  varying float vAlong;
  varying vec3 vW;
  varying vec3 vN;
  void main() {
    vAlong = clamp(position.y / uLen + 0.5, 0.0, 1.0);
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
export const beamFrag = /* glsl */ `
  ${common}
  uniform float uPx;
  uniform float uPower;
  uniform vec3 uCol;
  varying float vAlong;
  varying vec3 vW;
  varying vec3 vN;
  void main() {
    vec3 V = normalize(cameraPosition - vW);
    float side = abs(dot(normalize(vN), V));
    float k = pow(1.0 - vAlong, 2.0) * pow(side, 1.4) * uPower * smoothstep(0.0, 0.06, vAlong);
    float g = rocker(gl_FragCoord.xy / uPx + 7.0);
    k *= mix(0.3, 1.0, smoothstep(g - 0.3, g + 0.3, k * 3.5));
    gl_FragColor = vec4(uCol * k, 0.0);
  }
`;

/** The night past the ground: black at the zenith, a little lighter down at the horizon. */
export const skyVert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
export const skyFrag = /* glsl */ `
  ${common}
  uniform float uPx;
  varying vec3 vDir;
  void main() {
    vec2 fc = gl_FragCoord.xy / uPx;
    float e = normalize(vDir).y;
    float t = 0.012 + 0.075 * (1.0 - smoothstep(-0.03, 0.4, e));
    t += (rocker(fc) - 0.5) * 0.05;
    gl_FragColor = vec4(ramp(max(t, 0.0)), 0.0);
  }
`;

/**
 * The finish: to display values, then the print. The wiped plate is never evenly black; the burnished
 * lights show the paper's tooth; the ink lies a little heavier toward the plate's edges.
 */
export const finishFrag = /* glsl */ `
  ${common}
  uniform sampler2D tScene;
  uniform float uPx;
  varying vec2 vUv;
  vec3 toSRGB(vec3 c) {
    c = max(c, 0.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  void main() {
    vec3 s = toSRGB(texture2D(tScene, vUv).rgb);
    vec2 fc = gl_FragCoord.xy / uPx;
    float lum = dot(s, vec3(0.3, 0.55, 0.15));
    s *= 1.0 + (vnoise(fc / 260.0) - 0.5) * 0.1;
    s *= 1.0 + (hash(floor(fc)) - 0.5) * 0.06 * smoothstep(0.25, 0.9, lum);
    vec2 e = vUv - 0.5;
    s *= 1.0 - 0.24 * smoothstep(0.3, 0.85, length(e * vec2(1.0, 0.8)));
    gl_FragColor = vec4(s, 1.0);
  }
`;
