/**
 * Shared journey engine (docs/3D-JOURNEYS.md section 13.5), extracted from the ACR build.
 *
 * A project supplies its spiral numbers, routes, stations, a sampler (scroll -> stage state), an
 * apply step (objects, on twos), a shot per state (action focus + framing radius) and its tags. The
 * engine owns everything else: geometry helpers, the toon kit, the camera with the safe area, the
 * post pass, projected comic tags and the render loop (objects on twos, camera on ones).
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as S from '../spiral/shaders';
import { href } from '../../lib/url';

export const Y = new THREE.Vector3(0, 1, 0);
export const TWOS = 1 / 12;
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const smooth01 = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const m4 = new THREE.Matrix4();

// ---- paths ------------------------------------------------------------------------------------
/**
 * The line a journey is laid on, parametrised 0..1. `outward` is the horizontal side the camera
 * sits on (the stations stand on the other, inward, side). Spiral (ACR) and Taxiway (MLOps) are two.
 */
export interface PathLike {
  base(u: number, out: THREE.Vector3): THREE.Vector3;
  tangent(u: number, out: THREE.Vector3): THREE.Vector3;
  outward(u: number, out: THREE.Vector3): THREE.Vector3;
}

export interface SpiralSpec {
  turns: number;
  r0: number;
  r1: number;
  y0: number;
  y1: number;
  th0: number;
}
export class Spiral implements PathLike {
  constructor(readonly spec: SpiralSpec) {}
  theta(u: number) {
    return this.spec.th0 + u * this.spec.turns * Math.PI * 2;
  }
  base(u: number, out: THREE.Vector3) {
    const { r0, r1, y0, y1 } = this.spec;
    const th = this.theta(u);
    const r = r0 + (r1 - r0) * u;
    return out.set(r * Math.cos(th), y0 + (y1 - y0) * u, r * Math.sin(th));
  }
  tangent(u: number, out: THREE.Vector3) {
    this.base(Math.min(1, u + 1e-4), out);
    return out.sub(this.base(Math.max(0, u - 1e-4), v3)).normalize();
  }
  outward(u: number, out: THREE.Vector3) {
    const th = this.theta(u);
    return out.set(Math.cos(th), 0, Math.sin(th));
  }
}

/**
 * A flat path on the ground: straight runs between corner points, each corner rounded with a fillet
 * of radius r. Parametrised by arc length; outward is the left-hand side (Y x tangent).
 */
export class Taxiway implements PathLike {
  private pts: THREE.Vector3[] = [];
  private cum: number[] = [0];
  readonly len: number;
  constructor(corners: [number, number][], r: number, step = 0.05) {
    const P = corners.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const out: THREE.Vector3[] = [P[0].clone()];
    for (let i = 1; i < P.length - 1; i++) {
      const a = v1.copy(P[i - 1]).sub(P[i]).normalize();
      const b = v2.copy(P[i + 1]).sub(P[i]).normalize();
      const half = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)) / 2;
      const d = r / Math.tan(half); // fillet tangent points sit d from the corner
      const p0 = P[i].clone().addScaledVector(a, d);
      const p1 = P[i].clone().addScaledVector(b, d);
      const ctr = P[i].clone().addScaledVector(v3.copy(a).add(b).normalize(), r / Math.sin(half));
      const s0 = p0.clone().sub(ctr);
      const s1 = p1.clone().sub(ctr);
      let ang = Math.atan2(s1.z, s1.x) - Math.atan2(s0.z, s0.x);
      if (ang > Math.PI) ang -= Math.PI * 2;
      if (ang < -Math.PI) ang += Math.PI * 2;
      this.lineTo(out, p0, step);
      const n = Math.max(2, Math.ceil((Math.abs(ang) * r) / step));
      for (let k = 1; k <= n; k++) {
        const t = Math.atan2(s0.z, s0.x) + (ang * k) / n;
        out.push(new THREE.Vector3(ctr.x + Math.cos(t) * r, 0, ctr.z + Math.sin(t) * r));
      }
    }
    this.lineTo(out, P[P.length - 1], step);
    this.pts = out;
    for (let i = 1; i < out.length; i++) this.cum.push(this.cum[i - 1] + out[i].distanceTo(out[i - 1]));
    this.len = this.cum[this.cum.length - 1];
  }
  private lineTo(out: THREE.Vector3[], p: THREE.Vector3, step: number) {
    const a = out[out.length - 1];
    const n = Math.max(1, Math.ceil(a.distanceTo(p) / step));
    const a0 = a.clone();
    for (let k = 1; k <= n; k++) out.push(a0.clone().lerp(p, k / n));
  }
  base(u: number, out: THREE.Vector3) {
    const d = clamp01(u) * this.len;
    let lo = 0;
    let hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] < d) lo = mid;
      else hi = mid;
    }
    const k = (d - this.cum[lo]) / (this.cum[hi] - this.cum[lo] || 1);
    return out.copy(this.pts[lo]).lerp(this.pts[hi], k);
  }
  tangent(u: number, out: THREE.Vector3) {
    const e = 0.02 / this.len;
    this.base(Math.min(1, u + e), out);
    return out.sub(this.base(Math.max(0, u - e), v3)).normalize();
  }
  outward(u: number, out: THREE.Vector3) {
    this.tangent(u, out);
    return out.set(out.z, 0, -out.x).normalize(); // Y x T
  }
  /** u of the path point nearest to x, z. */
  uNear(x: number, z: number) {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.pts.length; i++) {
      const d = (this.pts[i].x - x) ** 2 + (this.pts[i].z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return this.cum[best] / this.len;
  }
}

