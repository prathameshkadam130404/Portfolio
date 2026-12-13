/**
 * Governor journey (docs/3D-JOURNEYS.md section 16): the night line.
 *
 * A train comes out of the dark and runs once round the face of the quota clock. The headlamp is all
 * the model can see (its context window); the clock is there in the dark until Governor scrapes it out
 * of the plate. Round the rim, distance is quota used; the hand runs to the reset. Every turn a signal
 * shows the band (four-aspect: green CRUISE, double yellow ECONOMY, single yellow WIND-DOWN, red
 * CHECKPOINT); the forecast drops it early at 67%; coaches coupled on carry the same aspect; the signal
 * box keeps the register; at red the train stops cleanly and goes on after the reset.
 *
 * Built on the shared engine (../journey/engine.ts) for the runtime, framing and tags; the world, its
 * materials and its finish are its own (./shaders.ts).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  Route,
  Y,
  c,
  clamp01,
  createKit,
  lerp,
  place,
  runJourney,
  smooth01,
  type PathLike,
  type Safe,
  type Shot,
  type TagDef,
} from '../journey/engine';
import * as G from './shaders';

export type Band = 0 | 1 | 2 | 3;
export const STAGE_COUNT = 7;

/** Scroll share per stage, then the closing pull-back. */
const SHARE = [0.13, 0.12, 0.14, 0.14, 0.13, 0.12, 0.13, 0.09];
const STARTS = SHARE.map((_, i) => SHARE.slice(0, i).reduce((a, b) => a + b, 0));
const TRAVEL = 0.45;
const HIT = 21;
const OPEN = 0.72; // stage 0: the train runs in out of the dark for this share, then stands
const RESET_F = 30; // stage 6: the frame the clock reaches the reset
const NL = 16;

// ---- the line: out of the dark, once round the quota clock, on past twelve ------------------------
const R = 8; // the ring, at the track's centreline
const RD = 6.5; // the clock face
const LEAD = 30;
const RING = Math.PI * 2 * R;
const EXIT = 24;
const LEN = LEAD + RING + EXIT;
const V = THREE.Vector3;
const TAU = Math.PI * 2;
/** Quota used (0..1, clockwise from twelve) to path u, and back. */
const uOfQ = (q: number) => (LEAD + q * RING) / LEN;
const qOfU = (u: number) => (u * LEN - LEAD) / RING;
/** A point q of the way round the clock (clockwise from twelve), at radius r and height y. */
const P = (q: number, r: number, y: number, out = new V()) => out.set(r * Math.sin(q * TAU), y, -r * Math.cos(q * TAU));

class NightLine implements PathLike {
  base(u: number, out: THREE.Vector3) {
    const s = clamp01(u) * LEN;
    if (s <= LEAD) return out.set(s - LEAD, 0, -R);
    if (s >= LEAD + RING) return out.set(s - LEAD - RING, 0, -R);
    return P((s - LEAD) / RING, R, 0, out);
  }
  tangent(u: number, out: THREE.Vector3) {
    const s = clamp01(u) * LEN;
    if (s <= LEAD || s >= LEAD + RING) return out.set(1, 0, 0);
    const th = ((s - LEAD) / RING) * TAU;
    return out.set(Math.cos(th), 0, Math.sin(th));
  }
  outward(u: number, out: THREE.Vector3) {
    const s = clamp01(u) * LEN;
    if (s <= LEAD || s >= LEAD + RING) return out.set(0, 0, -1);
    const th = ((s - LEAD) / RING) * TAU;
    return out.set(Math.sin(th), 0, -Math.cos(th));
  }
}
const PATH = new NightLine();

/** One signal per turn, at quota q; inside the ring, facing the oncoming train. */
const SIGNALS = [0.06, 0.15, 0.21, 0.33, 0.4, 0.58, 0.67, 0.75, 0.83, 0.91, 0.945, 0.975];
const SWITCH_SIG = 3; // station 03: the band switch sets this one
const EARLY_SIG = 6; // 67%: the forecast drops it to double yellow before the threshold
const RED_SIG = 11;
const SIG_R = R - 0.8;
const TUNNEL = { from: 0.445, to: 0.535 }; // no signal inside: no hook point mid-generation
// the signal box stands by the junction, across the approach from the clock, looking over the last turns
const BOX_AT = new THREE.Vector3(-1.7, 0, -10.75);
const BOX_FACE = new THREE.Vector3(-3.1, 0, -6.6);

/** Where the head of the train stands at each station (quota used); stage 0 stands on the approach. */
const STATION_Q = [0, 0.025, 0.3, 0.655, 0.8, 0.922, 0.962];
const U_START = 1.5 / LEN;
const U_STATION = STATION_Q.map((q, i) => (i === 0 ? (LEAD - 12.5) / LEN : uOfQ(q)));
const U_ON = uOfQ(1) + 4.5 / LEN; // through the reset and on past twelve
const U_END = uOfQ(1) + 13 / LEN;
/** The hand: how much of the window has gone by at each station (a drawing, not a measurement). */
const TIME = [0, 0.06, 0.22, 0.44, 0.56, 0.7, 0.86];
const DRY = 0.72; // the dashed hand: when this burn would run the quota dry, before the reset

// ---- inks ----------------------------------------------------------------------------------------
const RAMP = ['#0B0F11', '#141B1E', '#24302F', '#5E6B66', '#D8D0BC'].map(c);
const LAMP = { clear: c('#35D6A0'), caution: c('#F7B538'), danger: c('#EF4B3F'), unlit: c('#46524F') };
const PAGE = c('#E6DCC3');
const INK = c('#2B241D');
const RULE = c('#B9A98A');
const WARM = new THREE.Color(1, 0.84, 0.6);
const WHITE = new THREE.Color(1, 1, 1);
const BLACK = new THREE.Color(0, 0, 0);
const PAL = { void: RAMP[0], light: RAMP[4], core: RAMP[4], edge: RAMP[3], graphite: RAMP[2], ink: RAMP[0], glow: RAMP[4] };

// a four-aspect head, top to bottom: yellow, green, yellow, red; single yellow is the lower one
const LENS_Y = [0.33, 0.11, -0.11, -0.33];
const LENS_COL = [LAMP.caution, LAMP.clear, LAMP.caution, LAMP.danger];
const ASPECT: number[][] = [[1], [0, 2], [2], [3]];
const HEAD_Y = 2.2;

export interface StageState {
  stage: number;
  dwell: number;
  frame: number;
}
type Sample = { stage: number; local: number; dwell: number; frame: number; u: number };

export function stageAt(p: number): { stage: number; local: number } {
  let i = SHARE.length - 1;
  while (i > 0 && p < STARTS[i]) i--;
  return { stage: i, local: clamp01((p - STARTS[i]) / SHARE[i]) };
}
/** Scroll position of each station's still (the stage rail and the Print Edition). */
export function stillAt(stage: number) {
  return STARTS[stage] + SHARE[stage] * (stage === 0 ? 0.86 : stage === 7 ? 0.92 : TRAVEL + (1 - TRAVEL) * 0.62);
}

