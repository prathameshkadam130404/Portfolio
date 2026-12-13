/**
 * The paper's journey (docs/3D-JOURNEYS.md section 17): a survey of the exponent map.
 *
 * The map of tasks is a hydrographic chart, cut as a block: depth is cost, in powers of rho. A survey
 * launch runs its traverse along the front of the chart and down the right side. What it has sounded
 * is engraved in ink and coloured; ahead of it the chart is only set out in pencil. At degree 3 it
 * lowers the lead: no bottom above 3 (the lower bound), then the bottom at 3 (the matching upper
 * bound). Round the corner it passes the inverses, a tide board for the one window where exponent 3
 * holds, and lands at the shore, exponent 0. The far coast, the quantum side, is a sheet of its own,
 * in magenta, with its caution. At the close the whole sheet is inked and seen from above.
 *
 * Built on the shared engine (../journey/engine.ts) for the runtime, framing and tags; the chart is
 * drawn by ./chart.ts and finished by ./shaders.ts.
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { c, clamp01, createKit, lerp, runJourney, smooth01, Y, type PathLike, type Safe, type Shot, type TagDef } from '../journey/engine';
import * as SP from '../spiral/shaders';
import * as G from './shaders';
import {
  BASE,
  BEACON_PT,
  BLOCK,
  BOARD,
  CORNER_PT,
  D6,
  EXP,
  INK_HEX,
  ISLE,
  MARGIN,
  REACH,
  RECT_LIST,
  RECTS,
  STATION_PT,
  TRAVERSE,
  ceilK,
  drawCharts,
  type Row,
  type Tide,
} from './chart';

export const STAGE_COUNT = 7;

/** Scroll share per stage, then the closing crane. */
const SHARE = [0.12, 0.13, 0.13, 0.13, 0.15, 0.13, 0.12, 0.09];
const STARTS = SHARE.map((_, i) => SHARE.slice(0, i).reduce((a, b) => a + b, 0));
const TRAVEL = 0.45;
const OPEN = 0.6; // stage 0: the launch runs in across degree 2 for this share, then stands
const HIT = 21; // station 03: the frame the lead stops, no bottom found
const FOUND = 15; // station 04: the frame the lead touches the bottom
const V = THREE.Vector3;

// ---- the traverse, by arc length ---------------------------------------------------------------------
const CUM = [0];
for (let i = 1; i < TRAVERSE.length; i++) {
  CUM.push(CUM[i - 1] + Math.hypot(TRAVERSE[i][0] - TRAVERSE[i - 1][0], TRAVERSE[i][1] - TRAVERSE[i - 1][1]));
}
const LEN = CUM[CUM.length - 1];
const ST = STATION_PT.map((i) => CUM[i]);
const onTraverse = (a: number, out: THREE.Vector2) => {
  const t = Math.min(Math.max(a, 0), LEN);
  let i = 1;
  while (i < CUM.length - 1 && CUM[i] < t) i++;
  const k = (t - CUM[i - 1]) / (CUM[i] - CUM[i - 1] || 1);
  return out.set(lerp(TRAVERSE[i - 1][0], TRAVERSE[i][0], k), lerp(TRAVERSE[i - 1][1], TRAVERSE[i][1], k));
};
/** How far along the survey's baseline the launch is (the ink follows this; see blockFrag). */
const sOf = (a: number, p: THREE.Vector2) => (a <= CUM[CORNER_PT] ? p.x - BASE.x0 : BASE.xc - BASE.x0 + (BASE.zc - p.y));
const tmp2 = new THREE.Vector2();
const PATH: PathLike = {
  base: (u, out) => {
    onTraverse(u * LEN, tmp2);
    return out.set(tmp2.x, 0, tmp2.y);
  },
  tangent: (_u, out) => out.set(1, 0, 0),
  outward: (_u, out) => out.set(0, 0, 1),
};
const sta = (i: number) => TRAVERSE[STATION_PT[i]];

