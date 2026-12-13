/**
 * MLOps journey, second world (docs/3D-JOURNEYS.md section 15): the engine, cut away.
 *
 * The project predicts the remaining useful life of a simulated turbofan (NASA C-MAPSS), so the
 * world is that engine, drawn as a technical cutaway on an illustrator's board. The pipeline is the
 * gas path: a stretch of the engine's own sensor record is torn off the fan-case recorder, drawn in
 * at the intake, checked at the splitter (rejects leave through the bypass to the bin), versioned
 * between the compressors, cut into one feature card at the bleed port (the serving copy leaves
 * through the bleed, as bleed air serves the aircraft), trained in the combustor (the flames are
 * boosted trees and become the model, a gauge), served from the control box and watched by three
 * exhaust probes. Drift is wear: a temper tint spreads from the turbine and the compressor tips are
 * eaten back. Past the threshold the retrain runs up the hollow shaft, through a tunnel of 64 test
 * lamps, back to the combustor. It closes on the exploded view with the numbered key.
 *
 * Ahead of the traveller the engine is the pencil layout; behind it it is inked and airbrushed.
 * Every part is built here (no model file): lathed casings with a breakaway cut, blade rows, props.
 * The finish is an airbrush pass (mlops/shaders.ts). Built on the shared engine.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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
import * as W from './shaders';

/** Scroll share per stage, then the closing pull-back. */
const SHARE = [0.1, 0.11, 0.1, 0.13, 0.15, 0.15, 0.16, 0.1];
const STARTS = SHARE.map((_, i) => SHARE.slice(0, i).reduce((a, b) => a + b, 0));
const TRAVEL = 0.45;
const HIT = 21;
/** Share of the first stage spent flying in through the engine, still in pencil. */
const OPEN = 0.4;
/** How far the camera walks round each station while it plays (radians, sign = direction). */
const ORBIT = [0.7, 0.8, -0.75, 0.8, -0.9, 0.8, 0.55];
/** Where the drift control counts as past the threshold. Not a project number: profile.json gives none. */
export const THRESHOLD = 0.6;

// ---- the engine's frame: axis along +X at height H, the cut facing the viewer (-Z) -----------------
const H = 6;
const D2R = Math.PI / 180;
const V = THREE.Vector3;
/** A point at axial x, radius r, angle deg round the axis (0 = toward the viewer, 90 = top). */
const at = (x: number, r: number, deg = 0, out = new V()) => out.set(x, H + r * Math.sin(deg * D2R), -r * Math.cos(deg * D2R));
const radial = (deg: number, out = new V()) => out.set(0, Math.sin(deg * D2R), -Math.cos(deg * D2R));
const tangential = (deg: number, out = new V()) => out.set(0, Math.cos(deg * D2R), Math.sin(deg * D2R));

/** Mid-annulus radius of the core flow along the axis: in at the fan, narrowing through the compressor, out through the turbine. */
const GAS: [number, number][] = [
  [-3, 2.6], [-1, 2.5], [0.6, 2.15], [1.6, 1.95], [2.6, 1.68], [3.6, 1.62], [4.3, 1.55], [5.2, 1.5], [6.4, 1.48],
  [7.5, 1.49], [8.3, 1.56], [9.2, 1.62], [10.4, 1.62], [11.3, 1.64], [12.9, 1.78], [14.6, 1.86], [15.6, 1.74],
  [16.8, 1.56], [18.4, 1.38], [20.6, 1.3],
];
const rGas = (x: number) => {
  if (x <= GAS[0][0]) return GAS[0][1];
  for (let i = 1; i < GAS.length; i++) {
    if (x <= GAS[i][0]) return lerp(GAS[i - 1][1], GAS[i][1], (x - GAS[i - 1][0]) / (GAS[i][0] - GAS[i - 1][0]));
  }
  return GAS[GAS.length - 1][1];
};

/** A path along any curve, by arc length; the camera's side is always the viewer's (-Z). */
class CurvePath implements PathLike {
  constructor(readonly curve: THREE.Curve<THREE.Vector3>) {
    curve.arcLengthDivisions = 2400;
  }
  base(u: number, out: THREE.Vector3) {
    return this.curve.getPointAt(clamp01(u), out);
  }
  tangent(u: number, out: THREE.Vector3) {
    return this.curve.getTangentAt(clamp01(u), out);
  }
  outward(_u: number, out: THREE.Vector3) {
    return out.set(0, 0, -1);
  }
  uNear(p: THREE.Vector3) {
    let best = 0;
    let bd = Infinity;
    const q = new V();
    for (let i = 0; i <= 3000; i++) {
      const d = this.curve.getPointAt(i / 3000, q).distanceToSquared(p);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best / 3000;
  }
}

/** The line: torn off the recorder drum, over the lip, down in front of the intake and through the gas path. */
const PATH = new CurvePath(
  new THREE.CatmullRomCurve3(
    [
      new V(0.9, H + 5.3, -0.36),
      new V(0.2, H + 5.48, -0.9),
      new V(-1.3, H + 5.3, -1.6),
      new V(-2.7, H + 4.2, -2.1),
      new V(-3.3, H + 2.4, -2.5),
      new V(-3.0, H + 0.6, -2.6),
      ...[-2.0, -1.0, 0.0, 0.6, 1.2, 1.7, 2.3, 3.0, 3.7, 4.3, 5.0, 5.7, 6.4, 7.1, 7.8, 8.5, 9.2, 9.9, 10.6, 11.3, 12.1, 12.9, 13.7, 14.6, 15.5, 16.3, 17.1, 18.0, 19.0, 20.6].map((x) =>
        at(x, rGas(x)),
      ),
    ],
    false,
    'centripetal',
  ),
);
/** Station x along the axis: recorder, gate, press, die and bleed, burners, control box, probes. */
const STATION_X = [0.9, 1.22, 4.25, 6.38, 9.2, 14.2, 16.6];
const ANCHOR = STATION_X.map((x, i) => (i === 0 ? 0.004 : PATH.uNear(at(x, rGas(x)))));

// ---- inks ---------------------------------------------------------------------------------------
const PAPER = c('#efe7d6');
const PAL = {
  void: PAPER, // past the edge of the board: more paper
  graphite: c('#6b6f7a'), // the layout ahead: pencil
  ink: c('#1c1a22'),
  light: c('#fff1c8'),
  core: c('#fff1c8'), // the nib: white heat
  edge: c('#ff8a2a'),
  glow: c('#ffb15e'), // the airbrushed haze
};
const COL = {
  construction: c('#7f9cc9'),
  section: c('#d6453a'),
  nacelle: c('#c9ccd2'),
  cowl: c('#9fb0c4'),
  titanium: c('#8fa3bd'),
  bladeTi: c('#aab7c8'),
  hub: c('#6d7482'),
  shaft: c('#525867'),
  spinner: c('#3f434d'),
  nickel: c('#b0a698'),
  bladeNi: c('#a89f94'),
  plug: c('#958b7f'),
  steel: c('#7d8592'),
  dark: c('#454a55'),
  brass: c('#c29b4a'),
  wood: c('#7a6450'),
  chart: c('#f4efe2'),
  card: c('#efe3c4'),
  tag: c('#e8a33a'),
  spike: c('#ec8f80'),
  box: c('#6f9d97'),
  rib: c('#5a857f'),
  teal: c('#2fb3a8'),
  green: c('#4fbf6a'),
  amber: c('#f2a531'),
  alarm: c('#e2433f'),
};

const v1 = new V();
const v2 = new V();
const v3 = new V();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const X = new V(1, 0, 0);

type Sample = { t: number; stage: number; local: number; dwell: number; frame: number };
export interface StageState {
  stage: number;
  dwell: number;
  frame: number;
}

export function stageAt(p: number): { stage: number; local: number } {
  let i = SHARE.length - 1;
  while (i > 0 && p < STARTS[i]) i--;
  return { stage: i, local: clamp01((p - STARTS[i]) / SHARE[i]) };
}
export function stillAt(stage: number) {
  // 07 rests at the end of its clip, when the line back to training is fully lit
  const dwell = stage === 6 ? 0.92 : 0.6;
  return STARTS[stage] + SHARE[stage] * (stage === 0 ? 0.8 : stage === 7 ? 0.9 : TRAVEL + (1 - TRAVEL) * dwell);
}

export interface Journey {
  setProgress(p: number): void;
  setDrift(d: number): void;
  setSafe(s: Safe): void;
  still(p: number): void;
  start(): void;
  stop(): void;
  resize(): void;
}

// ---- geometry ------------------------------------------------------------------------------------
/** A closed section turned round the axis: outer and inner edges front to back ([x, r] pairs). */
function shell(outer: [number, number][], inner: [number, number][], segs = 128) {
  const loop = [...outer, ...inner.slice().reverse(), outer[0]];
  const g = new THREE.LatheGeometry(
    loop.map(([x, r]) => new THREE.Vector2(r, x)),
    segs,
  );
  g.rotateZ(-Math.PI / 2); // the lathe's axis onto +X
  g.translate(0, H, 0);
  return g;
}

/** One row of blades round the axis (local, axis through the origin): span radial, chord axial, twisted. */
function bladeRow(o: { x: number; n: number; r0: number; r1: number; chord: number; thick: number; stagger: number; twist?: number; phase?: number }) {
  const span = o.r1 - o.r0;
  const parts: THREE.BufferGeometry[] = [];
  const n = new V();
  // a twisted quad folds along one diagonal on the front face and the other on the back: enough rows
  // that the fold stays well inside the blade's thickness, or the back face (and its ink) shows through
  const rows = Math.max(4, Math.ceil((((o.twist ?? 0) * o.chord) / o.thick) * 2.5));
  for (let k = 0; k < o.n; k++) {
    const g = new THREE.BoxGeometry(o.chord, span, o.thick, 1, rows, 1);
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const aR = new Float32Array(pos.count);
    const phi = (k / o.n) * Math.PI * 2 + (o.phase ?? 0);
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    for (let i = 0; i < pos.count; i++) {
      const s = (pos.getY(i) + span / 2) / span;
      aR[i] = s;
      const a = o.stagger + (o.twist ?? 0) * (s - 0.5);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // twist about the span, then out to the radius, then round the axis
      const x = pos.getX(i) * ca + pos.getZ(i) * sa;
      const z = -pos.getX(i) * sa + pos.getZ(i) * ca;
      const y = pos.getY(i) + o.r0 + span / 2;
      pos.setXYZ(i, x + o.x, y * cp - z * sp, y * sp + z * cp);
      n.set(nor.getX(i) * ca + nor.getZ(i) * sa, nor.getY(i), -nor.getX(i) * sa + nor.getZ(i) * ca);
      nor.setXYZ(i, n.x, n.y * cp - n.z * sp, n.y * sp + n.z * cp);
    }
    g.setAttribute('aR', new THREE.BufferAttribute(aR, 1));
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

/** A burner flame shaped as a depth-3 decision tree, in the plane of the flow and the annulus. */
function flameTree(deg: number, seed: number) {
  const T = tangential(deg);
  const cones: THREE.BufferGeometry[] = [];
  const cone = (a0: number, b0: number, dirA: number, dirB: number, len: number, r0: number, r1: number, level: number) => {
    const g = new THREE.CylinderGeometry(r1, r0, len, 9, 2);
    g.translate(0, len / 2, 0);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, (level + uv.getY(i)) / 3);
    const dir = new V().copy(X).multiplyScalar(dirA).addScaledVector(T, dirB).normalize();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, dir));
    g.translate(a0, 0, 0);
    g.translate(T.x * b0, T.y * b0, T.z * b0);
    cones.push(g);
    return { a: a0 + dir.x * len, b: b0 + dir.dot(T) * len, ang: Math.atan2(dirB, dirA) };
  };
  const wob = (k: number) => Math.sin(seed * 12.9 + k * 4.1) * 0.08;
  const trunk = cone(0, 0, 1, 0, 0.42, 0.08, 0.06, 0);
  for (const s1 of [-1, 1]) {
    const a1 = s1 * (0.5 + wob(s1));
    const br = cone(trunk.a, trunk.b, Math.cos(a1), Math.sin(a1), 0.36 + wob(s1 + 2), 0.058, 0.042, 1);
    for (const s2 of [-1, 1]) {
      const a2 = br.ang + s2 * (0.38 + wob(s1 * 3 + s2));
      cone(br.a, br.b, Math.cos(a2), Math.sin(a2), 0.3 + wob(s1 + s2 * 5), 0.042, 0.012, 2);
    }
  }
  return mergeGeometries(cones)!;
}