export interface Journey {
  setProgress(p: number): void;
  setBand(b: Band): void;
  setSafe(s: Safe): void;
  still(p: number): void;
  start(): void;
  stop(): void;
  resize(): void;
}

// ---- geometry ------------------------------------------------------------------------------------
/** Make every triangle face the way its vertex normals say (the sweeps are built without minding). */
function fixWinding(g: THREE.BufferGeometry) {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const idx = g.getIndex()!;
  const a = new V();
  const b = new V();
  const d = new V();
  const n = new V();
  for (let i = 0; i < idx.count; i += 3) {
    const i0 = idx.getX(i);
    const i1 = idx.getX(i + 1);
    const i2 = idx.getX(i + 2);
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1).sub(a);
    d.fromBufferAttribute(pos, i2).sub(a);
    n.fromBufferAttribute(nor, i0);
    if (b.cross(d).dot(n) < 0) {
      idx.setX(i + 1, i2);
      idx.setX(i + 2, i1);
    }
  }
  return g;
}
function build(pos: number[], nor: number[], uv: number[], idx: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return fixWinding(g);
}

/** A profile (across to the left, up) swept along the line, each edge a flat face; uv.x is the path's u. */
function sweep(profile: [number, number][], offset: number, segs: number, u0 = 0, u1 = 1) {
  const cs = profile.reduce((s, p) => s + p[0], 0) / profile.length;
  const cy = profile.reduce((s, p) => s + p[1], 0) / profile.length;
  const C: THREE.Vector3[] = [];
  const S: THREE.Vector3[] = [];
  const US: number[] = [];
  const t = new V();
  for (let i = 0; i <= segs; i++) {
    const u = lerp(u0, u1, i / segs);
    C.push(PATH.base(u, new V()));
    PATH.tangent(u, t);
    S.push(new V(t.z, 0, -t.x));
    US.push(u);
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  profile.forEach(([s0, y0], e) => {
    const [s1, y1] = profile[(e + 1) % profile.length];
    let ns = y1 - y0;
    let ny = -(s1 - s0);
    const l = Math.hypot(ns, ny) || 1;
    ns /= l;
    ny /= l;
    if (ns * ((s0 + s1) / 2 - cs) + ny * ((y0 + y1) / 2 - cy) < 0) {
      ns = -ns;
      ny = -ny;
    }
    const base = pos.length / 3;
    for (let i = 0; i <= segs; i++) {
      for (const [s, y] of [
        [s0, y0],
        [s1, y1],
      ]) {
        pos.push(C[i].x + S[i].x * (s + offset), y, C[i].z + S[i].z * (s + offset));
        nor.push(S[i].x * ns, ny, S[i].z * ns);
        uv.push(US[i], e / profile.length);
      }
      if (i < segs) {
        const a = base + i * 2;
        idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
    }
  });
  return build(pos, nor, uv, idx);
}

/** A half-round arch over the line (a tunnel's shell): outer and inner surfaces and the two end faces. */
function arch(u0: number, u1: number, rIn: number, rOut: number, segs: number, n = 20) {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = new V();
  const t = new V();
  const sd = new V();
  const at = (u: number) => {
    PATH.base(u, p);
    PATH.tangent(u, t);
    sd.set(t.z, 0, -t.x);
  };
  for (const [r, sign] of [
    [rOut, 1],
    [rIn, -1],
  ]) {
    const base = pos.length / 3;
    for (let i = 0; i <= segs; i++) {
      const u = lerp(u0, u1, i / segs);
      at(u);
      for (let j = 0; j <= n; j++) {
        const a = (Math.PI * j) / n;
        const s = Math.cos(a);
        const y = Math.sin(a);
        pos.push(p.x + sd.x * s * r, y * r, p.z + sd.z * s * r);
        nor.push(sd.x * s * sign, y * sign, sd.z * s * sign);
        uv.push(u, j / n);
      }
    }
    for (let i = 0; i < segs; i++)
      for (let j = 0; j < n; j++) {
        const a = base + i * (n + 1) + j;
        const b = a + n + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
  }
  for (const [u, sgn] of [
    [u0, -1],
    [u1, 1],
  ]) {
    at(u);
    const base = pos.length / 3;
    for (let j = 0; j <= n; j++) {
      const a = (Math.PI * j) / n;
      const s = Math.cos(a);
      const y = Math.sin(a);
      for (const r of [rIn, rOut]) {
        pos.push(p.x + sd.x * s * r, y * r, p.z + sd.z * s * r);
        nor.push(t.x * sgn, 0, t.z * sgn);
        uv.push(u, j / n);
      }
      if (j < n) {
        const a2 = base + j * 2;
        idx.push(a2, a2 + 1, a2 + 3, a2, a2 + 3, a2 + 2);
      }
    }
  }
  return build(pos, nor, uv, idx);
}

const box = (list: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number) =>
  list.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
/** Merge parts that may mix indexed and unindexed geometry. */
const merge = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)))!;