/** Bends a base-path point p at u (loops, lobes, rails); p is changed in place. */
export type Excursion = (u: number, p: THREE.Vector3, sp: PathLike) => void;

/** A route: polyline through the base spiral with optional excursions, parametrised by arc length. */
export class Route extends THREE.Curve<THREE.Vector3> {
  pts: THREE.Vector3[] = [];
  us: number[] = [];
  cum: number[] = [];
  len = 0;
  constructor(
    readonly sp: PathLike,
    excursion?: Excursion,
    N = 3600,
  ) {
    super();
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const p = sp.base(u, new THREE.Vector3());
      excursion?.(u, p, sp);
      this.pts.push(p);
      this.us.push(u);
    }
    this.cum.push(0);
    for (let i = 1; i <= N; i++) this.cum.push(this.cum[i - 1] + this.pts[i].distanceTo(this.pts[i - 1]));
    this.len = this.cum[N];
  }
  private index(t: number) {
    const d = clamp01(t) * this.len;
    let lo = 0;
    let hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] < d) lo = mid;
      else hi = mid;
    }
    const span = this.cum[hi] - this.cum[lo] || 1;
    return { lo, hi, k: (d - this.cum[lo]) / span };
  }
  override getPoint(t: number, out = new THREE.Vector3()) {
    const { lo, hi, k } = this.index(t);
    return out.copy(this.pts[lo]).lerp(this.pts[hi], k);
  }
  override getUtoTmapping(u: number) {
    return u;
  }
  uAt(t: number) {
    const { lo, hi, k } = this.index(t);
    return lerp(this.us[lo], this.us[hi], k);
  }
  /** Route t at base-spiral u (the inverse of uAt; u is monotonic along every route). */
  tAt(u: number) {
    let lo = 0;
    let hi = this.us.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.us[mid] < u) lo = mid;
      else hi = mid;
    }
    const k = (u - this.us[lo]) / (this.us[hi] - this.us[lo] || 1);
    return lerp(this.cum[lo], this.cum[hi], clamp01(k)) / this.len;
  }
  /** Moving frame: T along the line, up perpendicular to it (follows loops), side = T x up. */
  frame(t: number, T: THREE.Vector3, up: THREE.Vector3) {
    this.getPoint(Math.min(1, t + 2e-4), T).sub(this.getPoint(Math.max(0, t - 2e-4), v3)).normalize();
    const inward = this.sp.outward(this.uAt(t), v3).negate();
    up.crossVectors(inward, T).normalize();
  }
  nearest(p: THREE.Vector3) {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.pts.length; i++) {
      const d = this.pts[i].distanceToSquared(p);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return this.cum[best] / this.len;
  }
}