/** The board: a paper cyclorama, floor curving up into a wall at z = 12. */
function cyclorama() {
  const prof: [number, number][] = [
    [-160, 0],
    [-60, 0],
    [0, 0],
    [9, 0],
  ];
  for (let i = 1; i <= 16; i++) {
    const a = (i / 16) * (Math.PI / 2);
    prof.push([9 + 3 * Math.sin(a), 3 - 3 * Math.cos(a)]);
  }
  prof.push([12, 30], [12, 140]);
  const xs = [-260, -60, 0, 30, 90, 280];
  const pos: number[] = [];
  const idx: number[] = [];
  for (const [z, y] of prof) for (const x of xs) pos.push(x, y, z);
  const nx = xs.length;
  for (let j = 0; j < prof.length - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** 64 test lamps in a helix lining the hollow shaft. */
class Helix extends THREE.Curve<THREE.Vector3> {
  constructor() {
    super();
  }
  override getPoint(t: number, out = new V()) {
    const a = 0.4 + t * Math.PI * 2 * 5;
    return out.set(17.8 - 6.6 * t, H + 0.38 * Math.sin(a), -0.38 * Math.cos(a));
  }
}

type Cut = { dir: { value: THREE.Vector2 }; cos: { value: number } };
/** A wedge round the axis, tested in world space by the shaders: world z is the mirror of the build's (see `world`). */
const cutOf = (centre: number, half: number): Cut => ({
  dir: { value: new THREE.Vector2(Math.sin(centre * D2R), Math.cos(centre * D2R)) },
  cos: { value: Math.cos(half * D2R) },
});
const NOCUT: Cut = { dir: { value: new THREE.Vector2() }, cos: { value: 2 } };
/** The breakaway: casings and drums open from 20 degrees below the side to 80 above; the fan cowl wider. */
const CORE = cutOf(30, 50);
const NAC = cutOf(20, 55);
/** The rotors are sectioned in a narrower wedge as they turn through it, so the gas path in front stays clear. */
const BLADE = cutOf(14, 30);

export async function createJourney(opts: {
  canvas: HTMLCanvasElement;
  drift: number;
  tags?: HTMLElement | null;
  onState?: (s: StageState) => void;
}): Promise<Journey> {
  const { canvas, onState } = opts;
  let drift = opts.drift;
  const kit = createKit(PAL);
  const scene = new THREE.Scene();
  // Everything is built with the cut facing -Z, then mirrored in z, so the camera looks from +Z and the
  // engine reads left to right: intake on the left, the gas, the airbrush and the wall chart's time
  // axis all running rightwards. (three.js flips the winding for a mirrored matrix, so culling holds.)
  const world = new THREE.Group();
  world.scale.z = -1;
  scene.add(world);
  const toWorld = (v: THREE.Vector3) => v.setZ(-v.z);
  const time = { value: 0 };
  const paint = { value: -6 };
  const wear = { value: 0 };
  const erode = { value: 0 };
  const axisH = { value: H };
  const hotX = { value: 11.2 };
  // from the upper left and the viewer's side (world space)
  const light = { value: new V(-0.35, 0.8, 0.5).normalize() };
  const ZERO = { value: 0 };

  // ---- materials ------------------------------------------------------------------------------
  type PartOpts = { cut?: Cut; hot?: boolean; spec?: number; pattern?: number; erode?: { value: number }; shift?: { value: number }; inner?: boolean; ink?: number };
  const partMat = (color: THREE.Color, o: PartOpts = {}) => {
    const cut = o.cut ?? NOCUT;
    return new THREE.ShaderMaterial({
      vertexShader: W.partVert,
      fragmentShader: W.partFrag,
      side: o.cut || o.inner ? THREE.DoubleSide : THREE.FrontSide,
      uniforms: {
        uColor: { value: color },
        uHot: { value: o.hot ? 1 : 0 },
        uErode: o.erode ?? ZERO,
        uSpec: { value: o.spec ?? 0.3 },
        uPattern: { value: o.pattern ?? 0 },
        uInner: { value: o.inner ? 1 : 0 },
        uShift: o.shift ?? ZERO,
        uPaint: paint,
        uWear: wear,
        uHotX: hotX,
        uPaper: { value: PAPER },
        uGraphite: { value: PAL.graphite },
        uCutCol: { value: COL.section },
        uL: light,
        uPx: kit.px,
        uAxisH: axisH,
        uCutDir: cut.dir,
        uCutCos: cut.cos,
      },
    });
  };
  const inkMat = (w: number, cut: Cut, shift: { value: number }) =>
    new THREE.ShaderMaterial({
      vertexShader: W.outlineVert,
      fragmentShader: W.outlineFrag,
      side: THREE.BackSide,
      uniforms: {
        uW: { value: w },
        uShift: shift,
        uPaint: paint,
        uInk: { value: PAL.ink },
        uGraphite: { value: PAL.graphite },
        uAxisH: axisH,
        uCutDir: cut.dir,
        uCutCos: cut.cos,
      },
    });
  const addInk = (mesh: THREE.Mesh, w: number, cut: Cut, shift: { value: number }) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', mesh.geometry.getAttribute('position').clone());
    const index = mesh.geometry.getIndex();
    if (index) g.setIndex(index.clone());
    const merged = mergeVertices(g, 1e-4);
    merged.computeVertexNormals();
    mesh.add(new THREE.Mesh(merged, inkMat(w, cut, shift)));
    return mesh;
  };
  /** A drawn part: airbrushed (or pencil) with its ink line. */
  const part = (geo: THREE.BufferGeometry, color: THREE.Color, o: PartOpts = {}) => {
    const m = new THREE.Mesh(geo, partMat(color, o));
    if (o.ink !== 0) addInk(m, o.ink ?? 0.0017, o.cut ?? NOCUT, o.shift ?? ZERO);
    return m;
  };
  const lampMat = (color: THREE.Color, glow = 0.8) =>
    new THREE.ShaderMaterial({ vertexShader: W.lampVert, fragmentShader: W.lampFrag, uniforms: { uColor: { value: color }, uGlow: { value: glow } } });
  const LAMP = { green: lampMat(COL.green), amber: lampMat(COL.amber), red: lampMat(COL.alarm, 1), teal: lampMat(COL.teal) };
  /** Lay a box from a to b (a strut, an arm). */
  const strut = (a: THREE.Vector3, b: THREE.Vector3, w: number, color: THREE.Color, o: PartOpts = {}) => {
    const m = part(new THREE.BoxGeometry(w, w, a.distanceTo(b)), color, o);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.lookAt(b);
    return m;
  };

  // ---- modules: the exploded view pulls them apart along the shaft ----------------------------
  interface Mod {
    k: number;
    shift: { value: number };
    group: THREE.Group;
    rows: THREE.Object3D[];
  }
  const mods: Mod[] = [-2.6, -1.8, -0.9, 0, 0.9, 1.8, 2.7].map((k) => ({ k, shift: { value: 0 }, group: new THREE.Group(), rows: [] }));
  const [mNac, mFan, mLpc, mHpc, mComb, mTurb, mNoz] = mods;
  for (const m of mods) world.add(m.group);
  const lp = new THREE.Group(); // low-pressure spool: fan, booster, LP turbine
  const hp = new THREE.Group(); // high-pressure spool: compressor, HP turbine
  lp.position.y = hp.position.y = H;
  world.add(lp, hp);
  const fixed = new THREE.Group(); // accessories that stay where they are
  world.add(fixed);

  // ---- the board -----------------------------------------------------------------------------
  // paper all round past the board (inside the camera's far plane from every shot, the phone close included)
  const backdrop = new THREE.Mesh(
    new THREE.SphereGeometry(300, 32, 16),
    new THREE.ShaderMaterial({
      vertexShader: W.backdropVert,
      fragmentShader: W.backdropFrag,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uPaper: { value: PAPER } },
    }),
  );
  backdrop.position.set(8, 0, 0);
  backdrop.renderOrder = -1;
  backdrop.frustumCulled = false;
  scene.add(backdrop);
  const chart ={ now: { value: 0.2 }, spread: { value: 0.05 }, shadow: { value: new THREE.Vector4(-1.6, 19, 4.6, 0.2) } };
  world.add(
    new THREE.Mesh(
      cyclorama(),
      new THREE.ShaderMaterial({
        vertexShader: W.boardVert,
        fragmentShader: W.boardFrag,
        side: THREE.DoubleSide,
        uniforms: {
          uPaper: { value: PAPER },
          uGrid: { value: COL.construction },
          uGraphite: { value: PAL.graphite },
          uInk: { value: PAL.ink },
          uRed: { value: COL.section },
          uChart: { value: new THREE.Vector4(-6, 24, 9.5, 19.5) },
          uNow: chart.now,
          uSpread: chart.spread,
          uShadow: chart.shadow,
          uWallZ: { value: 12 },
          uPx: kit.px,
        },
      }),
    ),
  );

  // ---- the engine ------------------------------------------------------------------------------
  // fan cowl and case, the spinner, the fan and its outlet guide vanes
  mNac.group.add(
    part(
      shell(
        [[-1.6, 4.45], [-1.52, 4.64], [-1.25, 4.74], [-0.5, 4.8], [1.6, 4.8], [3.85, 4.52]],
        [[-1.56, 4.3], [-1.4, 4.2], [-0.8, 4.16], [1.6, 4.2], [3.85, 4.3]],
      ),
      COL.nacelle,
      { cut: NAC, shift: mNac.shift, ink: 0.0022 },
    ),
  );
  const ogv = bladeRow({ x: 2.75, n: 32, r0: 2.6, r1: 4.24, chord: 0.5, thick: 0.045, stagger: 0.12 });
  ogv.translate(0, H, 0);
  mNac.group.add(part(ogv, COL.steel, { shift: mNac.shift, ink: 0.0011 }));
  const spinnerGeo = new THREE.LatheGeometry(
    ([[-1.15, 0.001], [-0.95, 0.42], [-0.55, 0.85], [0.0, 1.12], [0.6, 1.2], [1.0, 1.2], [1.0, 0.001]] as [number, number][]).map(
      ([x, r]) => new THREE.Vector2(r, x),
    ),
    64,
  );
  spinnerGeo.rotateZ(-Math.PI / 2);
  spinnerGeo.translate(0, H, 0);
  mFan.group.add(part(spinnerGeo, COL.spinner, { shift: mFan.shift, spec: 0.6 }));
  const row = (spool: THREE.Group, m: Mod, geo: THREE.BufferGeometry, color: THREE.Color, o: PartOpts = {}) => {
    const mesh = part(geo, color, { shift: m.shift, ink: 0.001, ...o });
    spool.add(mesh);
    m.rows.push(mesh);
    return mesh;
  };
  row(lp, mFan, bladeRow({ x: 0.55, n: 20, r0: 1.18, r1: 4.12, chord: 0.95, thick: 0.07, stagger: 0.62, twist: 0.75 }), COL.titanium, { spec: 0.5, ink: 0.0013 });

  // core cowls and casings (titanium in front, nickel from the combustor back), all cut
  mLpc.group.add(
    part(shell([[1.45, 2.03], [1.9, 2.45], [2.6, 2.62], [4.4, 2.62]], [[1.55, 1.99], [2.0, 2.12], [3.9, 2.12], [4.4, 1.86]]), COL.cowl, {
      cut: CORE,
      shift: mLpc.shift,
      ink: 0.002,
    }),
  );
  mHpc.group.add(
    part(shell([[4.4, 2.62], [8.25, 2.62]], [[4.4, 1.86], [7.85, 1.66], [8.25, 1.72]]), COL.cowl, { cut: CORE, shift: mHpc.shift, ink: 0.002 }),
  );
  mComb.group.add(
    part(shell([[8.25, 2.62], [10.75, 2.62]], [[8.25, 1.72], [8.55, 2.04], [10.5, 2.04], [10.75, 1.99]]), COL.nickel, {
      cut: CORE,
      hot: true,
      shift: mComb.shift,
      ink: 0.002,
    }),
  );
  mTurb.group.add(
    part(shell([[10.75, 2.62], [12.0, 2.62], [15.0, 2.44]], [[10.75, 1.99], [11.9, 1.99], [12.2, 2.06], [14.7, 2.34], [15.0, 2.3]]), COL.nickel, {
      cut: CORE,
      hot: true,
      shift: mTurb.shift,
      ink: 0.002,
    }),
  );
  mNoz.group.add(part(shell([[15.0, 2.44], [18.2, 1.86]], [[15.0, 2.3], [18.2, 1.72]]), COL.nickel, { cut: CORE, hot: true, shift: mNoz.shift, ink: 0.002 }));
  // drums, the burner's inner liner and the tail cone: hollow round the shaft, cut
  const BORE = 0.72;
  mLpc.group.add(part(shell([[1.0, 1.2], [1.6, 1.1], [3.9, 1.1], [4.4, 1.2]], [[1.0, BORE], [4.4, BORE]]), COL.hub, { cut: CORE, shift: mLpc.shift }));
  mHpc.group.add(part(shell([[4.4, 1.2], [7.85, 1.36], [8.25, 1.3]], [[4.4, BORE], [8.25, BORE]]), COL.hub, { cut: CORE, shift: mHpc.shift }));
  mComb.group.add(part(shell([[8.25, 1.3], [10.75, 1.28]], [[8.25, BORE], [10.75, BORE]]), COL.nickel, { cut: CORE, hot: true, shift: mComb.shift }));
  mTurb.group.add(part(shell([[10.75, 1.28], [15.0, 1.35]], [[10.75, BORE], [15.0, BORE]]), COL.hub, { cut: CORE, hot: true, shift: mTurb.shift }));
  mNoz.group.add(part(shell([[15.0, 1.35], [17.0, 1.12], [18.75, 0.86]], [[15.0, BORE], [18.75, BORE]]), COL.plug, { cut: CORE, hot: true, shift: mNoz.shift }));
  // the hollow shaft the modules slide along
  fixed.add(part(shell([[0.9, 0.62], [18.95, 0.62]], [[0.9, 0.5], [18.95, 0.5]]), COL.shaft, { cut: CORE, spec: 0.6 }));

  // blade rows: booster, compressor (its tips wear), HP and LP turbines (temper-tinted)
  for (const x of [2.3, 3.0, 3.7]) {
    row(lp, mLpc, bladeRow({ x, n: 34, r0: 1.12, r1: 2.09, chord: 0.3, thick: 0.03, stagger: -0.55, twist: 0.35, phase: x }), COL.bladeTi, { cut: BLADE });
  }
  for (const x of [4.7, 5.15, 5.6, 6.0, 6.8, 7.25, 7.65]) {
    const k = (x - 4.4) / 3.45;
    row(
      hp,
      mHpc,
      bladeRow({ x, n: 40, r0: lerp(1.2, 1.36, k) + 0.01, r1: lerp(1.86, 1.66, k) - 0.02, chord: 0.22, thick: 0.022, stagger: -0.6, twist: 0.3, phase: x }),
      COL.bladeTi,
      { erode, cut: BLADE },
    );
  }
  for (const x of [11.0, 11.55]) {
    row(hp, mTurb, bladeRow({ x, n: 46, r0: 1.29, r1: 1.97, chord: 0.3, thick: 0.04, stagger: 0.85, twist: 0.3, phase: x }), COL.bladeNi, { hot: true, cut: BLADE });
  }
  for (const x of [12.4, 13.05, 13.7, 14.35]) {
    const r1 = lerp(2.07, 2.32, (x - 12.4) / 1.95);
    row(lp, mTurb, bladeRow({ x, n: 50, r0: 1.31, r1, chord: 0.34, thick: 0.035, stagger: 0.9, twist: 0.3, phase: x }), COL.bladeNi, { hot: true, cut: BLADE });
  }

  // ---- stations ----------------------------------------------------------------------------
  // 01 the fan-case recorder: a chart drum turning under a pen
  const recorder = new THREE.Group();
  recorder.position.set(0.9, H + 4.8, 0);
  mNac.group.add(recorder);
  const recBox = part(new THREE.BoxGeometry(1.3, 0.3, 0.8), COL.dark, { shift: mNac.shift });
  recBox.position.y = 0.15;
  const drumGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.72, 40);
  drumGeo.rotateZ(Math.PI / 2);
  const drum = part(drumGeo, COL.chart, { shift: mNac.shift, pattern: 1, spec: 0.1 });
  drum.position.y = 0.56;
  const penPost = part(new THREE.BoxGeometry(0.06, 0.62, 0.06), COL.steel, { shift: mNac.shift });
  penPost.position.set(0, 0.6, 0.34);
  const pen = new THREE.Group();
  pen.position.set(0, 0.9, 0.34);
  const penArm = part(new THREE.BoxGeometry(0.035, 0.035, 0.6), COL.steel, { shift: mNac.shift });
  penArm.position.set(0, 0, -0.3);
  penArm.rotation.x = -0.12;
  const penTip = part(new THREE.SphereGeometry(0.035, 10, 8), COL.section, { shift: mNac.shift, ink: 0 });
  penTip.position.set(0, -0.08, -0.58);
  pen.add(penArm, penTip);
  recorder.add(recBox, drum, penPost, pen);

  // 02 the contract: a ring gauge in front of the splitter; what does not fit is turned out into the bypass
  const gatePos = at(1.22, rGas(1.22));
  const gateGeo = new THREE.TorusGeometry(0.27, 0.04, 10, 48);
  gateGeo.rotateY(Math.PI / 2);
  const gateMat = partMat(COL.brass, { shift: mLpc.shift, spec: 0.7 });
  const gate = new THREE.Mesh(gateGeo, gateMat);
  addInk(gate, 0.0014, NOCUT, mLpc.shift);
  gate.position.copy(gatePos);
  const gateStem = strut(at(1.22, rGas(1.22) - 0.27), at(1.22, 1.12), 0.05, COL.brass, { shift: mLpc.shift });
  mLpc.group.add(gate, gateStem);
  const reject = new THREE.CatmullRomCurve3([
    at(1.0, rGas(1.0)),
    at(1.55, 2.5, -6),
    at(2.4, 3.25, -12),
    at(3.6, 3.55, -16),
    at(4.4, 3.95, -24),
    new V(4.9, H - 2.2, -4.05),
    new V(5.1, H - 2.9, -4.15),
  ]);
  fixed.add(new THREE.Mesh(new THREE.TubeGeometry(reject, 160, 0.016, 6), kit.pencilMat({ value: 0 })));
  const bin = new THREE.Group();
  bin.position.set(5.1, H - 3.1, -4.15);
  const binWall = part(new THREE.CylinderGeometry(0.42, 0.34, 0.62, 28, 1, true), COL.steel, { inner: true });
  const binFloor = part(new THREE.CircleGeometry(0.34, 28).rotateX(-Math.PI / 2), COL.dark, { ink: 0 });
  binFloor.position.y = -0.3;
  const binPost = part(new THREE.CylinderGeometry(0.05, 0.05, H - 3.41, 10), COL.steel);
  binPost.position.y = -0.31 - (H - 3.41) / 2;
  const binFoot = part(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 24), COL.steel);
  binFoot.position.y = -(H - 3.1) + 0.025;
  bin.add(binWall, binFloor, binPost, binFoot);
  fixed.add(bin);

  // 03 version, 04 features: a press and a die on brackets from the cowl, between compressor rows
  const tool = (x: number, head: THREE.Object3D) => {
    const lineZ = -rGas(x);
    const g = new THREE.Group();
    g.add(strut(at(x, 2.62, 86), new V(x, H + 1.15, lineZ), 0.1, COL.dark, { shift: mHpc.shift }));
    const housing = part(new THREE.CylinderGeometry(0.15, 0.15, 0.44, 18), COL.dark, { shift: mHpc.shift });
    housing.position.set(x, H + 1.15, lineZ);
    const ram = new THREE.Group();
    const rod = part(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 10), COL.steel, { shift: mHpc.shift, spec: 0.7 });
    rod.position.y = -0.05;
    head.position.y = -0.5;
    ram.add(rod, head);
    ram.position.set(x, H + 0.98, lineZ);
    g.add(housing, ram);
    mHpc.group.add(g);
    return { ram, rest: ram.position.y, housing };
  };
  const press = tool(4.25, part(new THREE.BoxGeometry(0.34, 0.07, 0.28), COL.brass, { shift: mHpc.shift, spec: 0.6 }));
  const dieHead = new THREE.Group();
  for (const [w, d, px, pz] of [[0.5, 0.04, 0, 0.17], [0.5, 0.04, 0, -0.17], [0.04, 0.34, 0.23, 0], [0.04, 0.34, -0.23, 0]] as const) {
    const b = part(new THREE.BoxGeometry(w, 0.1, d), COL.steel, { shift: mHpc.shift, spec: 0.8 });
    b.position.set(px, 0, pz);
    dieHead.add(b);
  }
  const die = tool(6.38, dieHead);
  // the bleed port: the serving copy leaves here, as bleed air leaves to serve the aircraft
  const portGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.7, 20);
  portGeo.applyQuaternion(q1.setFromUnitVectors(Y, radial(93)));
  const port = part(portGeo, COL.cowl, { shift: mHpc.shift });
  port.position.copy(at(6.45, 2.75, 93));
  const bandGeo = new THREE.TorusGeometry(0.17, 0.035, 8, 28);
  bandGeo.rotateX(Math.PI / 2);
  bandGeo.applyQuaternion(q1.setFromUnitVectors(Y, radial(93)));
  const band = new THREE.Mesh(bandGeo, LAMP.teal);
  band.position.copy(at(6.45, 2.98, 93));
  mHpc.group.add(port, band);

  // 05 train: the burners light one tree-shaped flame after another; the ledger logs the run
  const FLAME_DEG = [-8, 10, 28, 46, 64, 82];
  const flames = FLAME_DEG.map((deg, k) => {
    const mat = new THREE.ShaderMaterial({
      vertexShader: W.flameVert,
      fragmentShader: W.flameFrag,
      uniforms: { uTime: time, uSeed: { value: k * 1.7 }, uLit: { value: 1 }, uGraphite: { value: PAL.graphite }, uPaper: { value: PAPER } },
    });
    const m = new THREE.Mesh(flameTree(deg, k), mat);
    m.position.copy(at(8.62, rGas(9.2), deg));
    m.visible = false;
    mComb.group.add(m);
    return m;
  });
  const ledger = new THREE.Group();
  ledger.position.copy(at(9.55, 3.05, 92));
  ledger.rotation.x = -0.55;
  mComb.group.add(strut(at(9.55, 2.6, 92), at(9.55, 3.0, 92), 0.07, COL.dark, { shift: mComb.shift }));
  const lectern = part(new THREE.BoxGeometry(0.92, 0.05, 0.64), COL.wood, { shift: mComb.shift });
  ledger.add(lectern);
  for (const s of [-1, 1]) {
    const page = part(new THREE.BoxGeometry(0.42, 0.014, 0.56), COL.chart, { shift: mComb.shift, pattern: 3, spec: 0.05 });
    page.position.set(s * 0.22, 0.035, 0);
    page.rotation.z = s * -0.06;
    ledger.add(page);
  }
  const stamp = new THREE.Group();
  const stampHandle = part(new THREE.CylinderGeometry(0.045, 0.065, 0.28, 12), COL.dark, { shift: mComb.shift });
  stampHandle.position.y = 0.2;
  const stampBase = part(new THREE.BoxGeometry(0.2, 0.07, 0.16), COL.wood, { shift: mComb.shift });
  stampBase.position.y = 0.04;
  const stampPad = part(new THREE.BoxGeometry(0.18, 0.025, 0.14), COL.section, { shift: mComb.shift, ink: 0 });
  stamp.add(stampHandle, stampBase, stampPad);
  const stampRest = new V(0.2, 0.45, 0);
  stamp.position.copy(stampRest);
  ledger.add(stamp);
  mComb.group.add(ledger);

  // 06 serve: the control box on the cowl, fed by the bleed line; three probes in the exhaust
  const box = new THREE.Group();
  box.position.set(14.4, H + 3.14, 0.05);
  box.add(part(new THREE.BoxGeometry(1.5, 0.84, 1.0), COL.box, { spec: 0.2, ink: 0.002 }));
  for (let k = 0; k < 4; k++) {
    const rib = part(new THREE.BoxGeometry(0.05, 0.72, 0.05), COL.rib);
    rib.position.set(-0.64 + k * 0.13, 0, -0.52);
    box.add(rib);
  }
  for (const fx of [-0.55, 0.55]) {
    const foot = part(new THREE.BoxGeometry(0.16, 0.24, 0.5), COL.dark);
    foot.position.set(fx, -0.52, 0);
    box.add(foot);
  }
  const boxLamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), LAMP.teal);
  boxLamp.position.set(-0.55, 0.47, -0.3);
  box.add(boxLamp);
  fixed.add(box);
  const MOUNT = new V(14.75, H + 3.16, -0.53);
  const MOUNT_Q = new THREE.Quaternion().setFromAxisAngle(Y, -Math.PI / 2); // the gauge face (local -X) to the viewer

  const PROBE_X = [15.9, 16.6, 17.3];
  const PROBE_DEG = 88;
  const probeLamps = PROBE_X.map((x) => {
    const rOut = lerp(2.44, 1.86, (x - 15) / 3.2);
    const g = new THREE.Group();
    g.add(strut(at(x, 1.7, PROBE_DEG), at(x, rOut + 0.45, PROBE_DEG), 0.07, COL.steel, { shift: mNoz.shift }));
    const head = part(new THREE.BoxGeometry(0.18, 0.14, 0.18), COL.dark, { shift: mNoz.shift });
    head.position.copy(at(x, rOut + 0.5, PROBE_DEG));
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), LAMP.green);
    lamp.position.copy(at(x, rOut + 0.64, PROBE_DEG));
    g.add(head, lamp);
    mNoz.group.add(g);
    return lamp;
  });

  // 07 the tests: 64 lamps lining the shaft, lit as the retrain passes through
  const helix = new Helix();
  const testHead = { value: -1 };
  const tests = kit.studs(helix, { spacing: helix.getLength() / 63.0001, color: COL.green, size: 0.05, glow: 0.75, lift: 0, head: testHead, time });
  fixed.add(tests.group);

  // ---- the traveller -------------------------------------------------------------------------
  const flat = (w: number, h: number, l: number) => new THREE.BoxGeometry(l, h, w).rotateY(Math.PI / 2); // long along the line
  const trav = new THREE.Group();
  const strip = part(flat(0.24, 0.018, 0.8), COL.chart, { pattern: 1, spec: 0.05, ink: 0.0012 });
  const vtag = part(new THREE.BoxGeometry(0.1, 0.03, 0.14), COL.tag, { ink: 0.0012 });
  vtag.position.set(0.1, 0.02, -0.3);
  vtag.rotation.y = 0.4;
  const card = part(flat(0.34, 0.024, 0.5), COL.card, { pattern: 4, ink: 0.0012 });
  trav.add(strip, vtag, card);
  world.add(trav);
  const serveCard = part(flat(0.34, 0.024, 0.5), COL.teal, { pattern: 4, ink: 0.0012 });
  const spike = part(flat(0.24, 0.018, 0.8), COL.spike, { pattern: 1, ink: 0.0012 });
  world.add(serveCard, spike);
  // the model: a gauge
  const gauge = new THREE.Group();
  const bezelGeo = new THREE.TorusGeometry(0.3, 0.035, 10, 44);
  bezelGeo.rotateY(-Math.PI / 2);
  const faceGeo = new THREE.CircleGeometry(0.3, 44);
  faceGeo.rotateY(-Math.PI / 2);
  const backGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.08, 32);
  backGeo.rotateZ(Math.PI / 2);
  backGeo.translate(0.045, 0, 0);
  const needleGeo = new THREE.BoxGeometry(0.012, 0.24, 0.026);
  needleGeo.translate(-0.02, 0.1, 0);
  const needle = part(needleGeo, COL.section, { ink: 0 });
  gauge.add(part(bezelGeo, COL.brass, { spec: 0.7 }), part(faceGeo, COL.chart, { pattern: 2, ink: 0 }), part(backGeo, COL.dark), needle);
  gauge.visible = false;
  world.add(gauge);

  // ---- the lines -------------------------------------------------------------------------------
  const lineMat = (head: { value: number }, from: { value: number }, ramp: boolean, core: THREE.Color) =>
    new THREE.ShaderMaterial({
      vertexShader: W.tubeVert,
      fragmentShader: W.gasFrag,
      uniforms: { uHead: head, uFrom: from, uRamp: { value: ramp ? 1 : 0 }, uCore: { value: core } },
    });
  const drawLine = (curve: THREE.Curve<THREE.Vector3>, head: { value: number }, o: { ramp?: boolean; core?: THREE.Color; r?: number; glow?: number; segs?: number } = {}) => {
    const segs = o.segs ?? 1600;
    const lit = new THREE.Group();
    lit.add(
      new THREE.Mesh(new THREE.TubeGeometry(curve, segs, o.r ?? 0.045, 10), lineMat(head, { value: 0 }, o.ramp ?? false, o.core ?? PAL.core)),
      new THREE.Mesh(new THREE.TubeGeometry(curve, Math.round(segs / 2), 0.19, 12), kit.glowMat(head, o.glow ?? 0.4, 0.06)),
    );
    const pencil = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.017, 6), kit.pencilMat(head));
    return { lit, pencil };
  };
  const route = new Route(PATH);
  const len = route.len;
  const head = { value: 0 };
  const main = drawLine(route, head, { ramp: true, segs: 3000 });
  world.add(main.lit, main.pencil);
  const T = ANCHOR.map((u) => route.tAt(u));
  // the paint front: the furthest the line has reached along the axis
  const PAINT_N = 1200;
  const paintX = new Float32Array(PAINT_N + 1);
  {
    let mx = -Infinity;
    for (let i = 0; i <= PAINT_N; i++) {
      mx = Math.max(mx, route.getPoint(i / PAINT_N, v1).x);
      paintX[i] = mx;
    }
  }
  const paintAt = (t: number) => paintX[Math.round(clamp01(t) * PAINT_N)];

  // the serving line: up from the die, out of the bleed port and along the cowl to the control box
  const rail = new THREE.CatmullRomCurve3(
    [
      at(6.38, rGas(6.38)),
      at(6.41, 1.64, 38),
      at(6.45, 1.76, 74),
      at(6.45, 2.35, 93),
      at(6.45, 3.02, 93),
      at(6.95, 3.32, 95),
      at(9.5, 3.42, 96),
      at(11.6, 3.36, 96),
      at(12.9, 3.3, 96),
      new V(13.68, H + 3.16, -0.22),
    ],
    false,
    'centripetal',
  );
  rail.arcLengthDivisions = 1200;
  const railHead = { value: 0 };
  const railLine = drawLine(rail, railHead, { core: COL.teal, r: 0.04, glow: 0.3, segs: 900 });
  world.add(railLine.lit, railLine.pencil);
  const railLen = rail.getLength();
  const railClimb = (() => {
    // the t on the serving line where it has left the port and runs aft
    for (let i = 0; i <= 400; i++) if (rail.getPointAt(i / 400, v1).y > H + 3.0) return i / 400;
    return 0.3;
  })();
  const railTAtX = (x: number) => {
    let best = railClimb;
    for (let i = Math.round(railClimb * 400); i <= 400; i++) if (rail.getPointAt(i / 400, v1).x <= x) best = i / 400;
    return best;
  };

  // the retrain: from the probe, round the nozzle, up the hollow shaft, out to the burners
  const retrain = new THREE.CatmullRomCurve3(
    [
      at(16.6, 2.78, PROBE_DEG),
      at(17.7, 2.72, 70),
      at(18.9, 2.3, 40),
      at(19.7, 1.25, 12),
      new V(19.85, H + 0.25, -0.2),
      new V(19.0, H + 0.02, -0.02),
      new V(17.0, H, 0),
      new V(14.0, H, 0),
      new V(11.4, H, 0),
      new V(10.75, H + 0.12, -0.3),
      at(10.35, 0.95, 18),
      at(9.9, 1.42, 16),
      at(9.25, rGas(9.25), 12),
      at(8.8, rGas(8.8), 8),
    ],
    false,
    'centripetal',
  );
  retrain.arcLengthDivisions = 1600;
  const reHead = { value: 0 };
  const reLine = drawLine(retrain, reHead, { core: COL.green, r: 0.045, glow: 0.45, segs: 1400 });
  world.add(reLine.lit, reLine.pencil);
  const reT = (p: THREE.Vector3) => {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i <= 2000; i++) {
      const d = retrain.getPointAt(i / 2000, v1).distanceToSquared(p);
      if (d < bd) {
        bd = d;
        best = i / 2000;
      }
    }
    return best;
  };
  const RE_IN = reT(new V(19.0, H, 0));
  const RE_OUT = reT(new V(11.2, H, 0));
  /** The retrain head at a (float) frame of stage 07: round to the bore, up the shaft, out to the burners. */
  const retrainAt = (fc: number) => {
    if (fc < 3) return 0;
    if (fc < 9) return lerp(0, RE_IN, smooth01((fc - 3) / 6));
    if (fc < 34) return lerp(RE_IN, RE_OUT, (fc - 9) / 25);
    return lerp(RE_OUT, 1, smooth01((fc - 34) / 6));
  };

  // air drawn as moving strokes once the engine is painted: core streamlines, and the bypass
  const flowMat = (k: number, length: number) =>
    new THREE.ShaderMaterial({
      vertexShader: W.tubeVert,
      fragmentShader: W.flowFrag,
      uniforms: { uTime: time, uSpeedK: { value: k }, uLen: { value: length }, uPaint: paint },
    });
  for (const deg of [-14, 22, 56]) {
    const pts: THREE.Vector3[] = [];
    for (let x = -3; x <= 20.6; x += 0.5) pts.push(at(x, rGas(x) + (deg === 22 ? 0.12 : -0.1), deg));
    const cv = new THREE.CatmullRomCurve3(pts);
    world.add(new THREE.Mesh(new THREE.TubeGeometry(cv, 600, 0.013, 5), flowMat(1.1, cv.getLength())));
  }
  for (const deg of [-18, 30]) {
    const cv = new THREE.CatmullRomCurve3([at(-3.5, 3.4, deg), at(0, 3.3, deg), at(2.75, 3.35, deg + 2), at(4.4, 3.45, deg + 4), at(7.5, 3.75, deg + 6)]);
    world.add(new THREE.Mesh(new THREE.TubeGeometry(cv, 240, 0.013, 5), flowMat(0.8, cv.getLength())));
  }

  const nib = kit.nib();
  const reNib = kit.nib();
  world.add(nib.bead, nib.halo, reNib.bead, reNib.halo);

  // ---- framing: the action of each station -------------------------------------------------
  const F: Shot[] = [
    { p: new V(0.6, H + 4.95, -0.9), r: 2.0, u: ANCHOR[0] },
    { p: new V(2.5, H - 0.9, -2.8), r: 2.9, u: ANCHOR[1] },
    { p: new V(4.25, H + 0.55, -1.45), r: 1.75, u: ANCHOR[2] },
    { p: new V(6.5, H + 1.3, -1.1), r: 2.05, u: ANCHOR[3] },
    { p: new V(9.25, H + 1.15, -1.1), r: 2.2, u: ANCHOR[4] },
    { p: new V(14.6, H + 1.7, -0.9), r: 2.9, u: ANCHOR[5] },
    { p: new V(16.1, H + 1.6, -0.7), r: 2.5, u: ANCHOR[6] },
  ];
  /** The whole hot section, for the retrain's end and the hold. */
  const WIDE: Shot = { p: new V(13.8, H + 0.9, -0.5), r: 5.0, u: ANCHOR[5], lift: 0.6 };

  // ---- the timeline ---------------------------------------------------------------------------
  const sample = (p: number): Sample => {
    const { stage, local } = stageAt(p);
    let t: number;
    let dwell = -1;
    if (stage === 0) {
      t = T[0];
      dwell = local < OPEN ? -1 : clamp01((local - OPEN) / (1 - OPEN));
    } else if (stage === 7) {
      t = T[6];
    } else if (local < TRAVEL) {
      t = lerp(T[stage - 1], T[stage], smooth01(local / TRAVEL));
    } else {
      t = T[stage];
      dwell = (local - TRAVEL) / (1 - TRAVEL);
    }
    const frame = dwell < 0 ? 1 : Math.min(48, Math.max(1, Math.round(1 + 47 * dwell)));
    return { t, stage, local, dwell, frame };
  };
  const progressOf = (s: Sample) => STARTS[s.stage] + SHARE[s.stage] * s.local;
  const wearOf = (s: Sample) => {
    // a fresh engine until the model is served; then the drift shows as wear
    const onset = s.stage < 5 ? 0 : s.stage === 5 ? smooth01((s.local - 0.25) / 0.5) : 1;
    return onset * smooth01((drift - 0.08) / 0.85);
  };

  let lastKey = '';
  const apply = (s: Sample, clock: number) => {
    const { stage, dwell, frame: f } = s;
    const isAt = (n: number) => stage === n && dwell >= 0;
    const past = (n: number, fr = HIT) => stage > n || (isAt(n) && f >= fr);
    const over = drift >= THRESHOLD;
    const opening = stage === 0 && dwell < 0;
    time.value = clock;

    // the exploded view: modules slide apart along the shaft as the camera pulls back
    const ex = stage === 7 ? smooth01((s.local - 0.1) / 0.55) : 0;
    for (const m of mods) {
      m.shift.value = m.k * ex;
      m.group.position.x = m.shift.value;
      for (const r of m.rows) r.position.x = m.shift.value;
    }
    chart.shadow.value.set(-1.6 - 2.6 * ex, 18.8 + 2.7 * ex, 4.6, 0.2);

    // the line: the nib leads, the airbrush follows it along the axis
    const end = stage === 7 ? s.local : 0;
    const nibT = opening ? 0 : Math.min(1, s.t + 0.5 / len + end * (1 - s.t));
    head.value = nibT;
    nib.head.value = nibT;
    route.getPoint(nibT, nib.bead.position);
    nib.halo.position.copy(nib.bead.position);
    nib.bead.visible = nib.halo.visible = !opening && stage < 7;
    let front = paintAt(nibT) + 0.6;
    if (stage === 0) front = opening ? -6 : lerp(-6, front, smooth01(dwell / 0.3));
    if (stage === 7) front = lerp(front, 40, smooth01(s.local * 1.8));
    paint.value = front;

    // drift as wear: the temper tint and the eroded compressor tips; the probes; the forecast on the wall
    const w = wearOf(s);
    wear.value = w;
    erode.value = w * 0.9;
    const renewed = over && (stage === 7 || (isAt(6) && f >= 40));
    chart.now.value = Math.min(0.93, 0.14 + 0.45 * progressOf(s) + 0.22 * w);
    chart.spread.value = renewed ? lerp(0.04 + 0.42 * w, 0.05, stage === 7 ? 1 : smooth01((f - 40) / 6)) : 0.04 + 0.42 * w;

    // the engine runs: spools turn, the recorder drum turns under its pen
    lp.rotation.x = clock * 2.4;
    hp.rotation.x = clock * 3.4;
    drum.rotation.x = clock * 0.8;
    pen.rotation.y = Math.sin(clock * 9) * 0.1;

    // what the traveller is now: strip -> (tagged) -> feature card; then the gauge rides on its own
    const travT = stage >= 6 ? T[5] : s.t;
    place(trav, route, travT, 0.04);
    const cutDone = past(3);
    const modelled = past(4);
    trav.visible = !opening && !modelled;
    strip.visible = !cutDone;
    strip.scale.z = stage > 0 ? 1 : dwell < 0.12 ? 0.15 : dwell < 0.22 ? 0.45 : dwell < 0.32 ? 0.75 : 1; // torn off the drum
    vtag.visible = past(2) && !cutDone;
    card.visible = cutDone && !modelled;

    // 02 the contract: a good reading passes the ring (green); now and then a bad one is turned out to the bin
    const ph = (clock % 4.8) / 4.8;
    spike.visible = stage === 1 && clock > 0 && ph < 0.55;
    let gateCol: THREE.ShaderMaterial = gateMat;
    if (spike.visible) {
      if (ph < 0.18) place(spike, route, T[1] - ((1 - ph / 0.18) * 1.8) / len, 0.04);
      else {
        const k = smooth01((ph - 0.18) / 0.37);
        reject.getPointAt(k, spike.position);
        reject.getTangentAt(k, v1);
        spike.lookAt(v2.copy(spike.position).add(v1));
      }
      if (ph > 0.15 && ph < 0.26) gateCol = LAMP.red;
    }
    if (gateCol !== LAMP.red && past(1) && (stage > 1 || f < HIT + 10)) gateCol = LAMP.green;
    gate.material = gateCol;

    // 03 version: the press comes down (15-20) and clips the tag on at the hit; 04 features: the die cuts
    const stroke = (n: number) => (isAt(n) ? (f >= 15 && f <= 20 ? (f - 14) / 6 : f > 20 && f < 27 ? 1 : 0) : 0);
    press.ram.position.y = press.rest - 0.36 * stroke(2);
    die.ram.position.y = die.rest - 0.36 * stroke(3);

    // the serving copy: out of the bleed port and along the cowl to the control box
    let railT = 0;
    if (cutDone) {
      if (isAt(3)) railT = railClimb * clamp01((f - HIT) / 16);
      else if (stage >= 6 || isAt(5)) railT = 1;
      else railT = Math.max(railClimb, railTAtX(route.getPoint(travT, v1).x));
    }
    railHead.value = cutDone ? Math.min(1, railT + 0.3 / railLen) : 0;
    serveCard.visible = cutDone && railT < 0.995 && stage < 7;
    if (serveCard.visible) {
      rail.getPointAt(railT, serveCard.position).addScaledVector(Y, 0.04);
      rail.getTangentAt(railT, v1);
      serveCard.lookAt(v2.copy(serveCard.position).add(v1));
    }

    // 05 train: the burners light one after another (2-17); the model forms at the hit; the run is stamped (29-34)
    flames.forEach((fl, k) => {
      const f0 = 2 + k * 3;
      const lit = stage > 4 || (isAt(4) && f >= f0);
      fl.visible = lit && !opening;
      const flare = over && isAt(6) && f >= 36 && f <= 44 ? 1.18 : 1;
      fl.scale.setScalar(lit && isAt(4) && f < f0 + 2 ? 0.5 : flare);
    });
    const sd = isAt(4) ? (f >= 29 && f <= 31 ? (f - 28) / 3 : f > 31 && f < 35 ? 1 : 0) : 0;
    stamp.position.copy(stampRest).addScaledVector(Y, -0.39 * sd);

    gauge.visible = modelled;
    if (modelled) {
      const hop = stage >= 6 ? 1 : isAt(5) ? smooth01((f - 1) / 9) : 0;
      place(gauge, route, travT, 0.34);
      const grow = isAt(4) ? clamp01((f - HIT + 1) / 4) : 1;
      gauge.scale.setScalar(lerp(0.3, 1, grow));
      if (hop > 0) {
        v3.copy(gauge.position);
        gauge.position.lerpVectors(v3, MOUNT, hop).addScaledVector(Y, Math.sin(Math.PI * hop) * 1.1);
        q2.copy(gauge.quaternion);
        gauge.quaternion.slerpQuaternions(q2, MOUNT_Q, hop);
      }
    }
    // the needle: sweeps up at the hit, then reads, wavering with drift once served; calm again after a retrain
    const served = stage >= 5;
    const reading = 0.35 + (served && !renewed ? drift * 1.5 : 0) + Math.sin(clock * 2.1) * (served ? 0.05 : 0.015);
    const sweep = isAt(4) ? clamp01((f - HIT) / 6) : 1;
    needle.rotation.x = lerp(2.2, -reading + 0.9, sweep);
    boxLamp.material = served ? LAMP.green : LAMP.teal;

    // 06 the probes: green, amber one after another as the drift rises, all red past the threshold
    probeLamps.forEach((l, k) => {
      const flick = Math.sin(clock * 6 + k * 1.9) > -0.5;
      if (stage < 5 || w < 0.02) l.material = LAMP.green;
      else if (over && !renewed) l.material = flick ? LAMP.red : LAMP.amber;
      else l.material = drift > 0.22 + 0.13 * k && !renewed ? LAMP.amber : LAMP.green;
    });

    // 07 retrain: past the threshold the line runs from the probe up the shaft to the burners; the tests light
    const fc = isAt(6) ? 1 + 47 * dwell : stage > 6 ? 48 : 0;
    reLine.lit.visible = over;
    const rh = over ? (stage > 6 ? 1 : isAt(6) ? retrainAt(fc) : 0) : 0;
    reHead.value = rh;
    reNib.head.value = rh;
    reNib.bead.visible = reNib.halo.visible = over && isAt(6) && fc > 3 && fc < 41;
    retrain.getPointAt(rh, reNib.bead.position);
    reNib.halo.position.copy(reNib.bead.position);
    const pulseX = retrain.getPointAt(rh, v1).x;
    testHead.value = !over ? -1 : stage > 6 || fc >= 34 ? 2 : rh >= RE_IN ? clamp01((17.8 - pulseX) / 6.6) : -1;

    const key = `${stage}|${dwell < 0 ? -1 : f}`;
    if (key !== lastKey) {
      lastKey = key;
      onState?.({ stage, dwell, frame: f });
    }
  };

  // ---- camera ---------------------------------------------------------------------------------
  // At a station the camera walks round it while it plays (ORBIT). Between stations it drops in
  // behind the reading and chases it through the engine: down the front, through the fan, between the
  // compressor rows, through the burners and the turbine. It opens by flying in through the pencil
  // layout of the engine and climbing out of the cut; the retrain rides up the inside of the shaft.
  const FP = new V();
  const CP = new V();
  const CL = new V();
  const cam = { pos: CP, look: CL, w: 0 };
  const yawOf = (s: Sample, i: number) => ORBIT[i] * ((s.dwell < 0 ? 0 : s.dwell) - 0.5);
  const EXIT = new V(5.5, H + 7.6, -7.8);
  const isPortrait = () => canvas.clientWidth < canvas.clientHeight * 0.8;
  // The closing (world space, read by the engine each frame). On a wide screen the card covers the
  // upper left, so the exploded engine sits low and to the right under it, the wall chart above; on a
  // phone the card is below, so the engine is centred.
  const CLOSE_POS = new V();
  const CLOSE_LOOK = new V();
  const setClosing = () => {
    const portrait = isPortrait();
    CLOSE_POS.set(portrait ? 4.9 : 3.7, 26.7, 46.1);
    CLOSE_LOOK.set(portrait ? 8.6 : 3.7, H + 5.9, -4);
  };
  setClosing();
  /** Framing in the build's coordinates; `shot` hands it to the engine mirrored like the world. */
  const shotLocal = (s: Sample): Shot => {
    const over = drift >= THRESHOLD;
    const portrait = isPortrait();
    setClosing();
    if (s.stage === 0 || s.dwell >= 0 || s.stage === 7) {
      const i = Math.min(6, s.stage);
      FP.copy(F[i].p);
      let { r, u } = F[i];
      let lift = 0;
      let yaw = s.stage === 7 ? 0 : yawOf(s, i);
      cam.w = 0;
      if (i === 6) {
        // widen to the whole hot section (the retrain's end, the hold, and the closing)
        const fc = s.stage === 6 ? 1 + 47 * Math.max(0, s.dwell) : 48;
        const e = s.stage === 7 ? 1 : over ? smooth01((fc - 37) / 6) : 0.55 * smooth01((s.dwell - 0.4) / 0.4);
        FP.lerp(WIDE.p, e);
        r = lerp(r, WIDE.r * (portrait ? 1.3 : 1), e);
        u = lerp(u, WIDE.u, e);
        lift = (WIDE.lift ?? 0) * e;
        yaw *= 1 - e;
        if (over && s.stage === 6 && s.dwell >= 0) {
          // the ride: in at the back of the engine and up the hollow shaft behind the retrain pulse
          const px = retrain.getPointAt(retrainAt(fc), v1).x;
          const x = Math.min(21.2, Math.max(px, 10.9) + 1.9);
          // high in the bore (radius 0.5), so the line runs low through the frame to the vanishing point
          CP.set(x, H + 0.25, 0.05);
          CL.set(x - 4.5, H + 0.06, 0.02);
          cam.w = smooth01((fc - 8) / 5) * (1 - smooth01((fc - 33) / 6));
        }
      }
      if (s.stage === 0 && s.local < OPEN + 0.22) {
        // the opening: along the gas path through the pencil layout, then up out of the cut
        const e = clamp01(s.local / (OPEN + 0.04));
        if (e < 0.72) {
          const x = lerp(-34, 7.8, smooth01(e / 0.72));
          if (x < -2.6) CP.set(x, H + 0.32, -2.6);
          else at(x, rGas(x) + 0.06, 9, CP);
          const xa = Math.max(x + 3.5, -2.0);
          at(xa, rGas(xa), 4, CL);
        } else {
          const k = smooth01((e - 0.72) / 0.28);
          at(7.8, rGas(7.8) + 0.06, 9, CP).lerp(EXIT, k);
          at(11.3, rGas(11.3), 4, CL).lerp(F[0].p, smooth01(k * 1.4));
        }
        cam.w = 1 - smooth01((s.local - OPEN - 0.02) / 0.2);
      }
      return { p: FP, r, u, lift, yaw, cam };
    }
    const a = F[s.stage - 1];
    const b = F[s.stage];
    const e = smooth01(s.local / TRAVEL);
    const bump = Math.sin(Math.PI * e);
    FP.copy(a.p).lerp(b.p, e);
    FP.lerp(route.getPoint(s.t, v2).addScaledVector(Y, 0.4), bump * 0.7);
    // the chase: just behind and above the reading, looking down the line ahead of it
    route.getPoint(Math.max(0, s.t - 1.5 / len), CP).add(v2.set(0, 0.24, -0.2));
    route.getPoint(Math.min(1, s.t + 2.6 / len), CL).addScaledVector(Y, 0.05);
    // nothing rides the last leg (the model is mounted on the box) and the probes stand on top, not
    // on the gas path: slide over from the box to the probes instead of chasing out of the exhaust
    cam.w = s.stage === 6 ? 0 : Math.pow(bump, 0.6) * 0.92;
    return {
      p: FP,
      r: lerp(a.r, b.r, e) * (1 + 0.15 * bump),
      u: lerp(a.u, b.u, e),
      yaw: lerp(ORBIT[s.stage - 1] * 0.5, -ORBIT[s.stage] * 0.5, e),
      cam,
    };
  };
  const outP = new V();
  const outCam = { pos: new V(), look: new V(), w: 0 };
  const shot = (s: Sample): Shot => {
    const sh = shotLocal(s);
    outCam.pos.copy(cam.pos);
    outCam.look.copy(cam.look);
    outCam.w = cam.w;
    toWorld(outCam.pos);
    toWorld(outCam.look);
    return { ...sh, p: toWorld(outP.copy(sh.p)), cam: outCam };
  };
  /** The line as the engine's camera sees it: mirrored like the world, the viewer's side now +Z. */
  const VIEW_PATH: PathLike = {
    base: (u, out) => toWorld(PATH.base(u, out)),
    tangent: (u, out) => toWorld(PATH.tangent(u, out)),
    outward: (_u, out) => out.set(0, 0, 1),
  };

  // ---- tags -------------------------------------------------------------------------------
  const isAtS = (s: Sample, n: number) => s.stage === n && s.dwell >= 0;
  const wp = (o: THREE.Object3D, x: number, y: number, z: number) => (out: THREE.Vector3) => o.localToWorld(out.set(x, y, z));
  const shifted = (m: Mod, p: THREE.Vector3) => (out: THREE.Vector3) => toWorld(out.copy(p).setX(p.x + m.shift.value));
  // on a phone the rail above already numbers the steps and seven keys would pile up on a small engine
  const closingKey = (s: Sample) => s.stage === 7 && s.local > 0.55 && !isPortrait();
  const tagDefs: TagDef<Sample>[] = [
    { id: 'turbofan', on: (s) => s.stage === 0 && s.local > OPEN + 0.06, at: shifted(mNac, at(-1.2, 4.75, 40)), dx: -150, dy: -60 },
    { id: 'readings', on: (s) => s.stage === 0 && s.dwell > 0.4, at: wp(trav, 0, 0.03, 0), dx: 150, dy: -70 },
    { id: 'contract', on: (s) => s.stage === 1 && s.local > 0.3, at: wp(gate, 0, 0.3, 0), dx: -150, dy: -70 },
    { id: 'rejected', on: (s) => s.stage === 1 && s.local > 0.55, at: wp(bin, 0, 0.32, 0), dx: 150, dy: 40 },
    { id: 'version', on: (s) => s.stage === 2 && s.local > 0.3, at: wp(press.housing, 0, 0.24, 0), dx: 150, dy: -70 },
    { id: 'features', on: (s) => s.stage === 3 && s.local > 0.3, at: wp(die.housing, 0, 0.24, 0), dx: -150, dy: -70 },
    { id: 'noskew', on: (s) => isAtS(s, 3) && s.frame >= HIT + 8, at: wp(serveCard, 0, 0.03, 0), dx: 150, dy: -50 },
    { id: 'xgboost', on: (s) => s.stage === 4 && s.local > 0.3 && flames[1].visible, at: wp(flames[1], 0.9, 0, 0), dx: -150, dy: 90 },
    { id: 'model', on: (s) => isAtS(s, 4) && s.frame >= HIT + 2, at: wp(gauge, 0, 0.36, 0), dx: 150, dy: -80 },
    { id: 'ledger', on: (s) => isAtS(s, 4) && s.frame >= 29, at: wp(ledger, -0.3, 0.1, 0), dx: 140, dy: -40 },
    { id: 'serving', on: (s) => s.stage === 5 && s.local > 0.3, at: wp(box, 0, 0.45, 0), dx: 60, dy: -120 },
    { id: 'drift', on: (s) => s.stage === 5 && s.local > 0.45, at: wp(probeLamps[1], 0, 0.1, 0), dx: -120, dy: -60 },
    {
      id: 'retrain',
      on: (s) => drift >= THRESHOLD && isAtS(s, 6) && (s.frame < 10 || s.frame > 40),
      at: (o) => toWorld(o.copy(reNib.bead.visible ? reNib.bead.position : at(19.6, 1.3, 12))),
      dx: -140,
      dy: -80,
    },
    { id: 'hold', on: (s) => drift < THRESHOLD && s.stage === 6 && s.local > 0.3, at: wp(probeLamps[1], 0, 0.1, 0), dx: -130, dy: -80 },
    { id: 'tests', on: (s) => drift >= THRESHOLD && isAtS(s, 6) && s.frame >= 14, at: (o) => toWorld(o.set(15.2, H + 0.42, -0.2)), dx: 150, dy: 70 },
    // the numbered key on the exploded view: one number per pipeline step, as on the rail
    { id: 'key1', on: closingKey, at: wp(recorder, 0, 0.95, 0), dx: -80, dy: -70 },
    { id: 'key2', on: closingKey, at: wp(gate, 0, -0.3, 0), dx: -90, dy: 62 },
    { id: 'key3', on: closingKey, at: wp(press.housing, 0, 0.25, 0), dx: -85, dy: -85 },
    { id: 'key4', on: closingKey, at: (o) => port.getWorldPosition(o).addScaledVector(Y, 0.4), dx: 60, dy: -150 },
    { id: 'key5', on: closingKey, at: wp(flames[1], 0.6, 0, 0), dx: 40, dy: 80 },
    { id: 'key6', on: closingKey, at: wp(box, 0, 0.45, 0), dx: 90, dy: -90 },
    { id: 'key7', on: closingKey, at: (o) => toWorld(o.set(17.6, H + 0.62, -0.2)), dx: 110, dy: 66 },
  ];
  // the offsets above were set on the unmirrored view: keep each tag on the same side of its object
  const tags = tagDefs.map((t) => ({ ...t, dx: -t.dx }));

  const rt = runJourney<Sample>({
    canvas,
    tagsEl: opts.tags,
    kit,
    scene,
    path: VIEW_PATH,
    sample,
    apply,
    shot,
    // the closing pulls back to the whole sheet: the exploded engine, the chart on the wall behind it
    closing: { stage: 7, pos: CLOSE_POS, look: CLOSE_LOOK, phoneScale: 1.75 },
    tags,
    view: { out: 8, back: 2.6, up: 3.2 }, // three-quarter from the front, above: the classic cutaway view
    far: 420,
    post: { frag: W.airbrushFrag },
  });
  return {
    ...rt,
    setDrift(d) {
      drift = clamp01(d);
      rt.refresh();
    },
  };
}
