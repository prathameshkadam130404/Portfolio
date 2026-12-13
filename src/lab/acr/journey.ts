/**
 * ACR journey (docs/3D-JOURNEYS.md sections 11 and 12): the whole pipeline on one spiral.
 *
 * Built on the shared engine (../journey/engine.ts). This file holds only what is ACR's own: the
 * spiral numbers and the three routes, the stations and their clips, the camera's action point per
 * stage and the comic tags.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { href } from '../../lib/url';
import {
  BASE,
  Route,
  Spiral,
  Strand,
  Y,
  c,
  clamp01,
  createKit,
  lerp,
  place,
  placeStatic,
  runJourney,
  smooth01,
  type Safe,
  type Shot,
  type TagDef,
  meshIn,
} from '../journey/engine';

export type Mode = 'strong' | 'ambiguous' | 'weak';
export const MODES: Mode[] = ['strong', 'ambiguous', 'weak'];
export const STAGE_COUNT = 7;

/** Scroll share per stage (section 11.2), then the closing pull-back. */
const SHARE = [0.06, 0.12, 0.16, 0.12, 0.14, 0.16, 0.14, 0.1];
const STARTS = SHARE.map((_, i) => SHARE.slice(0, i).reduce((a, b) => a + b, 0));
const TRAVEL = 0.45; // first part of a stage is travel, the rest is the dwell at the station
const HIT = 21;

// the conical spiral: three turns, descending and tightening toward the answer
const SP = new Spiral({ turns: 3, r0: 9, r1: 2.5, y0: 7, y1: -6, th0: 0.6 });
/** Base-spiral u of each station. */
const ANCHOR = [0.015, 0.13, 0.27, 0.42, 0.56, 0.7, 0.93];
const LOOP = { from: 0.68, to: 0.72, k: 1.2 }; // ambiguous: the rewrite loop
const LOBE = { from: 0.66, to: 0.74, out: 5.5 }; // weak: the trip out to the web
/** Retrieved candidates in fused (RRF) order: dense, keyword ..., the right card last (section 12 note). */
const CARD_IDS = ['D', 'B', 'D', 'B', 'D', 'B', 'R'] as const;

const PAL = { ...BASE, light: c('#ffd68a'), core: c('#fff4d6'), edge: c('#e0a033'), glow: c('#f4bd55') };
const CYAN = c('#38c3e6');
const MAGENTA = c('#e6458c');
const SLIP_INK = c('#1a1620');
const STAMP_RED = c('#c8262c');
const WEB_GREEN = c('#3c9a58');

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();

const EXCURSION: Record<Mode, ((u: number, p: THREE.Vector3) => void) | undefined> = {
  strong: undefined,
  ambiguous: (u, p) => {
    if (u <= LOOP.from || u >= LOOP.to) return;
    const phi = ((u - LOOP.from) / (LOOP.to - LOOP.from)) * Math.PI * 2;
    const T = SP.tangent(u, new THREE.Vector3());
    p.addScaledVector(T, -LOOP.k * Math.sin(phi)).addScaledVector(Y, LOOP.k * (1 - Math.cos(phi)));
  },
  weak: (u, p) => {
    if (u <= LOBE.from || u >= LOBE.to) return;
    const s = Math.sin(((u - LOBE.from) / (LOBE.to - LOBE.from)) * Math.PI) ** 2;
    p.addScaledVector(SP.outward(u, new THREE.Vector3()), LOBE.out * s).addScaledVector(Y, 0.8 * s);
  },
};

export interface StageState {
  stage: number; // 0..6, 7 = the closing pull-back
  dwell: number; // 0..1 at a station, -1 while travelling
  frame: number; // station clip frame (1..48) during the dwell
}
type Sample = { t: number; stage: number; local: number; dwell: number; frame: number };

export function stageAt(p: number): { stage: number; local: number } {
  let i = SHARE.length - 1;
  while (i > 0 && p < STARTS[i]) i--;
  return { stage: i, local: clamp01((p - STARTS[i]) / SHARE[i]) };
}
/** Scroll position just after a station's hit (used by the stage rail and the stills). */
export function stillAt(stage: number) {
  return STARTS[stage] + SHARE[stage] * (stage === 0 ? 0.6 : stage === 7 ? 0.9 : TRAVEL + (1 - TRAVEL) * 0.55);
}

