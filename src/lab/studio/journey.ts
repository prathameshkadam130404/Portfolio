/**
 * The Night Studio (docs/3D-JOURNEYS.md section 18): one blacked-out room for three projects.
 *
 * Nothing in the room gives light except the work. A slate where a handwritten problem is written in
 * light and solved by a plotter (the solver agent) and a cyan loupe (the answer-extraction agent); a
 * newspaper page whose words light by their weight, beside a speaker's card of 27 lamps and a row of
 * boosted trees that turn a verdict lamp; a hanging mobile of practice problems that glow when solved,
 * dim when left, and light again as revision walks the tree. Each lights only what is near it, in its
 * own colour; the rest is black. A pencil guide line, which gives no light, joins them.
 *
 * Built on the shared engine (../journey/engine.ts): runtime, framing, tags. Its light plate (layer 1)
 * carries every halo; ./shaders.ts paints the surfaces and finishes the print.
 */
import * as THREE from 'three';
import { c, clamp01, createKit, lerp, runJourney, smooth01, Y, type PathLike, type Safe, type Shot, type TagDef } from '../journey/engine';
import * as SP from '../spiral/shaders';
import * as G from './shaders';
import { handBox, handLine, ink, write, type P2 } from './hand';
import { pageMaps, paintMaps, rng, type Kind, type Maps } from './paint';

export const STAGE_COUNT = 7;
/** Scroll share per stage; the last is the pull-back over the whole studio. */
const SHARE = [0.12, 0.15, 0.17, 0.15, 0.15, 0.15, 0.11];
const STARTS = SHARE.map((_, i) => SHARE.slice(0, i).reduce((a, b) => a + b, 0));
const TRAVEL = 0.38;
const V = THREE.Vector3;

// station clip frames (1..48) of the decisive moments
const FAIL = 8; // 03: the first model's call fails
const SWAP = 18; // 03: the fallback pen swings in
const BOXED = 43; // 03: the answer is boxed
const VERDICT = 40; // 05: the verdict lands
const RELIT = 45; // 06: revision lights the last card

// ---- palette: the ACR look's, as linear colours --------------------------------------------------
const VOID = c('#0b0a0f');
const INK = c('#040306');
const GRAPHITE = c('#2e2a37');
const CORE = c('#fff4d6');
const LIGHT = c('#ffd68a');
const EDGE = c('#e0a033');
const GLOW = c('#f4bd55');
const CYAN = c('#38c3e6');
const MAGENTA = c('#e6458c');
const RED = c('#c8262c');
const GREEN = c('#3c9a58');
const mixc = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, t);
const CYAN_CORE = mixc(CORE, CYAN, 0.45);
const MAG_CORE = mixc(CORE, MAGENTA, 0.45);
const RED_CORE = mixc(CORE, RED, 0.55);
const GREEN_CORE = mixc(CORE, GREEN, 0.5);
const PAL = { void: VOID, light: LIGHT, core: CORE, edge: EDGE, graphite: GRAPHITE, ink: INK, glow: GLOW };
const fract = (x: number) => x - Math.floor(x);

// ---- where things stand -------------------------------------------------------------------------
const S0 = new V(-9, 0, 0); // the slate
const P0 = new V(0, 0, -2); // the press of claims
const M0 = new V(9, 0, 0.5); // the mobile

export interface StageState {
  stage: number;
  dwell: number;
  frame: number;
}
type Sample = { stage: number; local: number; dwell: number; frame: number };

export function stageAt(p: number): { stage: number; local: number } {
  let i = SHARE.length - 1;
  while (i > 0 && p < STARTS[i]) i--;
  return { stage: i, local: clamp01((p - STARTS[i]) / SHARE[i]) };
}
/** Scroll position of each station's still (the stage rail and the Print Edition). */
export function stillAt(stage: number) {
  return STARTS[stage] + SHARE[stage] * (stage === 0 ? 0.92 : stage === 6 ? 0.94 : TRAVEL + (1 - TRAVEL) * 0.97);
}

export interface Journey {
  setProgress(p: number): void;
  setSafe(s: Safe): void;
  still(p: number): void;
  start(): void;
  stop(): void;
  resize(): void;
  setFail(on: boolean): void;
}

type U<T> = { value: T };
type Smear = { v: U<THREE.Vector3>; c: U<THREE.Vector3>; obj: THREE.Object3D; prev: THREE.Vector3; has: boolean };

