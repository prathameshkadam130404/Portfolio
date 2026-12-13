/**
 * MLOps world, second take (docs/3D-JOURNEYS.md section 15): the engine, cut away. A turbofan drawn
 * as a technical cutaway on an illustrator's board. Ahead of the traveller the engine is still the
 * pencil layout; behind it the engine is inked and airbrushed. A breakaway wedge opens the casings
 * and their cut faces show red and hatched. Drift is wear: a temper tint spreads from the hot
 * turbine and the compressor blade tips are eaten back. The board curves up into a wall carrying the
 * engine's run-to-failure chart.
 *
 * Render-target convention as in the other worlds: opaque surfaces write alpha 0; things that glow
 * (flames, lit lamps, the line's haze) write into alpha, which the airbrush pass turns into haze.
 * Colours are linear; the airbrush pass converts to display values.
 */

const common = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
  // the gas temperature along the engine axis: cold intake, compression heat, the burner, the turbine
  vec3 gasRamp(float x) {
    vec3 c = mix(lin(vec3(0.31, 0.66, 0.88)), lin(vec3(0.45, 0.74, 0.92)), smoothstep(-1.0, 1.6, x));
    c = mix(c, lin(vec3(0.93, 0.76, 0.36)), smoothstep(2.5, 7.6, x));
    c = mix(c, lin(vec3(1.0, 0.95, 0.80)), smoothstep(7.8, 8.8, x));
    c = mix(c, lin(vec3(1.0, 0.54, 0.16)), smoothstep(10.0, 12.4, x));
    return mix(c, lin(vec3(0.86, 0.30, 0.22)), smoothstep(13.5, 18.0, x));
  }
  // temper colours: straw, bronze, purple, blue as the metal has run hotter
  vec3 tintRamp(float d) {
    vec3 c = mix(lin(vec3(0.85, 0.71, 0.35)), lin(vec3(0.71, 0.44, 0.23)), smoothstep(0.2, 1.4, d));
    c = mix(c, lin(vec3(0.48, 0.31, 0.62)), smoothstep(1.4, 2.8, d));
    return mix(c, lin(vec3(0.24, 0.37, 0.68)), smoothstep(2.8, 4.2, d));
  }
`;

const instancing = /* glsl */ `
  mat4 partModel() {
    #ifdef USE_INSTANCING
      return modelMatrix * instanceMatrix;
    #else
      return modelMatrix;
    #endif
  }