export interface Journey {
  setProgress(p: number): void;
  setMode(m: Mode): void;
  setSafe(s: Safe): void;
  still(p: number): void;
  start(): void;
  stop(): void;
  resize(): void;
}

export async function createJourney(opts: {
  canvas: HTMLCanvasElement;
  mode: Mode;
  tags?: HTMLElement | null;
  onState?: (s: StageState) => void;
}): Promise<Journey> {
  const { canvas, onState } = opts;
  let mode = opts.mode;
  const kit = createKit(PAL);
  const { lightPos, lightInt } = kit;
  const scene = new THREE.Scene();

  // ---- assets ---------------------------------------------------------------------------
  const loader = new GLTFLoader();
  const [gltf, stations, slipMaps, pressMaps, stationMaps] = await Promise.all([
    loader.loadAsync(href('models/look-acr.glb')),
    loader.loadAsync(href('models/acr-stations.glb')),
    kit.maps('slip'),
    kit.maps('press'),
    kit.maps('stations'),
  ]);
  const node = (name: string) => {
    const o = gltf.scene.getObjectByName(name);
    if (!o) throw new Error(`look-acr.glb is missing ${name}`);
    return o; // the pivot; its mesh is meshIn(o)
  };
  const get = (name: string) => {
    const o = stations.scene.getObjectByName(name);
    if (!o) throw new Error(`acr-stations.glb is missing ${name}`);
    return o;
  };

  // the slip and the grading press (approved look test)
  const slip = node('Slip');
  const slipText = node('Slip_text');
  const marks: Record<Mode, THREE.Object3D> = {
    ambiguous: node('Slip_mark'),
    strong: node('Slip_mark_strong'),
    weak: node('Slip_mark_weak'),
  };
  const frame = node('Press_frame');
  const stamp = node('Press_stamp');
  meshIn(slip).material = kit.toon(slipMaps);
  meshIn(slipText).material = kit.toon(null, SLIP_INK);
  for (const m of MODES) meshIn(marks[m]).material = kit.toon(null, STAMP_RED);
  const pressMat = kit.toon(pressMaps);
  meshIn(frame).material = pressMat;
  meshIn(stamp).material = pressMat;
  [slip, frame, stamp].forEach((o) => kit.addHull(meshIn(o)));
  const slipG = new THREE.Group();
  slipG.add(slip, slipText, marks.ambiguous, marks.strong, marks.weak);
  scene.add(slipG);

  // the finished stations (section 12.3), one painted atlas
  const stMat = kit.toon(stationMaps);
  const stMeshes: THREE.Mesh[] = [];
  stations.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) stMeshes.push(o);
  });
  for (const m of stMeshes) {
    m.material = stMat;
    kit.addHull(m);
  }
  const stRoute = get('St_route');
  const lever = get('Route_lever');
  const tray = get('Route_tray');
  const stRetrieve = get('St_retrieve');
  const crystals = get('Ret_crystals');
  const cabinet = get('Ret_cabinet');
  const drawer = get('Ret_drawer');
  const knot = get('Knot');
  const glass = get('Rr_glass');
  const stRewrite = get('St_rewrite');
  const pen = get('Cor_pen');
  const stGate = get('St_gate');
  const gate = get('Cor_gate');
  const stWeb = get('St_web');
  const globe = get('Web_globe');
  const stGen = get('St_generate');
  const drum = get('Gen_drum');
  const ink = get('Gen_ink');
  const declSlip = get('Decl_slip');
  get('Rr_rail').removeFromParent(); // the glass tracks the curved card train itself; a straight rail would contradict it
  scene.add(stRoute, stRetrieve, knot, glass, stRewrite, stGate, stWeb, stGen, declSlip);
  // the catalogue stands back and up from the line so it never covers the slip or the card train
  const catOff = new THREE.Vector3(1.1, 0.45, 0.35);
  cabinet.position.add(catOff);
  drawer.position.add(catOff);
  const rest = {
    drawer: drawer.position.clone(),
    pen: pen.position.clone(),
    crystals: crystals.position.clone(),
    crystalsQ: crystals.quaternion.clone(),
    globeQ: globe.quaternion.clone(),
    gateQ: gate.quaternion.clone(),
    drumQ: drum.quaternion.clone(),
    inkQ: ink.quaternion.clone(),
    leverQ: lever.quaternion.clone(),
  };
  const proto = { D: get('Card_dense'), B: get('Card_bm25'), R: get('Card_right'), W: get('Card_web') };
  const cards = CARD_IDS.map((k) => {
    const cd = proto[k].clone();
    scene.add(cd);
    return cd;
  });
  const webCard = proto.W.clone();
  scene.add(webCard);

  placeStatic(stRoute, SP, ANCHOR[1]);
  placeStatic(stRetrieve, SP, ANCHOR[2]);
  placeStatic(stGen, SP, ANCHOR[6]);
  scene.updateMatrixWorld(true);
  const anchors = ANCHOR.map((u) => SP.base(u, new THREE.Vector3()));
  const crystalsW = crystals.getWorldPosition(new THREE.Vector3());
  const cabinetW = cabinet.getWorldPosition(new THREE.Vector3());
  const drawerOpenW = stRetrieve.localToWorld(rest.drawer.clone().add(new THREE.Vector3(-0.45, 0.12, 0)));
  const trayW = tray.getWorldPosition(new THREE.Vector3());

  // the dark branch: from the points into the tray of declined questions
  const inward1 = SP.outward(ANCHOR[1], new THREE.Vector3()).negate();
  const fwd1 = SP.tangent(ANCHOR[1], new THREE.Vector3());
  const dead = new THREE.CatmullRomCurve3([
    anchors[1].clone(),
    anchors[1].clone().addScaledVector(fwd1, 0.7).addScaledVector(inward1, 0.5).addScaledVector(Y, -0.1),
    trayW.clone().addScaledVector(Y, 0.55).addScaledVector(fwd1, -0.3),
    trayW.clone().addScaledVector(Y, 0.08),
  ]);
  const deadMesh = new THREE.Mesh(new THREE.TubeGeometry(dead, 120, 0.016, 6), kit.pencilMat({ value: 0 }));
  scene.add(deadMesh);

  // ---- routes -------------------------------------------------------------------
  type RouteSet = {
    route: Route;
    head: { value: number };
    strandHead: { value: number };
    strandFrom: { value: number };
    lit: THREE.Group;
    station: number[]; // route t of each station (06: where the slip leaves the correction)
    entry: number; // ambiguous: where the pen rewrites, before the loop
    retrievePeel: number; // where the strands have braided back (the fusion clasp)
    retrieveFrom: number; // where they peel off
  };
  const routes = {} as Record<Mode, RouteSet>;
  for (const m of MODES) {
    const route = new Route(SP, EXCURSION[m]);
    const head = { value: 0 };
    const strandHead = { value: 0 };
    const strandFrom = { value: 0 };
    const station = anchors.map((a) => route.nearest(a));
    let entry = station[5];
    if (m === 'ambiguous') {
      entry = route.nearest(SP.base(LOOP.from - 0.006, v1));
      station[5] = route.nearest(SP.base(LOOP.to + 0.006, v1));
    }
    if (m === 'weak') {
      station[5] = route.nearest(SP.base(0.7, v1).addScaledVector(SP.outward(0.7, v2), LOBE.out).addScaledVector(Y, 0.8));
    }
    const d = 1.8 / route.len;
    const peelT = station[2] + d * 0.15;
    const { lit, pencil } = kit.line(route, head);
    lit.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(new Strand(route, 0, { t: peelT, d, src: crystalsW }), 4200, 0.009, 5),
        kit.litMat(strandHead, CYAN.clone().lerp(PAL.core, 0.35), CYAN, strandFrom),
      ),
      new THREE.Mesh(
        new THREE.TubeGeometry(new Strand(route, Math.PI, { t: peelT, d, src: drawerOpenW }), 4200, 0.009, 5),
        kit.litMat(strandHead, MAGENTA.clone().lerp(PAL.core, 0.35), MAGENTA, strandFrom),
      ),
    );
    scene.add(lit, pencil);
    routes[m] = { route, head, strandHead, strandFrom, lit, station, entry, retrievePeel: peelT + d, retrieveFrom: peelT - d };
  }
  place(stRewrite, routes.ambiguous.route, routes.ambiguous.entry, 0);
  place(stGate, routes.ambiguous.route, routes.ambiguous.station[5], 0);
  place(stWeb, routes.weak.route, routes.weak.station[5], 0);
  scene.updateMatrixWorld(true);
  const penW = pen.getWorldPosition(new THREE.Vector3());
  const globeW = globe.getWorldPosition(new THREE.Vector3());

  const nib = kit.nib();
  scene.add(nib.bead, nib.halo);

  // 05 Grade: the approved press with its clip and speed lines
  const pressG = new THREE.Group();
  pressG.add(frame, stamp);
  scene.add(pressG);
  const mixer = new THREE.AnimationMixer(pressG);
  const clip = gltf.animations.find((a) => a.name === 'Grade') ?? gltf.animations[0];
  mixer.clipAction(clip).play();
  const speed = new THREE.Group();
  const lineMat = kit.flat(PAL.light);
  for (const [x, z] of [
    [-0.62, 0.42],
    [-0.3, -0.5],
    [0.05, 0.52],
    [0.36, -0.46],
    [0.66, 0.3],
    [-0.68, -0.2],
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.014, 1.1, 0.014), lineMat);
    m.position.set(x, 0, z);
    speed.add(m);
  }
  pressG.add(speed);

  // citation tabs (07): one per card the slip carries, coloured like that card's edge
  const tabs = new THREE.Group();
  [STAMP_RED, CYAN, MAGENTA, CYAN, MAGENTA, WEB_GREEN].forEach((col, i) => {
    const tab = kit.addHull(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.16), kit.toon(null, col)));
    tab.position.set(0.53, 0.02, -0.6 + i * 0.22);
    tabs.add(tab);
  });
  slipG.add(tabs);

  const burst = kit.burst();
  scene.add(burst.points);

  // ---- framing: one focus (the action) and one radius per station (section 12.2) ----------
  const focus = {} as Record<Mode, Shot[]>;
  let loopFocus: Shot = { p: new THREE.Vector3(), r: 1, u: 0.7 };
  for (const m of MODES) {
    const R = routes[m];
    const P = (t: number) => R.route.getPoint(t, new THREE.Vector3());
    const F: Shot[] = [];
    F[0] = { p: P(R.station[0]).addScaledVector(Y, 0.15), r: 1.9, u: ANCHOR[0] };
    F[1] = { p: anchors[1].clone().lerp(trayW, 0.32).addScaledVector(Y, 0.25), r: 2.5, u: ANCHOR[1] };
    const c2 = anchors[2].clone().add(crystalsW).add(cabinetW).multiplyScalar(1 / 3);
    F[2] = { p: c2, r: Math.max(c2.distanceTo(crystalsW), c2.distanceTo(cabinetW), c2.distanceTo(anchors[2])) + 0.7, u: ANCHOR[2] };
    F[3] = { p: P(R.station[3] - 1.4 / R.route.len).addScaledVector(Y, 0.35), r: 2.3, u: ANCHOR[3] };
    F[4] = { p: anchors[4].clone().addScaledVector(Y, 1.05), r: 2.9, u: ANCHOR[4] };
    if (m === 'ambiguous') {
      const box = new THREE.Box3().expandByPoint(penW).expandByPoint(P(R.station[5]));
      for (let i = 0; i <= 40; i++) box.expandByPoint(P(lerp(R.entry, R.station[5], i / 40)));
      const cc = box.getCenter(new THREE.Vector3());
      loopFocus = { p: cc, r: box.getSize(v1).length() / 2 + 0.3, u: 0.7 };
      F[5] = { p: P(R.entry).lerp(penW, 0.5), r: 2.0, u: R.route.uAt(R.entry) };
    } else if (m === 'weak') {
      const apex = P(R.station[5]);
      F[5] = { p: apex.clone().lerp(globeW, 0.45).addScaledVector(Y, 0.1), r: apex.distanceTo(globeW) / 2 + 1.3, u: R.route.uAt(R.station[5]) };
    } else {
      F[5] = { p: P(R.station[5]).addScaledVector(Y, 0.2), r: 1.7, u: ANCHOR[5] };
    }
    F[6] = { p: anchors[6].clone().addScaledVector(Y, 0.55), r: 2.9, u: ANCHOR[6] };
    focus[m] = F;
  }

  // ---- the timeline -----------------------------------------------------------------------
  /** Scroll progress -> slip position on the active route + stage state. Pure. */
  const sample = (p: number): Sample => {
    const R = routes[mode];
    const st = R.station;
    const { stage, local } = stageAt(p);
    let t: number;
    let dwell = -1;
    if (stage === 0) {
      t = st[0];
      dwell = local;
    } else if (stage === 7) {
      t = st[6];
    } else if (stage === 5 && mode === 'strong') {
      t = lerp(st[4], st[5], smooth01(local)); // no correction needed: straight on
    } else if (stage === 5 && mode === 'ambiguous') {
      if (local < TRAVEL) t = lerp(st[4], R.entry, smooth01(local / TRAVEL));
      else {
        dwell = (local - TRAVEL) / (1 - TRAVEL);
        t = lerp(R.entry, st[5], smooth01((dwell - 0.58) / 0.36)); // rewritten, then one ride round the loop
      }
    } else if (local < TRAVEL) {
      t = lerp(st[stage - 1], st[stage], smooth01(local / TRAVEL));
    } else {
      t = st[stage];
      dwell = (local - TRAVEL) / (1 - TRAVEL);
    }
    const frame = dwell < 0 ? 1 : Math.min(48, Math.max(1, Math.round(1 + 47 * dwell)));
    return { t, stage, local, dwell, frame };
  };

  let lastKey = '';
  const tmp = new THREE.Vector3();

  /** Objects: applied on twos. */
  const apply = (s: Sample, clock: number) => {
    const R = routes[mode];
    const { stage, dwell, frame: f } = s;
    const len = R.route.len;
    const at = (n: number) => stage === n && dwell >= 0;
    const past = (n: number, fr = HIT) => stage > n || (at(n) && f >= fr);
    // a station is drawn while the slip is at it, and while the slip travels away from it
    const near = (n: number) => stage === 7 || stage === n || (stage === n + 1 && dwell < 0);
    const amb = mode === 'ambiguous';
    const weak = mode === 'weak';
    for (const m of MODES) {
      routes[m].lit.visible = m === mode;
      if (m !== mode) routes[m].head.value = 0; // other routes stay pencil
    }

    stRoute.visible = deadMesh.visible = near(1);
    stRetrieve.visible = knot.visible = near(2);
    glass.visible = near(3);
    pressG.visible = near(4);
    stRewrite.visible = stGate.visible = amb && near(5);
    stWeb.visible = weak && near(5);
    stGen.visible = near(6);

    // the slip and the nib
    place(slipG, R.route, s.t, 0.05);
    const end = stage === 7 ? s.local : 0;
    const nibT = Math.min(1, s.t + 1 / len + end * (1 - s.t));
    R.head.value = nibT;
    nib.head.value = nibT;
    R.route.getPoint(nibT, nib.bead.position);
    nib.halo.position.copy(nib.bead.position);

    // strands: out to both sources on frames 1-20, braided back into the clasp at the hit
    let sh = nibT;
    if (at(2)) sh = Math.max(nibT, lerp(nibT, R.retrievePeel, clamp01((f - 1) / 19)));
    else if (stage > 2) sh = Math.max(nibT, R.retrievePeel);
    R.strandHead.value = sh;
    R.strandFrom.value = at(2) ? R.retrieveFrom : nibT - 6 / len;

    // lights: the nib, one sample behind, the station the slip is at, and the hit flash
    R.route.getPoint(nibT, lightPos[0]).y += 0.15;
    lightInt[0] = 0.95;
    R.route.getPoint(Math.max(0, s.t - 0.7 / len), lightPos[1]).y += 0.2;
    lightInt[1] = 0.45;
    if (dwell >= 0 && stage > 0 && stage < 7) {
      lightPos[2].copy(focus[mode][stage].p).addScaledVector(Y, 0.9);
      lightInt[2] = 0.55;
    } else {
      R.route.getPoint(Math.max(0, s.t - 2.2 / len), lightPos[2]).y += 0.2;
      lightInt[2] = 0.3;
    }
    lightPos[3].copy(slipG.position).y += 0.3;
    const hitNow = dwell >= 0 && f >= HIT && f <= 24 && stage > 0;
    const big = stage === 4 || stage === 6;
    lightInt[3] = stage === 7 ? 0.6 : hitNow ? (f <= 22 ? (big ? 1.8 : 0.9) : big ? 0.7 : 0.35) : 0;

    // 01 Query: the slip folds open in three drawn steps, then the question inks in
    const unfold = stage > 0 ? 1 : dwell < 0.12 ? 0.2 : dwell < 0.24 ? 0.5 : dwell < 0.36 ? 0.8 : 1;
    slip.scale.set(unfold, 1, unfold);
    slipText.visible = stage > 0 || dwell > 0.45;

    // 02 Route: the lever throws as the slip arrives (one in-between on 19-20); stray slips slide to the tray
    const throwA = past(1) ? -0.5 : at(1) && f >= 19 ? 0 : 0.45;
    lever.quaternion.copy(rest.leverQ).multiply(q1.setFromAxisAngle(v1.set(1, 0, 0), throwA));
    const ph = (clock % 4.6) / 4.6;
    declSlip.visible = near(1) && stage < 3 && clock > 0 && ph < 0.36;
    if (declSlip.visible) {
      dead.getPoint(smooth01(ph / 0.36), declSlip.position).addScaledVector(Y, 0.03);
      declSlip.quaternion.copy(stRoute.quaternion);
    }

    // 03 Retrieve: drawer slides out (8-16), crystals turn; cards fly in from their source (22-45)
    drawer.position.copy(rest.drawer);
    drawer.position.x -= 0.45 * (at(2) ? clamp01((f - 8) / 8) : stage > 2 ? 1 : 0);
    crystals.quaternion.copy(rest.crystalsQ).multiply(q1.setFromAxisAngle(Y, clock * 0.35));
    crystals.position.copy(rest.crystals).addScaledVector(Y, Math.sin(clock * 1.7) * 0.03);
    place(knot, R.route, R.retrievePeel, 0);
    knot.rotateZ(clock * 0.8);

    const slotT = (q: number) => Math.max(0, s.t - (0.95 + q * 0.4) / len);
    const putCard = (cd: THREE.Object3D, q: number, lift = 0) => {
      place(cd, R.route, slotT(q), 0.05 + lift);
      cd.visible = true;
    };
    const fly = (cd: THREE.Object3D, from: THREE.Vector3, a: number) => {
      tmp.copy(cd.position);
      cd.position.copy(from).lerp(tmp, a).addScaledVector(Y, Math.sin(Math.PI * a) * 0.5);
    };
    cards.forEach((cd) => (cd.visible = false));
    webCard.visible = false;
    const consumed = past(6) || stage === 7;
    if (at(2)) {
      cards.forEach((cd, k) => {
        const f0 = 22 + k * 3;
        if (f < f0) return;
        putCard(cd, k);
        const a = clamp01((f - f0) / 4);
        if (a < 1) fly(cd, CARD_IDS[k] === 'D' ? crystalsW : drawerOpenW, a);
      });
    } else if (at(3) && f >= HIT) {
      // the right card jumps from seventh to first; the two that fall out of the top five drop away
      const a = clamp01((f - HIT) / 10);
      cards.forEach((cd, k) => {
        if (k === 6) return putCard(cd, 6 * (1 - a), Math.sin(Math.PI * a) * 0.55);
        const fall = k >= 4 ? Math.max(0, f - 33) : 0;
        if (fall > 8) return;
        putCard(cd, k + a);
        if (fall) cd.position.addScaledVector(Y, -fall * fall * 0.025);
      });
    } else if (stage === 3) {
      cards.forEach((cd, k) => putCard(cd, k));
    } else if (stage > 3 && !consumed) {
      [6, 0, 1, 2, 3].forEach((ci, q) => putCard(cards[ci], q));
      if (weak && past(5)) {
        putCard(webCard, 5);
        if (at(5)) {
          const a = clamp01((f - HIT) / 6);
          if (a < 1) fly(webCard, globeW, a);
        }
      }
    }

    // 04 Rerank: the glass reads along the train (1-20), carries the right card forward (21-31)
    const gq = at(3) ? (f < HIT ? ((f - 1) / 19) * 6 : 6 * (1 - clamp01((f - HIT) / 10))) : 0;
    const gt = at(3) ? slotT(gq) : Math.max(0, R.station[3] - 0.95 / len);
    place(glass, R.route, gt, -0.32, 0.95);
    glass.rotateY(Math.sin(clock * 1.3) * 0.05);

    // 05 Grade
    place(pressG, R.route, R.station[4], 0);
    mixer.setTime(((stage === 4 ? f : stage > 4 ? 48 : 1) - 1) / 24);
    speed.visible = at(4) && (f === 19 || f === 20);
    speed.position.y = stamp.position.y + 0.95;
    const graded = past(4);
    const printed = past(6);
    for (const m of MODES) marks[m].visible = graded && !printed && m === mode;

    // 06 Correct. Ambiguous: pen down (9-12), rewrites (13-26), up; the gate drops once the loop is done
    pen.position.copy(rest.pen);
    if (amb && at(5)) {
      pen.position.y = f < 9 ? 0.35 : f < 13 ? 0.2 : f <= 26 ? 0.1 : f < 31 ? 0.22 : 0.35;
      if (f >= 13 && f <= 26) {
        pen.position.z += (((f >> 1) % 3) - 1) * 0.07;
        pen.position.x += (f >> 1) % 2 ? 0.04 : -0.04;
      }
      if (f >= 13 && f < HIT) slipText.visible = false; // the old question is wiped, then written again
    } else {
      pen.position.y = 0.35 + Math.sin(clock * 1.6) * 0.025;
    }
    const gateClosed = stage > 5 || (at(5) && s.dwell > 0.95);
    gate.quaternion.copy(rest.gateQ).multiply(q1.setFromAxisAngle(v1.set(0, 0, 1), gateClosed ? 0 : -1.3));
    // Weak: the globe spins, faster while it is being searched
    const spin = clock * 0.5 + (weak && at(5) ? f * 0.15 : 0);
    globe.quaternion.copy(rest.globeQ).multiply(q1.setFromAxisAngle(Y, spin));

    // 07 Generate: the drum idles, rolls over the slip on 19-30; the answer leaves with citation tabs
    const roll = clock * 0.45 + (at(6) ? clamp01((f - 19) / 11) * 4.2 : past(6) ? 4.2 : 0);
    drum.quaternion.copy(rest.drumQ).multiply(q1.setFromAxisAngle(v1.set(1, 0, 0), -roll));
    ink.quaternion.copy(rest.inkQ).multiply(q1.setFromAxisAngle(v1.set(1, 0, 0), roll * 3));
    tabs.visible = printed;
    tabs.children.forEach((tb, i) => (tb.visible = i < (weak ? 6 : 5)));

    // Kirby dots: the verdict and the answer
    if (at(4)) burst.at(pressG.position, f, HIT);
    else if (at(6)) burst.at(slipG.position, f, HIT);
    else burst.points.visible = false;

    const key = `${stage}|${dwell < 0 ? -1 : f}|${mode}`;
    if (key !== lastKey) {
      lastKey = key;
      onState?.({ stage, dwell, frame: f });
    }
  };

  // ---- camera: the action point of the stage; between stations the slip is the subject ------
  const FP = new THREE.Vector3();
  const shot = (s: Sample): Shot => {
    const F = focus[mode];
    if (s.stage === 0 || s.dwell >= 0 || s.stage === 7) {
      const fs = F[Math.min(6, s.stage)];
      FP.copy(fs.p);
      let { r, u } = fs;
      if (s.stage === 5 && mode === 'ambiguous') {
        // after the rewrite, widen to take in the whole loop the slip rides
        const e = smooth01((s.dwell - 0.5) / 0.14);
        FP.lerp(loopFocus.p, e);
        r = lerp(r, loopFocus.r, e);
        u = lerp(u, loopFocus.u, e);
      }
      return { p: FP, r, u };
    }
    const a = F[s.stage - 1];
    const b = F[s.stage];
    const e = s.stage === 5 && mode === 'strong' ? smooth01(s.local) : smooth01(s.local / TRAVEL);
    const bump = Math.sin(Math.PI * e);
    FP.copy(a.p).lerp(b.p, e);
    FP.lerp(routes[mode].route.getPoint(s.t, v2).addScaledVector(Y, 0.3), bump * 0.7);
    return { p: FP, r: lerp(a.r, b.r, e) * (1 + 0.12 * bump), u: lerp(a.u, b.u, e) };
  };

  // ---- comic name tags --------------------------------------------------------------------
  const isAt = (s: Sample, n: number) => s.stage === n && s.dwell >= 0;
  const wp = (o: THREE.Object3D, x: number, y: number, z: number) => (out: THREE.Vector3) => o.localToWorld(out.set(x, y, z));
  const slotPoint = (q: number, out: THREE.Vector3, s: Sample) => {
    const R = routes[mode];
    return R.route.getPoint(Math.max(0, s.t - (0.95 + q * 0.4) / R.route.len), out).addScaledVector(Y, 0.12);
  };
  const tags: TagDef<Sample>[] = [
    { id: 'question', on: (s) => s.stage === 0 && s.dwell > 0.45, at: wp(slipG, 0, 0.1, 0), dx: 130, dy: -110 },
    { id: 'router', on: (s) => s.stage === 1 && s.local > 0.3, at: wp(lever, 0, 1.11, 0), dx: 130, dy: -80 },
    { id: 'declined', on: (s) => s.stage === 1 && s.local > 0.6, at: wp(tray, 0, 0.12, 0), dx: 150, dy: 50 },
    { id: 'dense', on: (s) => s.stage === 2 && s.local > 0.42, at: wp(crystals, 0, 0.55, 0), dx: 140, dy: -70 },
    { id: 'bm25', on: (s) => s.stage === 2 && s.local > 0.5, at: wp(cabinet, 0, 0.3, 0), dx: 150, dy: 40 },
    { id: 'fusion', on: (s) => isAt(s, 2) && s.frame >= HIT, at: wp(knot, 0, 0, 0), dx: -60, dy: 95 },
    { id: 'reranker', on: (s) => s.stage === 3 && s.local > 0.3, at: wp(glass, -0.87, 0.82, 0), dx: 130, dy: -90 },
    {
      id: 'top5',
      on: (s) => isAt(s, 3),
      at: (o, s) => slotPoint(2, o, s).addScaledVector(Y, -0.24),
      dx: 0,
      dy: 58,
      span: (a, b, s) => {
        slotPoint(-0.45, a, s).addScaledVector(Y, -0.24);
        slotPoint(4.45, b, s).addScaledVector(Y, -0.24);
      },
    },
    { id: 'grader', on: (s) => s.stage === 4 && s.local > 0.3, at: wp(stamp, 0, 0.35, 0), dx: 160, dy: -50 },
    {
      id: 'rewrite',
      on: (s) => mode === 'ambiguous' && s.stage === 5 && s.local > 0.3 && !(s.dwell >= 0 && s.frame >= 30),
      at: wp(pen, 0, 0.75, 0),
      dx: 140,
      dy: -70,
    },
    {
      id: 'stop',
      on: (s) => mode === 'ambiguous' && ((isAt(s, 5) && s.frame >= 30) || (s.stage === 6 && s.local < 0.25)),
      at: wp(gate, 0, 0, 0),
      dx: 140,
      dy: -60,
    },
    {
      id: 'web',
      on: (s) => mode === 'weak' && s.stage === 5 && s.local > 0.3,
      at: (o) => globe.getWorldPosition(o).addScaledVector(Y, 0.75),
      dx: 140,
      dy: -70,
    },
    {
      id: 'straight',
      on: (s) => mode === 'strong' && s.stage === 5 && s.local > 0.15 && s.local < 0.85,
      at: wp(slipG, 0, 0.1, 0),
      dx: 130,
      dy: -100,
    },
    {
      id: 'generator',
      on: (s) => s.stage === 6 && s.local > 0.3,
      at: (o) => stGen.localToWorld(o.copy(drum.position).addScaledVector(Y, 0.5)),
      dx: 150,
      dy: -80,
    },
    {
      id: 'citations',
      on: (s) => (isAt(s, 6) && s.frame >= HIT) || (s.stage === 7 && s.local < 0.2),
      at: wp(slipG, 0.53, 0.05, 0.3),
      dx: 140,
      dy: 70,
    },
  ];

  const rt = runJourney<Sample>({
    canvas,
    tagsEl: opts.tags,
    kit,
    scene,
    path: SP,
    sample,
    apply,
    shot,
    closing: { stage: 7, pos: new THREE.Vector3(17, 22, 26), look: new THREE.Vector3(0, 0.5, 0) },
    tags,
  });
  return {
    ...rt,
    setMode(m) {
      mode = m;
      rt.refresh();
    },
  };
}
