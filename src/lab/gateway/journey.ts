/**
 * The gateway's night machine (docs/3D-JOURNEYS.md sections 19.6 and 19.7).
 *
 * A ball machine on a helix round a glass orrery. Each request is a frosted ball with a lit core; it
 * drops into the funnel, waits for a token, has its key read, parks on the harp, rides a batch of
 * sixteen cups, goes round the model's lamp, passes the trip lever and is counted in the rack.
 * Every part is modelled and painted in Blender (art/blender/scripts/gateway_machine.py); the
 * helix, the excursion into the orrery and the station anchors below mirror that script.
 *
 * Colour follows the palette rules of section 19.6: amber in flight, mint for tokens, magenta once
 * answered, Signal for refused; violet only on the model's machinery, never on a ball. Mechanisms
 * step on twos (the engine calls apply at 12 fps); the camera moves on ones.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  Spiral,
  Route,
  createKit,
  runJourney,
  meshIn,
  clamp01,
  smooth01,
  lerp,
  c,
  type Excursion,
  type Maps,
  type Safe,
  type Shot,
  type TagDef,
} from '../journey/engine';
import * as G from './shaders';
import { href } from '../../lib/url';

/** The load lever's four notches, in the order of the colour script. */
export type Load = 0 | 1 | 2 | 3; // quiet, rising, at the limit, easing

// ---- the machine's numbers (mirrored from gateway_machine.py) --------------------------------------
const SPEC = { turns: 1.75, r0: 5.4, r1: 7.0, y0: 5.2, y1: -3.6, th0: 0.5 };
const EXC = { a: 0.62, b: 0.72, R: 1.0, ramp: 0.3 };
const ORR_Y = 0.8;
const ANCHOR = [0.03, 0.155, 0.285, 0.415, 0.545, 0.67, 0.81, 0.99];
const LIFT = { dth: -0.933, r: 7.1 };
const BR = 0.12;
const RACK = { x: 0.51, yc: 1.5, dy: 0.32, bins: 8, zb: -2.92 };
const CUPS = { x: 0.45, z: 0.66, r: 0.55 };
const TRAY = { x: 1.05, y: -0.95, z: 0.2 };
/** The Congreve tray's seven channels, across its length (Blender y, from the tray's pivot). */
const TRAY_CH = [-0.343, -0.24, -0.12, 0, 0.12, 0.24, 0.343];
const HARP_LANES = [-0.67, 0, 0.67];
/** The cracked balls in the trip lever's bucket, from the lever's pivot (three.js axes; the bucket floor is 0.07 up). */
const BUCKET = [
  [-0.048, 0.136, -0.048],
  [0.048, 0.136, 0.048],
  [0, 0.236, 0],
];
const RING_TILT = [0.42, 0.3, 0.24];

// ---- the palette (section 19.6) --------------------------------------------------------------------
const P = {
  black: c('#07080A'),
  lacquer: c('#12141A'),
  edge: c('#262B35'),
  graphite: c('#3A404C'),
  steel: c('#5C6574'),
  bone: c('#ECE6D9'),
  lamp: c('#FFF3D6'),
  lampHot: c('#FFF8EA'),
  lampMid: c('#FFE2A8'),
  amber: c('#FFB547'),
  ember: c('#F08A2C'),
  rim: c('#6FA8DC'),
  mint: c('#4FE3C1'),
  magenta: c('#FF4FA3'),
  violet: c('#9B6BFF'),
  signal: c('#FF5147'),
};
/** The colour script: the load's fill light. Quiet is the rim, rising amber, the limit magenta, easing mint. */
const LOAD_COL = [P.rim, P.amber, P.magenta, P.mint];
/**
 * ACR's lit line, for the harp's threads (src/lab/acr/journey.ts and its print finish): the cream core,
 * the gold light, glow and edge, the two strands (cyan, magenta) and the red the misregistered plate
 * lays along the line's warm side.
 */
const ACR = {
  cyan: c('#38c3e6'),
  core: c('#fff4d6'),
  light: c('#ffd68a'),
  glow: c('#f4bd55'),
  edge: c('#e0a033'),
  red: c('#f2553c'),
  magenta: c('#e6458c'),
};

// ---- load, by notch: how much of the machine is busy (drawn, not measured) ------------------------
const L = {
  lever: [1.1, -0.367, -1.1, 0.367], // the arm's turn onto its notch
  queue: [1, 4, 7, 2], // balls waiting in the funnel
  tokens: [10, 3, 0, 4], // tokens in the tube
  refused: [0, 0, 4, 2], // balls in the refused tray
  parked: [2, 4, 6, 3], // balls parked on each lane of the harp
  cupsRest: [2, 9, 12, 5],
  batch: [4, 16, 16, 9], // how many balls the cups send
  every: [9, 2, 2, 4], // frames between arrivals at the cups
  ambient: [7, 14, 22, 10],
};

// ---- the stages ------------------------------------------------------------------------------------
export const STAGE_COUNT = 8;
const SHARE = [0.115, 0.11, 0.11, 0.11, 0.115, 0.12, 0.11, 0.11, 0.1];
const STARTS = SHARE.map((_, i) => SHARE.slice(0, i).reduce((a, b) => a + b, 0));
const TRAVEL = 0.4;
const CLOSING = 8;

export interface StageState {
  stage: number;
  dwell: number;
  frame: number;
}
type Sample = { stage: number; local: number; dwell: number; frame: number; x: number };

export function stageAt(p: number): { stage: number; local: number } {
  let i = SHARE.length - 1;
  while (i > 0 && p < STARTS[i]) i--;
  return { stage: i, local: clamp01((p - STARTS[i]) / SHARE[i]) };
}
/** Scroll position of each station's still (the rail and the Print Edition). */
export function stillAt(stage: number) {
  return STARTS[stage] + SHARE[stage] * (stage === CLOSING ? 0.92 : TRAVEL + (1 - TRAVEL) * 0.62);
}

export interface Journey {
  setProgress(p: number): void;
  setLoad(l: Load): void;
  setSafe(s: Safe): void;
  still(p: number): void;
  start(): void;
  stop(): void;
  resize(): void;
}