`;

/** Shared by every engine part, prop and the traveller. aR is the span position on a blade (0 root, 1 tip). */
export const partVert = /* glsl */ `
  ${instancing}
  attribute float aR;
  uniform float uShift;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  varying float vR;
  varying float vX;
  void main() {
    mat4 m = partModel();
    vec4 w = m * vec4(position, 1.0);
    vW = w.xyz;
    vX = w.x - uShift; // where the part sits in the assembled engine (the exploded view moves it)
    vN = normalize(mat3(m) * normal);
    vUv = uv;
    vR = aR;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/** The breakaway cut: a wedge round the engine axis, facing the viewer. Both the part and its outline use it. */
const cutBlock = /* glsl */ `
  uniform float uAxisH;
  uniform vec2 uCutDir;
  uniform float uCutCos;
  bool isCut(vec3 w) {
    if (uCutCos >= 1.0) return false;
    vec2 v = vec2(w.y - uAxisH, w.z);
    float r = length(v);
    return r > 1e-4 && dot(v / r, uCutDir) > uCutCos;
  }
`;

export const partFrag = /* glsl */ `
  ${common}
  ${cutBlock}
  uniform vec3 uColor;
  uniform float uHot;
  uniform float uErode;
  uniform float uSpec;
  uniform float uPattern;
  uniform float uInner;
  uniform float uPaint;
  uniform float uWear;
  uniform float uHotX;
  uniform vec3 uPaper;
  uniform vec3 uGraphite;
  uniform vec3 uCutCol;
  uniform vec3 uL;
  uniform float uPx;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  varying float vR;
  varying float vX;

  void main() {
    if (isCut(vW)) discard;
    // worn blade tips: jagged, eaten back with the wear
    if (uErode > 0.0 && vR > 1.0 - uErode * (0.1 + 0.3 * vnoise(vec2(vX * 23.0 + vW.y * 7.0, vW.z * 11.0)))) discard;

    vec2 sc = gl_FragCoord.xy / uPx;
    // how much of this surface is still the pencil layout: everything ahead of the traveller
    float pencil = smoothstep(uPaint - 0.3, uPaint + 0.3, vX);

    vec3 col;
    float shade = 1.0;
    if (!gl_FrontFacing && uInner > 0.5) {
      // the inside of an open shape (the bin): its own colour in shadow
      col = uColor * 0.42;
      shade = 0.4;
    } else if (!gl_FrontFacing) {
      // inside the solid, seen through the cut: the section, red and hatched
      float h = step(0.55, fract((sc.x + sc.y) / 6.0));
      col = mix(uCutCol, uCutCol * 0.62, h);
    } else {
      vec3 N = normalize(vN);
      vec3 V = normalize(cameraPosition - vW);
      float ndl = dot(N, uL);
      // airbrush shading: a soft ramp, the shadow side never black
      shade = mix(0.52, 1.08, smoothstep(-0.45, 0.95, ndl));
      vec3 base = uColor;
      if (uPattern > 0.5 && uPattern < 1.5) {
        // chart paper: a blue grid and the inked trace
        vec2 g = abs(fract(vUv * vec2(24.0, 6.0)) - 0.5);
        float grid = 1.0 - smoothstep(0.0, 0.08, min(g.x, g.y));
        float tr = 0.5 + 0.2 * sin(vUv.x * 31.0) + 0.09 * sin(vUv.x * 87.0);
        float ink = 1.0 - smoothstep(0.03, 0.08, abs(vUv.y - tr));
        base = mix(base, lin(vec3(0.5, 0.62, 0.84)), grid * 0.5);
        base = mix(base, lin(vec3(0.1, 0.13, 0.32)), ink);
      } else if (uPattern > 1.5 && uPattern < 2.5) {
        // gauge face: ticks round the rim and a red band at the end of the scale
        vec2 d = vUv - 0.5;
        float r = length(d) * 2.0;
        float a = atan(d.y, d.x);
        float tick = step(0.74, r) * step(r, 0.9) * step(0.75, fract(a * 7.0 / 3.14159));
        float band = step(0.76, r) * step(r, 0.93) * step(-1.3, a) * step(a, -0.4);
        base = mix(base, lin(vec3(0.16, 0.16, 0.2)), tick);
        base = mix(base, lin(vec3(0.84, 0.27, 0.23)), band);
      } else if (uPattern > 2.5 && uPattern < 3.5) {
        // ruled ledger page
        float rule = 1.0 - smoothstep(0.0, 0.07, abs(fract(vUv.y * 9.0) - 0.5) - 0.42);
        float margin = 1.0 - smoothstep(0.0, 0.01, abs(vUv.x - 0.18));
        base = mix(base, lin(vec3(0.45, 0.58, 0.82)), rule * 0.6);
        base = mix(base, lin(vec3(0.84, 0.3, 0.25)), margin * 0.8);
      } else if (uPattern > 3.5) {
        // punched card: the same rows of holes on every copy
        vec2 cell = vUv * vec2(12.0, 5.0);
        vec2 f = fract(cell) - 0.5;
        float on = step(0.45, hash(floor(cell) + 3.0));
        if (on > 0.5 && abs(f.x) < 0.18 && abs(f.y) < 0.28) discard;
      }
      // the hot section is temper-tinted round the turbine; the stain spreads and deepens with wear
      float d = uWear * 5.2 - abs(vX - uHotX) * 0.75;
      base = mix(base, tintRamp(d), uHot * smoothstep(0.0, 0.5, d) * 0.8);
      float rim = pow(1.0 - max(dot(N, V), 0.0), 2.0);
      float spec = pow(max(dot(reflect(-uL, N), V), 0.0), 16.0) * uSpec;
      col = base * shade * (1.0 - 0.28 * rim) + vec3(spec * 0.5);
      // airbrush grain
      col *= 0.965 + 0.07 * hash(floor(sc * 0.75));
    }

    if (pencil > 0.0) {
      // the layout: paper, with graphite hatching where the form turns from the light
      float dark = 1.0 - smoothstep(0.6, 1.02, shade);
      float h1 = step(0.66, fract((sc.x - sc.y) / 4.5));
      float h2 = step(0.66, fract((sc.x + sc.y) / 4.5));
      vec3 p = uPaper;
      if (!gl_FrontFacing) p = mix(p, uGraphite, step(0.6, fract((sc.x + sc.y) / 6.0)) * 0.55);
      else {
        p = mix(p, uGraphite, h1 * smoothstep(0.05, 0.45, dark) * 0.5);
        p = mix(p, uGraphite, h2 * smoothstep(0.5, 0.9, dark) * 0.4);
      }
      // overspray where the airbrush has just reached
      float edge = 1.0 - abs(pencil - 0.5) * 2.0;
      p = mix(p, col, edge * step(0.5, hash(floor(sc * 0.5))) * 0.7);
      col = mix(col, p, pencil);
    }
    gl_FragColor = vec4(col, 0.0);
  }
`;

/** Ink outline (inverted hull, constant width on screen); graphite where the part is still pencil. */
export const outlineVert = /* glsl */ `
  ${instancing}
  uniform float uW;
  uniform float uShift;
  varying vec3 vW;
  varying float vX;
  void main() {
    mat4 m = partModel();
    vec4 w = m * vec4(position, 1.0);
    vW = w.xyz;
    vX = w.x - uShift;
    vec4 mv = viewMatrix * w;
    vec3 n = normalize(mat3(viewMatrix) * mat3(m) * normal);
    mv.xyz += n * uW * (-mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
export const outlineFrag = /* glsl */ `
  ${cutBlock}
  uniform float uPaint;
  uniform vec3 uInk;
  uniform vec3 uGraphite;
  varying vec3 vW;
  varying float vX;
  void main() {
    if (isCut(vW)) discard;
    float pencil = smoothstep(uPaint - 0.3, uPaint + 0.3, vX);
    gl_FragColor = vec4(mix(uInk, uGraphite, pencil), 0.0);
  }
`;

/** Tubes: uv.x runs 0..1 along the curve. */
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

/** The lit line behind the head: coloured by the gas temperature where it is (or one flat colour). */
export const gasFrag = /* glsl */ `
  ${common}
  uniform float uHead;
  uniform float uFrom;
  uniform float uRamp;
  uniform vec3 uCore;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    if (vUv.x > uHead || vUv.x < uFrom) discard;
    vec3 c = uRamp > 0.5 ? gasRamp(vW.x) : uCore;
    float f = dot(normalize(vN), normalize(cameraPosition - vW));
    gl_FragColor = vec4(mix(c * 0.5, c, smoothstep(0.3, 0.6, f)), 0.0);
  }