export async function createJourney(opts: {
  canvas: HTMLCanvasElement;
  tags?: HTMLElement | null;
  fail: boolean;
  onState?: (s: StageState) => void;
}): Promise<Journey> {
  const { canvas, onState } = opts;
  let fail = opts.fail;
  const kit = createKit(PAL);
  const scene = new THREE.Scene();

  // ---- lights: twelve slots, four per island; each a place and a colour x strength ----------------
  const LP = Array.from({ length: 12 }, () => new V(0, -99, 0));
  const LC = Array.from({ length: 12 }, () => new V());
  const setLight = (i: number, p: THREE.Vector3, col: THREE.Color, k: number) => {
    LP[i].copy(p);
    LC[i].set(col.r * k, col.g * k, col.b * k);
  };
  const SH = {
    uLP: { value: LP },
    uLC: { value: LC },
    uVoid: { value: VOID },
    uReach: { value: 1.1 },
    uPx: kit.px,
    uBoil: { value: 0 },
    uGain: { value: 1 },
  };
  const flick = { value: 1 };
  const ZERO: U<THREE.Vector3> = { value: new V() };

  // ---- painted materials ----------------------------------------------------------------------------
  const MAPS = {} as Record<Kind, Maps>;
  (['wood', 'slate', 'paper', 'card', 'brass', 'enamel', 'floor'] as Kind[]).forEach((k, i) => (MAPS[k] = paintMaps(k, 7 + i * 13)));
  const smears: Smear[] = [];
  const smear = (obj: THREE.Object3D): Smear => {
    const sm = { v: { value: new V() }, c: { value: new V() }, obj, prev: new V(), has: false };
    smears.push(sm);
    return sm;
  };
  const paintMat = (kind: Kind, o: { rep?: [number, number]; swap?: boolean; sm?: Smear } = {}) =>
    new THREE.ShaderMaterial({
      vertexShader: G.paintVert,
      fragmentShader: G.paintFrag,
      uniforms: {
        uLit: { value: MAPS[kind].lit },
        uShade: { value: MAPS[kind].shade },
        uCtrl: { value: MAPS[kind].ctrl },
        uRep: { value: new THREE.Vector2(...(o.rep ?? [1, 1])) },
        uSwap: { value: o.swap ? 1 : 0 },
        ...SH,
        uSmear: o.sm?.v ?? ZERO,
        uSmearC: o.sm?.c ?? ZERO,
        uEmit: { value: null },
        uEmitOn: { value: 0 },
        uRead: { value: 0 },
        uRing: { value: 0 },
        uWordCol: { value: CYAN_CORE },
        uRingCol: { value: LIGHT },
        uInkCol: { value: c('#221d2b') },
      },
    });
  const additive = {
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  } as const;

  /** A light object: its flat body on layer 0 and its halo on the light plate (layer 1), one head. */
  const lightObj = (
    geo: THREE.BufferGeometry,
    haloGeo: THREE.BufferGeometry | null,
    core: THREE.Color,
    edge: THREE.Color,
    o: { mode?: number; band?: number; glow?: number; halo?: THREE.Color; sm?: Smear; level?: U<number> } = {},
  ) => {
    const head = { value: 1 };
    const from = { value: 0 };
    const level = o.level ?? { value: 1 };
    const glow = { value: o.glow ?? 0.55 };
    const coreU = { value: core };
    const edgeU = { value: edge };
    const haloCol = { value: o.halo ?? edge };
    const body = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        vertexShader: G.paintVert,
        fragmentShader: G.emitFrag,
        uniforms: {
          uCore: coreU,
          uEdge: edgeU,
          uHead: head,
          uFrom: from,
          uLevel: level,
          uBand: { value: o.band ?? 0.42 },
          uMode: { value: o.mode ?? 0 },
          uSmear: o.sm?.v ?? ZERO,
          uSmearC: o.sm?.c ?? ZERO,
        },
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    if (haloGeo) {
      const halo = new THREE.Mesh(
        haloGeo,
        new THREE.ShaderMaterial({
          vertexShader: G.paintVert,
          fragmentShader: G.haloFrag,
          uniforms: {
            uColor: haloCol,
            uGlow: glow,
            uHead: head,
            uFrom: from,
            uMode: { value: o.mode ?? 0 },
            uFlick: flick,
            uLevel: level,
            uSmear: o.sm?.v ?? ZERO,
            uSmearC: o.sm?.c ?? ZERO,
          },
          ...additive,
        }),
      );
      halo.layers.set(1);
      body.add(halo);
    }
    return { body, head, from, level, glow, core: coreU, edge: edgeU, halo: haloCol };
  };
  type LightObj = ReturnType<typeof lightObj>;

  // ---- pencil: every solid sketched first; each island draws on in its turn -----------------------------
  const boilT = { value: 0 };
  const uRes = { value: new THREE.Vector2(1, 1) };
  const sketchMat = () =>
    new THREE.ShaderMaterial({
      vertexShader: G.sketchVert,
      fragmentShader: G.sketchFrag,
      uniforms: { uDraw: { value: 0 }, uGraphite: { value: mixc(GRAPHITE, CORE, 0.08) }, uBoilT: boilT, uRes, uPx: kit.px },
    });
  const sketchR = rng(5);
  const sketch = (mesh: THREE.Mesh, mat: THREE.ShaderMaterial, angle = 32) => {
    const eg = new THREE.EdgesGeometry(mesh.geometry, angle);
    const n = eg.getAttribute('position').count;
    const ord = new Float32Array(n);
    const base = sketchR() * 0.62;
    for (let i = 0; i < n; i += 2) ord[i] = ord[i + 1] = base + 0.38 * (i / Math.max(1, n));
    eg.setAttribute('aOrder', new THREE.BufferAttribute(ord, 1));
    mesh.add(new THREE.LineSegments(eg, mat));
    return mesh;
  };
  const solid = (geo: THREE.BufferGeometry, kind: Kind, sk: THREE.ShaderMaterial, o: { rep?: [number, number]; swap?: boolean; sm?: Smear } = {}) =>
    sketch(new THREE.Mesh(geo, paintMat(kind, o)), sk);
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => {
    o.position.set(x, y, z);
    return o;
  };

  /** Kirby dots: dark cores ringed with a light's colour, in the local XY plane, shown on the hit frames. */
  const kirby = (color: THREE.Color, count: number, seed: number, r0: number, r1: number, size: number) => {
    const r = rng(seed);
    const pos = new Float32Array(count * 3);
    const sz = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + r() * 0.3;
      const rr = r0 + r() * (r1 - r0);
      pos.set([Math.cos(a) * rr, Math.sin(a) * rr, 0.02 + r() * 0.05], i * 3);
      sz[i] = size * (0.6 + r() * 0.8);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: SP.burstVert,
      fragmentShader: SP.burstFrag,
      uniforms: { uScale: { value: 1 }, uPx: kit.px, uH: kit.uH, uColor: { value: color }, uVoid: { value: VOID }, uCore: { value: 0.5 } },
    });
    const points = new THREE.Points(g, mat);
    points.visible = false;
    const show = (f: number, hit: number, on: boolean) => {
      points.visible = on && f >= hit && f <= hit + 1; // two drawings, then gone (the stills sit later)
      points.scale.setScalar(f === hit ? 1 : 1.35);
      mat.uniforms.uCore.value = f === hit ? 0.42 : 0.62;
    };
    return { points, show };
  };

  /** Lamp beads (point sprites): the first `count` are lit. */
  const lamps = (pts: THREE.Vector3[], core: THREE.Color, edge: THREE.Color, size: number, glow = 0.7) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p.x, p.y, p.z]), 3));
    g.setAttribute('aIdx', new THREE.Float32BufferAttribute(pts.map((_, i) => i), 1));
    const count = { value: 0 };
    const body = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        vertexShader: G.lampVert,
        fragmentShader: G.lampFrag,
        uniforms: { uCount: count, uSize: { value: size }, uPx: kit.px, uH: kit.uH, uCore: { value: core }, uEdge: { value: edge }, uDark: { value: mixc(VOID, GRAPHITE, 0.6) } },
      }),
    );
    const halo = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        vertexShader: G.lampVert,
        fragmentShader: G.lampHaloFrag,
        uniforms: { uCount: count, uSize: { value: size * 5 }, uPx: kit.px, uH: kit.uH, uColor: { value: edge }, uGlow: { value: glow }, uFlick: flick },
        ...additive,
      }),
    );
    halo.layers.set(1);
    body.add(halo);
    return { body, count };
  };

  const sp = new V();
  const wv = new V();
  const lp = new V();
  const nib = new THREE.Vector2();
  const tmp2 = new THREE.Vector2();

  // =================================================================================================
  // The floor, and the pencil guide line across it
  // =================================================================================================
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(90, 50).rotateX(-Math.PI / 2), paintMat('floor', { rep: [18, 10] })));
  const guideCurve = new THREE.CatmullRomCurve3([
    new V(-16, 0, 6.5),
    new V(-9.5, 0, 3.4),
    new V(-4.6, 0, 3.9),
    new V(-0.5, 0, 2.3),
    new V(4.6, 0, 3.9),
    new V(9, 0, 3.6),
    new V(15.5, 0, 6.2),
  ]);
  const guideDraw = { value: 0 };
  {
    const N = 900;
    const pos: number[] = [];
    const nrm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const tg = new V();
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      guideCurve.getPointAt(t, sp);
      guideCurve.getTangentAt(t, tg);
      const sx = -tg.z * 0.035;
      const sz = tg.x * 0.035;
      pos.push(sp.x + sx, 0.006, sp.z + sz, sp.x - sx, 0.006, sp.z - sz);
      nrm.push(0, 1, 0, 0, 1, 0);
      uv.push(t, 0, t, 1);
      if (i > 0) idx.push((i - 1) * 2, (i - 1) * 2 + 1, i * 2, (i - 1) * 2 + 1, i * 2 + 1, i * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    scene.add(
      new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          vertexShader: G.paintVert,
          fragmentShader: G.guideFrag,
          uniforms: { uDraw: guideDraw, uGraphite: { value: mixc(GRAPHITE, CORE, 0.1) }, uSmear: ZERO, uSmearC: ZERO },
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      ),
    );
  }

  // =================================================================================================
  // A. The slate: a full-page canvas on a drafting table
  // =================================================================================================
  const skA = sketchMat();
  const slate = at(new THREE.Group(), S0.x, S0.y, S0.z);
  scene.add(slate);
  const TILT = THREE.MathUtils.degToRad(25);
  const board = at(new THREE.Group(), 0, 1.05, 0);
  board.rotation.x = -(Math.PI / 2 - TILT); // local XY is the drawing surface, +z its face
  slate.add(board);
  board.add(at(solid(box(3.8, 2.8, 0.1), 'wood', skA), 0, 0, -0.05));
  board.add(at(solid(new THREE.PlaneGeometry(3.4, 2.4), 'slate', skA), 0, 0.02, 0.002));
  board.add(at(solid(box(3.8, 0.08, 0.13), 'wood', skA), 0, -1.43, 0.045)); // the ledge
  // the trestle: front legs short, back legs tall, a stretcher between
  const legH = (z: number) => 1.05 - Math.tan(TILT) * z;
  for (const x of [-1.75, 1.75]) {
    for (const z of [0.95, -0.95]) slate.add(at(solid(box(0.09, legH(z), 0.09), 'wood', skA, { swap: true }), x, legH(z) / 2 - 0.05, z));
  }
  slate.add(at(solid(box(3.5, 0.07, 0.07), 'wood', skA), 0, 0.32, -0.95));

  // the problem: a right triangle, its legs 3 and 4, and the question (an illustration)
  const rA = rng(41);
  const problemStrokes: P2[][] = [
    handLine([-1.3, 0.2], [-0.25, 0.2], rA),
    handLine([-1.3, 0.2], [-1.3, 0.95], rA),
    handLine([-1.3, 0.95], [-0.25, 0.2], rA),
    [
      [-1.3, 0.31],
      [-1.19, 0.31],
      [-1.19, 0.2],
    ],
    ...write('3', -1.55, 0.5, 0.18, rA).strokes,
    ...write('4', -0.86, -0.02, 0.16, rA).strokes,
    ...write('c', -0.68, 0.66, 0.18, rA).strokes,
    ...write('c = ?', 0.3, 0.5, 0.24, rA).strokes,
  ];
  const problem = ink(problemStrokes, 0.024, 0.13, 0.05);
  const problemL = lightObj(problem.geo, problem.halo, CORE, LIGHT, { glow: 0.5, halo: LIGHT });
  board.add(problemL.body);
  // the steps and the answer, written by the solver
  const s1 = write('c² = 3² + 4²', -1.3, -0.3, 0.2, rA);
  const s2 = write('c² = 25', -1.3, -0.6, 0.2, rA);
  const s3 = write('c = 5', -1.3, -0.92, 0.2, rA);
  const steps = ink([...s1.strokes, ...s2.strokes], 0.02, 0.1, 0.04);
  const answer = ink(s3.strokes, 0.02, 0.1, 0.04);
  const boxInk = ink([handBox(-1.4, -1.02, s3.end + 0.08, -0.66, rA)], 0.02, 0.12, 0);
  const ANS = new THREE.Vector2((-1.4 + s3.end + 0.08) / 2, -0.84); // the answer's centre
  const stepsL = lightObj(steps.geo, steps.halo, LIGHT, EDGE, { glow: 0.45, halo: GLOW });
  const answerG = new THREE.Group();
  const answerL = lightObj(answer.geo, answer.halo, LIGHT, EDGE, { glow: 0.45, halo: GLOW });
  const boxL = lightObj(boxInk.geo, boxInk.halo, CYAN_CORE, CYAN, { glow: 0.55, halo: CYAN });
  answerG.add(answerL.body, boxL.body);
  board.add(stepsL.body, answerG);

  // the stylus: the hand that writes the problem (tip at its origin, body up and to the lower right)
  const stylus = new THREE.Group();
  const smSty = smear(stylus);
  const STY_D = new V(0.32, -0.42, 0.85).normalize();
  {
    const q = new THREE.Quaternion().setFromUnitVectors(Y, STY_D);
    const body = solid(new THREE.CylinderGeometry(0.024, 0.02, 0.44, 12), 'enamel', skA, { sm: smSty, swap: true });
    body.quaternion.copy(q);
    body.position.copy(STY_D).multiplyScalar(0.27);
    const ferrule = solid(new THREE.CylinderGeometry(0.02, 0.012, 0.06, 12), 'brass', skA, { sm: smSty });
    ferrule.quaternion.copy(q);
    ferrule.position.copy(STY_D).multiplyScalar(0.035);
    stylus.add(body, ferrule);
  }
  const stylusTip = lightObj(new THREE.SphereGeometry(0.014, 10, 8), new THREE.SphereGeometry(0.09, 14, 10), CORE, LIGHT, { mode: 1, glow: 0.6, sm: smSty, halo: LIGHT });
  stylus.add(stylusTip.body);
  board.add(stylus);
  const STY_REST = new V(-1.25, -1.33, 0.03);
  const STY_LAY = new THREE.Quaternion().setFromUnitVectors(STY_D, new V(1, 0.03, 0.06).normalize());
  const IDENT = new THREE.Quaternion();

  // the plotter: rails, a crossbar on them, a carriage on the bar, a turret with two pens in front of it
  board.add(at(solid(box(0.06, 2.6, 0.05), 'brass', skA), -1.82, 0, 0.03), at(solid(box(0.06, 2.6, 0.05), 'brass', skA), 1.82, 0, 0.03));
  const bar = new THREE.Group();
  const smBar = smear(bar);
  bar.add(at(solid(box(3.72, 0.07, 0.05), 'brass', skA, { sm: smBar }), 0, 0, 0.15));
  for (const x of [-1.82, 1.82]) bar.add(at(solid(box(0.12, 0.13, 0.15), 'brass', skA, { sm: smBar }), x, 0, 0.08));
  // the backoff ruler on the bar's right end: waits of 1, 2 and 4 (ticks at 1, 3, 7)
  const ticks = [1, 3, 7].map((u) => {
    const t = lightObj(box(0.022, 0.06, 0.02), new THREE.PlaneGeometry(0.14, 0.18), RED_CORE, RED, { mode: 2, glow: 0.6, halo: RED, sm: smBar });
    t.level.value = 0;
    bar.add(at(t.body, 1.08 + u * 0.06, 0, 0.19));
    return t;
  });
  bar.add(at(solid(box(0.5, 0.012, 0.012), 'brass', skA, { sm: smBar }), 1.3, -0.045, 0.178));
  board.add(bar);
  const PEN_DY = -0.1; // the pens hang in front of the bar
  const carr = new THREE.Group();
  const smCarr = smear(carr);
  carr.add(at(solid(box(0.24, 0.17, 0.1), 'enamel', skA, { sm: smCarr }), 0, 0, 0.21));
  const turret = at(new THREE.Group(), 0, PEN_DY, 0.29);
  turret.add(solid(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 18).rotateX(Math.PI / 2), 'brass', skA, { sm: smCarr }));
  const penTip = [0, 1].map((k) => {
    const pen = at(new THREE.Group(), k === 0 ? 0.09 : -0.09, 0, 0);
    pen.add(at(solid(new THREE.CylinderGeometry(0.019, 0.019, 0.22, 10).rotateX(Math.PI / 2), k === 0 ? 'enamel' : 'brass', skA, { sm: smCarr }), 0, 0, -0.11));
    const tip = lightObj(new THREE.ConeGeometry(0.019, 0.05, 10).rotateX(-Math.PI / 2), new THREE.SphereGeometry(0.08, 12, 8), CORE, LIGHT, { mode: 1, glow: 0.6, sm: smCarr, halo: LIGHT });
    pen.add(at(tip.body, 0, 0, -0.245));
    turret.add(pen);
    return tip;
  });
  carr.add(turret);
  bar.add(carr);
  const sputter = kirby(RED_CORE, 14, 3, 0.05, 0.16, 0.035);
  const boxBurst = kirby(CYAN_CORE, 22, 9, 0.3, 0.6, 0.05);
  board.add(sputter.points, boxBurst.points);

  // the loupe: the answer-extraction agent
  const loupe = new THREE.Group();
  const smLou = smear(loupe);
  loupe.add(at(solid(new THREE.TorusGeometry(0.17, 0.017, 8, 36), 'brass', skA, { sm: smLou }), 0, 0, 0.11));
  {
    const h = solid(new THREE.CylinderGeometry(0.016, 0.02, 0.34, 10), 'enamel', skA, { sm: smLou, swap: true });
    h.rotation.z = Math.PI / 4;
    loupe.add(at(h, 0.24, -0.24, 0.11));
  }
  const lens = lightObj(new THREE.CircleGeometry(0.155, 32), new THREE.CircleGeometry(0.3, 32), mixc(VOID, CYAN, 0.3), mixc(VOID, CYAN, 0.55), { mode: 3, band: 0.8, glow: 0.35, sm: smLou, halo: CYAN });
  loupe.add(at(lens.body, 0, 0, 0.105));
  board.add(loupe);

  // =================================================================================================
  // B. The press of claims: a page in a frame, the speaker's card, the trees, the verdict lamp
  // =================================================================================================
  const skB = sketchMat();
  const press = at(new THREE.Group(), P0.x, P0.y, P0.z);
  scene.add(press);
  const DESK = 0.99;
  press.add(at(solid(box(7.8, 0.08, 2.4), 'wood', skB), 0, 0.95, 0));
  for (const x of [-3.7, 3.7]) for (const z of [-1.05, 1.05]) press.add(at(solid(box(0.1, 0.91, 0.1), 'wood', skB, { swap: true }), x, 0.455, z));

  const frame = at(new THREE.Group(), -1.2, DESK, -0.65);
  frame.rotation.x = -0.17;
  press.add(frame);
  const PW = 2.2;
  const PH = 3.0;
  const pY = 0.09 + PH / 2;
  frame.add(at(solid(box(0.1, PH + 0.2, 0.07), 'enamel', skB), -PW / 2 - 0.05, pY, 0), at(solid(box(0.1, PH + 0.2, 0.07), 'enamel', skB), PW / 2 + 0.05, pY, 0));
  frame.add(at(solid(box(PW + 0.2, 0.1, 0.07), 'enamel', skB), 0, pY + PH / 2 + 0.05, 0), at(solid(box(PW + 0.2, 0.1, 0.07), 'enamel', skB), 0, pY - PH / 2 - 0.05, 0));
  frame.add(at(solid(box(PW + 0.1, PH + 0.1, 0.03), 'wood', skB), 0, pY, -0.045));
  const page = pageMaps(3);
  const pageMat = paintMat('paper');
  pageMat.uniforms.uEmit.value = page.emit;
  pageMat.uniforms.uEmitOn.value = 1;
  frame.add(at(sketch(new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), pageMat), skB), 0, pY, 0.0));
  const pageHalo = new THREE.Mesh(
    new THREE.PlaneGeometry(PW, PH),
    new THREE.ShaderMaterial({
      vertexShader: G.paintVert,
      fragmentShader: G.pageHaloFrag,
      uniforms: { uHalo: { value: page.halo }, uRead: pageMat.uniforms.uRead, uColor: { value: CYAN }, uGlow: { value: 0.75 }, uFlick: flick, uSmear: ZERO, uSmearC: ZERO },
      ...additive,
    }),
  );
  pageHalo.layers.set(1);
  frame.add(at(pageHalo, 0, pY, 0.004));
  const pageUV = (u: number, v: number, out: THREE.Vector3) => frame.localToWorld(out.set((u - 0.5) * PW, pY + (v - 0.5) * PH, 0.01));
  // the URL plaque above the page: the address lights first (greeked)
  frame.add(at(solid(box(2.1, 0.22, 0.05), 'enamel', skB), 0, pY + PH / 2 + 0.24, 0));
  const rB = rng(77);
  const urlStrokes: P2[][] = [];
  {
    let x = -0.92;
    for (const l of [0.05, 0.05, 0.05, 0.05, 0.05, 0.03, 0.03, 0.2, 0.08, 0.26, 0.12, 0.3, 0.1]) {
      urlStrokes.push(handLine([x, 0], [x + l, 0], rB, 0.01));
      x += l + 0.035;
    }
  }
  const url = ink(urlStrokes, 0.03, 0.16, 0.03);
  const urlL = lightObj(url.geo, url.halo, CYAN_CORE, CYAN, { glow: 0.55, halo: CYAN });
  frame.add(at(urlL.body, 0, pY + PH / 2 + 0.24, 0.026));

  // two gauges in front of the page: sentiment and readability (the needles' positions are drawn, not read)
  const gauge = (x: number) => {
    const g = at(new THREE.Group(), x, DESK, 0.6);
    press.add(g);
    g.add(at(solid(box(0.08, 0.26, 0.08), 'brass', skB), 0, 0.13, 0));
    const face = at(new THREE.Group(), 0, 0.42, 0);
    face.rotation.x = -0.5;
    g.add(face);
    face.add(solid(new THREE.CylinderGeometry(0.25, 0.25, 0.06, 32).rotateX(Math.PI / 2), 'enamel', skB));
    face.add(at(solid(new THREE.TorusGeometry(0.25, 0.018, 8, 40), 'brass', skB), 0, 0, 0.03));
    const arc: P2[] = Array.from({ length: 13 }, (_, i): P2 => {
      const a = Math.PI * (0.85 - (i / 12) * 0.7);
      return [Math.cos(a) * 0.19, Math.sin(a) * 0.19 - 0.04];
    });
    const scale = ink([arc], 0.012, 0.08, 0);
    const scaleL = lightObj(scale.geo, scale.halo, LIGHT, EDGE, { glow: 0.3, halo: GLOW });
    face.add(at(scaleL.body, 0, 0, 0.034));
    const needle = new THREE.Group();
    const sm = smear(needle);
    const nl = lightObj(box(0.014, 0.2, 0.01).translate(0, 0.09, 0), new THREE.PlaneGeometry(0.08, 0.28).translate(0, 0.1, 0), CORE, LIGHT, { mode: 2, band: 0.6, glow: 0.5, sm, halo: LIGHT });
    needle.add(nl.body);
    face.add(at(needle, 0, -0.04, 0.045));
    return { face, needle, scaleL, nl };
  };
  const senti = gauge(-1.78);
  const readG = gauge(-0.62);

  // the speaker's card: 27 lamps, one per credibility feature
  const card = at(new THREE.Group(), -3.05, DESK, -0.3);
  card.rotation.set(-0.12, 0.38, 0);
  press.add(card);
  card.add(at(solid(box(1.15, 1.6, 0.04), 'card', skB), 0, 0.86, 0));
  card.add(at(solid(box(0.08, 1.2, 0.08), 'wood', skB, { swap: true }), 0, 0.6, -0.12));
  const lampPts: THREE.Vector3[] = [];
  for (let r = 0; r < 9; r++) for (let k = 0; k < 3; k++) lampPts.push(new V((k - 1) * 0.3, 1.47 - r * 0.15, 0.03));
  const credLamps = lamps(lampPts, MAG_CORE, MAGENTA, 0.075, 0.8);
  card.add(credLamps.body);

  // the trees: five, each with its decision path; text and record feed the first
  const PATHS = [
    [0, 1, 1],
    [1, 0, 1],
    [0, 0, 1],
    [1, 1, 0],
    [0, 1, 0],
  ];
  const TREE_X = (i: number) => 0.55 + i * 0.55;
  const TZ = -0.15;
  const trees = PATHS.map((bits, i) => {
    const g = at(new THREE.Group(), TREE_X(i), DESK, TZ);
    press.add(g);
    g.add(at(solid(box(0.32, 0.06, 0.18), 'wood', skB), 0, 0.03, 0));
    g.add(at(solid(new THREE.CylinderGeometry(0.009, 0.009, 0.8, 8), 'brass', skB), 0, 0.46, -0.03));
    // the whole tree in graphite: depth 3, root at the top
    const node = (d: number, k: number): P2 => {
      const span = [0, 0.13, 0.065, 0.033];
      let x = 0;
      for (let j = 1; j <= d; j++) x += (((k >> (d - j)) & 1) * 2 - 1) * span[j];
      return [x, 0.84 - d * 0.18];
    };
    const segs: number[] = [];
    for (let d = 0; d < 3; d++) {
      for (let k = 0; k < 1 << d; k++) {
        const a = node(d, k);
        for (const b of [node(d + 1, k * 2), node(d + 1, k * 2 + 1)]) segs.push(a[0], a[1], 0, b[0], b[1], 0);
      }
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    eg.setAttribute('aOrder', new THREE.Float32BufferAttribute(Array.from({ length: segs.length / 3 }, (_, j) => 0.3 + (j / (segs.length / 3)) * 0.6), 1));
    g.add(new THREE.LineSegments(eg, skB));
    // the decision path, in light: up the rod to the root, down the branches, then down to the rail
    let k = 0;
    const path: P2[] = [[0, 0.08], node(0, 0)];
    for (let d = 1; d <= 3; d++) {
      k = k * 2 + bits[d - 1];
      path.push(node(d, k));
    }
    const leaf = path[path.length - 1];
    const tk = ink([path, [leaf, [leaf[0], 0.07]]], 0.016, 0.07, 0.02);
    const tl = lightObj(tk.geo, tk.halo, CORE, LIGHT, { glow: 0.42, halo: LIGHT });
    g.add(at(tl.body, 0, 0, 0.012));
    const beads = lamps(path.slice(1).map(([x, y]) => new V(x, y, 0.014)), CORE, LIGHT, 0.04, 0.45);
    g.add(beads.body);
    return { g, tl, beads };
  });
  // feeds and the rail, flat on the desk (local XY -> desk XZ, local y = -z)
  const deskInk = (strokes: P2[][], core: THREE.Color, edge: THREE.Color) => {
    const k = ink(strokes, 0.03, 0.18, 0);
    const l = lightObj(k.geo, k.halo, core, edge, { glow: 0.45, halo: edge });
    const g = at(new THREE.Group(), 0, DESK + 0.002, 0);
    g.rotation.x = -Math.PI / 2;
    g.add(l.body);
    press.add(g);
    return l;
  };
  const feedText = deskInk([[[-1.2, 0.58], [-0.4, 0.05], [0.3, 0.05], [TREE_X(0) - 0.1, -TZ]]], CYAN_CORE, CYAN);
  const feedRec = deskInk([[[-2.9, 0.1], [-2.3, -0.12], [0.2, -0.12], [TREE_X(0) - 0.1, -TZ - 0.04]]], MAG_CORE, MAGENTA);
  const rail = deskInk([[[TREE_X(0), -0.02], [3.2, -0.02], [3.32, 0.18]]], CORE, LIGHT);

  // the verdict lamp: a dial from true (green) to false (red), a needle, and a lens that lights
  const lamp = at(new THREE.Group(), 3.42, DESK, -0.2);
  press.add(lamp);
  lamp.add(at(solid(new THREE.CylinderGeometry(0.2, 0.25, 0.1, 24), 'enamel', skB), 0, 0.05, 0));
  lamp.add(at(solid(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 10), 'brass', skB, { swap: true }), 0, 0.35, 0));
  lamp.add(at(solid(new THREE.CylinderGeometry(0.25, 0.25, 0.16, 28).rotateX(Math.PI / 2), 'enamel', skB), 0, 0.78, 0));
  lamp.add(at(solid(new THREE.TorusGeometry(0.25, 0.02, 8, 40), 'brass', skB), 0, 0.78, 0.08));
  const lensV = lightObj(new THREE.CircleGeometry(0.21, 36), new THREE.SphereGeometry(0.55, 18, 12), RED_CORE, RED, { mode: 3, band: 0.55, glow: 0.8, halo: RED });
  lensV.level.value = 0;
  lamp.add(at(lensV.body, 0, 0.78, 0.082));
  const dialArc = (a0: number, a1: number): P2[] =>
    Array.from({ length: 8 }, (_, i): P2 => {
      const a = a0 + ((a1 - a0) * i) / 7;
      return [Math.cos(a) * 0.4, Math.sin(a) * 0.4];
    });
  const arcT = ink([dialArc(Math.PI * 0.82, Math.PI * 0.52)], 0.02, 0.1, 0);
  const arcF = ink([dialArc(Math.PI * 0.48, Math.PI * 0.18)], 0.02, 0.1, 0);
  const arcTL = lightObj(arcT.geo, arcT.halo, GREEN_CORE, GREEN, { glow: 0.4, halo: GREEN });
  const arcFL = lightObj(arcF.geo, arcF.halo, RED_CORE, RED, { glow: 0.4, halo: RED });
  lamp.add(at(arcTL.body, 0, 0.78, 0.09), at(arcFL.body, 0, 0.78, 0.09));
  const vNeedle = at(new THREE.Group(), 0, 0.78, 0.1);
  const smVN = smear(vNeedle);
  const vnl = lightObj(box(0.016, 0.36, 0.01).translate(0, 0.18, 0), new THREE.PlaneGeometry(0.09, 0.44).translate(0, 0.2, 0), CORE, LIGHT, { mode: 2, band: 0.6, glow: 0.5, sm: smVN, halo: LIGHT });
  vNeedle.add(vnl.body);
  lamp.add(vNeedle);
  const verdictBurst = kirby(RED_CORE, 24, 21, 0.38, 0.7, 0.06);
  lamp.add(at(verdictBurst.points, 0, 0.78, 0.12));

  // =================================================================================================
  // C. The mobile: practice problems in balance, under their topics
  // =================================================================================================
  const skC = sketchMat();
  const mobile = at(new THREE.Group(), M0.x, M0.y, M0.z);
  scene.add(mobile);
  mobile.add(at(solid(new THREE.CylinderGeometry(0.008, 0.008, 4.4, 6), 'brass', skC, { swap: true }), 0, 6.8, 0)); // the cord, from the dark
  type Hang = { g: THREE.Group; base: number; amp: number; rate: number; ph: number };
  const hangs: Hang[] = [];
  const pivot = (parent: THREE.Object3D, x: number, y: number, base: number, amp: number, rate: number, ph: number) => {
    const g = at(new THREE.Group(), x, y, 0);
    g.rotation.y = base;
    parent.add(g);
    hangs.push({ g, base, amp, rate, ph });
    return g;
  };
  const barM = (g: THREE.Group, l: number, r: number) =>
    g.add(at(solid(new THREE.CylinderGeometry(0.016, 0.016, l + r, 8).rotateZ(Math.PI / 2), 'brass', skC), (r - l) / 2, 0, 0));
  const thread = (g: THREE.Group, x: number, drop: number) =>
    g.add(at(solid(new THREE.CylinderGeometry(0.005, 0.005, drop, 5), 'brass', skC, { swap: true }), x, -drop / 2, 0));
  type CardM = { g: THREE.Group; level: U<number>; burst: ReturnType<typeof kirby> };
  const cards: CardM[] = [];
  // each card's problem, drawn small in ink: an array, a list, a stack, a tree, a graph, a grid
  const rP = rng(91);
  const ring = (cx: number, cy: number, r: number): P2[] => Array.from({ length: 9 }, (_, i): P2 => [cx + Math.cos((i / 8) * Math.PI * 2) * r, cy + Math.sin((i / 8) * Math.PI * 2) * r]);
  const jit = () => (rP() - 0.5) * 0.006;
  const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [
    [x0 + jit(), y0 + jit()],
    [x1 + jit(), y0 + jit()],
    [x1 + jit(), y1 + jit()],
    [x0 + jit(), y1 + jit()],
    [x0 + jit(), y0 + jit()],
  ];
  const PICT: P2[][][] = [
    [rect(-0.15, -0.04, 0.15, 0.04), ...[1, 2, 3].map((i) => handLine([-0.15 + i * 0.075, -0.04], [-0.15 + i * 0.075, 0.04], rP, 0))], // array
    [
      ...[0, 1, 2].map((i) => rect(-0.16 + i * 0.11, -0.03, -0.1 + i * 0.11, 0.03)),
      handLine([-0.1, 0], [-0.05, 0], rP, 0),
      handLine([0.01, 0], [0.06, 0], rP, 0),
    ], // linked list
    [0, 1, 2].map((i) => rect(-0.1, -0.13 + i * 0.085, 0.1, -0.075 + i * 0.085)), // stack
    [ring(0, 0.1, 0.03), ring(-0.08, -0.04, 0.03), ring(0.08, -0.04, 0.03), handLine([-0.02, 0.075], [-0.06, -0.015], rP, 0), handLine([0.02, 0.075], [0.06, -0.015], rP, 0)], // tree
    [ring(-0.09, 0.07, 0.026), ring(0.09, 0.08, 0.026), ring(0, -0.08, 0.026), handLine([-0.065, 0.07], [0.065, 0.08], rP, 0), handLine([-0.08, 0.045], [-0.015, -0.06], rP, 0), handLine([0.08, 0.055], [0.017, -0.06], rP, 0)], // graph
    [
      ...[0, 1, 2, 3].map((i) => handLine([-0.12, -0.12 + i * 0.08], [0.12, -0.12 + i * 0.08], rP, 0.01)),
      ...[0, 1, 2, 3].map((i) => handLine([-0.12 + i * 0.08, -0.12], [-0.12 + i * 0.08, 0.12], rP, 0.01)),
    ], // grid
  ];
  const INK_ON_CARD = mixc(INK, GRAPHITE, 0.35);
  const cardAt = (parent: THREE.Group, x: number, drop: number, base: number, ph: number) => {
    thread(parent, x, drop);
    const g = pivot(parent, x, -drop, base, 0.5, 0.9, ph);
    g.add(at(solid(box(0.44, 0.58, 0.014), 'card', skC), 0, -0.3, 0));
    const level = { value: 0 };
    for (const s of [1, -1]) {
      const f: LightObj = lightObj(new THREE.PlaneGeometry(0.38, 0.52), new THREE.PlaneGeometry(0.8, 0.95), CORE, LIGHT, { mode: 2, band: 0.7, glow: 0.55, halo: LIGHT, level });
      f.body.rotation.y = s > 0 ? 0 : Math.PI;
      g.add(at(f.body, 0, -0.3, s * 0.009));
      const pk = ink(PICT[cards.length % PICT.length], 0.011, 0.011, 0);
      const pl = lightObj(pk.geo, null, INK_ON_CARD, INK_ON_CARD, { level });
      pl.body.rotation.y = f.body.rotation.y;
      g.add(at(pl.body, 0, -0.27, s * 0.0105));
    }
    const burst = kirby(CORE, 16, 30 + cards.length, 0.34, 0.55, 0.045);
    g.add(at(burst.points, 0, -0.3, 0.02));
    const cm = { g, level, burst };
    cards.push(cm);
    return cm;
  };
  const root = pivot(mobile, 0, 4.6, 0.25, 0.35, 0.31, 0);
  barM(root, 1.25, 1.35);
  thread(root, -1.25, 0.8);
  const nA = pivot(root, -1.25, -0.8, -0.35, 0.6, 0.47, 1);
  barM(nA, 0.75, 0.85);
  const A1 = cardAt(nA, -0.75, 0.55, 0.3, 2);
  thread(nA, 0.85, 0.5);
  const nA2 = pivot(nA, 0.85, -0.5, 0.45, 0.7, 0.61, 3);
  barM(nA2, 0.45, 0.5);
  const A2 = cardAt(nA2, -0.45, 0.45, -0.2, 4);
  const A3 = cardAt(nA2, 0.5, 0.6, 0.4, 5);
  thread(root, 1.35, 1.0);
  const nB = pivot(root, 1.35, -1.0, 0.2, 0.55, 0.39, 6);
  barM(nB, 0.9, 0.7);
  thread(nB, -0.9, 0.5);
  const nB2 = pivot(nB, -0.9, -0.5, -0.4, 0.7, 0.53, 7);
  barM(nB2, 0.5, 0.45);
  const B1 = cardAt(nB2, -0.5, 0.5, 0.15, 8);
  const B2 = cardAt(nB2, 0.45, 0.42, -0.35, 9);
  const B3 = cardAt(nB, 0.7, 0.65, 0.3, 10);
  // revision walks the tree in order: down each topic, to each card and back
  const WALK: THREE.Object3D[] = [root, nA, A1.g, nA, nA2, A2.g, nA2, A3.g, nA2, nA, root, nB, nB2, B1.g, nB2, B2.g, nB2, nB, B3.g];
  const WALK_CARD: [number, CardM][] = [
    [2, A1],
    [5, A2],
    [7, A3],
    [13, B1],
    [15, B2],
    [18, B3],
  ];
  // card, the frame it is solved, how many steps it dims by frame 28
  const SOLVE: [CardM, number, number][] = [
    [A1, 3, 3],
    [B3, 5, 3],
    [A2, 7, 2],
    [B1, 9, 2],
    [A3, 11, 1],
    [B2, 13, 1],
  ];
  const DIM = [1, 0.62, 0.36, 0.18];
  const bead = new THREE.Group();
  const smBead = smear(bead);
  const beadL = lightObj(new THREE.SphereGeometry(0.045, 12, 10), new THREE.SphereGeometry(0.17, 14, 10), CORE, LIGHT, { mode: 1, glow: 0.65, sm: smBead, halo: LIGHT });
  bead.add(beadL.body);
  scene.add(bead);

  // =================================================================================================
  // The timeline
  // =================================================================================================
  const sample = (p: number): Sample => {
    const { stage, local } = stageAt(p);
    let dwell = -1;
    if (stage === 0) dwell = local;
    else if (stage < 6 && local >= TRAVEL) dwell = (local - TRAVEL) / (1 - TRAVEL);
    const frame = dwell < 0 ? 1 : Math.min(48, Math.max(1, Math.round(1 + 47 * dwell)));
    return { stage, local, dwell, frame };
  };
  const isAt = (s: Sample, n: number) => s.stage === n && s.dwell >= 0;
  /** 0 before station n, ramping over frames f0..f1 while it plays, 1 once it is passed. */
  const ramp = (s: Sample, n: number, f0: number, f1: number) => (s.stage > n ? 1 : isAt(s, n) ? clamp01((s.frame - f0) / (f1 - f0)) : 0);
  const after = (s: Sample, n: number, f: number) => s.stage > n || (isAt(s, n) && s.frame >= f);

  const PARK = new THREE.Vector2(1.3, -1.33);
  const LOUPE_KEYS: [number, number, number][] = [
    // frame, x, y (board-local): pose to pose, eased between keys
    [36, 1.45, 0.95],
    [38, -0.55, -0.1],
    [40, -0.95, -0.42],
    [41, ANS.x, ANS.y],
    [43, ANS.x, ANS.y],
    [46, s3.end + 0.42, -0.7], // found: it moves aside, so the answer shows
  ];
  const loupeAt = (f: number, out: THREE.Vector2) => {
    if (f <= LOUPE_KEYS[0][0]) return out.set(LOUPE_KEYS[0][1], LOUPE_KEYS[0][2]);
    for (let i = 1; i < LOUPE_KEYS.length; i++) {
      const [f1, x1, y1] = LOUPE_KEYS[i];
      const [f0, x0, y0] = LOUPE_KEYS[i - 1];
      if (f <= f1) {
        const e = smooth01((f - f0) / (f1 - f0));
        return out.set(lerp(x0, x1, e), lerp(y0, y1, e));
      }
    }
    const k = LOUPE_KEYS[LOUPE_KEYS.length - 1];
    return out.set(k[1], k[2]);
  };
  const NEEDLE_REST = 1.1; // the left end of the scale
  const needleSwing = (s: Sample, n: number, f0: number, to: number) => {
    // pose to pose: rest, most of the way, overshoot, settle
    if (!after(s, n, f0)) return NEEDLE_REST;
    if (s.stage > n || s.frame >= f0 + 4) return to;
    if (s.frame >= f0 + 2) return to + (to - NEEDLE_REST) * 0.18;
    return lerp(NEEDLE_REST, to, 0.6);
  };

  let lastStage = -1;
  let lastFrame = 0;
  let lastKey = -1;
  let impactUntil = 0;
  const post = { uImpact: { value: 0 }, uCoreCol: { value: CORE }, uVoidCol: { value: VOID } };

  const apply = (s: Sample, clock: number) => {
    const { stage: st, frame: f } = s;
    const live = clock > 0;
    const T3 = live ? Math.floor(clock * 8) : 0; // threes
    const T4 = live ? Math.floor(clock * 6) / 6 : 0; // fours
    SH.uBoil.value = live ? T3 % 3 : 0;
    flick.value = live ? 0.88 + 0.12 * fract(Math.sin(T3 * 12.9898) * 43758.5453) : 1;
    boilT.value = live ? (Math.floor(clock * 12) % 3) + 1 : 0;
    uRes.value.set(canvas.width || 1, canvas.height || 1);

    // ---- the pencil: in the dark, the studio is sketched first ----
    const d0 = st > 0 ? 1 : s.local;
    guideDraw.value = st > 0 ? 1 : clamp01(d0 * 1.5);
    skA.uniforms.uDraw.value = st > 0 ? 1 : clamp01((d0 - 0.05) / 0.4);
    skB.uniforms.uDraw.value = st > 0 ? 1 : clamp01((d0 - 0.25) / 0.4);
    skC.uniforms.uDraw.value = st > 0 ? 1 : clamp01((d0 - 0.45) / 0.4);

    // ---- A. the slate: the stylus writes the problem, then is laid on the ledge ----
    const pHead = ramp(s, 1, 3, 40);
    problemL.head.value = pHead;
    problemL.level.value = pHead > 0 ? 1 : 0;
    const writingP = isAt(s, 1) && f < 41;
    const downP = problem.at(st >= 1 ? pHead : 0, nib);
    const restE = st > 1 ? 1 : isAt(s, 1) ? smooth01((f - 41) / 4) : st === 0 ? 1 : 0;
    stylus.position.set(lerp(nib.x, STY_REST.x, restE), lerp(nib.y, STY_REST.y, restE), lerp(writingP && downP && pHead > 0 ? 0.004 : 0.07, STY_REST.z, restE));
    stylus.quaternion.copy(IDENT).slerp(STY_LAY, restE);
    stylusTip.level.value = writingP && pHead > 0 ? (downP ? 1 : 0.5) : 0;

    // the solver: W runs 0..1 over the steps, 1..2 over the answer
    let W = 0;
    let pen = 0;
    let failing = false;
    let turn = 0;
    if (st > 2) {
      W = 2;
      pen = fail ? 1 : 0;
      turn = fail ? 1 : 0;
    } else if (isAt(s, 2)) {
      if (fail) {
        if (f <= 7) W = lerp(0, 0.35, (f - 1) / 6);
        else if (f < 22) W = 0.35;
        else W = lerp(0.35, 2, clamp01((f - 22) / 14));
        failing = f >= FAIL && f < SWAP;
        turn = f < SWAP ? 0 : f >= 21 ? 1 : (f - SWAP) / 3;
        pen = f < 20 ? 0 : 1;
      } else {
        W = lerp(0, 2, clamp01((f - 1) / 33));
      }
    }
    stepsL.head.value = Math.min(1, W);
    stepsL.level.value = W > 0 ? 1 : 0;
    answerL.head.value = clamp01(W - 1);
    answerL.level.value = W > 1 ? 1 : 0;
    const stalled = fail && isAt(s, 2) && f >= 7 && f < 22;
    const writing = isAt(s, 2) && W > 0 && W < 2 && !stalled;
    let down = false;
    if (st < 2 || (isAt(s, 2) && W === 0)) nib.copy(PARK);
    else if (W < 1) down = steps.at(W, nib);
    else down = answer.at(Math.min(1, W - 1), nib);
    // done writing: the plotter runs home to its corner
    if (st > 2) nib.copy(PARK);
    else if (isAt(s, 2) && W >= 2) nib.lerp(PARK, smooth01((f - 37) / 3));
    bar.position.set(0, nib.y - PEN_DY, 0);
    carr.position.set(nib.x - 0.09, 0, writing && down ? 0 : 0.06);
    turret.rotation.z = Math.PI * smooth01(turn);
    penTip.forEach((t, k) => {
      const active = k === pen;
      t.level.value = active && (writing || failing) ? 1 : 0;
      t.core.value = active && failing ? RED_CORE : CORE;
      t.edge.value = active && failing ? RED : LIGHT;
      t.halo.value = active && failing ? RED : LIGHT;
    });
    // each retry fails, after a wait that doubles: ticks at frames 10, 12 and 16
    const TICK_F = [10, 12, 16];
    ticks.forEach((t, i) => {
      const on = fail && after(s, 2, TICK_F[i]);
      t.level.value = on ? (isAt(s, 2) && f < SWAP ? 1 : 0.45) : 0;
    });
    if (failing) penTip[0].level.value = [FAIL, 10, 11, 12, 13, 16, 17].includes(f) ? 1 : 0.35;
    sputter.points.position.set(nib.x, nib.y, 0.02);
    sputter.show(f, FAIL, fail && isAt(s, 2));
    // the extractor
    loupeAt(isAt(s, 2) ? f : st > 2 ? 99 : 0, tmp2);
    loupe.position.set(tmp2.x, tmp2.y, 0);
    lens.level.value = st >= 2 ? 1 : 0;
    const boxHead = ramp(s, 2, 41, BOXED);
    boxL.head.value = boxHead;
    boxL.level.value = boxHead > 0 ? 1 : 0;
    const found = after(s, 2, BOXED);
    answerL.core.value = found ? CYAN_CORE : LIGHT;
    answerL.edge.value = found ? CYAN : EDGE;
    answerL.halo.value = found ? CYAN : GLOW;
    answerG.position.z = found ? 0.03 : 0;
    boxBurst.points.position.set(ANS.x, ANS.y, 0.04);
    boxBurst.show(f, BOXED, isAt(s, 2));

    // ---- B. the press ----
    const urlH = ramp(s, 3, 1, 8);
    urlL.head.value = urlH;
    urlL.level.value = urlH > 0 ? 1 : 0;
    const readV = ramp(s, 3, 8, 34);
    pageMat.uniforms.uRead.value = readV > 0 ? readV * 1.02 : -1;
    const ringV = ramp(s, 3, 22, 38);
    pageMat.uniforms.uRing.value = ringV > 0 ? ringV * 1.02 : -1;
    senti.needle.rotation.z = needleSwing(s, 3, 34, -0.45);
    readG.needle.rotation.z = needleSwing(s, 3, 38, 0.35);
    for (const gg of [senti, readG]) {
      const lit = after(s, 3, 32);
      gg.scaleL.level.value = lit ? 0.8 : 0;
      gg.nl.level.value = lit ? 1 : 0;
    }
    credLamps.count.value = Math.floor(ramp(s, 4, 1, 16) * 27 + 1e-6);
    const feed = ramp(s, 4, 14, 20);
    for (const l of [feedText, feedRec]) {
      l.head.value = feed;
      l.level.value = feed > 0 ? 1 : 0;
    }
    let treesDone = 0;
    trees.forEach((t, i) => {
      const h = ramp(s, 4, 20 + i * 3.6, 23 + i * 3.6);
      t.tl.head.value = h;
      t.tl.level.value = h > 0 ? 1 : 0;
      t.beads.count.value = Math.floor(h * 4.999);
      if (h >= 1) treesDone++;
    });
    const railH = ramp(s, 4, 20, 39);
    rail.head.value = railH * 0.98;
    rail.level.value = railH > 0 ? 1 : 0;
    const verdict = after(s, 4, VERDICT);
    arcTL.level.value = after(s, 4, 36) ? (verdict ? 0.45 : 0.8) : 0;
    arcFL.level.value = after(s, 4, 36) ? 0.8 : 0;
    vNeedle.rotation.z = verdict ? -0.95 : 0; // holds, then snaps
    vnl.level.value = after(s, 4, 36) ? 1 : 0;
    lensV.level.value = verdict ? 1 : 0;
    verdictBurst.show(f, VERDICT, isAt(s, 4));

    // ---- C. the mobile, turning on fours ----
    for (const h of hangs) h.g.rotation.y = h.base + (live ? Math.sin(T4 * h.rate + h.ph) * h.amp : 0);
    for (const [cm, fs, dimSteps] of SOLVE) {
      let lev = 0;
      if (st > 5) lev = 1;
      else if (isAt(s, 5) && f >= fs) {
        // left alone, it dims in steps
        const k = f >= 16 ? Math.min(dimSteps, Math.floor((f - 16) / 4) + 1) : 0;
        lev = DIM[k];
      }
      cm.level.value = lev;
    }
    scene.updateMatrixWorld(true);
    // revision walks the tree and lights each card again
    const walkOn = isAt(s, 5) && f >= 28;
    const q = walkOn ? clamp01((f - 28) / (RELIT - 28)) * (WALK.length - 1) : 0;
    bead.visible = walkOn && f <= RELIT + 1;
    beadL.level.value = bead.visible ? 1 : 0;
    if (bead.visible) {
      const i = Math.min(WALK.length - 2, Math.floor(q));
      WALK[i].getWorldPosition(sp);
      WALK[i + 1].getWorldPosition(wv);
      bead.position.lerpVectors(sp, wv, q - i);
      bead.updateMatrixWorld(true);
    }
    let lastLit: CardM | null = null;
    if (walkOn) {
      for (const [wi, cm] of WALK_CARD) {
        if (q >= wi) {
          cm.level.value = 1;
          lastLit = cm;
        }
      }
    }
    for (const cm of cards) cm.burst.show(f, RELIT, isAt(s, 5) && cm === B3);

    // ---- impacts: one inverted drawing, forward only ----
    const crossed = (n: number, hit: number) => st === n && lastStage === n && lastFrame < hit && f >= hit;
    if (live && (crossed(2, BOXED) || crossed(4, VERDICT) || crossed(5, RELIT))) impactUntil = clock + 0.07;
    post.uImpact.value = live && clock < impactUntil ? 1 : 0;
    lastStage = st;
    lastFrame = f;

    // ---- smears: a part that jumped since the last drawing trails toward where it was ----
    for (const m of smears) {
      m.obj.getWorldPosition(wv);
      const jump = wv.distanceTo(m.prev);
      if (live && m.has && jump > 0.05 && jump < 3) m.v.value.subVectors(m.prev, wv).multiplyScalar(0.85);
      else m.v.value.set(0, 0, 0);
      m.c.value.copy(wv);
      m.prev.copy(wv);
      m.has = true;
    }

    // ---- the lights: only the work gives light ----
    for (let i = 0; i < 12; i++) LC[i].set(0, 0, 0);
    const bw = (x: number, y: number, z: number) => board.localToWorld(lp.set(x, y, z));
    if (pHead > 0) {
      problem.centre(pHead, tmp2);
      setLight(0, bw(tmp2.x, tmp2.y, 0.3), LIGHT, 0.75 + 0.55 * Math.min(1, pHead * 1.4));
    }
    if (writingP && pHead > 0) setLight(1, stylus.getWorldPosition(lp).addScaledVector(Y, 0.08), CORE, 0.55);
    else if (writing || failing) setLight(1, bw(nib.x, nib.y, 0.12), failing ? RED : CORE, failing ? 0.75 : 0.55);
    if (W > 0) {
      steps.centre(Math.min(1, W), tmp2);
      setLight(2, bw(tmp2.x, tmp2.y, 0.3), GLOW, 0.65 + 0.4 * Math.min(1, W));
    }
    if (found) setLight(3, bw(ANS.x, ANS.y, 0.35), CYAN, 0.95);
    else if (st >= 2) setLight(3, loupe.getWorldPosition(lp).addScaledVector(Y, 0.1), CYAN, isAt(s, 2) && f >= 36 ? 0.4 : 0.15);

    if (readV > 0) setLight(4, pageUV(0.5, 1 - readV * 0.5, lp).add(wv.set(0, 0.1, 0.5)), CYAN, 0.6 + 0.8 * readV);
    if (credLamps.count.value > 0) setLight(5, card.localToWorld(lp.set(0, 0.9, 0.45)), MAGENTA, 0.35 + 0.85 * (credLamps.count.value / 27));
    if (treesDone > 0 || feed > 0) {
      const ti = Math.max(0, Math.min(4, treesDone - (treesDone === 5 ? 1 : 0)));
      setLight(6, trees[ti].g.localToWorld(lp.set(0, 0.55, 0.3)), LIGHT, feed > 0 && treesDone === 0 ? 0.45 : 0.8);
    }
    if (verdict) setLight(7, lamp.localToWorld(lp.set(0, 0.78, 0.45)), RED, 1.5);
    else if (urlH > 0) setLight(7, frame.localToWorld(lp.set(0, pY + PH / 2 + 0.24, 0.4)), CYAN, 0.55);

    const groupLight = (slot: number, group: CardM[]) => {
      let k = 0;
      wv.set(0, 0, 0);
      for (const cm of group) {
        if (cm.level.value <= 0) continue;
        cm.g.localToWorld(lp.set(0, -0.3, 0));
        wv.addScaledVector(lp, cm.level.value);
        k += cm.level.value;
      }
      if (k > 0) setLight(slot, wv.multiplyScalar(1 / k), LIGHT, 0.35 + 0.3 * k);
    };
    groupLight(8, [A1, A2, A3]);
    groupLight(9, [B1, B2, B3]);
    if (bead.visible) setLight(10, bead.position, CORE, 0.7);
    if (lastLit) setLight(11, (lastLit as CardM).g.localToWorld(lp.set(0, -0.3, 0.2)), CORE, 0.6);

    if (st !== lastKey) {
      lastKey = st;
      onState?.({ stage: st, dwell: s.dwell, frame: f });
    }
  };

  // =================================================================================================
  // Camera: one pose per station, eased between; the camera moves on ones
  // =================================================================================================
  /** k: how far a portrait screen pulls back; phone: a pose of its own for a portrait screen (the wide shots). */
  type Pose = { pos: THREE.Vector3; look: THREE.Vector3; k: number; phone?: { pos: THREE.Vector3; look: THREE.Vector3 } };
  const pose = (pos: THREE.Vector3, look: THREE.Vector3, k: number, phone?: Pose['phone']): Pose => ({ pos, look, k, phone });
  // on a tall screen the row is seen from its end, at an angle: the three stand one behind another
  const ROW_PHONE = { pos: new V(29.5, 13.5, 21.5), look: new V(2.6, 2.4, 0.3) };
  const POSES: Pose[] = [
    pose(new V(0, 11, 37), new V(0, 1.9, 0), 1.45, ROW_PHONE), // 01: the dark studio
    pose(new V(-9.55, 5.6, 7.3), new V(-9, 1.1, 0.05), 1.55), // 02: the problem
    pose(new V(-8.2, 5.0, 6.7), new V(-9.05, 0.9, 0.4), 1.6), // 03: the agents
    pose(new V(-1.1, 4.3, 6.9), new V(-1.3, 2.45, -2.7), 1.45), // 04: the article
    pose(new V(1.05, 7.4, 10.4), new V(0.5, 1.4, -2.0), 1.45), // 05: the verdict
    pose(new V(9.95, 3.7, 8.4), new V(9.45, 3.0, 0.5), 1.8), // 06: practice
  ];
  const CLOSE = pose(new V(0, 12, 38), new V(0, 2.2, 0), 1.45, ROW_PHONE);
  let safe: Safe = { top: 0, bottom: canvas.clientHeight || 1, left: 0, right: canvas.clientWidth || 1 };
  const cam = { pos: new V(), look: new V(), w: 1 };
  const portrait = () => canvas.clientWidth < canvas.clientHeight * 0.8;
  const fitPose = (pp: Pose, out: { pos: THREE.Vector3; look: THREE.Vector3 }) => {
    if (portrait() && pp.phone) {
      out.look.copy(pp.phone.look);
      out.pos.copy(pp.phone.pos);
      return out;
    }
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
    if (stage === 6) {
      fitPose(POSES[5], A);
      fitPose(CLOSE, B);
      const e = smooth01(s.local * 1.3);
      cam.pos.lerpVectors(A.pos, B.pos, e).addScaledVector(Y, Math.sin(Math.PI * e) * 2);
      cam.look.lerpVectors(A.look, B.look, e);
    } else if (stage === 0 || s.dwell >= 0) {
      fitPose(POSES[stage], A);
      cam.pos.copy(A.pos);
      cam.look.copy(A.look);
      if (stage === 0) cam.pos.z += 2.5 * (1 - smooth01(s.local)); // a slow push in while the pencil draws
      const yaw = (Math.max(0, s.dwell) - 0.5) * 0.07;
      cam.pos.sub(cam.look).applyAxisAngle(Y, yaw).add(cam.look);
    } else {
      fitPose(POSES[stage - 1], A);
      fitPose(POSES[stage], B);
      const e = smooth01(s.local / TRAVEL);
      const far = A.look.distanceTo(B.look) > 4;
      cam.pos.lerpVectors(A.pos, B.pos, e).addScaledVector(Y, Math.sin(Math.PI * e) * (far ? 2.2 : 0.6));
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
    return { p: cam.look, r: 3, u: 0, cam };
  };

  // =================================================================================================
  // Tags
  // =================================================================================================
  const bwT = (x: number, y: number, z: number, o: THREE.Vector3) => board.localToWorld(o.set(x, y, z));
  const tagDefs: TagDef<Sample>[] = [
    { id: 'canvas', on: (s) => isAt(s, 1) && s.frame >= 12, at: (o) => bwT(0.75, 0.72, 0.02, o), dx: 110, dy: -70 },
    { id: 'solver', on: (s) => isAt(s, 2) && s.frame >= 3 && s.frame < 30, at: (o) => carr.getWorldPosition(o).addScaledVector(Y, 0.25), dx: 120, dy: -80 },
    { id: 'retry', on: (s) => fail && isAt(s, 2) && s.frame >= 12 && s.frame < 34, at: (o) => bar.localToWorld(o.set(1.3, 0, 0.18)), dx: 110, dy: 60 },
    { id: 'extract', on: (s) => isAt(s, 2) && s.frame >= 38, at: (o) => loupe.getWorldPosition(o).addScaledVector(Y, 0.12), dx: 140, dy: -60 },
    { id: 'acc', on: (s) => isAt(s, 2) && s.frame >= BOXED + 1, at: (o) => bwT(-0.6, -0.95, 0.04, o), dx: 150, dy: 70 },
    { id: 'url', on: (s) => isAt(s, 3) && s.frame >= 4 && s.frame < 30, at: (o) => frame.localToWorld(o.set(0.6, pY + PH / 2 + 0.24, 0.03)), dx: 130, dy: -50 },
    { id: 'tfidf', on: (s) => isAt(s, 3) && s.frame >= 18, at: (o) => pageUV(page.top[0], page.top[1], o), dx: 150, dy: -40 },
    { id: 'ents', on: (s) => isAt(s, 3) && s.frame >= 30, at: (o) => pageUV(page.entities[0]?.[0] ?? 0.3, page.entities[0]?.[1] ?? 0.6, o), dx: -120, dy: -60 },
    { id: 'senti', on: (s) => isAt(s, 3) && s.frame >= 36, at: (o) => senti.face.localToWorld(o.set(0, 0.26, 0.05)), dx: -90, dy: 70 },
    { id: 'readab', on: (s) => isAt(s, 3) && s.frame >= 40, at: (o) => readG.face.localToWorld(o.set(0, 0.26, 0.05)), dx: 110, dy: 70 },
    { id: 'cred', on: (s) => isAt(s, 4) && s.frame >= 8, at: (o) => card.localToWorld(o.set(0.3, 1.32, 0.04)), dx: -100, dy: -80 },
    { id: 'xgb', on: (s) => isAt(s, 4) && s.frame >= 26, at: (o) => trees[2].g.localToWorld(o.set(0, 0.86, 0)), dx: 40, dy: -110 },
    { id: 'verdict', on: (s) => isAt(s, 4) && s.frame >= VERDICT + 1, at: (o) => lamp.localToWorld(o.set(0, 1.0, 0.1)), dx: 90, dy: -90 },
    { id: 'cards', on: (s) => isAt(s, 5) && s.frame >= 8 && s.frame < 28, at: (o) => A1.g.localToWorld(o.set(0, -0.3, 0)), dx: -130, dy: -60 },
    { id: 'revise', on: (s) => isAt(s, 5) && s.frame >= 32, at: (o) => nB.getWorldPosition(o), dx: 120, dy: -70 },
    { id: 'kCalc', on: (s) => s.stage === 6 && s.local > 0.6, at: (o) => o.set(S0.x, 0.4, S0.z + 1.2), dx: -20, dy: 80 },
    { id: 'kNews', on: (s) => s.stage === 6 && s.local > 0.6, at: (o) => o.set(P0.x - 1.2, 4.4, P0.z - 0.7), dx: 30, dy: -70 },
    { id: 'kDsa', on: (s) => s.stage === 6 && s.local > 0.6, at: (o) => o.set(M0.x, 5.0, M0.z), dx: 40, dy: -80 },
  ];

  const PATH: PathLike = {
    base: (_u, out) => out.set(0, 0, 0),
    tangent: (_u, out) => out.set(1, 0, 0),
    outward: (_u, out) => out.set(0, 0, 1),
  };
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
    far: 200,
    post: { frag: G.postFrag, uniforms: post },
    glow: { layer: 1 },
  });
  return {
    ...rt,
    setSafe(sf) {
      safe = sf;
      rt.setSafe(sf);
    },
    setFail(on) {
      fail = on;
      rt.refresh();
    },
  };
}