// ---- helpers ---------------------------------------------------------------------------------------
const V = THREE.Vector3;
const seg = (f: number, a: number, b: number) => clamp01((f - a) / (b - a));
const PATH = new Spiral(SPEC);
const tmpE = new V();
const excS = (u: number) => {
  if (u <= EXC.a || u >= EXC.b) return 0;
  const x = (u - EXC.a) / (EXC.b - EXC.a);
  const m = Math.min(1, Math.min(x, 1 - x) / EXC.ramp);
  return m * m * (3 - 2 * m);
};
const excursion: Excursion = (u, p) => {
  const s = excS(u);
  if (s <= 0) return;
  const th = PATH.theta(u);
  p.lerp(tmpE.set(EXC.R * Math.cos(th), ORR_Y, EXC.R * Math.sin(th)), s);
};
/** A small deterministic random in [0, 1) for index i (mulberry32). */
const rand = (i: number) => {
  let t = (i * 0x6d2b79f5 + 0x9e3779b9) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** Where the Galton board sends ball k: the number of right turns in seven rows. */
const galton = (k: number) => {
  let r = 0;
  for (let row = 0; row < 7; row++) if (rand(k * 7 + row + 11) < 0.5) r++;
  return Math.min(r, 6); // the last bin is kept for the refused
};

export async function createJourney(opts: {
  canvas: HTMLCanvasElement;
  load: Load;
  tags?: HTMLElement | null;
  onState?: (s: StageState) => void;
}): Promise<Journey> {
  const { canvas, onState } = opts;
  let load: Load = opts.load;
  const kit = createKit({ void: P.black, light: P.lamp, core: P.amber, edge: P.ember, graphite: P.graphite, ink: P.black, glow: P.amber });
  const scene = new THREE.Scene();
  const route = new Route(PATH, excursion, 4000);
  const DT = 1 / route.len;

  // ---- load the machine and its paint ---------------------------------------------------------------
  const texLoader = new THREE.TextureLoader();
  const gray = (name: string) =>
    texLoader.loadAsync(href(`models/look/${name}.webp`)).then((t) => {
      t.flipY = false;
      t.colorSpace = THREE.NoColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      return t;
    });
  const [gltf, machineMaps, plinthMaps, etch, halo] = await Promise.all([
    new GLTFLoader().loadAsync(href('models/gateway.glb')),
    kit.maps('gw-machine'),
    kit.maps('gw-plinth'),
    gray('gw-etch'),
    gray('gw-halo'),
  ]);
  const root = gltf.scene;
  scene.add(root);
  root.updateMatrixWorld(true);
  const node = (name: string) => {
    const o = root.getObjectByName(name);
    if (!o) throw new Error(`gateway.glb has no ${name}`);
    return o;
  };

  // ---- materials ----------------------------------------------------------------------------------
  const U = {
    uLP: { value: [0, 1, 2, 3].map(() => new V(0, -99, 0)) },
    uLC: { value: [0, 1, 2, 3].map(() => new THREE.Color()) },
    uLI: { value: new THREE.Vector4() },
    uLR: { value: new THREE.Vector4(5.6, 2.6, 1.7, 0.8) },
    uVoid: { value: P.black },
    uRim: { value: P.rim },
    uLampP: { value: new V(0, ORR_Y, 0) },
    uLampC: { value: P.lamp },
    uTick: { value: 0 },
    uBusy: { value: new V() },
    uThreadK: { value: 0.75 },
  };
  /** rimK: the cool fresnel band; kickK: the lit edge (off on big flat ground, where a grazing view would paint it whole). */
  const surf = (maps: Maps | null, color: THREE.Color, rimK: number, hasUv: boolean, kickK = 1) =>
    new THREE.ShaderMaterial({
      vertexShader: G.surfVert,
      fragmentShader: G.surfFrag,
      defines: hasUv ? { HAS_UV: '' } : {},
      uniforms: {
        uLit: { value: maps?.lit ?? null },
        uShade: { value: maps?.shadow ?? null },
        uCtrl: { value: maps?.control ?? null },
        uFlat: { value: maps ? 0 : 1 },
        uColor: { value: color },
        uLP: U.uLP,
        uLC: U.uLC,
        uLI: U.uLI,
        uLR: U.uLR,
        uVoid: U.uVoid,
        uRim: U.uRim,
        uRimK: { value: rimK },
        uKickK: { value: kickK },
        uPx: kit.px,
      },
    });
  /** Adds colour over the scene, leaves the glow plate (alpha) alone. */
  const additive = {
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  } as const;
  const glass = (tint: THREE.Color, k: number) =>
    new THREE.ShaderMaterial({
      vertexShader: G.surfVert,
      fragmentShader: G.glassFrag,
      side: THREE.DoubleSide,
      uniforms: { uTint: { value: tint }, uLampP: U.uLampP, uLampC: U.uLampC, uK: { value: k } },
      ...additive,
    });
  const hullMat = new THREE.ShaderMaterial({
    vertexShader: G.hullVert,
    fragmentShader: G.hullFrag,
    side: THREE.BackSide,
    uniforms: { uW: kit.hullW, uInk: { value: P.black } },
  });
  const addHull = (mesh: THREE.Mesh) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', mesh.geometry.getAttribute('position').clone());
    const index = mesh.geometry.getIndex();
    if (index) g.setIndex(index.clone());
    const merged = mergeVertices(g, 1e-4);
    merged.computeVertexNormals();
    mesh.add(new THREE.Mesh(merged, hullMat));
  };

  // every named part carries its kind (userData.gw, a glTF extra written by the Blender script)
  const protos: Record<string, THREE.Mesh> = {};
  let harpWires: THREE.Mesh | null = null;
  const parts: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (typeof o.userData.gw === 'string') parts.push(o);
  });
  for (const o of parts) {
    const kind = o.userData.gw as string;
    const mesh = meshIn(o);
    const hasUv = mesh.geometry.hasAttribute('uv');
    if (kind === 'machine') {
      mesh.material = surf(machineMaps, P.steel, 0.55, hasUv);
      addHull(mesh);
    } else if (kind === 'plinth') mesh.material = surf(plinthMaps, P.edge, 0, hasUv, 0);
    else if (kind === 'steel') mesh.material = surf(null, P.steel, 0.7, false);
    else if (kind === 'rim' && o.name === 'Harp_wires') harpWires = mesh; // lit as threads, below
    else if (kind === 'rim') mesh.material = surf(null, P.graphite, 1, false);
    else if (kind === 'violet') mesh.material = o.name === 'Grpc_tube' ? glass(P.violet, 1.25) : surf(null, P.violet, 0.6, false);
    else if (kind === 'glass') mesh.material = glass(P.rim, 1);
    else if (kind === 'lamp')
      mesh.material = new THREE.ShaderMaterial({
        vertexShader: G.surfVert,
        fragmentShader: G.lampFrag,
        uniforms: { uHot: { value: P.lampHot }, uMid: { value: P.lampMid }, uEdge: { value: P.amber } },
      });
    else {
      protos[kind] = mesh;
      o.visible = false;
    }
  }
  /** A prototype's geometry with its dequantisation baked in (float positions, true size). */
  const protoGeo = (kind: string) => {
    const m = protos[kind];
    if (!m) throw new Error(`gateway.glb has no ${kind}`);
    m.updateMatrix();
    const g = m.geometry.clone();
    const pos = g.getAttribute('position');
    const arr = new Float32Array(pos.count * 3);
    const v = new V();
    for (let i = 0; i < pos.count; i++) v.fromBufferAttribute(pos, i).applyMatrix4(m.matrix).toArray(arr, i * 3);
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return g;
  };

  // ---- the stations, their anchors and their moving parts ---------------------------------------------
  const ST = ['St_drop', 'St_tokens', 'St_ledger', 'St_harp', 'St_cups', null, 'St_breaker', 'St_rack'].map((n) => (n ? node(n) : null));
  const [stDrop, stTok, stLed, stHarp, stCups, , stBrk, stRack] = ST as THREE.Object3D[];
  /** A point in a station's own frame (Blender: +x inward, +y along the track, +z up) in the world. */
  const SL = (st: THREE.Object3D, x: number, y: number, z: number, out = new V()) => out.set(x, z, -y).applyMatrix4(st.matrixWorld);
  const mover = (name: string) => {
    const o = node(name);
    return { o, p: o.position.clone(), q: o.quaternion.clone() };
  };
  const M = {
    lever: mover('Drop_lever'),
    wheel: mover('Tok_wheel'),
    tokFlag: mover('Tok_flag'),
    drum: mover('Led_drum'),
    lifters: [0, 1, 2].map((i) => mover(`Harp_lifter_${i}`)),
    cups: mover('Cups_wheel'),
    tray: mover('Cong_tray'),
    brkLever: mover('Brk_lever'),
    pin: mover('Brk_pin'),
    brkFlag: mover('Brk_flag'),
    chain: mover('Lift_chain'),
    rings: [0, 1, 2].map((i) => mover(`Orr_ring_${i}`)),
  };
  const qT = new THREE.Quaternion();
  const AX = { x: new V(1, 0, 0), y: new V(0, 1, 0), z: new V(0, 0, 1) };
  const turn = (m: { o: THREE.Object3D; q: THREE.Quaternion }, axis: THREE.Vector3, a: number) =>
    m.o.quaternion.copy(m.q).multiply(qT.setFromAxisAngle(axis, a));
  const lift = (m: { o: THREE.Object3D; p: THREE.Vector3 }, dy: number) => m.o.position.copy(m.p).setY(m.p.y + dy);
  // each orrery ring is tilted about the axis across the tube's window; it spins about its own normal
  const wm = PATH.theta((EXC.a + EXC.b) / 2);
  const across = new V(-Math.sin(wm), 0, Math.cos(wm));
  const ringN = RING_TILT.map((t) => new V(0, 1, 0).applyAxisAngle(across, t));

  // ---- balls, tokens, glow and halos (all instanced) ------------------------------------------------
  const MAXB = 160;
  const ballAttrs = (n: number) => ({ col: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3), glow: new THREE.InstancedBufferAttribute(new Float32Array(n), 1) });
  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, a: ReturnType<typeof ballAttrs>) => {
    const g = geo.clone();
    g.setAttribute('aCol', a.col);
    g.setAttribute('aGlow', a.glow);
    const m = new THREE.InstancedMesh(g, mat, n);
    m.frustumCulled = false;
    m.count = 0;
    scene.add(m);
    return m;
  };
  const BA = ballAttrs(MAXB);
  const cores = instanced(
    protoGeo('ball_core'),
    new THREE.ShaderMaterial({ vertexShader: G.ballVert, fragmentShader: G.coreFrag, uniforms: { uVoid: U.uVoid } }),
    MAXB,
    BA,
  );
  const shells = instanced(
    protoGeo('ball_shell'),
    new THREE.ShaderMaterial({
      vertexShader: G.ballVert,
      fragmentShader: G.shellFrag,
      uniforms: { uEtch: { value: etch }, uRim: U.uRim, uLampP: U.uLampP, uLampC: U.uLampC },
      ...additive,
    }),
    MAXB,
    BA,
  );
  const MAXT = 16;
  const TA = ballAttrs(MAXT);
  const tokens = instanced(
    protoGeo('token'),
    new THREE.ShaderMaterial({ vertexShader: G.ballVert, fragmentShader: G.coreFrag, uniforms: { uVoid: U.uVoid } }),
    MAXT,
    TA,
  );
  const GLOW = 3;
  const sprites = (n: number, mat: THREE.ShaderMaterial, layer: number) => {
    const g = new THREE.PlaneGeometry(1, 1);
    const col = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    const size = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    g.setAttribute('aCol', col);
    g.setAttribute('aSize', size);
    const m = new THREE.InstancedMesh(g, mat, n);
    m.frustumCulled = false;
    m.count = 0;
    m.layers.set(layer);
    scene.add(m);
    return { m, col, size, n: 0 };
  };
  // the glow plate sums light: colour x strength and strength both add
  const glow = sprites(
    MAXB + MAXT + 8,
    new THREE.ShaderMaterial({
      vertexShader: G.spriteVert,
      fragmentShader: G.glowFrag,
      ...additive,
      blendSrcAlpha: THREE.OneFactor,
    }),
    GLOW,
  );
  const halos = sprites(8, new THREE.ShaderMaterial({ vertexShader: G.spriteVert, fragmentShader: G.haloFrag, uniforms: { uHalo: { value: halo } }, ...additive }), 0);

  // haze: the lamp's light in the air, long cards out through the machine at about 3% Amber
  const hazeMat = new THREE.ShaderMaterial({
    vertexShader: G.hazeVert,
    fragmentShader: G.hazeFrag,
    side: THREE.DoubleSide,
    uniforms: { uCol: { value: P.amber }, uK: { value: 0.035 } },
    ...additive,
  });
  const haze = new THREE.Group();
  for (let k = 0; k < 7; k++) {
    const a = wm + Math.PI + (k - 3) * 0.62 + rand(k) * 0.2;
    const dir = new V(Math.cos(a), (rand(k + 9) - 0.6) * 0.35, Math.sin(a)).normalize();
    const g = new THREE.PlaneGeometry(0.85 + rand(k + 3) * 0.5, 6.2);
    g.translate(0, 3.1 + 0.45, 0);
    for (const spin of [0, Math.PI / 2]) {
      const m = new THREE.Mesh(g, hazeMat);
      m.quaternion.setFromUnitVectors(AX.y, dir).multiply(qT.setFromAxisAngle(AX.y, spin));
      m.position.set(0, ORR_Y, 0);
      haze.add(m);
    }
  }
  scene.add(haze);

  // ---- the harp's threads, in the colours of ACR's line ---------------------------------------------
  // Read across a lane, the wires run through the cross-section of ACR's lit line: the cyan plate, the
  // cream core, the gold edge, the red plate and the magenta strand. Each wire is one colour: a thread.
  if (!harpWires) throw new Error('gateway.glb has no Harp_wires');
  {
    const wires: THREE.Mesh = harpWires;
    const ramp: [number, THREE.Color][] = [
      [0, ACR.cyan],
      [0.3, ACR.core],
      [0.47, ACR.light],
      [0.6, ACR.glow],
      [0.72, ACR.edge],
      [0.86, ACR.red],
      [1, ACR.magenta],
    ];
    const rampAt = (s: number, out: THREE.Color) => {
      let i = 1;
      while (i < ramp.length - 1 && s > ramp[i][0]) i++;
      const [a, ca] = ramp[i - 1];
      const [b, cb] = ramp[i];
      return out.copy(ca).lerp(cb, clamp01((s - a) / (b - a)));
    };
    // into the station's frame (Blender axes there: y across the harp = -z, z up = y)
    const toSt = new THREE.Matrix4().copy(stHarp.matrixWorld).invert().multiply(wires.matrixWorld);
    const pos = wires.geometry.getAttribute('position');
    const v = new V();
    const wireOf = new Int16Array(pos.count);
    const height = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toSt);
      wireOf[i] = Math.round((-v.z + 0.98) / 0.05); // the wires stand 5 cm apart from y = -0.98
      height[i] = clamp01((v.y + 0.85) / 2.1);
    }
    const laneOf = (w: number) => {
      const y = -0.98 + w * 0.05;
      return y < -0.335 ? 0 : y > 0.335 ? 2 : 1;
    };
    // each lane's wires, in order across it
    const inLane: number[][] = [[], [], []];
    for (const w of new Set(wireOf)) inLane[laneOf(w)].push(w);
    inLane.forEach((l) => l.sort((a, b) => a - b));
    const col = new Float32Array(pos.count * 3);
    const thr = new Float32Array(pos.count * 3);
    const cc = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const w = wireOf[i];
      const lane = laneOf(w);
      const l = inLane[lane];
      rampAt(l.length > 1 ? l.indexOf(w) / (l.length - 1) : 0.5, cc).toArray(col, i * 3);
      thr[i * 3] = lane;
      thr[i * 3 + 1] = height[i];
      thr[i * 3 + 2] = rand(w + 41);
    }
    wires.geometry.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    wires.geometry.setAttribute('aThr', new THREE.BufferAttribute(thr, 3));
    const threadU = { uTick: U.uTick, uBusy: U.uBusy, uK: U.uThreadK };
    wires.material = new THREE.ShaderMaterial({
      vertexShader: G.threadVert,
      fragmentShader: G.threadFrag,
      uniforms: { ...threadU, uGrow: { value: 0.0035 }, uHot: { value: ACR.core } }, // a hair fuller than the 5 mm wire, so the colour holds as a line
    });
    // its light in the glow plate: the same wires, a little fatter, soft at the silhouette
    const glowWires = new THREE.Mesh(
      wires.geometry,
      new THREE.ShaderMaterial({
        vertexShader: G.threadVert,
        fragmentShader: G.threadGlowFrag,
        uniforms: { ...threadU, uGrow: { value: 0.011 }, uGlowK: { value: 0.3 } },
        ...additive,
        blendSrcAlpha: THREE.OneFactor,
      }),
    );
    glowWires.layers.set(GLOW);
    glowWires.frustumCulled = false;
    wires.add(glowWires);
  }

  // per-frame writers
  const m4 = new THREE.Matrix4();
  let nb = 0;
  let nt = 0;
  const spriteAt = (s: typeof glow, p: THREE.Vector3, col: THREE.Color, size: number, k: number) => {
    if (s.n >= s.m.instanceMatrix.count || k <= 0.01) return;
    s.m.setMatrixAt(s.n, m4.makeTranslation(p.x, p.y, p.z));
    s.col.setXYZ(s.n, col.r, col.g, col.b);
    s.size.setXY(s.n, size, k);
    s.n++;
  };
  const ball = (p: THREE.Vector3, col: THREE.Color, g = 1, s = 1) => {
    if (nb >= MAXB || s <= 0.01) return;
    m4.makeScale(s, s, s).setPosition(p);
    cores.setMatrixAt(nb, m4);
    shells.setMatrixAt(nb, m4);
    BA.col.setXYZ(nb, col.r, col.g, col.b);
    BA.glow.setX(nb, g);
    nb++;
    spriteAt(glow, p, col, 0.46 * s, 0.7 * g);
  };
  const token = (p: THREE.Vector3, q: THREE.Quaternion) => {
    if (nt >= MAXT) return;
    tokens.setMatrixAt(nt, m4.compose(p, q, one));
    TA.col.setXYZ(nt, P.mint.r, P.mint.g, P.mint.b);
    TA.glow.setX(nt, 1);
    nt++;
    spriteAt(glow, p, P.mint, 0.3, 0.55);
  };
  const one = new V(1, 1, 1);
  const flush = () => {
    for (const m of [cores, shells]) {
      m.count = nb;
      m.instanceMatrix.needsUpdate = true;
    }
    BA.col.needsUpdate = BA.glow.needsUpdate = true;
    tokens.count = nt;
    tokens.instanceMatrix.needsUpdate = true;
    TA.col.needsUpdate = TA.glow.needsUpdate = true;
    for (const s of [glow, halos]) {
      s.m.count = s.n;
      s.m.instanceMatrix.needsUpdate = true;
      s.col.needsUpdate = s.size.needsUpdate = true;
    }
  };

  // ---- where things are ------------------------------------------------------------------------------
  const TS = ANCHOR.map((u, i) => (i === 7 ? 1 : route.tAt(u)));
  const ENTRY = TS.map((t, i) => (i === 5 ? route.tAt(0.648) : t - 0.55 * DT));
  const EXIT = TS.map((t, i) => (i === 5 ? route.tAt(0.692) : t + 0.6 * DT));
  ENTRY[7] = 1 - 0.25 * DT;
  const T_MAG = route.tAt(0.668); // past the lamp: answered
  const RT = (t: number, out = new V()) => route.getPoint(clamp01(t), out);
  const liftTh = SPEC.th0 + LIFT.dth;
  const chuteTop = SL(stDrop, 0, -0.15, 1.25).add(new V(0, 0.6, 0));
  const liftHead = new V(LIFT.r * Math.cos(liftTh), chuteTop.y, LIFT.r * Math.sin(liftTh));
  const chuteEnd = SL(stDrop, 0, -0.15, 1.55);
  const lampP = new V(0, ORR_Y, 0);

  // the camera's subject at each station (a point in the station's frame) and the radius to keep in frame
  const FOCUS: { st: THREE.Object3D | null; l: [number, number, number]; r: number }[] = [
    { st: stDrop, l: [0, -0.15, 0.55], r: 1.35 },
    { st: stTok, l: [0.15, 0, 0.75], r: 1.45 },
    { st: stLed, l: [0.35, 0.2, -0.05], r: 1.2 },
    { st: stHarp, l: [0.4, 0, 0.2], r: 1.4 },
    { st: stCups, l: [0.62, -0.35, 0.4], r: 1.4 },
    { st: null, l: [0, ORR_Y, 0], r: 2.3 },
    { st: stBrk, l: [0.3, 0.1, 0.3], r: 1.25 },
    { st: stRack, l: [0.5, 1.5, -1.35], r: 1.65 },
  ];
  const focusAt = (i: number, out = new V()) => {
    const f = FOCUS[i];
    return f.st ? SL(f.st, ...f.l, out) : out.set(...f.l);
  };

  // ---- the visitor's own run: what the machine finished and refused while they watched ---------------
  const run = { answered: 0, refused: 0, counted: new Set<string>() };
  const ambPhase: number[] = [];

  // ---- sampling the scroll ---------------------------------------------------------------------------
  let lastStage = -1;
  const sample = (p: number): Sample => {
    const { stage, local } = stageAt(p);
    const dwell = stage === CLOSING || local < TRAVEL ? -1 : (local - TRAVEL) / (1 - TRAVEL);
    const frame = dwell < 0 ? 0 : 1 + Math.min(47, Math.floor(dwell * 48));
    const x = local < TRAVEL ? local / TRAVEL : 1;
    if (stage !== lastStage) {
      lastStage = stage;
      onState?.({ stage, dwell, frame });
    }
    return { stage, local, dwell, frame, x };
  };

  // ---- the frame -----------------------------------------------------------------------------------
  const vA = new V();
  const vB = new V();
  const vC = new V();
  const hero = new V();
  const heroCol = new THREE.Color();
  const ev = { p: new V(0, -99, 0), col: new THREE.Color(), k: 0 };
  const flash = (p: THREE.Vector3, col: THREE.Color, k: number) => {
    if (k <= ev.k) return;
    ev.p.copy(p);
    ev.col.copy(col);
    ev.k = k;
  };
  const tmpQ = new THREE.Quaternion();
  /** The Signal board turns face-on when it is up and edge-on (out of sight) when it is clear. */
  const flagUp = (m: typeof M.tokFlag, up: number) => turn(m, AX.y, (1 - up) * Math.PI * 0.5);

  const apply = (s: Sample, clock: number) => {
    nb = 0;
    nt = 0;
    glow.n = 0;
    halos.n = 0;
    ev.k = 0;
    const { stage, frame: f } = s;
    const dw = s.dwell >= 0;
    const at = (i: number) => stage === i && dw;
    const running = clock > 0;
    const tick = Math.floor(clock * 12); // the twos clock, in drawings

    // the visitor's run: count each station's work once per visit
    const once = (key: string, fn: () => void) => {
      if (!running || run.counted.has(key)) return;
      run.counted.add(key);
      fn();
    };
    // a station's work counts again on the next visit, once the visitor has left it
    run.counted.forEach((k) => {
      if (!(dw && k.startsWith(`${stage}:`))) run.counted.delete(k);
    });

    // ---- standing parts, set for the load ----
    turn(M.lever, AX.x, L.lever[load]);
    lift(M.chain, ((tick * 0.035) % 0.42) - 0.21);
    M.rings.forEach((m, i) => m.o.quaternion.copy(m.q).premultiply(qT.setFromAxisAngle(ringN[i], tick * 0.012 * (i + 1) + s.frame * 0.01)));
    turn(M.drum, AX.z, -(tick * 0.05 + (at(2) ? f * 0.06 : 0)));
    M.lifters.forEach((m, i) => lift(m, i === 1 && at(3) ? 0 : 0.35 + Math.sin(tick * 0.09 + i * 2.1) * 0.45));
    // the threads: beads climb on twos; more of the pool is lit as the load rises; the hero's lane
    // brightens while it holds the hero
    U.uTick.value = tick;
    U.uThreadK.value = [0.6, 0.75, 0.95, 0.68][load];
    U.uBusy.value.set(0, at(3) ? seg(f, 10, 14) - seg(f, 40, 44) : 0, 0);
    flagUp(M.tokFlag, load === 2 ? 1 : 0);
    flagUp(M.brkFlag, 0);
    turn(M.brkLever, AX.x, 0);
    lift(M.pin, 0);
    turn(M.wheel, AX.x, 0);

    // ---- 01 the drop: the funnel queue, and the hero coming down the lift chute ----
    const fun = (z: number, a: number, inset: number, out: THREE.Vector3) => {
      const r = Math.max(0, 0.15 + (z - 0.7) * 0.82 - inset);
      return SL(stDrop, r * Math.cos(a), -0.15 + r * Math.sin(a), z + 0.07, out);
    };
    for (let k = 0; k < L.queue[load]; k++) ball(fun(1.0 + (k % 2) * 0.09, k * 2.4 + tick * 0.08, 0.1, vA), P.amber, 0.85);
    // the lift's buckets carry the returning balls up
    for (let k = 0; k < 6; k++) {
      const y = lerp(-6.2, chuteTop.y - 0.3, ((k / 6 + tick * 0.004) % 1 + 1) % 1);
      ball(vA.set(LIFT.r * Math.cos(liftTh), y, LIFT.r * Math.sin(liftTh)).addScaledVector(vB.set(Math.cos(liftTh), 0, Math.sin(liftTh)), -0.08), P.amber, 0.35, 0.9);
    }

    // ---- 02 the token tube: its stack, the refused tray ----
    const tokStack = at(1) && f >= 16 && load !== 2 ? L.tokens[load] - 1 : L.tokens[load];
    const tq = tmpQ.copy(stTok.quaternion);
    for (let k = 0; k < Math.max(0, tokStack); k++) token(SL(stTok, 0.52, 0, 0.6 + k * 0.052, vA), tq);
    for (let k = 0; k < L.refused[load]; k++) ball(SL(stTok, -0.52 + ((k % 2) - 0.5) * 0.25, 0.45 + (Math.floor(k / 2) - 0.5) * 0.25, -0.54, vA), P.signal, 0.45);

    // ---- 03 the shelf of stored answers ----
    for (let k = 0; k < 2; k++) ball(SL(stLed, 0.5, 0.75 + (k ? 0.22 : -0.04), -0.38, vA), P.magenta, 0.7);

    // ---- 04 the harp's parked balls (half-lit), in the three lanes ----
    HARP_LANES.forEach((y, j) => {
      for (let k = 0; k < L.parked[load]; k++) {
        if (j === 1 && at(3) && k === 3) continue; // the hero takes this slot
        ball(SL(stHarp, 0.42, y + (rand(j * 13 + k) - 0.5) * 0.14, -0.55 + k * 0.27, vA), P.amber, 0.32);
      }
    });

    // ---- 05 the cups and the Congreve timer ----
    const R16 = (Math.PI * 2) / 16;
    let filled = L.cupsRest[load];
    let timer = ((tick % 48) + 48) % 48 / 48;
    let cycle = Math.floor(tick / 48);
    let released = -1;
    if (at(4)) {
      const every = L.every[load];
      const arrivals = Math.min(16, 1 + Math.floor((f - 1) / every));
      const fullAt = 1 + 15 * every;
      const rel = Math.min(fullAt, 40); // sixteen balls, or the timer at frame 40: whichever is first
      released = f >= rel ? rel : -1;
      filled = released > 0 ? Math.max(0, arrivals - Math.round((f - rel) * 3)) : arrivals;
      timer = released > 0 && rel < 40 ? 0 : seg(f, 1, 40);
      cycle = 0;
      if (released > 0) flash(SL(stCups, CUPS.x, 0, CUPS.z), P.amber, 0.9 * (1 - seg(f, rel, rel + 8)));
    }
    const wheelA = -filled * R16;
    turn(M.cups, AX.x, wheelA);
    for (let k = 0; k < filled; k++) {
      const a = -Math.PI / 2 + k * R16 + wheelA;
      ball(SL(stCups, CUPS.x, CUPS.r * Math.cos(a), CUPS.z + CUPS.r * Math.sin(a) + 0.05, vA), P.amber, 0.9, 0.92);
    }
    // the timer ball zigzags down the tray's seven channels; at the far end the tray tips the other way
    const back = cycle % 2 === 1; // every other crossing runs the tray the other way
    const run7 = Math.min(6, Math.floor(timer * 7));
    const ch = back ? 6 - run7 : run7;
    const toMinus = ch % 2 === 0; // the ridges' gaps alternate ends: even channels run toward -x
    const inRun = smooth01(timer * 7 - run7);
    turn(M.tray, AX.x, back ? 0.05 : -0.05);
    M.tray.o.updateMatrixWorld(true);
    const tx = toMinus !== back ? lerp(0.2, -0.2, inRun) : lerp(-0.2, 0.2, inRun);
    ball(vA.set(tx, 0.075, -TRAY_CH[ch]).applyMatrix4(M.tray.o.matrixWorld), P.bone, 0.6, 0.5);

    // ---- 07 the trip lever: closed, unless its station is playing ----
    // ---- 08 the rack: the visitor's run (an example in the stills) ----
    const answered = running || run.answered ? run.answered : 22;
    const refused = running || run.refused ? run.refused : 2;
    const binCount = new Array(8).fill(0);
    const rackBall = (bin: number, col: THREE.Color, g: number) => {
      const lvl = binCount[bin]++;
      if (lvl >= 5) return;
      ball(SL(stRack, RACK.x, RACK.yc + (bin - 3.5) * RACK.dy, RACK.zb + BR + lvl * 2 * BR, vA), col, g);
    };
    const rackDropping = at(7) ? 6 : 0; // the last few balls are still falling while the station plays
    for (let k = 0; k < Math.min(answered, 35) - rackDropping; k++) rackBall(galton(k), P.magenta, 0.55);
    for (let k = 0; k < Math.min(refused, 5); k++) rackBall(7, P.signal, 0.5);

    // ---- the ambient flow: the machine's other requests, along the track ----
    const nAmb = L.ambient[load];
    const zoneW = 0.75 * DT;
    for (let i = 0; i < nAmb; i++) {
      const ph = (((clock * 0.9) / route.len + i / nAmb + 0.137) % 1 + 1) % 1;
      if (running) {
        if (ambPhase[i] !== undefined && ph < ambPhase[i] - 0.5) {
          if (load === 2 && i % 3 === 0) run.refused++;
          else run.answered++;
        }
        ambPhase[i] = ph;
      }
      const t = lerp(TS[0], 1, ph);
      if (load === 2 && i % 3 === 0 && t > TS[1]) continue; // refused at the token wheel
      let sc = 1;
      // out of sight inside a station's works (not in the orrery: there they go round the lamp)
      TS.forEach((ts, k) => k === 5 || (sc = Math.min(sc, clamp01((Math.abs(t - ts) - zoneW) / (0.3 * DT)))));
      if (sc <= 0) continue;
      ball(RT(t, vA), t > T_MAG ? P.magenta : P.amber, 0.8, sc);
    }

    // ---- the hero: the request the camera follows ----
    heroCol.copy(P.amber);
    let heroG = 1;
    let heroT = -1; // its place on the route, when it is on it
    if (!dw && stage > 0 && stage < CLOSING) {
      heroT = lerp(EXIT[stage - 1], ENTRY[stage], smooth01(s.x));
      RT(heroT, hero);
    } else if (!dw && stage === 0) {
      // down the chute from the lift to the funnel
      hero.copy(liftHead).lerp(chuteEnd, smooth01(s.x)).y += 0.14;
    } else if (stage === CLOSING) {
      heroT = 1;
      RT(1, hero);
    }

    if (at(0)) {
      if (f <= 6) hero.copy(chuteEnd).lerp(fun(1.15, 0.6, 0.0, vA), seg(f, 1, 6));
      else if (f <= 32) {
        const k = seg(f, 6, 32);
        fun(lerp(1.12, 0.62, k), 0.6 + k * Math.PI * 3, 0.1, hero);
      } else if (f <= 40) SL(stDrop, 0, -0.15, lerp(0.55, 0, smooth01(seg(f, 32, 40))), hero);
      else {
        heroT = lerp(TS[0] - 0.15 * DT, EXIT[0], seg(f, 40, 48));
        RT(heroT, hero);
      }
    }

    if (at(1)) {
      if (load !== 2) {
        // a token leaves the tube's foot, the wheel turns one tooth, the ball goes through
        if (f >= 10 && f < 17) token(SL(stTok, 0.52, 0, 0.6, vA).lerp(SL(stTok, 0.1, 0, 0.42, vB), seg(f, 10, 16)), tq);
        if (f >= 16 && f < 22) flash(SL(stTok, 0.05, 0, 0.42, vA), P.mint, 1.1);
        turn(M.wheel, AX.x, (Math.PI / 4) * seg(f, 16, 22));
        heroT = f < 12 ? lerp(ENTRY[1], TS[1] - 0.24 * DT, seg(f, 1, 10)) : lerp(TS[1] - 0.24 * DT, EXIT[1], smooth01(seg(f, 18, 46)));
        RT(heroT, hero);
      } else {
        // the tube is dry: the flag is up, the ball before the hero takes the side chute, refused
        const r = vA;
        if (f < 12) RT(lerp(ENTRY[1] - 0.6 * DT, TS[1] - 0.3 * DT, seg(f, 1, 10)), r);
        else if (f < 16) RT(TS[1] - 0.3 * DT, r).lerp(SL(stTok, -0.2, -0.3, 0.1, vB), seg(f, 12, 16));
        else if (f < 22) SL(stTok, -0.2, -0.3, 0.1, r).lerp(SL(stTok, -0.5, 0.26, -0.48, vB), seg(f, 16, 22));
        else SL(stTok, -0.5, 0.26, -0.48, r).lerp(SL(stTok, -0.52, 0.42, -0.54, vB), seg(f, 22, 26));
        ball(r, f >= 13 ? P.signal : P.amber, f >= 13 ? 0.7 : 1);
        if (f >= 10 && f < 20) flash(SL(stTok, -0.33, -0.55, 1.0, vB), P.signal, 1.2);
        // a drip refills one token; the hero waits for it, then goes through
        const drip = seg(f, 24, 34);
        if (f >= 24 && f < 38) token(SL(stTok, 0.52, 0, lerp(2.0, 0.6, drip * drip), vB).lerp(SL(stTok, 0.1, 0, 0.42, vC), seg(f, 34, 38)), tq);
        if (f >= 36 && f < 42) flash(SL(stTok, 0.05, 0, 0.42, vB), P.mint, 1.1);
        turn(M.wheel, AX.x, (Math.PI / 4) * seg(f, 37, 42));
        heroT = f < 38 ? lerp(ENTRY[1] - 0.2 * DT, TS[1] - 0.24 * DT, seg(f, 6, 24)) : lerp(TS[1] - 0.24 * DT, EXIT[1], smooth01(seg(f, 38, 48)));
        RT(heroT, hero);
        once('1:refused', () => run.refused++);
      }
    }

    if (at(2)) {
      // the hero's key is new: the comb reads it and lets it by
      heroT = lerp(ENTRY[2], EXIT[2], smooth01(seg(f, 1, 46)));
      RT(heroT, hero);
      if (f >= 12 && f < 18) flash(SL(stLed, 0.3, 0, 0.2, vA), P.lamp, 0.9);
      // a second ball with the same key follows: the comb finds it, and it takes the stored answer
      if (f >= 16) {
        const d = vA;
        if (f < 30) RT(lerp(ENTRY[2] - 0.4 * DT, TS[2] - 0.05 * DT, seg(f, 16, 30)), d);
        else if (f < 36) RT(TS[2] - 0.05 * DT, d).lerp(SL(stLed, 0.32, 0.3, -0.08, vB), seg(f, 30, 36));
        else SL(stLed, 0.32, 0.3, -0.08, d).lerp(SL(stLed, 0.5, 0.52, -0.38, vB), seg(f, 36, 44));
        ball(d, f >= 32 ? P.magenta : P.amber, 1);
        if (f >= 30 && f < 36) flash(SL(stLed, 0.3, 0, 0.2, vB), P.magenta, 1.1);
      }
    }

    if (at(3)) {
      // into the middle lane's lifter, up, parked half-lit while it waits, then back to the track
      const lf = M.lifters[1];
      const up = f < 10 ? 0 : f < 26 ? seg(f, 10, 26) : f < 38 ? 1 : 1 - seg(f, 38, 44);
      lift(lf, up * 0.85);
      const cup = SL(stHarp, 0.19, 0, 0.03 + up * 0.85 + 0.1, vB);
      if (f < 10) RT(lerp(ENTRY[3], TS[3] - 0.3 * DT, seg(f, 1, 6)), hero).lerp(cup, seg(f, 5, 10));
      else if (f < 26) hero.copy(cup);
      else if (f < 38) {
        hero.copy(cup).lerp(SL(stHarp, 0.42, 0, 1.0, vA), seg(f, 26, 30) - seg(f, 34, 38));
        heroG = f >= 29 && f < 35 ? 0.32 : 1;
      } else if (f < 44) hero.copy(cup);
      else {
        heroT = lerp(TS[3] + 0.3 * DT, EXIT[3], seg(f, 44, 48));
        hero.copy(cup).lerp(RT(heroT, vA), seg(f, 44, 46));
      }
    }

    if (at(4)) {
      // the hero is the first ball into the cups; it leaves with the batch
      if (f < 4) {
        heroT = lerp(ENTRY[4], TS[4], seg(f, 1, 4));
        RT(heroT, hero);
      } else if (released < 0 || f < released + 2) {
        const a = -Math.PI / 2 + wheelA;
        SL(stCups, CUPS.x, CUPS.r * Math.cos(a), CUPS.z + CUPS.r * Math.sin(a) + 0.05, hero);
      } else {
        heroT = lerp(TS[4], EXIT[4], seg(f, released + 2, 48));
        const a = -Math.PI / 2 + wheelA;
        SL(stCups, CUPS.x, CUPS.r * Math.cos(a), CUPS.z + CUPS.r * Math.sin(a), vA);
        hero.copy(vA).lerp(RT(heroT, vB), seg(f, released + 2, released + 6));
      }
    }

    // the batch rides the gRPC tube behind the hero, round the lamp, and comes back answered
    if ((stage === 5 && !dw) || at(5)) {
      if (at(5)) {
        heroT = lerp(ENTRY[5], EXIT[5], seg(f, 1, 48));
        RT(heroT, hero);
      }
      const n = Math.min(L.batch[load], 12) - 1;
      for (let k = 1; k <= n; k++) {
        const t = heroT - k * 0.34 * DT;
        if (t < EXIT[4]) break;
        ball(RT(t, vA), t > T_MAG ? P.magenta : P.amber, 1);
      }
      if (at(5) && f >= 40) once('5:answered', () => (run.answered += L.batch[load]));
    }
    if (heroT > T_MAG) heroCol.copy(P.magenta);
    if (at(5) && heroT > T_MAG - 0.5 * DT && heroT < T_MAG + 1.5 * DT) flash(hero, P.magenta, 0.8);

    if (at(6)) {
      // cracked balls fill the bucket; the lever trips: pin down, flag up. A trial ball tries the gate.
      const tripped = f >= 16 && f < 38;
      const tilt = 0.2 * (seg(f, 16, 18) - seg(f, 36, 40));
      turn(M.brkLever, AX.x, tilt);
      lift(M.pin, -0.17 * (seg(f, 16, 18) - seg(f, 26, 28) * 0.5 - seg(f, 36, 38) * 0.5));
      flagUp(M.brkFlag, seg(f, 16, 20) - seg(f, 38, 42));
      if (tripped && f < 24) flash(SL(stBrk, -0.33, 0.15, 1.0, vA), P.signal, 1.2);
      M.brkLever.o.updateMatrixWorld(true);
      for (let k = 0; k < 3; k++) {
        const land = 2 + k * 5;
        if (f < land || f >= 38) continue;
        // two side by side on the bucket's floor, the third on top of them
        const [bx, by, bz] = BUCKET[k];
        const pos = vA.set(bx, by, 0.62 + bz).applyMatrix4(M.brkLever.o.matrixWorld);
        pos.y += (1 - seg(f, land, land + 3)) * 0.6;
        ball(pos, P.signal, 0.22, 0.55);
      }
      // the trial ball (Bone) waits at the gate, goes through when the pin lifts, the lever resets
      const trialT = f < 26 ? TS[6] + 0.28 * DT : lerp(TS[6] + 0.28 * DT, TS[6] + 1.1 * DT, seg(f, 26, 34));
      if (f < 36) ball(RT(trialT, vA), P.bone, 0.75);
      if (f >= 34 && f < 38) flash(SL(stBrk, 0, 0.6, 0.1, vA), P.mint, 0.7);
      heroT = f < 38 ? lerp(ENTRY[6], TS[6] + 0.03 * DT, seg(f, 1, 14)) : lerp(TS[6] + 0.03 * DT, EXIT[6], seg(f, 38, 48));
      RT(heroT, hero);
      heroCol.copy(P.magenta);
    }

    if (at(7)) {
      // the last balls of the run fall through the pegs into their bins; the hero is the last of all
      const dropBall = (k: number, start: number, out: THREE.Vector3) => {
        const ff = f - start;
        const bin = galton(k);
        const target = SL(stRack, RACK.x, RACK.yc + (bin - 3.5) * RACK.dy, RACK.zb + BR + Math.min(binCount[bin], 4) * 2 * BR, vC);
        if (ff < 0) return RT(lerp(ENTRY[7], 1, seg(f, start - 6, start)), out);
        const z = lerp(-0.12, -1.42, seg(ff, 0, 7));
        // zigzag between the pegs: at each row a step half a peg left or right toward the bin
        const rows = Math.min(7, Math.floor(seg(ff, 0, 7) * 7));
        let r = 0;
        for (let row = 0; row < rows; row++) if (rand(k * 7 + row + 11) < 0.5) r++;
        const y = RACK.yc + (r - rows / 2) * RACK.dy;
        SL(stRack, RACK.x, ff < 1 ? lerp(0.1, RACK.yc, ff) : y, z, out);
        if (ff >= 7) out.lerp(target, seg(ff, 7, 9));
        return out;
      };
      const base = Math.max(0, Math.min(answered, 35) - rackDropping);
      for (let k = 0; k < rackDropping - 1; k++) {
        const start = 2 + k * 5;
        if (f < start - 6) continue;
        ball(dropBall(base + k, start, vA), P.magenta, 0.8);
      }
      dropBall(base + rackDropping - 1, 34, hero);
      heroCol.copy(P.magenta);
      heroT = -1;
    }
    if (stage === CLOSING) heroCol.copy(P.magenta);

    ball(hero, heroCol, heroG);
    spriteAt(halos, hero, P.ember, 0.62, 0.3 * heroG);

    // ---- light: the lamp, the load's colour, the event, the hero's own small light ----
    const focus = focusAt(Math.min(stage, 7), vA);
    const out = PATH.outward(stage === 5 ? ANCHOR[5] : ANCHOR[Math.min(stage, 7)], vB);
    const LP = U.uLP.value;
    const LC = U.uLC.value;
    LP[0].copy(lampP);
    LC[0].copy(P.lamp);
    LP[1].copy(focus).addScaledVector(out, 2.2).add(vC.set(0, 1.4, 0));
    LC[1].copy(LOAD_COL[load]);
    LP[2].copy(ev.p);
    LC[2].copy(ev.col);
    LP[3].copy(hero);
    LC[3].copy(heroCol);
    U.uLI.value.set(1.25, 0.55, ev.k, 0.35 * heroG);

    // the lamp's halo and glow; the flags glow when up
    spriteAt(halos, lampP, P.ember, 2.7, 0.5);
    spriteAt(glow, lampP, P.lampMid, 2.4, 0.9);
    if (ev.k > 0) {
      spriteAt(glow, ev.p, ev.col, 0.7, Math.min(1, ev.k * 0.7));
      spriteAt(halos, ev.p, P.ember, 0.9, ev.k * 0.4);
    }
    if (load === 2) spriteAt(glow, SL(stTok, -0.33, -0.55, 0.92, vC), P.signal, 0.42, 0.5);
    flush();
  };

  // ---- the camera ------------------------------------------------------------------------------------
  const sA = new V();
  const sB = new V();
  const shot = (s: Sample): Shot => {
    const i = Math.min(s.stage, 7);
    if (s.dwell >= 0 || s.stage === CLOSING) return { p: focusAt(i, new V()), r: FOCUS[i].r, u: ANCHOR[i] };
    if (s.stage === 0) {
      // down the chute: from the lift's head toward the funnel
      const e = smooth01(s.x);
      const p = sA.copy(liftHead).lerp(focusAt(0, sB), 0.35 + 0.65 * e).clone();
      return { p, r: lerp(2.2, FOCUS[0].r, e), u: ANCHOR[0], lift: (1 - e) * 0.6 };
    }
    const e = smooth01(s.x);
    const p = focusAt(i - 1, sA).lerp(focusAt(i, sB), e).clone();
    const r = lerp(FOCUS[i - 1].r, FOCUS[i].r, e) * (1 + 0.45 * Math.sin(Math.PI * e));
    return { p, r, u: lerp(ANCHOR[i - 1], ANCHOR[i], e) };
  };

  // ---- the comic name tags ------------------------------------------------------------------------------
  const tagDefs: TagDef<Sample>[] = [
    { id: 'requests', on: (s) => s.stage === 0 && s.dwell >= 0, at: (o) => SL(stDrop, 0, -0.15, 1.25, o), dx: 120, dy: -70 },
    ...([0, 1, 2, 3] as Load[]).map((l) => ({
      id: `load${l}`,
      on: (s: Sample) => s.stage === 0 && s.dwell >= 0 && load === l,
      at: (o: THREE.Vector3) => SL(stDrop, -0.7, -0.15, 1.38, o),
      dx: -150,
      dy: -40,
    })),
    { id: 'bucket', on: (s) => s.stage === 1 && s.dwell >= 0, at: (o) => SL(stTok, 0.52, 0, 1.45, o), dx: 140, dy: -50 },
    { id: 'refused', on: (s) => s.stage === 1 && s.dwell >= 0 && load === 2, at: (o) => SL(stTok, -0.52, 0.45, -0.6, o), dx: -150, dy: 40 },
    { id: 'key', on: (s) => s.stage === 2 && s.dwell >= 0, at: (o) => SL(stLed, 0.3, 0, 0.3, o), dx: -140, dy: -70 },
    { id: 'once', on: (s) => s.stage === 2 && s.dwell >= 0, at: (o) => SL(stLed, 0.5, 0.75, -0.35, o), dx: 140, dy: 50 },
    { id: 'threads', on: (s) => s.stage === 3 && s.dwell >= 0, at: (o) => SL(stHarp, 0.42, -0.67, 0.5, o), dx: -150, dy: -30 },
    { id: 'lanes', on: (s) => s.stage === 3 && s.dwell >= 0, at: (o) => SL(stHarp, 0.5, 0.335, 1.2, o), dx: 140, dy: -60 },
    { id: 'batch', on: (s) => s.stage === 4 && s.dwell >= 0, at: (o) => SL(stCups, CUPS.x, 0, CUPS.z + CUPS.r, o), dx: -120, dy: -70 },
    { id: 'timer', on: (s) => s.stage === 4 && s.dwell >= 0, at: (o) => SL(stCups, TRAY.x, TRAY.y, TRAY.z, o), dx: 140, dy: 50 },
    { id: 'grpc', on: (s) => s.stage === 5 && s.dwell >= 0, at: (o) => RT(route.tAt(0.635), o), dx: -150, dy: 60 },
    { id: 'onnx', on: (s) => s.stage === 5 && s.dwell >= 0, at: (o) => o.copy(lampP).add(new V(0, 0.4, 0)), dx: 140, dy: -80 },
    { id: 'breaker', on: (s) => s.stage === 6 && s.dwell >= 0, at: (o) => SL(stBrk, 0.6, -0.62, 0.3, o), dx: -150, dy: -60 },
    { id: 'trial', on: (s) => s.stage === 6 && s.dwell >= 0 && s.frame >= 20 && s.frame < 34, at: (o) => RT(TS[6] + 0.28 * DT, o), dx: 130, dy: 60 },
    { id: 'metrics', on: (s) => s.stage === 7 && s.dwell >= 0, at: (o) => SL(stRack, 0.6, 0.4, -0.6, o), dx: -150, dy: -50 },
    { id: 'lastbin', on: (s) => s.stage === 7 && s.dwell >= 0, at: (o) => SL(stRack, RACK.x, RACK.yc + 3.5 * RACK.dy, RACK.zb + 0.3, o), dx: 130, dy: 40 },
    { id: 'whole', on: (s) => s.stage === CLOSING && s.local > 0.55, at: (o) => o.copy(lampP), dx: 150, dy: -110 },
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
    closing: { stage: CLOSING, pos: new V(15.5, 6.2, 16.5), look: new V(0, -0.4, 0), phoneScale: 1.5 },
    tags: tagDefs,
    far: 240,
    glow: { layer: GLOW },
    post: { frag: G.finishFrag, uniforms: { uPlateA: { value: P.mint }, uPlateB: { value: P.magenta }, uVoid: { value: P.black } } },
  });
  return {
    ...rt,
    setLoad(l) {
      load = l;
      ambPhase.length = 0;
      rt.refresh();
    },
  };
}
