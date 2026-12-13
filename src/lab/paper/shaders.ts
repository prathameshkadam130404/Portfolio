/**
 * The paper's world (docs/3D-JOURNEYS.md section 17): a survey chart, cut as a block diagram.
 *
 * Copperplate line engraving on chart paper, coloured by hand. Each face of the block shows its chart
 * (./chart.ts) twice: engraved in ink where the survey has been, set out in pencil ahead of it. Tone is
 * never a gradient: the face in shade, the cast shadows and the solid things (the launch, the beacons)
 * take engraved lines that swell with the tone and turn with the form. One engraver's light, high on
 * the left, for everything.
 *
 * Colours are linear; every surface writes alpha 1, and the finish pass lays the paper wherever nothing
 * was drawn (the clear colour is premultiplied by its alpha 0, so it clears to black) and converts to
 * display values.
 */
import { BLOCK, CORRIDOR } from './chart';

const f = (x: number) => x.toFixed(2);

const common = /* glsl */ `
  const vec3 LIGHT = vec3(-0.6188, 0.6986, 0.3593); // high on the left, a little toward the viewer
  const vec2 SHADOW = vec2(0.8858, -0.5143); // where a shadow falls on a level surface, per unit of height
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  /** Engraved lines across the screen at angle a: 1 on the line. Width swells with the tone t (0..1). */
  float burin(vec2 fc, float a, float pitch, float t) {
    vec2 d = vec2(cos(a), sin(a));
    float v = dot(fc, vec2(-d.y, d.x)) / pitch;
    float w = clamp(t, 0.0, 1.0) * 0.5;
    w *= 0.85 + 0.3 * vnoise(vec2(dot(fc, d) * 0.04, floor(v))); // a burin line breathes along its length
    float f = abs(fract(v) - 0.5);
    float aa = fwidth(v) * 0.9 + 1e-4;
    return (1.0 - smoothstep(w - aa, w + aa, f)) * step(0.02, t);
  }
`;