// ---- inks, as linear colours -------------------------------------------------------------------------
const PAPER = c(INK_HEX.paper);
const INK = c(INK_HEX.ink);
const SEPIA = c(INK_HEX.sepia);
const BUFF = c(INK_HEX.buff);
const SHOAL = c(INK_HEX.shoal);
const GRAPHITE = c(INK_HEX.graphite);
const PAL = { void: PAPER, light: PAPER, core: INK, edge: SEPIA, graphite: GRAPHITE, ink: INK, glow: PAPER };

export interface StageState {
  stage: number;
  dwell: number;
  frame: number;
}
type Sample = { stage: number; local: number; dwell: number; frame: number; a: number };

export function stageAt(p: number): { stage: number; local: number } {
  let i = SHARE.length - 1;
  while (i > 0 && p < STARTS[i]) i--;
  return { stage: i, local: clamp01((p - STARTS[i]) / SHARE[i]) };
}
/** Scroll position of each station's still (the stage rail and the Print Edition). */
export function stillAt(stage: number) {
  return STARTS[stage] + SHARE[stage] * (stage === 0 ? 0.9 : stage === 7 ? 0.92 : TRAVEL + (1 - TRAVEL) * 0.72);
}

export interface Journey {
  setProgress(p: number): void;
  setSafe(s: Safe): void;
  still(p: number): void;
  start(): void;
  stop(): void;
  resize(): void;
  setSelected(id: string): void;
}