`;

/** Air drawn as moving strokes along a streamline, only where the engine has been painted. */
export const flowFrag = /* glsl */ `
  ${common}
  uniform float uTime;
  uniform float uSpeedK;
  uniform float uLen;
  uniform float uPaint;
  varying vec3 vW;
  varying vec2 vUv;
  void main() {
    if (vW.x > uPaint) discard;
    float x = fract(vUv.x * uLen / 0.9 - uTime * uSpeedK);
    if (x > 0.3) discard;
    gl_FragColor = vec4(mix(gasRamp(vW.x), vec3(1.0), 0.3), 0.0);
  }
`;

/**
 * A burner flame shaped as a decision tree: uv.y runs from the root (0) to the twig tips (1) over the
 * whole tree. White at the root, orange, red at the ragged tips, flickering; it writes glow. Still
 * pencil (no glow) until the airbrush reaches it.
 */
export const flameVert = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position + normal * 0.012 * sin(uTime * 17.0 + uSeed + position.x * 9.0) * uv.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
export const flameFrag = /* glsl */ `
  ${common}
  uniform float uTime;
  uniform float uSeed;
  uniform float uLit;
  uniform vec3 uGraphite;
  uniform vec3 uPaper;
  varying vec2 vUv;
  void main() {
    float h = vUv.y;
    float fl = vnoise(vec2(vUv.x * 5.0 + uSeed, h * 6.0 - uTime * 5.0));
    if (h > 0.8 + 0.2 * fl) discard;
    if (uLit < 0.5) {
      gl_FragColor = vec4(mix(uPaper, uGraphite, 0.35), 0.0);
      return;
    }
    vec3 c = mix(lin(vec3(1.0, 0.97, 0.86)), lin(vec3(1.0, 0.58, 0.17)), smoothstep(0.12, 0.5, h));
    c = mix(c, lin(vec3(0.86, 0.22, 0.15)), smoothstep(0.5, 0.95, h));
    gl_FragColor = vec4(c, 0.6 * (1.0 - h * 0.7));
  }