/** A strand braided round a route; optionally peels off to a source and back. */
export class Strand extends THREE.Curve<THREE.Vector3> {
  constructor(
    private route: Route,
    private phase: number,
    private peel: { t: number; d: number; src: THREE.Vector3 } | null,
    private radius = 0.1,
    private twists = 60,
  ) {
    super();
  }
  override getUtoTmapping(u: number) {
    return u;
  }
  override getPoint(t: number, out = new THREE.Vector3()) {
    const T = new THREE.Vector3();
    const up = new THREE.Vector3();
    this.route.getPoint(t, out);
    this.route.frame(t, T, up);
    const side = new THREE.Vector3().crossVectors(T, up);
    const a = this.phase + t * this.twists * Math.PI * 2;
    out.addScaledVector(side, Math.cos(a) * this.radius).addScaledVector(up, Math.sin(a) * this.radius);
    if (this.peel) {
      const x = (t - (this.peel.t - this.peel.d)) / (2 * this.peel.d);
      if (x > 0 && x < 1) out.lerp(this.peel.src, Math.sin(x * Math.PI) ** 2);
    }
    return out;
  }
}

/**
 * The mesh a named glTF node draws with. After keep_pivots.py (quantized models) the named node is
 * the pivot and its mesh is a child; an unquantized export has the mesh on the node itself.
 */
export function meshIn(o: THREE.Object3D): THREE.Mesh {
  let found: THREE.Mesh | null = null;
  o.traverse((c) => {
    if (!found && c instanceof THREE.Mesh) found = c;
  });
  if (!found) throw new Error(`${o.name} has no mesh`);
  return found;
}

// ---- placing things ---------------------------------------------------------------------------
const T1 = new THREE.Vector3();
const U1 = new THREE.Vector3();
/** On a route at t, oriented by its frame (local +X inward, +Y up, -Z along the line); offset in that frame. */
export function place(obj: THREE.Object3D, r: Route, t: number, lift: number, inward = 0) {
  r.frame(t, T1, U1);
  v1.crossVectors(T1, U1);
  r.getPoint(t, obj.position).addScaledVector(U1, lift).addScaledVector(v1, inward);
  m4.makeBasis(v1, U1, v2.copy(T1).negate());
  obj.quaternion.setFromRotationMatrix(m4);
}
/** On the base path at u, upright, facing along the line. */
export function placeStatic(obj: THREE.Object3D, sp: PathLike, u: number) {
  sp.base(u, obj.position);
  obj.lookAt(v1.copy(obj.position).sub(sp.tangent(u, v2)));
}

/**
 * A flat strip laid on the ground along a curve (taxiway paint): uv.x runs 0..1 by arc length,
 * uv.y 0..1 across; the normal is up.
 */
export function ribbon(curve: THREE.Curve<THREE.Vector3>, width: number, segs: number, lift = 0.004, offset = 0) {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    curve.getPointAt(u, p);
    curve.getTangentAt(u, t);
    side.set(-t.z, 0, t.x).normalize();
    for (const s of [0, 1]) {
      const o = offset + (s - 0.5) * width;
      pos.push(p.x + side.x * o, p.y + lift, p.z + side.z * o);
      nor.push(0, 1, 0);
      uv.push(u, s);
    }
    if (i < segs) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); // counter-clockwise from above
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// ---- the toon kit -----------------------------------------------------------------------------
export type Maps = { lit: THREE.Texture; shadow: THREE.Texture; control: THREE.Texture };
export interface Palette {
  void: THREE.Color;
  light: THREE.Color;
  core: THREE.Color;
  edge: THREE.Color;
  graphite: THREE.Color;
  ink: THREE.Color;
  glow: THREE.Color;
}
export const c = (hex: string) => new THREE.Color(hex);
/** The shared dark: only the line colours change per project. */
export const BASE = { void: c('#0b0a0f'), graphite: c('#2e2a37'), ink: c('#040306') };