// ---- geometry --------------------------------------------------------------------------------------------
/** A quad from its corners (bottom-left, bottom-right, top-right, top-left of its picture). */
function quad(bl: THREE.Vector3, br: THREE.Vector3, tr: THREE.Vector3, tl: THREE.Vector3) {
  const g = new THREE.BufferGeometry();
  const n = new V().subVectors(br, bl).cross(new V().subVectors(tl, bl)).normalize();
  g.setAttribute('position', new THREE.Float32BufferAttribute([bl, br, tr, tl].flatMap((v) => [v.x, v.y, v.z]), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap(() => [n.x, n.y, n.z]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
/** The five faces of a block that can be seen: top, front (+z), end (+x), back, left. */
function blockFaces(b: { x0: number; x1: number; z0: number; z1: number }, y0: number) {
  const { x0, x1, z0, z1 } = b;
  return {
    top: quad(new V(x0, 0, z1), new V(x1, 0, z1), new V(x1, 0, z0), new V(x0, 0, z0)),
    front: quad(new V(x0, y0, z1), new V(x1, y0, z1), new V(x1, 0, z1), new V(x0, 0, z1)),
    end: quad(new V(x1, y0, z1), new V(x1, y0, z0), new V(x1, 0, z0), new V(x1, 0, z1)),
    back: quad(new V(x1, y0, z0), new V(x0, y0, z0), new V(x0, 0, z0), new V(x1, 0, z0)),
    left: quad(new V(x0, y0, z0), new V(x0, y0, z1), new V(x0, 0, z1), new V(x0, 0, z0)),
  };
}

export async function createJourney(opts: {
  canvas: HTMLCanvasElement;
  rows: Row[];
  tide: Tide;
  title: string;
  caution: string;
  caveat: string;
  selected: string;
  tags?: HTMLElement | null;
  onState?: (s: StageState) => void;
}): Promise<Journey> {
  const { canvas, onState } = opts;
  let selected = opts.selected;
  const kit = createKit(PAL);
  const scene = new THREE.Scene();

  // ---- the charts, drawn on canvas ----------------------------------------------------------------------
  const phone = Math.min(window.innerWidth, window.innerHeight) <= 640;
  const ppu = phone ? 110 : (window.devicePixelRatio || 1) > 1.25 ? 210 : 170;
  const charts = await drawCharts({ rows: opts.rows, tide: opts.tide, caution: opts.caution, caveat: opts.caveat, title: opts.title, ppu });
  const tex = (cv: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };

  // ---- materials ------------------------------------------------------------------------------------------
  const uInk = { value: INK };
  const uPaper = { value: PAPER };
  const uGraphite = { value: GRAPHITE };
  const U = {
    uPx: kit.px,
    uBase: { value: new THREE.Vector4(BASE.x0, BASE.xc, BASE.zc, 3.0) },
    uS: { value: 0 },
    uAll: { value: 0 },
    uMargin: { value: MARGIN },
    uRect: { value: RECT_LIST.map((r) => new THREE.Vector4(r.x0, r.z0, r.x1, r.z1)) },
    uRectInk: { value: new THREE.Vector4() },
    uLead: { value: new THREE.Vector4() },
    uBar: { value: new THREE.Vector4() },
    uD3: { value: new THREE.Vector4(REACH.d3.a, REACH.d3.b, 0, -3 * EXP + 0.1) },
    uSel: { value: new THREE.Vector4() },
    uBoat: { value: new THREE.Vector4(0, 0, 1, 0) },
    uWake: { value: 0 },
    uPosts: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
    uInk,
    uPaper,
  };
  const SURVEY = new V(-1, 0, 1); // uOwn: follow the survey
  const isleInk = new V(0, ISLE.x0 - ISLE.z1, ISLE.x1 - ISLE.z0);
  const faceMat = (face: number, pair: { ink: HTMLCanvasElement; pencil: HTMLCanvasElement } | null, own = SURVEY) =>
    new THREE.ShaderMaterial({
      vertexShader: G.blockVert,
      fragmentShader: G.blockFrag,
      uniforms: {
        ...U,
        tInk: { value: pair ? tex(pair.ink) : null },
        tPencil: { value: pair ? tex(pair.pencil) : null },
        uFace: { value: face },
        uOwn: { value: own },
      },
    });

  // the chart, cut as a block, and the far coast beside it
  const main = blockFaces(BLOCK, BLOCK.y0);
  scene.add(new THREE.Mesh(main.top, faceMat(0, charts.top)));
  scene.add(new THREE.Mesh(main.front, faceMat(1, charts.front)));
  scene.add(new THREE.Mesh(main.end, faceMat(2, charts.end)));
  const plain = faceMat(3, null);
  const printed = faceMat(4, null);
  printed.uniforms.tInk.value = tex(charts.left);
  scene.add(new THREE.Mesh(main.back, plain), new THREE.Mesh(main.left, printed));
  const isle = blockFaces(ISLE, BLOCK.y0);
  scene.add(new THREE.Mesh(isle.top, faceMat(0, charts.isleTop, isleInk)));
  scene.add(new THREE.Mesh(isle.front, faceMat(1, charts.isleFront, isleInk)));
  scene.add(new THREE.Mesh(isle.end, faceMat(2, charts.isleEnd, isleInk)));
  scene.add(new THREE.Mesh(isle.back, plain), new THREE.Mesh(isle.left, plain));

  // an ink line round each block's silhouette, as a drawn object has
  const rim = (b: { x0: number; x1: number; z0: number; z1: number }) => {
    const g = new THREE.BoxGeometry(b.x1 - b.x0, -BLOCK.y0, b.z1 - b.z0).translate((b.x0 + b.x1) / 2, BLOCK.y0 / 2, (b.z0 + b.z1) / 2);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    const m = mergeVertices(g, 1e-4);
    m.computeVertexNormals();
    return new THREE.Mesh(
      m,
      new THREE.ShaderMaterial({ vertexShader: SP.hullVert, fragmentShader: G.outlineFrag, side: THREE.BackSide, uniforms: { uW: { value: 0.0013 }, uInk, uGraphite, uInked: { value: 1 } } }),
    );
  };
  scene.add(rim(BLOCK), rim(ISLE));

  // the table, and the blocks' shadows on it
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2).translate(0, BLOCK.y0 - 0.002, 0),
    new THREE.ShaderMaterial({
      vertexShader: G.blockVert,
      fragmentShader: G.groundFrag,
      uniforms: {
        uPx: kit.px,
        uBox: { value: [new THREE.Vector4(BLOCK.x0, BLOCK.z0, BLOCK.x1, BLOCK.z1), new THREE.Vector4(ISLE.x0, ISLE.z0, ISLE.x1, ISLE.z1)] },
        uH: { value: -BLOCK.y0 },
        uPaper,
        uInk,
      },
    }),
  );
  scene.add(ground);

  // solids: engraved tint, outlined; pencilled until the survey reaches them
  const solidMat = (tint: THREE.Color, dark: number, inked: { value: number }) =>
    new THREE.ShaderMaterial({
      vertexShader: G.solidVert,
      fragmentShader: G.solidFrag,
      side: THREE.DoubleSide,
      uniforms: { uPx: kit.px, uTint: { value: tint }, uInk, uPaper, uGraphite, uDark: { value: dark }, uInked: inked },
    });
  const solid = (geo: THREE.BufferGeometry, tint: THREE.Color, dark: number, inked: { value: number }, line = 0.0016) => {
    const mesh = new THREE.Mesh(geo, solidMat(tint, dark, inked));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', geo.getAttribute('position').clone());
    const index = geo.getIndex();
    if (index) g.setIndex(index.clone());
    const merged = mergeVertices(g, 1e-4);
    merged.computeVertexNormals();
    mesh.add(
      new THREE.Mesh(
        merged,
        new THREE.ShaderMaterial({
          vertexShader: SP.hullVert,
          fragmentShader: G.outlineFrag,
          side: THREE.BackSide,
          uniforms: { uW: { value: line }, uInk, uGraphite, uInked: inked },
        }),
      ),
    );
    return mesh;
  };

  // the launch: a small survey launch, bow to +x, the davit and lead line to starboard (+z)
  const boatInk = { value: 1 };
  const boat = new THREE.Group();
  boat.rotation.order = 'YXZ';
  {
    const sh = new THREE.Shape();
    sh.moveTo(-0.27, -0.085);
    sh.lineTo(0.02, -0.1);
    sh.quadraticCurveTo(0.2, -0.095, 0.29, 0);
    sh.quadraticCurveTo(0.2, 0.095, 0.02, 0.1);
    sh.lineTo(-0.27, 0.085);
    sh.quadraticCurveTo(-0.3, 0, -0.27, -0.085);
    const hull = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.012, bevelSegments: 2, curveSegments: 10 });
    hull.rotateX(-Math.PI / 2);
    const pos = hull.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      // a hull narrows toward the keel
      if (pos.getY(i) < 0.02) pos.setXYZ(i, pos.getX(i) * 0.9, pos.getY(i), pos.getZ(i) * 0.72);
    }
    hull.translate(0, -0.03, 0);
    hull.computeVertexNormals();
    boat.add(solid(hull, PAPER, -0.18, boatInk));
    const cabin = new THREE.BoxGeometry(0.15, 0.085, 0.13).translate(-0.06, 0.095, 0);
    boat.add(solid(cabin, BUFF, 0.08, boatInk));
    const roof = new THREE.BoxGeometry(0.18, 0.014, 0.15).translate(-0.06, 0.145, 0);
    boat.add(solid(roof, SEPIA, 0.3, boatInk));
    const mast = new THREE.CylinderGeometry(0.006, 0.009, 0.3, 6).translate(0.07, 0.2, 0);
    boat.add(solid(mast, INK, 0.6, boatInk, 0.001));
    const flag = new THREE.BufferGeometry();
    flag.setAttribute('position', new THREE.Float32BufferAttribute([0.07, 0.345, 0, 0.07, 0.29, 0, -0.035, 0.318, 0], 3));
    flag.computeVertexNormals();
    boat.add(new THREE.Mesh(flag, solidMat(SEPIA, 0.25, boatInk)));
    const davit = new THREE.CylinderGeometry(0.005, 0.005, 0.13, 5).rotateX(Math.PI / 2 - 0.5).translate(0.12, 0.11, 0.1);
    boat.add(solid(davit, INK, 0.6, boatInk, 0.001));
  }
  const leadLine = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 1, 4).translate(0, -0.5, 0), solidMat(INK, 0.8, boatInk));
  leadLine.position.set(0.12, 0.16, 0.155);
  boat.add(leadLine);
  boat.scale.setScalar(1.25);
  scene.add(boat);

  // the beacons of the planted walk (blocks 1 to 4): a post with a triangular topmark
  const beacons = BEACON_PT.map((i) => {
    const inked = { value: 0 };
    const g = new THREE.Group();
    g.add(solid(new THREE.CylinderGeometry(0.012, 0.017, 0.5, 6).translate(0, 0.25, 0), INK, 0.45, inked, 0.001));
    const flag = new THREE.BufferGeometry();
    flag.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.49, 0, 0, 0.41, 0, 0.12, 0.43, 0.012, 0, 0.49, 0, 0.12, 0.43, 0.012, 0.125, 0.5, 0.01], 3));
    flag.computeVertexNormals();
    g.add(new THREE.Mesh(flag, solidMat(BUFF, 0.12, inked)));
    g.position.set(TRAVERSE[i][0], 0, TRAVERSE[i][1]);
    scene.add(g);
    return { a: CUM[i], inked };
  });

  // the tide board in the channel (PD inverse, kappa = 3): its scale is the precision, log scale
  const boardInk = { value: 0 };
  const LEVEL = (Math.log10(Math.sqrt(opts.tide.window[0] * opts.tide.window[1])) - BOARD.lo) / (BOARD.hi - BOARD.lo);
  const uLevel = { value: 0 };
  {
    const post = new THREE.CylinderGeometry(0.03, 0.034, BOARD.y0 + BOARD.h + 0.12, 7).translate(BOARD.x - 0.05, (BOARD.y0 + BOARD.h + 0.12) / 2, BOARD.z);
    scene.add(solid(post, SEPIA, 0.35, boardInk, 0.0012));
    const back = new THREE.BoxGeometry(0.02, BOARD.h + 0.04, BOARD.w + 0.04).translate(BOARD.x - 0.012, BOARD.y0 + BOARD.h / 2, BOARD.z);
    scene.add(solid(back, BUFF, 0.1, boardInk, 0.0012));
    const face = new THREE.PlaneGeometry(BOARD.w, BOARD.h).rotateY(Math.PI / 2).translate(BOARD.x + 0.001, BOARD.y0 + BOARD.h / 2, BOARD.z);
    scene.add(
      new THREE.Mesh(
        face,
        new THREE.ShaderMaterial({
          vertexShader: G.boardVert,
          fragmentShader: G.boardFrag,
          uniforms: { tBoard: { value: tex(charts.board) }, uPx: kit.px, uLevel, uInked: boardInk, uInk, uPaper, uGraphite, uShoal: { value: SHOAL } },
        }),
      ),
    );
  }
  const boardAt = (v: number, out: THREE.Vector3) => out.set(BOARD.x + 0.02, BOARD.y0 + BOARD.h * v, BOARD.z);
  const L = Math.log10;
  const boardV = (lg: number) => (lg - BOARD.lo) / (BOARD.hi - BOARD.lo);
  const ABOVE_V = boardV((L(opts.tide.window[1]) + L(opts.tide.above.to)) / 2);

  // the posts that cast small shadows on the chart: the beacons, the board, the launch
  const posts = U.uPosts.value;
  BEACON_PT.forEach((i, k) => posts[k].set(TRAVERSE[i][0], TRAVERSE[i][1], 0.5, 0.045));
  posts[4].set(BOARD.x, BOARD.z, BOARD.y0 + BOARD.h, 0.11);

  // ---- the timeline -------------------------------------------------------------------------------------------
  const sample = (p: number): Sample => {
    const { stage, local } = stageAt(p);
    let a: number;
    let dwell = -1;
    if (stage === 0) {
      const e = clamp01(local / OPEN);
      a = lerp(0, ST[0], 1 - (1 - e) ** 2);
      if (local >= OPEN) dwell = (local - OPEN) / (1 - OPEN);
    } else if (stage === 7) {
      a = ST[6];
    } else if (local < TRAVEL) {
      a = lerp(ST[stage - 1], ST[stage], smooth01(local / TRAVEL));
    } else {
      dwell = (local - TRAVEL) / (1 - TRAVEL);
      a = ST[stage];
    }
    const frame = dwell < 0 ? 1 : Math.min(48, Math.max(1, Math.round(1 + 47 * dwell)));
    return { stage, local, dwell, frame, a };
  };
  const isAt = (s: Sample, n: number) => s.stage === n && s.dwell >= 0;
  /** A cue at a station: 0 before, ramping over frames f0..f1, 1 once the station is passed. */
  const cue = (s: Sample, n: number, f0: number, f1: number) => (s.stage > n ? 1 : isAt(s, n) ? smooth01((s.frame - f0) / (f1 - f0)) : 0);

  const bp = new THREE.Vector2();
  const bq = new THREE.Vector2();
  const boatPos = new V();
  let lastKey = '';
  // at the corner, a chosen row out of view turns the camera to it (eased on twos; at once in a still)
  let aimTo: 'home' | 'west' | 'end' = 'home';
  let easeAim = () => {};
  let aimStep = 1;
  const apply = (s: Sample, clock: number) => {
    const { stage, frame: f } = s;
    const moving = s.dwell < 0 && stage !== 7 && !(stage === 0 && s.local >= OPEN);

    // the launch on the traverse, its heading smoothed over the turns
    onTraverse(s.a, bp);
    onTraverse(s.a + 0.15, bq);
    const hx = bq.x - onTraverse(s.a - 0.15, tmp2).x;
    const hz = bq.y - tmp2.y;
    const hl = Math.hypot(hx, hz) || 1;
    boat.position.set(bp.x, 0, bp.y);
    boat.rotation.y = -Math.atan2(hz, hx);
    boat.rotation.x = Math.sin(clock * 2.1) * 0.025; // roll
    boat.rotation.z = Math.sin(clock * 1.3 + 1) * 0.012; // pitch
    boatPos.set(bp.x, 0, bp.y);
    U.uBoat.value.set(bp.x, bp.y, hx / hl, hz / hl);
    U.uWake.value = moving ? 1 : stage === 0 || stage === 7 ? 0 : Math.max(0, 1 - Math.max(0, s.dwell) * 4);
    posts[5].set(bp.x - 0.05, bp.y + 0.05, 0.22, 0.055);

    // the ink: behind the launch; at some stations forward to the end of the reach; the close, all
    let ahead = 0.25;
    if (stage === 5) ahead += 1.2 * cue(s, 5, 4, 24);
    if (stage >= 6) ahead += 1.4 * cue(s, 6, 6, 26) + (stage === 7 ? 1.4 : 0);
    U.uS.value = sOf(s.a, bp) + ahead;
    U.uAll.value = stage === 7 ? smooth01((s.local - 0.06) / 0.6) : 0;
    U.uRectInk.value.set(cue(s, 1, 4, 24), cue(s, 1, 16, 34), stage > 0 ? 1 : s.dwell >= 0 ? smooth01((f - 4) / 20) : 0, cue(s, 4, 20, 40));
    isleInk.x = cue(s, 6, 2, 22);

    // the lead: at station 03 it runs out to 3 and finds no bottom; at 04 it finds the bottom at 3
    const lead = U.uLead.value;
    lead.set(0, 0, 0, 0);
    leadLine.visible = false;
    let depth = 0;
    if (isAt(s, 2)) depth = 3 * EXP * smooth01((f - 4) / (HIT - 5));
    else if (isAt(s, 3)) depth = 3 * EXP * smooth01((f - 2) / (FOUND - 3));
    if (depth > 0) {
      lead.set(bp.x, -depth, 1, bp.y + 0.2);
      leadLine.visible = true;
      leadLine.scale.set(1, 0.16 / 1.25, 1); // to the water
    }
    U.uBar.value.set(sta(2)[0], -3 * EXP, stage > 2 || (isAt(s, 2) && f >= HIT) ? 1 : 0, 0);
    U.uD3.value.z = cue(s, 3, FOUND, FOUND + 15);

    // the chosen row: on its section and its strip of the chart, at the corner and at the close
    const R = REACH[selected];
    U.uSel.value.set(R?.a ?? 0, R?.b ?? 0, R?.face ?? 1, R && (isAt(s, 4) || stage === 7) ? 1 : 0);
    aimTo = !R || !isAt(s, 4) ? 'home' : R.face === 2 ? 'end' : R.b <= REACH.d4.b + 1e-3 ? 'west' : 'home';
    aimStep = clock === 0 ? 1 : 0.3;
    easeAim();

    // the beacons and the board are engraved as the launch comes up to them
    for (const b of beacons) b.inked.value = clamp01((s.a - b.a + 0.15) / 0.35);
    boardInk.value = clamp01((s.a - ST[5] + 1.1) / 0.7);
    uLevel.value = LEVEL * cue(s, 5, 4, 28);

    const key = `${stage}|${s.dwell < 0 ? -1 : f}`;
    if (key !== lastKey) {
      lastKey = key;
      onState?.({ stage, dwell: s.dwell, frame: f });
    }
  };

  // ---- camera ---------------------------------------------------------------------------------------------
  type Pose = { pos: THREE.Vector3; look: THREE.Vector3; k: number };
  const pose = (pos: THREE.Vector3, look: THREE.Vector3, k: number): Pose => ({ pos, look, k });
  const POSES: Pose[] = [
    // 01: the block whole, from the front corner: the printed scale, the front section, the launch on top
    pose(new V(-15.71, 5.05, 17.05), new V(-6.8, -1.4, 2.8), 1.45),
    // 02: high over the walk, the cartouche and the inset of the planted family
    pose(new V(-6.26, 11.03, 9.63), new V(-4.4, -0.4, 0.9), 1.35),
    // 03 and 04: level with the section, the lead going down
    pose(new V(-1.93, 1.37, 14.33), new V(-4.6, -1.8, 3.6), 1.5),
    pose(new V(-1.59, 1.08, 14.47), new V(-3.9, -1.9, 3.6), 1.5),
    // 05: along the front section to the corner, every degree's column
    pose(new V(13.41, 3.07, 15.41), new V(3.4, -1.9, 2.6), 1.35),
    // 06: round the corner: the end section, the channel and the tide board
    pose(new V(16.34, 2.36, 2.41), new V(7.7, -0.4, -1.8), 1.45),
    // 07: the shore, and the far coast across the table
    pose(new V(21.66, 8.11, 6.7), new V(12.6, -1.4, -4.1), 1.35),
  ];
  // 05, with a row chosen that the corner view does not show: west along the front, or round to the end
  const WEST = pose(new V(-0.35, 2.79, 18.54), new V(-5.4, -1.9, 3.0), 1.5);
  const CORNER = pose(new V(21.32, 3.56, 9.07), new V(6.8, -2.0, 0.0), 1.35);
  const aim = { pos: POSES[4].pos.clone(), look: POSES[4].look.clone(), k: POSES[4].k };
  easeAim = () => {
    const t = aimTo === 'end' ? CORNER : aimTo === 'west' ? WEST : POSES[4];
    aim.pos.lerp(t.pos, aimStep);
    aim.look.lerp(t.look, aimStep);
    aim.k += (t.k - aim.k) * aimStep;
  };
  const CLOSE = pose(new V(20.61, 28.97, 26.32), new V(6.6, 0.2, -2.4), 1.3);
  let safe: Safe = { top: 0, bottom: canvas.clientHeight || 1, left: 0, right: canvas.clientWidth || 1 };
  const cam = { pos: new V(), look: new V(), w: 1 };
  const portrait = () => canvas.clientWidth < canvas.clientHeight * 0.8;
  const fitPose = (pp: Pose, out: { pos: THREE.Vector3; look: THREE.Vector3 }) => {
    if (pp === POSES[4]) pp = aim;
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
      const e = smooth01(s.local * 1.4);
      cam.pos.lerpVectors(A.pos, B.pos, e).addScaledVector(Y, Math.sin(Math.PI * e) * 1.5);
      cam.look.lerpVectors(A.look, B.look, e);
    } else if (stage === 0 || s.dwell >= 0) {
      fitPose(POSES[stage], A);
      cam.pos.copy(A.pos);
      cam.look.copy(A.look);
      if (stage === 0) cam.pos.x -= 1.1 * (1 - smooth01(s.local / OPEN)); // a slow push along the front
      const yaw = (Math.max(0, s.dwell) - 0.5) * 0.08; // a slow drift while the station plays
      cam.pos.sub(cam.look).applyAxisAngle(Y, yaw).add(cam.look);
    } else {
      fitPose(POSES[stage - 1], A);
      fitPose(POSES[stage], B);
      const e = smooth01(s.local / TRAVEL);
      cam.pos.lerpVectors(A.pos, B.pos, e).addScaledVector(Y, Math.sin(Math.PI * e) * 1.6);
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
    return { p: cam.look, r: 3, u: s.a / LEN, cam };
  };

  // ---- tags ---------------------------------------------------------------------------------------------------
  const Z1 = BLOCK.z1;
  const isleAt = new V((ISLE.x0 + ISLE.x1) / 2, 0, ISLE.z0 + 1.4);
  const tagDefs: TagDef<Sample>[] = [
    { id: 'rho', on: (s) => s.stage === 0 && s.local > OPEN, at: (o) => o.set(MARGIN - 0.5, -2 * EXP, Z1), dx: 110, dy: 70 },
    { id: 'launch', on: (s) => s.stage === 0 && s.local > 0.3, at: (o) => o.copy(boatPos).setY(0.42), dx: 120, dy: -70 },
    { id: 'd2', on: (s) => isAt(s, 0) && s.frame >= 10, at: (o) => o.set((REACH.d2.a + REACH.d2.b) / 2, -1.2, Z1), dx: 130, dy: 50 },
    { id: 'walk', on: (s) => isAt(s, 1) && s.frame >= 8, at: (o) => o.set(sta(2)[0], 0, sta(2)[1]), dx: 120, dy: -70 },
    { id: 'inset', on: (s) => isAt(s, 1) && s.frame >= 22, at: (o) => o.set(RECTS.inset.x1, 0, RECTS.inset.z0), dx: 120, dy: -40 },
    { id: 'floor', on: (s) => isAt(s, 2) && s.frame >= HIT, at: (o) => o.set(sta(2)[0] + 0.34, -3 * EXP, Z1), dx: 130, dy: 60 },
    { id: 'ceiling', on: (s) => isAt(s, 3) && s.frame >= FOUND + 8, at: (o) => o.set(sta(3)[0], -3 * EXP, Z1), dx: 130, dy: 60 },
    { id: 'floor3', on: (s) => isAt(s, 4) && s.frame >= 6, at: (o) => o.set(D6.x0 + 2.5 * D6.w, -3 * EXP, Z1), dx: -40, dy: 110 },
    { id: 'ceil', on: (s) => isAt(s, 4) && s.frame >= 14, at: (o) => o.set(D6.x0 + 5.5 * D6.w, -ceilK(11) * EXP, Z1), dx: 90, dy: 90 },
    { id: 'window', on: (s) => isAt(s, 5) && s.frame >= 26, at: (o) => boardAt(LEVEL, o), dx: 200, dy: 40 },
    { id: 'bracketed', on: (s) => isAt(s, 5) && s.frame >= 32, at: (o) => boardAt(ABOVE_V, o), dx: 190, dy: -60 },
    { id: 'quantum', on: (s) => isAt(s, 6) && s.frame >= 18, at: (o) => o.copy(isleAt), dx: 90, dy: -90 },
    { id: 'caution', on: (s) => isAt(s, 6) && s.frame >= 28, at: (o) => o.set(ISLE.x0 + 0.4, 0, ISLE.z0 + 2.3), dx: -110, dy: 70 },
    // the closing: the key to the chart
    { id: 'kP', on: (s) => s.stage === 7 && s.local > 0.6, at: (o) => o.set(-4.7, -3 * EXP, Z1), dx: -40, dy: 90 },
    { id: 'kS', on: (s) => s.stage === 7 && s.local > 0.6, at: (o) => o.set((REACH.d2.a + REACH.d2.b) / 2, -2 * EXP, Z1), dx: -90, dy: 40 },
    { id: 'kO', on: (s) => s.stage === 7 && s.local > 0.6, at: (o) => o.set(-6.95, 0, 1.9), dx: -80, dy: -70 },
    { id: 'kQ', on: (s) => s.stage === 7 && s.local > 0.6, at: (o) => o.copy(isleAt), dx: 60, dy: -80 },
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
    far: 300,
    post: { frag: G.finishFrag, uniforms: { uPaper } },
  });
  return {
    ...rt,
    setSafe(sf) {
      safe = sf;
      rt.setSafe(sf);
    },
    setSelected(id) {
      selected = id;
      rt.refresh();
    },
  };
}