`;

/** A lamp: flat colour that also writes a glow. */
export const lampVert = /* glsl */ `
  ${instancing}
  void main() { gl_Position = projectionMatrix * viewMatrix * partModel() * vec4(position, 1.0); }
`;
export const lampFrag = /* glsl */ `
  uniform vec3 uColor;
  uniform float uGlow;
  void main() { gl_FragColor = vec4(uColor, uGlow); }
`;

/**
 * The board: drafting paper on the floor that curves up into a wall (a paper cyclorama). On the floor,
 * a construction grid and the engine's centreline; on the wall, the sheet border, a title block and
 * the run-to-failure chart: health flat, a bend, the red failure line, no numbers. The trace is inked
 * up to the pin (what has been measured); ahead it is a pencil forecast in a fan that widens with drift.
 */
/**
 * The paper past the board's edge: a large inside-out sphere. The clear colour cannot be paper (the
 * renderer premultiplies it by the zero alpha the glow plate needs), so empty sky is drawn instead.
 */
export const backdropVert = /* glsl */ `
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
export const backdropFrag = /* glsl */ `
  uniform vec3 uPaper;
  void main() {
    gl_FragColor = vec4(uPaper, 0.0);
  }
`;

export const boardVert = /* glsl */ `
  varying vec3 vW;
  void main() {
    // the board is drawn in its own coordinates (it never moves), so mirroring the world leaves it intact
    vW = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
export const boardFrag = /* glsl */ `
  ${common}
  uniform vec3 uPaper;
  uniform vec3 uGrid;
  uniform vec3 uGraphite;
  uniform vec3 uInk;
  uniform vec3 uRed;
  uniform vec4 uChart;   // x0, x1, y0, y1 of the plot on the wall
  uniform float uNow;    // 0..1 along the chart: where the measured trace has reached
  uniform float uSpread; // the forecast fan: grows with drift, narrows after a retrain
  uniform vec4 uShadow;  // x0, x1, half depth, strength: the engine's airbrushed shadow
  uniform float uWallZ;
  uniform float uPx;
  varying vec3 vW;

  float lineAA(float d, float w) { return 1.0 - smoothstep(w, w * 2.0, abs(d)); }
  float health(float c) { return c < 0.4 ? 1.0 : 1.0 - pow((c - 0.4) / 0.6, 1.8); }

  void main() {
    vec2 sc = gl_FragCoord.xy / uPx;
    vec3 col = uPaper * (0.97 + 0.05 * vnoise(sc * 0.55));
    if (vW.z < uWallZ - 0.02) {
      // floor: the construction grid, fine with every fifth line stronger, fading away from the engine
      vec2 p = vW.xz;
      vec2 g1 = abs(fract(p) - 0.5);
      vec2 g5 = abs(fract(p / 5.0) - 0.5);
      float fine = 1.0 - smoothstep(0.0, 0.03, 0.5 - max(g1.x, g1.y));
      float bold = 1.0 - smoothstep(0.0, 0.008, 0.5 - max(g5.x, g5.y));
      float fade = 1.0 - smoothstep(20.0, 70.0, length(p - vec2(8.0, 0.0)));
      col = mix(col, uGrid, (fine * 0.16 + bold * 0.34) * fade);
      // the engine's centreline, projected on the floor: red chain line
      float dd = fract(vW.x / 1.6);
      float chain = step(dd, 0.62) + step(0.72, dd) * step(dd, 0.8);
      col = mix(col, uRed, lineAA(vW.z, 0.025) * chain * step(-9.0, vW.x) * step(vW.x, 24.0) * 0.75);
      // airbrushed shadow under the engine
      float sx = smoothstep(uShadow.x - 2.5, uShadow.x + 1.5, vW.x) * (1.0 - smoothstep(uShadow.y - 1.5, uShadow.y + 2.5, vW.x));
      float sz = 1.0 - smoothstep(0.0, uShadow.z, abs(vW.z - 0.6));
      col *= 1.0 - uShadow.w * sx * sz * sz;
    } else {
      vec2 p = vW.xy;
      // the sheet border, double ruled
      float bx = step(-16.0, p.x) * step(p.x, 36.0);
      float by = step(4.0, p.y) * step(p.y, 25.0);
      float border = max(lineAA(p.x + 16.0, 0.05), lineAA(p.x - 36.0, 0.05)) * by;
      border = max(border, max(lineAA(p.y - 4.0, 0.05), lineAA(p.y - 25.0, 0.05)) * bx);
      float inner = max(lineAA(p.x + 15.6, 0.02), lineAA(p.x - 35.6, 0.02)) * step(4.4, p.y) * step(p.y, 24.6);
      inner = max(inner, max(lineAA(p.y - 4.4, 0.02), lineAA(p.y - 24.6, 0.02)) * step(-15.6, p.x) * step(p.x, 35.6));
      col = mix(col, uInk, max(border * 0.85, inner * 0.6));
      // title block, lower right: ruled boxes with pencilled lettering
      vec2 tb = p - vec2(26.0, 4.4);
      if (tb.x > 0.0 && tb.x < 9.6 && tb.y > 0.0 && tb.y < 4.2) {
        float rows = lineAA(tb.y - 1.4, 0.02) + lineAA(tb.y - 2.8, 0.02) + lineAA(tb.y - 4.2, 0.03);
        float cols = lineAA(tb.x, 0.03) + lineAA(tb.x - 3.2, 0.02) * step(tb.y, 2.8);
        col = mix(col, uInk, clamp(rows + cols, 0.0, 1.0) * 0.6);
        float row = fract(tb.y / 1.4);
        float scrib = step(0.5, vnoise(vec2(tb.x * 7.0, floor(tb.y / 1.4) * 13.0))) * step(0.36, row) * step(row, 0.64);
        scrib *= step(0.4, tb.x) * step(tb.x, 9.0) * (1.0 - step(2.9, tb.x) * step(tb.x, 3.5));
        col = mix(col, uGraphite, scrib * 0.45);
      }
      // the chart
      vec2 ext = uChart.yw - uChart.xz;
      vec2 c = (p - uChart.xz) / ext;
      if (c.x > -0.03 && c.x < 1.03 && c.y > -0.08 && c.y < 1.08) {
        float inside = step(0.0, c.x) * step(c.x, 1.0) * step(0.0, c.y) * step(c.y, 1.0);
        vec2 gg = abs(fract(c * vec2(24.0, 8.0)) - 0.5);
        float grid = 1.0 - smoothstep(0.0, 0.04, 0.5 - max(gg.x, gg.y));
        col = mix(col, uGrid, grid * 0.3 * inside);
        col = mix(col, uInk, lineAA(c.x * ext.x, 0.06) * step(0.0, c.y) * step(c.y, 1.0));
        col = mix(col, uInk, lineAA(c.y * ext.y, 0.06) * step(0.0, c.x) * step(c.x, 1.0));
        // the failure line, with hatching under it
        float fy = 0.08;
        col = mix(col, uRed, lineAA((c.y - fy) * ext.y, 0.08) * step(0.0, c.x) * step(c.x, 1.0));
        col = mix(col, uRed, step(c.y, fy) * inside * step(0.6, fract((sc.x + sc.y) / 7.0)) * 0.35);
        float hy = fy + health(c.x) * 0.84;
        if (c.x <= uNow) {
          // measured: ink, with sensor noise
          float ty = hy + 0.03 * (vnoise(vec2(c.x * 120.0, 1.0)) - 0.5);
          col = mix(col, uInk, lineAA((c.y - ty) * ext.y, 0.1) * step(0.0, c.x));
        } else if (c.x <= 1.0) {
          // forecast: a dashed pencil line inside a fan that widens with drift
          float ahead = c.x - uNow;
          float hw = (0.02 + uSpread) * ahead;
          float mid = hy - uSpread * 0.4 * ahead;
          float band = step(abs(c.y - mid), hw) * step(fy, c.y);
          col = mix(col, uGraphite, band * (0.12 + 0.3 * step(0.62, fract((sc.x - sc.y) / 5.0))));
          float dash = step(0.45, fract(c.x * 60.0));
          col = mix(col, uGraphite, lineAA((c.y - hy) * ext.y, 0.07) * dash * 0.9);
        }
        // the pin at now
        col = mix(col, uRed, lineAA((c.x - uNow) * ext.x, 0.07) * step(0.0, c.y) * step(c.y, 1.05));
        float pinHead = length(p - vec2(uChart.x + uNow * ext.x, uChart.w + 0.5));
        col = mix(col, uRed, 1.0 - smoothstep(0.32, 0.4, pinHead));
      }
    }
    gl_FragColor = vec4(col, 0.0);
  }