export function createKit(pal: Palette) {
  const px = { value: 1 };
  const uH = { value: 500 };
  const lightPos = [0, 1, 2, 3].map(() => new THREE.Vector3(0, -99, 0));
  const lightInt = [0, 0, 0, 0];
  const uLP = { value: lightPos };
  const uLI = { value: lightInt };
  /** A low sun behind the set (dusk worlds): rims on the edges that face it. Off by default. */
  const sun = { dir: { value: new THREE.Vector3(0, 0, 1) }, col: { value: new THREE.Color('#ff9a4a') }, k: { value: 0 } };
  const uVoid = { value: pal.void };
  /** Sky fill on the toon surfaces (0 = only the line's lamps light them). */
  const amb = { value: 0 };
  const toon = (maps: Maps | null, color = new THREE.Color()) =>
    new THREE.ShaderMaterial({
      vertexShader: S.toonVert,
      fragmentShader: S.toonFrag,
      uniforms: {
        uLit: { value: maps?.lit ?? null },
        uShade: { value: maps?.shadow ?? null },
        uCtrl: { value: maps?.control ?? null },
        uFlat: { value: maps ? 0 : 1 },
        uColor: { value: color },
        uLP,
        uLI,
        uLightCol: { value: pal.light },
        uVoid,
        uReach: { value: 2.3 },
        uPx: px,
        uSunDir: sun.dir,
        uSunCol: sun.col,
        uSun: sun.k,
        uAmb: amb,
      },
    });
  const hullW = { value: 0.0017 };
  const hullMat = new THREE.ShaderMaterial({
    vertexShader: S.hullVert,
    fragmentShader: S.hullFrag,
    side: THREE.BackSide,
    uniforms: { uW: hullW, uInk: { value: pal.ink } },
  });
  const addHull = <M extends THREE.Mesh>(mesh: M) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', mesh.geometry.getAttribute('position').clone());
    const index = mesh.geometry.getIndex();
    if (index) g.setIndex(index.clone());
    const merged = mergeVertices(g, 1e-4);
    merged.computeVertexNormals();
    mesh.add(new THREE.Mesh(merged, hullMat));
    return mesh;
  };
  const glowMat = (head: { value: number }, glow: number, tail: number) =>
    new THREE.ShaderMaterial({
      vertexShader: S.tubeVert,
      fragmentShader: S.glowFrag,
      uniforms: { uHead: head, uGlow: { value: glow }, uTail: { value: tail } },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
    });
  const flat = (color: THREE.Color) =>
    new THREE.ShaderMaterial({ vertexShader: S.flatVert, fragmentShader: S.flatFrag, uniforms: { uColor: { value: color } } });
  const litMat = (head: { value: number }, core: THREE.Color, edge: THREE.Color, from = { value: 0 }) =>
    new THREE.ShaderMaterial({
      vertexShader: S.tubeVert,
      fragmentShader: S.litFrag,
      uniforms: { uHead: head, uFrom: from, uCore: { value: core }, uEdge: { value: edge } },
    });
  const pencilMat = (head: { value: number }) =>
    new THREE.ShaderMaterial({
      vertexShader: S.tubeVert,
      fragmentShader: S.pencilFrag,
      uniforms: { uHead: head, uGraphite: { value: pal.graphite } },
    });

  /** The lit line (core, glow) and its pencil under-drawing, all driven by one head uniform. */
  const line = (
    route: Route,
    head: { value: number },
    opts: { core?: THREE.Color; edge?: THREE.Color; glow?: number; r?: number } = {},
  ) => {
    const lit = new THREE.Group();
    lit.add(
      new THREE.Mesh(new THREE.TubeGeometry(route, 3000, opts.r ?? 0.038, 10), litMat(head, opts.core ?? pal.core, opts.edge ?? pal.edge)),
      new THREE.Mesh(new THREE.TubeGeometry(route, 1500, 0.2, 12), glowMat(head, opts.glow ?? 0.42, 0.06)),
    );
    const pencil = new THREE.Mesh(new THREE.TubeGeometry(route, 3000, 0.016, 6), pencilMat(head));
    return { lit, pencil };
  };

  /** The nib: a bright bead and its halo at the head of the line. */
  const nib = () => {
    const head = { value: 0 };
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 10), flat(pal.core));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), glowMat(head, 0.75, 0));
    return { head, bead, halo };
  };

  /** Kirby dots for a decisive hit. */
  const burst = (count = 26, seed0 = 7) => {
    const bPos = new Float32Array(count * 3);
    const bSize = new Float32Array(count);
    let seed = seed0;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.3;
      const r = 1.05 + rnd() * 0.55;
      bPos.set([Math.cos(a) * r * 1.1, 0.02 + rnd() * 0.25, Math.sin(a) * r * 0.85], i * 3);
      bSize[i] = 0.06 + rnd() * 0.1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(bSize, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: S.burstVert,
      fragmentShader: S.burstFrag,
      uniforms: { uScale: { value: 1 }, uPx: px, uH, uColor: { value: pal.core }, uVoid: { value: pal.void }, uCore: { value: 0.5 } },
    });
    const points = new THREE.Points(g, mat);
    points.visible = false;
    /** Show the dots on the hit frames (on twos: frames hit..hit+3). */
    const at = (pos: THREE.Vector3, f: number, hit: number) => {
      points.visible = f >= hit && f <= hit + 3;
      points.position.copy(pos);
      mat.uniforms.uScale.value = f <= hit + 1 ? 1 : 1.35;
      mat.uniforms.uCore.value = f <= hit + 1 ? 0.42 : 0.62;
    };
    return { points, at };
  };

  /**
   * Inset lamps along a curve (taxiway centreline and edge lights): a flat bright core and a glow in
   * the glow plate, each lit once the head has passed it (aT <= head). Sizes are world units.
   */
  const studs = (
    curve: THREE.Curve<THREE.Vector3>,
    o: {
      spacing: number;
      offsets?: number[];
      color: THREE.Color;
      size?: number;
      glow?: number;
      lift?: number;
      head?: { value: number };
      from?: { value: number };
      /** Follow the greens: lamps this far ahead of the head light up with a pulse running forward. */
      lead?: number;
      /** Nothing ahead lights past this t (a red stop bar not yet cleared). */
      stop?: { value: number };
      time?: { value: number };
    },
  ) => {
    const head = o.head ?? { value: 0 };
    const from = o.from ?? { value: -1 };
    const motion = {
      uLen: { value: curve.getLength() },
      uLead: { value: o.lead ?? 0 },
      uStop: o.stop ?? { value: 9 },
      uTime: o.time ?? { value: 0 },
    };
    const len = curve.getLength();
    const n = Math.floor(len / o.spacing);
    const pos: number[] = [];
    const at: number[] = [];
    const p = new THREE.Vector3();
    const tg = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      const u = n ? i / n : 0;
      curve.getPointAt(u, p);
      curve.getTangentAt(u, tg);
      for (const off of o.offsets ?? [0]) {
        pos.push(p.x - tg.z * off, p.y + (o.lift ?? 0.03), p.z + tg.x * off);
        at.push(u);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(at, 1));
    const size = { value: o.size ?? 0.09 };
    const core = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        vertexShader: S.studVert,
        fragmentShader: S.studCoreFrag,
        uniforms: { uHead: head, uFrom: from, uSize: size, uMin: { value: 1.6 }, uPx: px, uH, uColor: { value: o.color }, ...motion },
      }),
    );
    const glow = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        vertexShader: S.studVert,
        fragmentShader: S.studGlowFrag,
        uniforms: { uHead: head, uFrom: from, uSize: { value: size.value * 5 }, uMin: { value: 6 }, uPx: px, uH, uGlow: { value: o.glow ?? 0.5 }, ...motion },
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.ZeroFactor,
        blendDst: THREE.OneFactor,
        blendEquationAlpha: THREE.AddEquation,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneFactor,
      }),
    );
    const group = new THREE.Group();
    group.add(core, glow);
    return { head, group, core: core.material, glow: glow.material };
  };

  const tl = new THREE.TextureLoader();
  const tex = (name: string, srgb: boolean) =>
    tl.loadAsync(href(`models/look/${name}.webp`)).then((t) => {
      t.flipY = false;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 4;
      return t;
    });
  /** The three painted maps baked by `_paint.py` for one stem. */
  const maps = async (stem: string): Promise<Maps> => {
    const [lit, shadow, control] = await Promise.all([tex(`${stem}-lit`, true), tex(`${stem}-shadow`, true), tex(`${stem}-control`, false)]);
    return { lit, shadow, control };
  };

  const paintMat = (head: { value: number }, core: THREE.Color, edge: THREE.Color, from = { value: 0 }) =>
    new THREE.ShaderMaterial({
      vertexShader: S.tubeVert,
      fragmentShader: S.paintFrag,
      uniforms: { uHead: head, uFrom: from, uCore: { value: core }, uEdge: { value: edge } },
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

  return { pal, px, uH, lightPos, lightInt, uLP, uLI, uVoid, sun, amb, hullW, toon, addHull, glowMat, flat, litMat, pencilMat, paintMat, line, nib, burst, studs, maps };
}
export type Kit = ReturnType<typeof createKit>;

// ---- the runtime ------------------------------------------------------------------------------
export interface StageSample {
  stage: number;
  local: number;
  dwell: number; // 0..1 at a station, -1 while travelling
  frame: number; // station clip frame (1..48) during the dwell
}
/** The part of the canvas not covered by page chrome, in canvas pixels. */
export interface Safe {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
/** What the camera frames: the action point, a radius to keep in frame, and the spiral u it looks from. */
export interface Shot {
  p: THREE.Vector3;
  r: number;
  u: number;
  /** Optional extra height in the view direction (a higher, tower-like look for a wide shot). */
  lift?: number;
  /** Optional turn of the view round the subject (radians about up): an orbit while a station plays. */
  yaw?: number;
  /** Optional explicit camera (chase, fly-through), blended in by w over the framed shot. */
  cam?: { pos: THREE.Vector3; look: THREE.Vector3; w: number };
}
export interface TagDef<St> {
  id: string;
  on: (s: St) => boolean;
  at: (o: THREE.Vector3, s: St) => THREE.Vector3;
  dx: number;
  dy: number;
  span?: (a: THREE.Vector3, b: THREE.Vector3, s: St) => void;
}
export interface Runtime {
  setProgress(p: number): void;
  setSafe(s: Safe): void;
  still(p: number): void;
  start(): void;
  stop(): void;
  resize(): void;
  /** Re-apply objects at the current progress (after a project setting changed). */
  refresh(): void;
}

export function runJourney<St extends StageSample>(o: {
  canvas: HTMLCanvasElement;
  tagsEl?: HTMLElement | null;
  kit: Kit;
  scene: THREE.Scene;
  path: PathLike;
  sample: (p: number) => St;
  apply: (s: St, clock: number) => void;
  shot: (s: St) => Shot;
  /** The closing pull-back: stage index, where the camera ends and what it looks at. */
  closing: { stage: number; pos: THREE.Vector3; look: THREE.Vector3; phoneScale?: number };
  tags: TagDef<St>[];
  /** Camera direction relative to the path at u: outward, back along the line, up. */
  view?: { out: number; back: number; up: number };
  /** A world's own finish: post fragment shader and its extra uniforms (base uniforms are always set). */
  post?: { frag: string; uniforms?: Record<string, THREE.IUniform> };
  far?: number;
  /**
   * Coloured light plate: objects on this layer are drawn, after a depth-only pass of the scene, into
   * a half-size target the post reads as tGlow (rgb = light colour x strength, a = strength).
   */
  glow?: { layer: number };
}): Runtime {
  const { canvas, kit, scene, path: spiral } = o;
  const view = o.view ?? { out: 8.1, back: 3.7, up: 2.95 };
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setClearColor(kit.pal.void, 0);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, o.far ?? 200);
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const rtGlow = o.glow ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }) : null;
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
  const postMat = new THREE.ShaderMaterial({
    vertexShader: S.postVert,
    fragmentShader: o.post?.frag ?? S.postFrag,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      ...o.post?.uniforms,
      tScene: { value: rt.texture },
      tGlow: { value: rtGlow?.texture ?? null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uFocus: { value: new THREE.Vector2(0.5, 0.5) },
      uPx: kit.px,
      uMis: { value: 3.2 },
      uGlowCol: { value: kit.pal.glow },
      uSpeed: { value: 0 }, // how fast the view is turning: a world's finish may splinter on whip pans
    },
  });
  const postScene = new THREE.Scene();
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // camera: one direction relative to the spiral; per state only the focus and distance change
  let safe: Safe = { top: 0, bottom: 1, left: 0, right: 1 };
  let halfTan = 0.28;
  let shift = 0; // px the free area's centre sits below the canvas centre
  let shiftNow = 0;
  const T0 = new THREE.Vector3();
  const O0 = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const look = new THREE.Vector3();
  const qA = new THREE.Quaternion();
  const qB = new THREE.Quaternion();
  const placeCamera = (s: St) => {
    const sh = o.shot(s);
    spiral.tangent(sh.u, T0);
    spiral.outward(sh.u, O0);
    dir.copy(O0).multiplyScalar(view.out).addScaledVector(T0, -view.back).addScaledVector(Y, view.up + (sh.lift ?? 0)).normalize();
    dir.applyAxisAngle(Y, (s.local - 0.5) * 0.16 + (sh.yaw ?? 0)); // a slow drift while the stage plays, plus any orbit
    camera.position.copy(sh.p).addScaledVector(dir, sh.r / halfTan);
    look.copy(sh.p);
    if (s.stage === o.closing.stage) {
      const e = smooth01(s.local * 1.4);
      const k = camera.aspect < 0.8 ? (o.closing.phoneScale ?? 1.45) : 1.1;
      camera.position.lerp(v2.copy(o.closing.pos).multiplyScalar(k), e);
      look.lerp(o.closing.look, e);
    }
    camera.lookAt(look);
    if (sh.cam && sh.cam.w > 0) {
      // an explicit camera (chase, fly-through): move toward it and turn by slerp, so even a half turn is clean
      const w = sh.cam.w;
      qA.copy(camera.quaternion);
      m4.lookAt(sh.cam.pos, sh.cam.look, Y);
      qB.setFromRotationMatrix(m4);
      camera.position.lerp(sh.cam.pos, w);
      camera.quaternion.slerpQuaternions(qA, qB, w);
      look.lerp(sh.cam.look, w);
    }
    camera.updateMatrixWorld();
    v2.copy(look).project(camera);
    postMat.uniforms.uFocus.value.set(v2.x * 0.5 + 0.5, v2.y * 0.5 + 0.5);
  };
  const applyView = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    camera.setViewOffset(w, h, 0, -Math.round(shiftNow), w, h);
    camera.updateProjectionMatrix();
  };
  const fit = () => {
    const h = canvas.clientHeight || 1;
    const freeH = Math.max(120, Math.min(h, safe.bottom) - Math.max(0, safe.top));
    const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // vertical fit to the free band; horizontally the subject stays at the screen centre, so only a margin
    halfTan = Math.min((tv * freeH) / h, tv * camera.aspect * 0.9);
    shift = (Math.max(0, safe.top) + Math.min(h, safe.bottom)) / 2 - h / 2;
  };

  // comic name tags: HTML on the glass in front of the art, projected every frame
  const tagEls = o.tags.map((d) => {
    const el = o.tagsEl?.querySelector<HTMLElement>(`[data-tag="${d.id}"]`) ?? null;
    return { d, el, box: el?.querySelector<HTMLElement>('.tag-box') ?? null, shown: false, w: 0, h: 0 };
  });
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  const toScreen = (v: THREE.Vector3, w: number, h: number) => {
    v.project(camera);
    const ok = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
    v.set((v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h, 0);
    return ok;
  };
  const updateTags = (s: St) => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const k = w < 640 ? 0.62 : 1;
    for (const t of tagEls) {
      if (!t.el || !t.box) continue;
      let show = t.d.on(s);
      if (show) show = toScreen(t.d.at(pa, s), w, h);
      if (show !== t.shown) {
        t.shown = show;
        t.el.classList.toggle('is-on', show);
        if (show) {
          t.w = t.box.offsetWidth;
          t.h = t.box.offsetHeight;
        }
      }
      if (!show) continue;
      const { x, y } = pa;
      const pad = 10;
      const bx = Math.min(Math.max(x + t.d.dx * k, safe.left + t.w / 2 + pad), safe.right - t.w / 2 - pad);
      const by = Math.min(Math.max(y + t.d.dy * k, safe.top + t.h / 2 + pad), safe.bottom - t.h / 2 - pad);
      const ox = bx - x;
      const oy = by - y;
      const dist = Math.hypot(ox, oy);
      // the leader stops at the box edge, with a little air
      const edge = Math.min(t.w / 2 / (Math.abs(ox) || 1e-6), t.h / 2 / (Math.abs(oy) || 1e-6));
      const st = t.el.style;
      st.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      st.setProperty('--bx', `${ox.toFixed(1)}px`);
      st.setProperty('--by', `${oy.toFixed(1)}px`);
      st.setProperty('--len', `${Math.max(0, dist * (1 - Math.min(1, edge)) - 5).toFixed(1)}px`);
      st.setProperty('--ang', `${Math.atan2(oy, ox).toFixed(4)}rad`);
      if (t.d.span) {
        t.d.span(pa, pb, s);
        toScreen(pa, w, h);
        toScreen(pb, w, h);
        st.setProperty('--span', `${Math.hypot(pb.x - pa.x, pb.y - pa.y).toFixed(1)}px`);
        st.setProperty('--span-ang', `${Math.atan2(pb.y - pa.y, pb.x - pa.x).toFixed(4)}rad`);
      }
    }
  };

  const render = () => {
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, camera);
    if (rtGlow && o.glow) {
      renderer.setRenderTarget(rtGlow);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.autoClear = false;
      scene.overrideMaterial = depthOnly; // what stands in front of a light hides its halo
      renderer.render(scene, camera);
      scene.overrideMaterial = null;
      camera.layers.set(o.glow.layer);
      renderer.render(scene, camera);
      camera.layers.set(0);
      renderer.autoClear = true;
      renderer.setClearColor(kit.pal.void, 0);
    }
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCam);
  };
  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    rt.setSize(Math.round(w * dpr), Math.round(h * dpr));
    rtGlow?.setSize(Math.round((w * dpr) / 2), Math.round((h * dpr) / 2));
    kit.px.value = dpr;
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.8 ? 46 : 32;
    if (safe.bottom <= 1) safe = { top: 0, bottom: h, left: 0, right: w };
    fit();
    shiftNow = shift;
    applyView();
    postMat.uniforms.uRes.value.set(Math.round(w * dpr), Math.round(h * dpr));
    kit.uH.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  };

  let progress = 0;
  let clock = 0; // idle time on twos; 0 in the stills
  let raf = 0;
  let running = false;
  let visible = true;
  let lastStep = -Infinity;
  const fwd = new THREE.Vector3();
  const fwdPrev = new THREE.Vector3();
  let speed = 0;
  const frameAll = (stepObjects: boolean) => {
    const s = o.sample(progress);
    if (stepObjects) o.apply(s, clock);
    placeCamera(s);
    camera.getWorldDirection(fwd);
    speed = running ? Math.max(Math.min(1, fwd.angleTo(fwdPrev) * 25), speed * 0.82) : 0;
    fwdPrev.copy(fwd);
    postMat.uniforms.uSpeed.value = speed;
    render();
    updateTags(s);
  };
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    if (!visible) return;
    const t = now / 1000;
    const step = t - lastStep >= TWOS - 0.002;
    if (step) {
      lastStep = t;
      clock = t;
    }
    if (Math.abs(shiftNow - shift) > 0.5) {
      shiftNow += (shift - shiftNow) * 0.18; // ease the frame when the caption card changes height
      applyView();
    }
    frameAll(step);
  };
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);
  const redraw = () => {
    shiftNow = shift;
    applyView();
    frameAll(true);
  };
  resize();
  return {
    setProgress(p) {
      progress = clamp01(p);
    },
    setSafe(sf) {
      safe = sf;
      fit();
      if (!running) redraw();
    },
    still(p) {
      progress = p;
      clock = 0;
      redraw();
    },
    start() {
      if (running) return;
      running = true;
      lastStep = -Infinity;
      raf = requestAnimationFrame(tick);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    resize() {
      resize();
      if (!running) redraw();
    },
    refresh() {
      lastStep = -Infinity;
      if (!running) redraw();
    },
  };
}