export const blockVert = /* glsl */ `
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

/**
 * A face of a block. The ink follows the survey: behind the launch along the baseline (uS), within a
 * reach either side of it, the closing spreading it over the rest (uAll). The chart's panels ink on
 * cue (uRect), the far coast on its own (uOwn). On the front section: the lead line and the bar it
 * leaves (uLead, uBar), the bed of degree 3 held back until it is found (uD3). On top: the launch's
 * wake and the posts' small shadows. The chosen row of the map is washed and ruled round (uSel).
 */
export const blockFrag = /* glsl */ `
  ${common}
  uniform sampler2D tInk;
  uniform sampler2D tPencil;
  uniform float uPx;
  uniform float uFace; // 0 top, 1 front, 2 end, 3 plain, 4 printed (always in ink)
  uniform vec3 uOwn; // amount, t0, t1 (x - z runs t0..t1 across the sheet); amount < 0: follow the survey
  uniform vec4 uBase; // the baseline: x0, corner x, corner z, reach either side
  uniform float uS;
  uniform float uAll;
  uniform float uMargin;
  uniform vec4 uRect[4];
  uniform vec4 uRectInk;
  uniform vec4 uLead; // x, depth, on, z of the launch (the projection's start)
  uniform vec4 uBar; // x, depth, on
  uniform vec4 uD3; // x0, x1, progress, top of the held-back bed
  uniform vec4 uSel; // a0, a1, face (1 front, 2 end), on
  uniform vec4 uBoat; // x, z, heading
  uniform float uWake;
  uniform vec4 uPosts[6]; // x, z, height, radius
  uniform vec3 uInk;
  uniform vec3 uPaper;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;

  /** How far along the survey's baseline a point lies, and how far to the side of it. */
  float along(vec2 p, out float lat) {
    float lf = abs(p.y - uBase.z) + max(0.0, p.x - uBase.y);
    float le = abs(p.x - uBase.y) + max(0.0, p.y - uBase.z);
    if (lf <= le) {
      lat = lf;
      return clamp(p.x - uBase.x, 0.0, uBase.y - uBase.x);
    }
    lat = le;
    return (uBase.y - uBase.x) + max(0.0, uBase.z - p.y);
  }
  float wipe(float t, float k, float n) {
    return 1.0 - smoothstep(k - 0.04, k + 0.04, t + (n - 0.5) * 0.12);
  }

  void main() {
    vec2 fc = gl_FragCoord.xy / uPx;
    vec3 N = normalize(vN);
    float shade = clamp(0.5 - dot(N, LIGHT), 0.0, 1.0);
    if (uFace > 3.5) {
      gl_FragColor = vec4(mix(texture2D(tInk, vUv).rgb, uInk, burin(fc, 0.785, 4.2, shade * 0.7) * 0.3), 1.0);
      return;
    }
    if (uFace > 2.5) {
      gl_FragColor = vec4(mix(uPaper, uInk, burin(fc, 0.785, 4.0, shade * 0.8) * 0.5), 1.0);
      return;
    }
    bool top = uFace < 0.5;
    bool front = uFace > 0.5 && uFace < 1.5;
    bool endF = uFace > 1.5;
    vec2 p = vW.xz;
    float n = vnoise(p * 2.3 + vW.y * 1.7) * 0.7 + vnoise(p * 9.0 + vW.y * 5.0) * 0.3;

    // where the ink has reached
    float inked;
    float fresh = 0.0;
    if (uOwn.x >= 0.0) {
      inked = wipe((vW.x - vW.z - uOwn.y) / (uOwn.z - uOwn.y), uOwn.x * 1.12 - 0.06, n);
    } else {
      float lat;
      float s = along(p, lat);
      float edge = uS - 0.12 + (n - 0.5) * 0.45;
      float reach = uBase.w + uAll * 20.0 + (n - 0.5) * 0.9;
      inked = (1.0 - smoothstep(edge - 0.06, edge + 0.06, s)) * (1.0 - smoothstep(reach - 0.25, reach + 0.25, lat));
      // ink just laid is still wet: a shade deeper for a short way behind the front
      fresh = inked * smoothstep(edge - 1.8, edge, s) * (1.0 - uAll);
      if (vW.x < uMargin) inked = 1.0;
      // the neatline and its graduated border are printed before the survey starts
      if (top && min(min(p.x - ${f(BLOCK.x0)}, ${f(BLOCK.x1)} - p.x), min(p.y - ${f(BLOCK.z0)}, ${f(BLOCK.z1)} - p.y)) < 0.17) inked = 1.0;
      if (top) {
        for (int i = 0; i < 4; i++) {
          vec4 r = uRect[i];
          if (p.x > r.x && p.x < r.z && p.y > r.y && p.y < r.w) inked = wipe((p.x - r.x) / (r.z - r.x), uRectInk[i] * 1.12 - 0.06, n);
        }
      }
      if (front && vW.x > uD3.x && vW.x < uD3.y && vW.y < uD3.w) inked = min(inked, wipe((vW.x - uD3.x) / (uD3.y - uD3.x), uD3.z * 1.12 - 0.06, n));
    }
    vec3 col = mix(texture2D(tPencil, vUv).rgb, texture2D(tInk, vUv).rgb, inked);
    col = mix(col, col * col / max(uPaper, vec3(0.01)), fresh * 0.6);

    // the chosen row: a warm wash and a ruled frame, on its section and on its strip of the chart
    if (uSel.w > 0.5 && uOwn.x < 0.0) {
      float on = 0.0;
      float d = 1e3;
      if (uSel.z < 1.5) {
        if (front) {
          on = step(uSel.x, vW.x) * step(vW.x, uSel.y);
          d = min(abs(vW.x - uSel.x), abs(vW.x - uSel.y));
        } else if (top && p.y > ${CORRIDOR.z.toFixed(2)}) {
          on = step(uSel.x, p.x) * step(p.x, uSel.y);
          d = min(min(abs(p.x - uSel.x), abs(p.x - uSel.y)), abs(p.y - ${CORRIDOR.z.toFixed(2)}) + (1.0 - on));
        }
      } else {
        if (endF) {
          on = step(uSel.x, vW.z) * step(vW.z, uSel.y);
          d = min(abs(vW.z - uSel.x), abs(vW.z - uSel.y));
        } else if (top && p.x > ${CORRIDOR.x.toFixed(2)}) {
          on = step(uSel.x, p.y) * step(p.y, uSel.y);
          d = min(min(abs(p.y - uSel.x), abs(p.y - uSel.y)), abs(p.x - ${CORRIDOR.x.toFixed(2)}) + (1.0 - on));
        }
      }
      float aa = fwidth(d) + 1e-4;
      col *= mix(vec3(1.0), vec3(1.0, 0.9, 0.72), on * 0.6);
      col = mix(col, uInk, (1.0 - smoothstep(0.016, 0.016 + aa, d)) * 0.9);
    }

    if (front) {
      float aa = fwidth(vW.x) + 1e-4;
      // the lead line below the launch, and its lead
      if (uLead.z > 0.5) {
        float line = (1.0 - smoothstep(0.007, 0.007 + aa, abs(vW.x - uLead.x))) * step(uLead.y, vW.y) * step(vW.y, 0.0);
        vec2 q = vec2(vW.x - uLead.x, vW.y - uLead.y);
        float lead = step(abs(q.x), 0.042 - q.y * 0.22) * step(-0.012, q.y) * step(q.y, 0.15);
        col = mix(col, uInk, max(line, lead));
      }
      // where it stopped without finding the bottom: a bar, with a comb of short strokes below
      if (uBar.z > 0.5) {
        vec2 q = vec2(vW.x - uBar.x, vW.y - uBar.y);
        float span = step(abs(q.x), 0.34);
        float b = (1.0 - smoothstep(0.013, 0.013 + aa, abs(q.y))) * span;
        float tk = span * step(-0.065, q.y) * step(q.y, 0.0) * (1.0 - smoothstep(0.005, 0.005 + aa, abs(fract(q.x / 0.075 + 0.5) - 0.5) * 0.075));
        col = mix(col, uInk, max(b, tk));
      }
    }

    if (top && uOwn.x < 0.0) {
      // the wake: two arms at the Kelvin angle and the waves across between them, fading astern
      if (uWake > 0.0) {
        vec2 h = normalize(uBoat.zw);
        vec2 q = p - uBoat.xy;
        float b = -dot(q, h) - 0.26;
        float sd = dot(q, vec2(-h.y, h.x));
        if (b > 0.0 && b < 1.8) {
          float aa = fwidth(b) + fwidth(sd) + 1e-4;
          float fade = (1.0 - b / 1.8) * uWake;
          float hw = 0.09 + b * 0.354;
          float arms = 1.0 - smoothstep(0.004, 0.004 + aa, abs(abs(sd) - hw));
          float bb = b + sd * sd * 1.6;
          float rip = step(abs(sd), hw) * step(0.08, b) * (1.0 - smoothstep(0.003, 0.003 + aa, abs(fract(bb / 0.13) - 0.5) * 0.13));
          col = mix(col, uInk, max(arms, rip * 0.55) * fade * 0.85);
        }
      }
      // the sounding's projection: a dotted line from the launch to the section it is drawn on
      if (uLead.z > 0.5) {
        float aa = fwidth(p.x) + 1e-4;
        float ln = (1.0 - smoothstep(0.005, 0.005 + aa, abs(p.x - uLead.x))) * step(uLead.w, p.y) * step(0.45, fract(p.y / 0.07));
        col = mix(col, uInk, ln * 0.85);
      }
      // the posts' shadows: short hatched strokes away from the light
      float sh = 0.0;
      for (int i = 0; i < 6; i++) {
        vec4 P = uPosts[i];
        if (P.z <= 0.0) continue;
        vec2 d = SHADOW * P.z;
        float t = clamp(dot(p - P.xy, d) / dot(d, d), 0.0, 1.0);
        float dist = length(p - P.xy - d * t);
        sh = max(sh, (1.0 - smoothstep(P.w * 0.6, P.w, dist)) * (1.0 - 0.6 * t));
      }
      col = mix(col, uInk, burin(fc, -0.785, 3.0, sh * 0.85) * 0.7);
    }

    // the face in shade takes a diagonal hatch over the drawing, crossed where it is darkest
    col = mix(col, uInk, max(burin(fc, 0.785, 4.2, shade * 0.7), burin(fc, -0.6, 5.6, shade * 0.5 - 0.3)) * 0.3);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** The table the chart lies on: plain paper, the blocks' shadows engraved as hatching. */
export const groundFrag = /* glsl */ `
  ${common}
  uniform float uPx;
  uniform vec4 uBox[2]; // footprints x0, z0, x1, z1
  uniform float uH; // the blocks' height
  uniform vec3 uPaper;
  uniform vec3 uInk;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  float inRect(vec2 p, vec4 r, float soft) {
    vec2 a = smoothstep(r.xy - soft, r.xy + soft, p) * (1.0 - smoothstep(r.zw - soft, r.zw + soft, p));
    return a.x * a.y;
  }
  void main() {
    vec2 fc = gl_FragCoord.xy / uPx;
    vec2 p = vW.xz;
    float s = 0.0;
    float inside = 0.0;
    for (int b = 0; b < 2; b++) {
      for (int i = 1; i <= 16; i++) {
        float k = float(i) / 16.0;
        s = max(s, inRect(p - SHADOW * uH * k, uBox[b], 0.12) * (1.0 - 0.5 * k));
      }
      inside = max(inside, inRect(p, uBox[b], 0.01));
      // where the block meets the table it is always a little dark
      vec4 r = uBox[b];
      float dd = length(max(max(r.xy - p, p - r.zw), 0.0));
      s = max(s, (1.0 - smoothstep(0.0, 0.28, dd)) * 0.7);
    }
    s *= 1.0 - inside;
    float h = max(burin(fc, 0.785, 3.6, s * 0.75), burin(fc, -0.6, 5.0, s * 0.45 - 0.15));
    gl_FragColor = vec4(mix(uPaper, uInk, h * 0.7), 1.0);
  }
`;

/**
 * Solid things (the launch, the beacons, the board's post): hand-tint lit by the engraver's light, the
 * tone cut as lines that turn with the form, an ink outline where the form turns away. Ahead of the
 * survey they are only pencilled in (uInked 0), and are engraved as it reaches them.
 */
export const solidVert = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = cameraPosition - w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
export const solidFrag = /* glsl */ `
  ${common}
  uniform float uPx;
  uniform vec3 uTint;
  uniform vec3 uInk;
  uniform vec3 uPaper;
  uniform vec3 uGraphite;
  uniform float uDark; // the tint's own darkness: a dark mast is cut densely everywhere
  uniform float uInked;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vec2 fc = gl_FragCoord.xy / uPx;
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(vV);
    float t = clamp(0.5 - 0.55 * dot(N, LIGHT) + uDark, 0.0, 1.0);
    float a = atan(N.z, N.x) * 0.6 + 0.4;
    float h = max(burin(fc, a, 3.2, t), burin(fc, a + 1.2, 4.2, t - 0.5));
    float rim = smoothstep(0.7, 0.9, 1.0 - abs(dot(N, V)));
    vec3 ink = mix(uTint, uInk, max(h * 0.9, rim));
    vec3 pen = mix(uPaper, uGraphite, max(burin(fc, a, 3.2, t * 0.5) * 0.35, rim * 0.75));
    float k = step(hash(floor(fc * 0.5)) * 0.6 + vnoise(fc * 0.05) * 0.4, uInked);
    gl_FragColor = vec4(mix(pen, ink, k), 1.0);
  }
`;

/** The outline of a solid: graphite while it is only pencilled in, ink once the survey reaches it. */
export const outlineFrag = /* glsl */ `
  uniform vec3 uInk;
  uniform vec3 uGraphite;
  uniform float uInked;
  void main() { gl_FragColor = vec4(mix(uGraphite, uInk, uInked), 1.0); }
`;

/** The tide board: its painted scale, the water standing on it at the chosen precision. */
export const boardVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
export const boardFrag = /* glsl */ `
  ${common}
  uniform sampler2D tBoard;
  uniform float uPx;
  uniform float uLevel; // board v of the water
  uniform float uInked;
  uniform vec3 uInk;
  uniform vec3 uPaper;
  uniform vec3 uGraphite;
  uniform vec3 uShoal;
  varying vec2 vUv;
  void main() {
    vec2 fc = gl_FragCoord.xy / uPx;
    vec3 col = texture2D(tBoard, vUv).rgb;
    float lum = dot(col, vec3(0.3, 0.55, 0.15));
    vec3 pen = mix(uPaper, uGraphite, (1.0 - smoothstep(0.03, 0.4, lum)) * 0.45);
    float k = step(hash(floor(fc * 0.5)) * 0.6 + vnoise(fc * 0.05) * 0.4, uInked);
    col = mix(pen, col, k);
    float wv = uLevel + 0.004 * sin(vUv.x * 38.0);
    float aa = fwidth(vUv.y) + 1e-4;
    float under = (1.0 - smoothstep(wv - aa, wv + aa, vUv.y)) * step(0.005, uLevel);
    col = mix(col, col * uShoal / max(max(uShoal.r, uShoal.g), uShoal.b), under * 0.75 * k);
    float ruled = under * (1.0 - smoothstep(0.0015, 0.0015 + aa, abs(fract(vUv.y * 160.0) - 0.5) / 160.0));
    col = mix(col, uInk, ruled * 0.25 * k);
    col = mix(col, uInk, (1.0 - smoothstep(0.003, 0.003 + aa, abs(vUv.y - wv))) * step(0.005, uLevel) * k);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** The finish: to display values, the paper's fibres and laid lines, the ink's tooth, the eye led in. */
export const finishFrag = /* glsl */ `
  ${common}
  uniform sampler2D tScene;
  uniform float uPx;
  uniform vec2 uRes;
  uniform vec2 uFocus;
  uniform vec3 uPaper;
  varying vec2 vUv;
  vec3 toSRGB(vec3 c) {
    c = max(c, 0.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  void main() {
    vec4 sc = texture2D(tScene, vUv);
    vec3 s = toSRGB(sc.rgb + uPaper * (1.0 - clamp(sc.a, 0.0, 1.0)));
    vec2 fc = gl_FragCoord.xy / uPx;
    float lum = dot(s, vec3(0.3, 0.55, 0.15));
    float fibre = vnoise(fc * vec2(0.9, 0.12)) * 0.6 + vnoise(fc * 0.35) * 0.4;
    float laid = 0.5 + 0.5 * sin(fc.y * 0.9);
    s *= 1.0 - 0.035 * fibre * smoothstep(0.4, 0.95, lum) - 0.012 * laid * smoothstep(0.6, 0.95, lum);
    // the ink takes the paper's tooth: dark strokes break up a little
    s += (1.0 - smoothstep(0.1, 0.5, lum)) * 0.08 * step(0.82, hash(floor(fc)));
    // away from the subject the plate is printed lighter, as an engraver keeps the distance pale
    vec2 fd = (vUv - uFocus) * vec2(uRes.x / max(uRes.y, 1.0), 1.0);
    s = mix(s, vec3(0.953, 0.937, 0.894), smoothstep(0.5, 1.3, length(fd)) * 0.16);
    vec2 e = vUv - 0.5;
    s *= 1.0 - 0.08 * smoothstep(0.4, 0.95, length(e * vec2(1.0, 0.8)));
    gl_FragColor = vec4(s, 1.0);
  }
`;