`;

/**
 * The finish: an airbrush pass. The glow plate becomes a soft warm haze (no halftone), the colour
 * plates slip apart on a fast turn, the board's tooth and a fine spatter come through, and the
 * corners of the sheet fall off a little.
 */
export const airbrushFrag = /* glsl */ `
  ${common}
  uniform sampler2D tScene;
  uniform vec2 uRes;
  uniform float uPx;
  uniform vec3 uGlowCol;
  uniform float uSpeed;
  varying vec2 vUv;

  vec3 toSRGB(vec3 c) {
    c = max(c, 0.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }

  void main() {
    vec2 px = 1.0 / uRes;
    vec4 s = texture2D(tScene, vUv);
    float slip = uSpeed * 3.0 * uPx;
    float r = texture2D(tScene, vUv + vec2(slip, 0.0) * px).r;
    float b = texture2D(tScene, vUv - vec2(slip, 0.0) * px).b;
    vec3 col = toSRGB(vec3(r, s.g, b));

    // haze: the alpha plate, blurred at two radii
    float haze = s.a * 0.3;
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 0.5236;
      vec2 d = vec2(cos(a), sin(a));
      haze += texture2D(tScene, vUv + d * 6.0 * uPx * px).a * 0.055;
      haze += texture2D(tScene, vUv + d * 16.0 * uPx * px).a * 0.03;
    }
    haze = clamp(haze, 0.0, 1.0);
    vec3 glow = toSRGB(uGlowCol);
    col = mix(col, max(col, glow), haze * 0.8);
    col += glow * haze * 0.12;

    vec2 fc = gl_FragCoord.xy / uPx;
    col += (hash(floor(fc)) - 0.5) * 0.025;
    vec2 e = vUv - 0.5;
    col *= 1.0 - 0.14 * smoothstep(0.38, 0.9, length(e * vec2(1.0, 0.8)));
    gl_FragColor = vec4(col, 1.0);
  }
`;