export async function createJourney(opts: {
  canvas: HTMLCanvasElement;
  band: Band;
  /** Band thresholds as fractions (profile.json: ECONOMY, WIND-DOWN, CHECKPOINT). */
  thresholds: [number, number, number];
  tags?: HTMLElement | null;
  onState?: (s: StageState) => void;
}): Promise<Journey> {
  const { canvas, onState } = opts;
  let band = opts.band;
  const [ECON, WIND, CHECK] = opts.thresholds;
  const bandAtQ = (q: number): Band => (q >= CHECK ? 3 : q >= WIND ? 2 : q >= ECON ? 1 : 0);
  const kit = createKit(PAL);
  const scene = new THREE.Scene();
  const route = new Route(PATH, undefined, 4000);

  // ---- materials ------------------------------------------------------------------------------
  const U = {
    uPx: kit.px,
    uRamp: { value: RAMP },
    uHL: { value: [new V(0, -99, 0), new V(1, 0, 0), new V(0, 0.97, 0.84)] },
    uLP: { value: Array.from({ length: NL }, () => new V(0, -99, 0)) },
    uLC: { value: Array.from({ length: NL }, () => new V()) },
    uLF: { value: Array.from({ length: NL }, () => new V()) },
    uDialL: { value: new THREE.Vector4(0, RD, 0.06, 0) },
    uHeadT: { value: 0 },
  };
  type MatOpts = {
    tint?: THREE.Color;
    alb?: number;
    gloss?: number;
    shine?: number;
    rough?: number;
    emit?: THREE.Color;
    kick?: number;
    pattern?: number;
    trail?: number;
    scored?: number;
    p0?: THREE.Vector4;
    p1?: THREE.Vector4;
    p2?: THREE.Vector4;
    reveal?: { value: number };
    side?: THREE.Side;
  };
  const mat = (o: MatOpts = {}) =>
    new THREE.ShaderMaterial({
      vertexShader: G.surfVert,
      fragmentShader: G.surfFrag,
      defines: { NL },
      side: o.side ?? THREE.FrontSide,
      uniforms: {
        ...U,
        uTint: { value: o.tint ?? WHITE },
        uAlb: { value: o.alb ?? 0.3 },
        uGloss: { value: o.gloss ?? 0.2 },
        uShine: { value: o.shine ?? 24 },
        uRough: { value: o.rough ?? 1 },
        uEmit: { value: o.emit ?? BLACK },
        uKick: { value: o.kick ?? 0.6 },
        uReveal: o.reveal ?? { value: 1 },
        uPattern: { value: o.pattern ?? 0 },
        uTrail: { value: o.trail ?? 0 },
        uScored: { value: o.scored ?? 0 },
        uP0: { value: o.p0 ?? new THREE.Vector4() },
        uP1: { value: o.p1 ?? new THREE.Vector4() },
        uP2: { value: o.p2 ?? new THREE.Vector4() },
        uInkCol: { value: INK },
        uRuleCol: { value: RULE },
      },
    });
  const bulbMat = (color: THREE.Color, radial = 1) =>
    new THREE.ShaderMaterial({ vertexShader: G.bulbVert, fragmentShader: G.bulbFrag, uniforms: { uColor: { value: color }, uRadial: { value: radial } } });
  const dummy = new THREE.Object3D();
  const v1 = new V();
  const v2 = new V();
  const v3 = new V();

  // ---- the night and the ground -----------------------------------------------------------------
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(300, 32, 16),
    new THREE.ShaderMaterial({ vertexShader: G.skyVert, fragmentShader: G.skyFrag, side: THREE.BackSide, depthWrite: false, uniforms: { uPx: kit.px, uRamp: U.uRamp } }),
  );
  sky.renderOrder = -1;
  scene.add(sky);
  scene.add(new THREE.Mesh(new THREE.CircleGeometry(170, 96).rotateX(-Math.PI / 2), mat({ alb: 0.13, pattern: 4, rough: 1.1, gloss: 0.05, shine: 8, kick: 0 })));

  // ---- the line ---------------------------------------------------------------------------------
  const RAIL: [number, number][] = [
    [-0.026, 0.105],
    [0.026, 0.105],
    [0.026, 0.155],
    [0.018, 0.172],
    [-0.018, 0.172],
    [-0.026, 0.155],
  ];
  const railMat = mat({ alb: 0.32, gloss: 2.6, shine: 70, rough: 0.6, trail: 0.2, scored: 0.018, kick: 0.9 });
  for (const off of [-0.19, 0.19]) scene.add(new THREE.Mesh(sweep(RAIL, off, 1400), railMat));
  scene.add(
    new THREE.Mesh(
      sweep(
        [
          [-0.66, 0],
          [0.66, 0],
          [0.46, 0.09],
          [-0.46, 0.09],
        ],
        0,
        900,
      ),
      mat({ alb: 0.22, pattern: 5, rough: 1.4, gloss: 0.08, shine: 12, trail: 0.012, kick: 0 }),
    ),
  );
  const SLEEPER_GAP = 0.3;
  const nSleepers = Math.floor(LEN / SLEEPER_GAP);
  const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.64, 0.032, 0.11), mat({ alb: 0.2, rough: 1.3, gloss: 0.1, kick: 0.3 }), nSleepers);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < nSleepers; i++) {
    const u = (i + 0.5) / nSleepers;
    PATH.base(u, v1);
    PATH.tangent(u, v2);
    v3.set(v2.z, 0, -v2.x);
    m4.makeBasis(v3, Y, v2).setPosition(v1.x, 0.104, v1.z);
    sleepers.setMatrixAt(i, m4);
  }
  scene.add(sleepers);

  // the tunnel: no signal inside, as there is no hook point mid-generation
  const tunnelMat = mat({ alb: 0.3, pattern: 2, rough: 1.4, gloss: 0.1, shine: 10, kick: 0.7 });
  const tA = uOfQ(TUNNEL.from);
  const tB = uOfQ(TUNNEL.to);
  const dp = 0.35 / LEN;
  for (const g of [arch(tA, tB, 1.15, 1.34, 80), arch(tA - dp, tA + dp, 1.15, 1.72, 4), arch(tB - dp, tB + dp, 1.15, 1.72, 4)]) scene.add(new THREE.Mesh(g, tunnelMat));

  // ---- the quota clock ------------------------------------------------------------------------
  const dialP0 = new THREE.Vector4(0, 0, CHECK, DRY); // face on, reveal, checkpoint, the dry hand
  const dialP1 = new THREE.Vector4(0, RD, ECON, WIND); // forecast on, radius, economy, wind-down
  const dialP2 = new THREE.Vector4(0, 0, 0, 0); // how far round the face is worked up (the quota used)
  const dial = new THREE.Mesh(
    new THREE.CircleGeometry(RD, 180).rotateX(-Math.PI / 2),
    mat({ alb: 0.4, pattern: 3, gloss: 0.5, shine: 40, rough: 0.5, kick: 0, p0: dialP0, p1: dialP1, p2: dialP2 }),
  );
  dial.position.y = 0.05;
  scene.add(dial);
  const bezel = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        [RD + 0.22, 0.0],
        [RD + 0.2, 0.1],
        [RD + 0.14, 0.17],
        [RD + 0.06, 0.18],
        [RD, 0.13],
        [RD - 0.02, 0.05],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
      240,
    ),
    mat({ alb: 0.45, gloss: 1.8, shine: 60, rough: 0.7, kick: 0.6 }),
  );
  scene.add(bezel);
  const handShape = new THREE.Shape(
    [
      [0, -1.15],
      [0.16, -0.95],
      [0.1, -0.1],
      [0.14, 2.4],
      [0, 0.84 * RD],
      [-0.14, 2.4],
      [-0.1, -0.1],
      [-0.16, -0.95],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  const handMat = mat({ alb: 0.06, gloss: 1.2, shine: 50, rough: 0.6, kick: 0.5 });
  const hand = new THREE.Mesh(new THREE.ExtrudeGeometry(handShape, { depth: 0.04, bevelEnabled: false }).rotateX(-Math.PI / 2), handMat);
  hand.position.y = 0.075;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.14, 32).translate(0, 0.12, 0), mat({ alb: 0.1, gloss: 1.6, shine: 50, rough: 0.6, kick: 0.6 }));
  scene.add(hand, hub);

  // ---- signals ----------------------------------------------------------------------------------
  const sigParts: THREE.BufferGeometry[] = [];
  const borderParts: THREE.BufferGeometry[] = [];
  box(sigParts, 0.34, 0.14, 0.34, 0, 0.07, 0);
  sigParts.push(new THREE.CylinderGeometry(0.045, 0.055, 2.1, 10).translate(0, 1.05, -0.06));
  for (const x of [-0.1, 0.1]) box(sigParts, 0.022, 1.5, 0.022, x, 0.85, -0.17);
  for (let y = 0.25; y < 1.55; y += 0.16) box(sigParts, 0.2, 0.016, 0.016, 0, y, -0.17);
  box(sigParts, 0.58, 0.03, 0.44, 0, 1.6, 0);
  box(sigParts, 0.58, 0.02, 0.02, 0, 1.92, -0.2);
  for (const x of [-0.28, 0.28]) box(sigParts, 0.02, 0.32, 0.02, x, 1.77, -0.2);
  box(sigParts, 0.42, 1.08, 0.04, 0, HEAD_Y, 0.08); // the backplate
  box(sigParts, 0.24, 0.98, 0.18, 0, HEAD_Y, -0.03); // the head
  for (const ly of LENS_Y)
    sigParts.push(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 14, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, HEAD_Y + ly, 0.18));
  // the white border round the backplate: it gives the signal its shape at night
  box(borderParts, 0.42, 0.035, 0.012, 0, HEAD_Y + 0.522, 0.105);
  box(borderParts, 0.42, 0.035, 0.012, 0, HEAD_Y - 0.522, 0.105);
  box(borderParts, 0.035, 1.08, 0.012, -0.192, HEAD_Y, 0.105);
  box(borderParts, 0.035, 1.08, 0.012, 0.192, HEAD_Y, 0.105);

  interface Sig {
    q: number;
    m: THREE.Matrix4;
    front: THREE.Vector3;
    lens: THREE.Vector3[];
    top: THREE.Vector3;
  }
  const sigs: Sig[] = SIGNALS.map((q) => {
    const pos = P(q, SIG_R, 0);
    const th = q * TAU;
    const T = new V(Math.cos(th), 0, Math.sin(th));
    const O = new V(Math.sin(th), 0, -Math.cos(th));
    const front = T.clone().negate().addScaledVector(O, 0.2).normalize();
    dummy.position.copy(pos);
    dummy.lookAt(v1.copy(pos).add(front));
    dummy.updateMatrix();
    const m = dummy.matrix.clone();
    const lens = LENS_Y.map((ly) => new V(0, HEAD_Y + ly, 0.11).applyMatrix4(m));
    return { q, m, front, lens, top: new V(0, HEAD_Y + 0.62, 0.05).applyMatrix4(m) };
  });
  const sigMat = mat({ alb: 0.12, gloss: 0.35, shine: 20, rough: 1, kick: 0.9, side: THREE.DoubleSide });
  scene.add(new THREE.Mesh(merge(sigs.flatMap((s) => sigParts.map((g) => g.clone().applyMatrix4(s.m)))), sigMat));
  scene.add(new THREE.Mesh(merge(sigs.flatMap((s) => borderParts.map((g) => g.clone().applyMatrix4(s.m)))), mat({ alb: 0.85, rough: 0.5, gloss: 0.2, kick: 0.6 })));
  const lenses = new THREE.InstancedMesh(
    new THREE.CircleGeometry(0.066, 24),
    new THREE.ShaderMaterial({ vertexShader: G.lensVert, fragmentShader: G.lensFrag, uniforms: { uDark: { value: LAMP.unlit.clone().multiplyScalar(0.5) } } }),
    sigs.length * 4,
  );
  sigs.forEach((s, i) =>
    LENS_Y.forEach((ly, k) => {
      lenses.setMatrixAt(i * 4 + k, m4.makeTranslation(0, HEAD_Y + ly, 0.104).premultiply(s.m));
      lenses.setColorAt(i * 4 + k, BLACK);
    }),
  );
  scene.add(lenses);

  // ---- the train ----------------------------------------------------------------------------------
  // built facing -Z (place() lays local -Z along the line, +X inward)
  const bogies = (parts: THREE.BufferGeometry[], zs: number[]) => {
    for (const z of zs) {
      box(parts, 0.38, 0.1, 0.46, 0, 0.235, z);
      for (const dz of [-0.15, 0.15])
        for (const x of [-0.2, 0.2]) parts.push(new THREE.CylinderGeometry(0.065, 0.065, 0.045, 12).rotateZ(Math.PI / 2).translate(x, 0.24, z + dz));
    }
  };
  const locoBody: THREE.BufferGeometry[] = [];
  const locoUnder: THREE.BufferGeometry[] = [];
  const locoGlass: THREE.BufferGeometry[] = [];
  const shape = new THREE.Shape(
    [
      [0.76, 0.29],
      [0.76, 0.75],
      [-0.47, 0.75],
      [-0.69, 0.59],
      [-0.76, 0.42],
      [-0.76, 0.29],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  locoBody.push(new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.25, 0, 0));
  box(locoBody, 0.34, 0.05, 0.86, 0, 0.775, 0.16);
  box(locoUnder, 0.44, 0.07, 1.4, 0, 0.27, 0);
  bogies(locoUnder, [-0.47, 0.47]);
  box(locoUnder, 0.5, 0.11, 0.05, 0, 0.34, -0.785);
  for (const x of [-0.17, 0.17]) locoUnder.push(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 10).rotateX(Math.PI / 2).translate(x, 0.34, -0.83));
  locoBody.push(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 16).rotateX(Math.PI / 2).translate(0, 0.5, -0.775));
  locoGlass.push(new THREE.BoxGeometry(0.42, 0.012, 0.22).rotateX(-0.63).translate(0, 0.676, -0.589));
  for (const x of [-0.252, 0.252]) box(locoGlass, 0.012, 0.13, 0.2, x, 0.63, -0.38);
  const bodyMat = (reveal?: { value: number }) => mat({ alb: 0.34, gloss: 0.7, shine: 28, rough: 0.9, kick: 1.1, reveal });
  const underMat = (reveal?: { value: number }) => mat({ alb: 0.11, gloss: 0.25, shine: 16, rough: 1.2, kick: 0.5, reveal });
  const glassMat = (reveal?: { value: number }) => mat({ alb: 0.03, gloss: 2.2, shine: 90, rough: 0.5, kick: 0.6, reveal });
  const loco = new THREE.Group();
  loco.add(new THREE.Mesh(merge(locoBody), bodyMat()), new THREE.Mesh(merge(locoUnder), underMat()), new THREE.Mesh(merge(locoGlass), glassMat()));
  const headlamp = new THREE.Mesh(new THREE.CircleGeometry(0.045, 20).rotateY(Math.PI).translate(0, 0.5, -0.807), bulbMat(RAMP[4].clone().multiplyScalar(1.1)));
  const markers = [-0.17, 0.17].map((x) => new THREE.Mesh(new THREE.CircleGeometry(0.026, 14).rotateY(Math.PI).translate(x, 0.43, -0.763), bulbMat(RAMP[4].clone().multiplyScalar(0.7))));
  loco.add(headlamp, ...markers);
  const BEAM_LEN = 7.5;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.7, 0.05, BEAM_LEN, 28, 1, true),
    new THREE.ShaderMaterial({
      vertexShader: G.beamVert,
      fragmentShader: G.beamFrag,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: { uLen: { value: BEAM_LEN }, uPx: kit.px, uRamp: U.uRamp, uPower: { value: 0.09 }, uCol: { value: RAMP[4] } },
    }),
  );
  beam.rotation.x = -Math.PI / 2 + 0.035;
  beam.position.set(0, 0.5, -0.81 - BEAM_LEN / 2);
  beam.renderOrder = 4;
  loco.add(beam);
  scene.add(loco);

  // the coaches: subagents, coupled on at station 05; each repeats the band on its roof
  const coachBody: THREE.BufferGeometry[] = [];
  const coachUnder: THREE.BufferGeometry[] = [];
  const coachGlass: THREE.BufferGeometry[] = [];
  box(coachBody, 0.5, 0.42, 1.3, 0, 0.52, 0);
  box(coachBody, 0.42, 0.06, 1.26, 0, 0.755, 0);
  box(coachBody, 0.025, 0.14, 0.025, 0, 0.85, -0.44);
  box(coachBody, 0.09, 0.2, 0.025, 0, 0.98, -0.44);
  box(coachUnder, 0.44, 0.07, 1.24, 0, 0.27, 0);
  box(coachUnder, 0.3, 0.36, 0.08, 0, 0.5, 0.68);
  bogies(coachUnder, [-0.42, 0.42]);
  for (const x of [-0.252, 0.252]) box(coachGlass, 0.012, 0.13, 1.1, x, 0.6, 0);
  const coachGeo = [merge(coachBody), merge(coachUnder), merge(coachGlass)];
  const LAMPLIGHT = WARM.clone().multiplyScalar(0.62);
  interface Coach {
    g: THREE.Group;
    reveal: { value: number };
    lamps: { mesh: THREE.Mesh; col: THREE.Color }[];
  }
  const coaches: Coach[] = [0, 1, 2].map((k) => {
    const reveal = { value: 1 };
    const g = new THREE.Group();
    const windows = mat({ alb: 0.03, gloss: 1.4, shine: 80, rough: 0.6, kick: 0.3, reveal, pattern: 6, emit: LAMPLIGHT, p0: new THREE.Vector4(5, k * 3.7, 0, 0) });
    g.add(new THREE.Mesh(coachGeo[0], bodyMat(reveal)), new THREE.Mesh(coachGeo[1], underMat(reveal)), new THREE.Mesh(coachGeo[2], windows));
    const lamps = [1.055, 0.905].map((y) => {
      const col = new THREE.Color();
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8).translate(0, y, -0.44), bulbMat(col, 0));
      g.add(mesh);
      return { mesh, col };
    });
    scene.add(g);
    return { g, reveal, lamps };
  });
  const COACH_AT = [0, 1, 2].map((k) => 1.52 + 0.12 + 0.65 + k * 1.42);

  // ---- the signal box: the register -----------------------------------------------------------------
  const brick: THREE.BufferGeometry[] = [];
  const timber: THREE.BufferGeometry[] = [];
  const roof: THREE.BufferGeometry[] = [];
  const brass: THREE.BufferGeometry[] = [];
  box(brick, 2.1, 1.38, 1.35, 0, 0.69, 0);
  box(timber, 2.24, 0.06, 1.5, 0, 1.41, 0);
  for (const z of [-0.725, 0.725]) {
    box(timber, 2.24, 0.32, 0.05, 0, 1.6, z);
    for (const y of [1.78, 2.62]) box(timber, 2.24, 0.04, 0.09, 0, y, z);
    box(timber, 2.24, 0.025, 0.03, 0, 2.38, z);
    for (const x of [-0.73, -0.25, 0.25, 0.73]) box(timber, 0.035, 0.84, 0.035, x, 2.2, z);
  }
  for (const x of [-1.095, 1.095]) {
    box(timber, 0.05, 0.32, 1.5, x, 1.6, 0);
    for (const y of [1.78, 2.62]) box(timber, 0.09, 0.04, 1.5, x, y, 0);
    box(timber, 0.03, 0.025, 1.5, x, 2.38, 0);
    for (const z of [-0.36, 0, 0.36]) box(timber, 0.035, 0.84, 0.035, x, 2.2, z);
    for (const z of [-0.725, 0.725]) box(timber, 0.08, 0.84, 0.08, x, 2.2, z);
  }
  box(timber, 1.3, 0.05, 0.36, 0, 1.98, 0.48); // the desk, in the middle bay
  for (let i = 0; i < 10; i++) box(brass, 0.026, 0.5, 0.026, -0.765 + i * 0.17, 1.7, 0.2); // the lever frame
  const roofShape = new THREE.Shape(
    [
      [-0.98, 0],
      [0.98, 0],
      [0, 0.5],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  roof.push(new THREE.ExtrudeGeometry(roofShape, { depth: 2.6, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-1.3, 2.64, 0));
  for (const z of [-0.97, 0.97]) box(roof, 2.6, 0.08, 0.04, 0, 2.66, z);
  box(roof, 0.48, 0.02, 0.35, 0, 2.015, 0.48); // the register's boards
  const signalBox = new THREE.Group();
  signalBox.position.copy(BOX_AT);
  signalBox.lookAt(BOX_FACE);
  signalBox.add(
    new THREE.Mesh(merge(brick), mat({ alb: 0.26, pattern: 2, rough: 1.4, gloss: 0.08, shine: 10, kick: 0.6 })),
    new THREE.Mesh(merge(timber), mat({ alb: 0.34, tint: c('#e8dcc0'), gloss: 0.3, shine: 20, rough: 0.9, kick: 0.8 })),
    new THREE.Mesh(merge(roof), mat({ alb: 0.13, rough: 1.2, gloss: 0.15, kick: 0.6, side: THREE.DoubleSide })),
    new THREE.Mesh(merge(brass), mat({ alb: 0.55, gloss: 2.2, shine: 60, rough: 0.6, kick: 0.5 })),
  );
  const pageL = new THREE.Vector4(14, 14, -1, 3);
  const pageR = new THREE.Vector4(14, 1, -1, 7);
  const page = (p0: THREE.Vector4, x: number, tilt: number) =>
    new THREE.Mesh(
      new THREE.PlaneGeometry(0.22, 0.32).rotateX(-Math.PI / 2).rotateY(Math.PI).rotateZ(tilt).translate(x, 2.038, 0.48),
      mat({ tint: PAGE, alb: 0.9, pattern: 1, rough: 0.7, gloss: 0.1, kick: 0, p0, side: THREE.DoubleSide }),
    );
  signalBox.add(page(pageL, 0.115, -0.1), page(pageR, -0.115, 0.1));
  // the box lamp: a bulb under an enamel shade on a drop cord, its light thrown down onto the desk
  const LAMP_Y = 2.33; // low over the desk, in the clear pane above the transom
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 6).translate(0, 2.56, 0.05), mat({ alb: 0.1, rough: 1.2, gloss: 0.1 }));
  const shade = new THREE.Mesh(
    new THREE.ConeGeometry(0.17, 0.16, 24, 1, true).translate(0, LAMP_Y + 0.07, 0.05),
    mat({ alb: 0.42, tint: c('#55665a'), gloss: 1.6, shine: 48, rough: 0.7, kick: 0.7, emit: c('#8a9a7c').multiplyScalar(0.45) }), // the room's light, back off the walls
  );
  // the lip of the shade catches the bulb: a warm ring, so the shade reads from above as well as below
  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(0.168, 0.007, 6, 40).rotateX(Math.PI / 2).translate(0, LAMP_Y - 0.01, 0.05),
    bulbMat(WARM.clone().multiplyScalar(0.42), 0),
  );
  const shadeIn = new THREE.Mesh(
    new THREE.ConeGeometry(0.166, 0.156, 24, 1, true).translate(0, LAMP_Y + 0.07, 0.05),
    new THREE.ShaderMaterial({ vertexShader: G.bulbVert, fragmentShader: G.bulbFrag, side: THREE.BackSide, uniforms: { uColor: { value: WARM.clone().multiplyScalar(0.34) }, uRadial: { value: 0 } } }),
  );
  const boxBulb = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 10).translate(0, LAMP_Y, 0.05), bulbMat(WARM.clone().multiplyScalar(0.8), 0));
  signalBox.add(cord, shade, shadeIn, lip, boxBulb);
  scene.add(signalBox);
  signalBox.updateMatrixWorld();
  const BOX_LAMP = signalBox.localToWorld(new V(0, LAMP_Y - 0.02, 0.05));
  const BOX_GLOW = signalBox.localToWorld(new V(0, LAMP_Y - 0.1, 0.05)); // just under the shade's lip
  const BOOK = signalBox.localToWorld(new V(-0.06, 2.05, 0.5));

  // ---- halos -----------------------------------------------------------------------------------
  const HCAP = 96;
  const quad = new THREE.PlaneGeometry(1, 1);
  const haloGeo = new THREE.InstancedBufferGeometry();
  haloGeo.index = quad.index;
  haloGeo.setAttribute('position', quad.getAttribute('position'));
  const hAttr = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(HCAP * n), n).setUsage(THREE.DynamicDrawUsage);
  const hPos = hAttr(3);
  const hCol = hAttr(3);
  const hSize = hAttr(1);
  const hFace = hAttr(3);
  haloGeo.setAttribute('aPos', hPos);
  haloGeo.setAttribute('aCol', hCol);
  haloGeo.setAttribute('aSize', hSize);
  haloGeo.setAttribute('aFace', hFace);
  haloGeo.instanceCount = 0;
  const halos = new THREE.Mesh(
    haloGeo,
    new THREE.ShaderMaterial({
      vertexShader: G.haloVert,
      fragmentShader: G.haloFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: { uPx: kit.px, uRamp: U.uRamp },
    }),
  );
  halos.frustumCulled = false;
  halos.renderOrder = 5;
  scene.add(halos);
  let nh = 0;
  const halo = (p: THREE.Vector3, col: THREE.Color, size: number, face?: THREE.Vector3, k = 1) => {
    if (nh >= HCAP) return;
    hPos.setXYZ(nh, p.x, p.y, p.z);
    hCol.setXYZ(nh, col.r * k, col.g * k, col.b * k);
    hSize.setX(nh, size);
    if (face) hFace.setXYZ(nh, face.x, face.y, face.z);
    else hFace.setXYZ(nh, 0, 0, 0);
    nh++;
  };

  // ---- the timeline ---------------------------------------------------------------------------------
  const sample = (p: number): Sample => {
    const { stage, local } = stageAt(p);
    let u: number;
    let dwell = -1;
    if (stage === 0) {
      const e = clamp01(local / OPEN);
      u = lerp(U_START, U_STATION[0], 1 - (1 - e) ** 2.2);
      if (local >= OPEN) dwell = (local - OPEN) / (1 - OPEN);
    } else if (stage === 7) {
      u = lerp(U_ON, U_END, smooth01(local / 0.7));
    } else if (local < TRAVEL) {
      u = lerp(U_STATION[stage - 1], U_STATION[stage], smooth01(local / TRAVEL));
    } else {
      dwell = (local - TRAVEL) / (1 - TRAVEL);
      u = U_STATION[stage];
      const f = 1 + 47 * dwell;
      if (stage === 6 && f > RESET_F + 3) u = lerp(U_STATION[6], U_ON, smooth01((f - RESET_F - 3) / 15));
    }
    const frame = dwell < 0 ? 1 : Math.min(48, Math.max(1, Math.round(1 + 47 * dwell)));
    return { stage, local, dwell, frame, u };
  };
  const isAt = (s: Sample, n: number) => s.stage === n && s.dwell >= 0;
  const timeOf = (s: Sample) => {
    if (s.stage === 0) return 0;
    if (s.stage === 7) return 0.01 + 0.03 * s.local;
    if (s.dwell < 0) return lerp(TIME[s.stage - 1], TIME[s.stage], smooth01(s.local / TRAVEL));
    if (s.stage === 6) return lerp(TIME[6], 1, smooth01((s.frame - 3) / (RESET_F - 3)));
    return TIME[s.stage] + 0.02 * s.dwell;
  };
  /** The face: off in the dark, scraped out at station 02, on from then. */
  const gaugeOf = (s: Sample) => {
    if (s.stage === 0 || (s.stage === 1 && s.dwell < 0)) return { on: 0, reveal: 0 };
    if (s.stage === 1) return { on: clamp01((s.frame - 2) / 4), reveal: smooth01((s.frame - 3) / 22) };
    return { on: 1, reveal: 1 };
  };
  const coachBand = (q: number): Band => (q >= 1 ? 0 : q >= 0.67 ? (Math.max(1, bandAtQ(q)) as Band) : bandAtQ(q));
  const LP = U.uLP.value;
  const LC = U.uLC.value;
  const LF = U.uLF.value;
  const HL = U.uHL.value;
  const fwd = new V();
  const col = new THREE.Color();

  let lastKey = '';
  const apply = (s: Sample, clock: number) => {
    const { stage, frame: f } = s;
    const headQ = qOfU(s.u);
    U.uHeadT.value = s.u;
    for (let i = 0; i < NL; i++) LC[i].set(0, 0, 0);
    nh = 0;

    // the train: the loco at the head, the coaches behind it
    const lenU = 1 / LEN;
    place(loco, route, s.u - 0.76 * lenU, 0);
    loco.updateMatrixWorld();
    loco.getWorldDirection(fwd).negate(); // local -Z is forward
    const lampPos = loco.localToWorld(v1.set(0, 0.5, -0.83));
    HL[0].copy(lampPos);
    HL[1].copy(fwd).addScaledVector(Y, -0.07).normalize();
    HL[2].set(5.2, 0.97, 0.84);
    halo(lampPos, WARM, 0.95, fwd, 1.0);
    for (const mk of [-0.17, 0.17]) halo(loco.localToWorld(v2.set(mk, 0.43, -0.78)), WARM, 0.32, fwd, 0.5);
    LP[14].copy(lampPos).addScaledVector(fwd, 0.15);
    LC[14].set(0.35, 0.33, 0.28);
    LF[14].copy(fwd);

    // the gauge and the hand
    const gauge = gaugeOf(s);
    dialP0.x = gauge.on;
    dialP0.y = gauge.reveal;
    // the face is worked up behind the train (the quota used); a new window starts dark; the close, a map
    const reset6 = isAt(s, 6) && f >= RESET_F;
    const worked = stage === 7 ? smooth01((s.local - 0.12) / 0.55) : reset6 || headQ >= 1 ? Math.max(0, headQ - 1) : clamp01(headQ);
    dialP2.x = worked;
    U.uDialL.value.x = (0.35 + 0.55 * worked) * gauge.on * gauge.reveal;
    const time = timeOf(s);
    hand.rotation.y = -time * TAU;
    hand.visible = hub.visible = gauge.on > 0 && gauge.reveal > 0.9;
    dialP1.x = isAt(s, 3) ? smooth01((f - 4) / 8) : 0;

    // the signals: each lights a turn ahead of the train and keeps its aspect; at the reset the old
    // window's go out; the closing relights every one with its band, as a map
    const reset = isAt(s, 6) && f >= RESET_F;
    const ripple = stage === 7 ? smooth01((s.local - 0.12) / 0.55) * 1.02 : 0;
    sigs.forEach((sg, i) => {
      let lit: boolean;
      if (stage === 7) lit = sg.q <= ripple;
      else if (reset || stage > 6) lit = i === RED_SIG;
      else lit = gauge.reveal >= sg.q && sg.q <= headQ + 0.075;
      let b: Band = bandAtQ(sg.q);
      if (i === EARLY_SIG) b = 1;
      if (i === SWITCH_SIG && stage === 2) b = band;
      if (i === RED_SIG && reset) b = 0;
      const on = ASPECT[b];
      col.set(0, 0, 0);
      LENS_Y.forEach((_, k) => {
        const isOn = lit && on.includes(k);
        lenses.setColorAt(i * 4 + k, isOn ? LENS_COL[k] : BLACK);
        if (isOn) {
          col.add(LENS_COL[k]);
          halo(sg.lens[k], LENS_COL[k], 0.66, sg.front);
        }
      });
      if (lit) {
        const L = sg.lens;
        LP[i].copy(L[on[0]]).add(L[on[on.length - 1]]).multiplyScalar(0.5).addScaledVector(sg.front, 0.15);
        LC[i].set(col.r, col.g, col.b).multiplyScalar(2.8);
        LF[i].copy(sg.front);
      }
    });
    lenses.instanceColor!.needsUpdate = true;

    // the coaches: scraped in at station 05, then they follow; their lamps repeat the band
    const cb = reset || stage === 7 ? 0 : coachBand(headQ);
    const indicator: [THREE.Color | null, THREE.Color | null] =
      cb === 0 ? [null, LAMP.clear] : cb === 1 ? [LAMP.caution, LAMP.caution] : cb === 2 ? [null, LAMP.caution] : [null, LAMP.danger];
    col.set(0, 0, 0);
    coaches.forEach((co, k) => {
      const show = stage > 4 || (isAt(s, 4) && f >= 3 + k * 4);
      co.g.visible = show;
      if (!show) return;
      co.reveal.value = isAt(s, 4) ? smooth01((f - 3 - k * 4) / 10) : 1;
      place(co.g, route, Math.max(0, s.u - COACH_AT[k] * lenU), 0);
      co.g.updateMatrixWorld();
      const litNow = stage > 4 || f >= HIT + k * 2;
      co.lamps.forEach((l, j) => {
        const lc = litNow ? indicator[j] : null;
        l.col.copy(lc ?? LAMP.unlit).multiplyScalar(lc ? 1 : 0.25);
        if (lc) {
          halo(l.mesh.localToWorld(v2.set(0, j === 0 ? 1.055 : 0.905, -0.44)), lc, 0.24, undefined, 0.75);
          col.add(lc);
        }
      });
    });
    if (col.r + col.g + col.b > 0) {
      coaches[1].g.localToWorld(LP[13].set(0, 1.7, 0));
      LC[13].set(col.r, col.g, col.b).multiplyScalar(0.16);
      LF[13].set(0, 0, 0);
    }

    // the signal box: its lamp, the register's entries; the checkpoint is boxed
    LP[12].copy(BOX_LAMP);
    LC[12].set(WARM.r, WARM.g, WARM.b).multiplyScalar(1.05);
    LF[12].set(0, -1, 0); // the shade sends it down; the roof only takes what spills
    halo(BOX_GLOW, WARM, 0.3, undefined, 0.24);
    let entries = stage === 0 ? 0.6 : Math.min(11.6, 1 + Math.max(0, headQ) * 11);
    if (isAt(s, 5)) entries = Math.floor(entries) + 0.15 + 0.85 * smooth01(s.dwell / 0.8);
    if (stage >= 6) entries = Math.floor(Math.min(11.6, 1 + 0.962 * 11)) + (isAt(s, 6) ? clamp01((f - 4) / 10) : 1) * 0.999;
    pageR.y = entries;
    pageR.z = stage >= 7 || (isAt(s, 6) && f >= 8) ? Math.floor(entries) : -1;

    halos.geometry.instanceCount = nh;
    for (const a of [hPos, hCol, hSize, hFace]) a.needsUpdate = true;
    void clock;

    const key = `${stage}|${s.dwell < 0 ? -1 : f}`;
    if (key !== lastKey) {
      lastKey = key;
      onState?.({ stage, dwell: s.dwell, frame: f });
    }
  };

  // ---- camera ---------------------------------------------------------------------------------
  // Each station has a pose; between them the camera swings round the clock (cylindrical about its
  // centre) rather than cutting across it. Station 03 rides behind the cab; 06 looks in at the register.
  type Pose = { pos: THREE.Vector3; look: THREE.Vector3; k: number };
  const pose = (pos: THREE.Vector3, look: THREE.Vector3, k: number): Pose => ({ pos, look, k });
  const boxW = (x: number, y: number, z: number) => signalBox.localToWorld(new V(x, y, z));
  const chase = (u: number): Pose => {
    // behind and above the cab, outside the curve: the cab roof low in frame, the signal ahead of it
    const back = PATH.base(u - 4.2 / LEN, new V());
    const O = PATH.outward(u - 4.2 / LEN, new V());
    const head = PATH.base(u, new V()).setY(0.6);
    const sig = sigs[SWITCH_SIG];
    return pose(back.addScaledVector(O, 1.3).addScaledVector(Y, 2.55), sig.lens[1].clone().setY(1.95).lerp(head, 0.25), 1.15);
  };
  const POSES: Pose[] = [
    pose(new V(-6.4, 0.8, -9.95), new V(-17, 0.45, -7.7), 1.2),
    // 02: high over the face, all of it clear of the card; the hand in the middle, the train coming on at twelve
    pose(new V(9.77, 13.25, -17.95), new V(0.9, -0.6, -2.6), 1.35),
    chase(U_STATION[2]),
    pose(P(0.622, 15.6, 6.4), P(0.69, 3.0, 0.4), 1.45),
    pose(P(0.733, 14.0, 2.3), P(0.745, 8.4, 0.35), 1.6),
    pose(boxW(1.05, 3.05, 3.9), boxW(-0.05, 2.0, 0.45), 1.3),
    // over the face of the clock: the hand runs up to twelve, the train stands at red, the box beyond
    pose(new V(0.9, 7.6, 4.6), new V(-0.8, 0.4, -6.6), 1.35),
  ];
  // the close: a crane up over the clock, to the whole line as a map (twelve at the top)
  const CLOSE = pose(new V(0.5, 30.5, 15), new V(0, -0.5, -0.6), 1.4);
  const swing = (a: THREE.Vector3, b: THREE.Vector3, e: number, bump: number, out: THREE.Vector3) => {
    const aa = Math.atan2(a.x, -a.z);
    let d = Math.atan2(b.x, -b.z) - aa;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    const r = lerp(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z), e);
    const ang = aa + d * e;
    return out.set(r * Math.sin(ang), lerp(a.y, b.y, e) + bump, -r * Math.cos(ang));
  };
  let safe: Safe = { top: 0, bottom: canvas.clientHeight || 1, left: 0, right: canvas.clientWidth || 1 };
  const cam = { pos: new V(), look: new V(), w: 1 };
  const portrait = () => canvas.clientWidth < canvas.clientHeight * 0.8;
  const fitPose = (pp: Pose, out: { pos: THREE.Vector3; look: THREE.Vector3 }) => {
    out.look.copy(pp.look);
    out.pos.copy(pp.pos);
    if (portrait()) out.pos.sub(pp.look).multiplyScalar(pp.k).add(pp.look);
    return out;
  };
  const A = { pos: new V(), look: new V() };
  const B = { pos: new V(), look: new V() };
  const right = new V();
  const shot = (s: Sample): Shot => {
    const { stage } = s;
    if (stage === 7) {
      fitPose(POSES[6], A);
      fitPose(CLOSE, B);
      const e = smooth01(s.local * 1.5);
      cam.pos.lerpVectors(A.pos, B.pos, e).addScaledVector(Y, Math.sin(Math.PI * e) * 2);
      cam.look.lerpVectors(A.look, B.look, e);
    } else if (stage === 0 || s.dwell >= 0) {
      fitPose(POSES[stage], A);
      cam.pos.copy(A.pos);
      cam.look.copy(A.look);
      if (stage === 0) cam.pos.x -= 1.2 * (1 - smooth01(s.local / OPEN)); // a slow push toward the line
      // a slow drift round the subject while the station plays
      const yaw = (Math.max(0, s.dwell) - 0.5) * 0.1;
      cam.pos.sub(cam.look).applyAxisAngle(Y, yaw).add(cam.look);
    } else {
      fitPose(POSES[stage - 1], A);
      fitPose(POSES[stage], B);
      const e = smooth01(s.local / TRAVEL);
      swing(A.pos, B.pos, e, Math.sin(Math.PI * e) * 2.6, cam.pos);
      cam.look.lerpVectors(A.look, B.look, e);
    }
    // keep the subject in the free part of the frame (clear of the caption card), by trucking sideways
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const cx = ((safe.left + safe.right) / 2 - w / 2) / w;
    if (Math.abs(cx) > 0.01) {
      const fov = w / h < 0.8 ? 46 : 32;
      const dist = cam.pos.distanceTo(cam.look);
      right.subVectors(cam.look, cam.pos).cross(Y).normalize();
      const off = cx * 2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * (w / h) * dist;
      cam.pos.addScaledVector(right, -off);
      cam.look.addScaledVector(right, -off);
    }
    return { p: cam.look, r: 3, u: s.u, cam };
  };

  // ---- tags -------------------------------------------------------------------------------------
  const tagDefs: TagDef<Sample>[] = [
    { id: 'context', on: (s) => s.stage === 0 && s.local > 0.5, at: (o, s) => PATH.base(s.u + 2.6 / LEN, o).setY(0.18), dx: 130, dy: 70 },
    { id: 'clock', on: (s) => isAt(s, 1) && s.frame >= 16, at: (o) => P(0.11, RD * 0.55, 0.1, o), dx: 120, dy: -80 },
    { id: 'signal', on: (s) => s.stage === 2 && s.local > 0.25, at: (o) => o.copy(sigs[SWITCH_SIG].top), dx: 140, dy: -50 },
    ...([0, 1, 2, 3] as Band[]).map((b) => ({
      id: `b${b}`,
      on: (s: Sample) => isAt(s, 2) && band === b,
      at: (o: THREE.Vector3) => o.copy(sigs[SWITCH_SIG].lens[ASPECT[b][0]]),
      dx: 150,
      dy: 60,
    })),
    {
      id: 'tunnel',
      on: (s) => s.stage === 3 && s.dwell < 0 && qOfU(s.u) > TUNNEL.from - 0.05 && qOfU(s.u) < TUNNEL.to + 0.04,
      at: (o) => P(TUNNEL.from, R, 1.75, o),
      dx: -120,
      dy: -70,
    },
    { id: 'early', on: (s) => isAt(s, 3), at: (o) => o.copy(sigs[EARLY_SIG].top), dx: 130, dy: -60 },
    { id: 'dry', on: (s) => isAt(s, 3) && s.frame >= 12, at: (o) => P(DRY, 0.82 * RD, 0.1, o), dx: -120, dy: -60 },
    { id: 'coaches', on: (s) => isAt(s, 4) && s.frame >= HIT + 2, at: (o) => coaches[1].g.localToWorld(o.set(0, 1.04, -0.42)), dx: 100, dy: -90 },
    { id: 'register', on: (s) => isAt(s, 5) && s.frame >= 8, at: (o) => o.copy(BOOK), dx: -140, dy: -60 },
    { id: 'checkpoint', on: (s) => isAt(s, 6) && s.frame < RESET_F, at: (o) => o.copy(sigs[RED_SIG].top), dx: 120, dy: -60 },
    { id: 'resume', on: (s) => isAt(s, 6) && s.frame >= RESET_F + 4, at: (o) => loco.localToWorld(o.set(0, 0.8, 0)), dx: 120, dy: 70 },
    // the closing: the four bands as a key round the clock
    { id: 'k0', on: (s) => s.stage === 7 && s.local > 0.55, at: (o) => o.copy(sigs[3].top), dx: -110, dy: -40 },
    { id: 'k1', on: (s) => s.stage === 7 && s.local > 0.55, at: (o) => o.copy(sigs[8].top), dx: -60, dy: 70 },
    { id: 'k2', on: (s) => s.stage === 7 && s.local > 0.55, at: (o) => o.copy(sigs[10].top), dx: -120, dy: -50 },
    { id: 'k3', on: (s) => s.stage === 7 && s.local > 0.55, at: (o) => o.copy(sigs[RED_SIG].top), dx: 110, dy: -70 },
  ];

  const rt = runJourney<Sample>({
    canvas,
    tagsEl: opts.tags,
    kit,
    scene,
    path: PATH,
    sample,
    apply,
    shot,
    // the camera is posed by the world itself (shot.cam), the closing included
    closing: { stage: 99, pos: new V(), look: new V() },
    tags: tagDefs,
    far: 420,
    post: { frag: G.finishFrag, uniforms: { uRamp: U.uRamp } },
  });
  return {
    ...rt,
    setSafe(sf) {
      safe = sf;
      rt.setSafe(sf);
    },
    setBand(b) {
      band = b;
      rt.refresh();
    },
  };
}
