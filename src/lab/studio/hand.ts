/**
 * Handwriting for the slate (docs/3D-JOURNEYS.md section 18.3 A): a few single-stroke glyphs, written
 * with a hand's slant and wobble, smoothed, and laid as ribbons whose uv.x is the order they are drawn.
 * A pen can then be asked where it is at any point of the writing, and whether it is down or lifted.
 */
import * as THREE from 'three';

export type P2 = [number, number];

/** Glyphs in a box 0.6 wide, 1 tall, baseline at 0; each is a list of strokes. */
const GLYPHS: Record<string, P2[][]> = {
  '2': [[[0.06, 0.74], [0.14, 0.9], [0.32, 0.99], [0.5, 0.92], [0.56, 0.74], [0.48, 0.52], [0.26, 0.28], [0.04, 0.03], [0.6, 0.04]]],
  '3': [[[0.06, 0.86], [0.24, 0.99], [0.46, 0.94], [0.53, 0.76], [0.42, 0.6], [0.26, 0.54], [0.46, 0.48], [0.57, 0.3], [0.5, 0.1], [0.3, 0.01], [0.08, 0.08]]],
  '4': [[[0.44, 0.02], [0.44, 0.98], [0.03, 0.32], [0.6, 0.32]]],
  '5': [[[0.56, 0.97], [0.14, 0.97], [0.1, 0.56], [0.32, 0.62], [0.5, 0.54], [0.57, 0.32], [0.48, 0.1], [0.28, 0.01], [0.06, 0.1]]],
  c: [
    Array.from({ length: 9 }, (_, i): P2 => {
      const a = THREE.MathUtils.degToRad(40 + (i / 8) * 280);
      return [0.32 + Math.cos(a) * 0.26, 0.3 + Math.sin(a) * 0.3];
    }),
  ],
  '=': [
    [[0.04, 0.62], [0.56, 0.62]],
    [[0.04, 0.36], [0.56, 0.36]],
  ],
  '+': [
    [[0.3, 0.2], [0.3, 0.78]],
    [[0.03, 0.49], [0.57, 0.49]],
  ],
  '?': [
    [[0.08, 0.76], [0.18, 0.93], [0.38, 0.99], [0.55, 0.86], [0.52, 0.66], [0.32, 0.5], [0.3, 0.3]],
    [[0.3, 0.08], [0.32, 0.03]],
  ],
};

/** Chaikin corner cutting: a drawn line, not a polyline. */
function chaikin(p: P2[], n: number): P2[] {
  let pts = p;
  for (let k = 0; k < n; k++) {
    if (pts.length < 3) return pts;
    const out: P2[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

/** Write a line of text at (x, y) (baseline), glyph height h. '²' is a small raised 2. Returns strokes. */
export function write(text: string, x: number, y: number, h: number, rnd: () => number): { strokes: P2[][]; end: number } {
  const strokes: P2[][] = [];
  let cx = x;
  for (const ch of text) {
    if (ch === ' ') {
      cx += h * 0.32;
      continue;
    }
    const sup = ch === '²';
    const g = GLYPHS[sup ? '2' : ch];
    if (!g) continue;
    const s = (sup ? 0.52 : 1) * h * (0.96 + rnd() * 0.08);
    const by = y + (sup ? h * 0.58 : 0) + (rnd() - 0.5) * h * 0.06;
    for (const st of g) {
      const pts = st.map(([gx, gy]): P2 => {
        const jx = (rnd() - 0.5) * 0.03;
        const jy = (rnd() - 0.5) * 0.03;
        return [cx + (gx + jx + gy * 0.14) * s, by + (gy + jy) * s];
      });
      strokes.push(chaikin(pts, 2));
    }
    cx += s * (0.6 + 0.2) + (sup ? h * 0.02 : 0);
  }
  return { strokes, end: cx };
}

/** A hand-drawn line from a to b: slightly bowed, overshooting a touch. */
export function handLine(a: P2, b: P2, rnd: () => number, bow = 0.02): P2[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const k = (rnd() - 0.5) * 2 * bow * len;
  const over = 0.03 * len * rnd();
  const pts: P2[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = -0.01 + (i / 8) * (1.02 + over / len);
    const w = Math.sin(Math.PI * Math.min(1, Math.max(0, t))) * k;
    pts.push([a[0] + dx * t + nx * w, a[1] + dy * t + ny * w]);
  }
  return pts;
}

/** A hand-drawn box round (x0, y0)-(x1, y1): one stroke, its corners overshoot. */
export function handBox(x0: number, y0: number, x1: number, y1: number, rnd: () => number): P2[] {
  const j = () => (rnd() - 0.5) * 0.02;
  const pts: P2[] = [
    [x0 - 0.03, y1 + j()],
    [x1 + j(), y1 + j()],
    [x1 + j(), y0 + j()],
    [x0 + j(), y0 + j()],
    [x0 + j(), y1 + 0.04],
  ];
  return chaikin(pts, 1);
}

export interface Ink {
  geo: THREE.BufferGeometry;
  halo: THREE.BufferGeometry;
  /** Where the pen is at head (0..1), and whether it is on the surface. */
  at(head: number, out: THREE.Vector2): boolean;
  /** Centre of what is written up to head. */
  centre(head: number, out: THREE.Vector2): THREE.Vector2;
  /** The head value at which stroke i ends. */
  strokeEnd(i: number): number;
}

/**
 * Lay strokes as ribbons in the local XY plane (z = lift). uv.x runs over all strokes in order, with the
 * pen's travel between strokes counted (gap x the glyph size), so a head value is a moment in the writing.
 */
export function ink(strokes: P2[][], width: number, haloWidth: number, gap: number, lift = 0.004): Ink {
  const pts: { x: number; y: number; c: number; s: number }[] = [];
  const ends: number[] = [];
  let cum = 0;
  strokes.forEach((st, si) => {
    if (si > 0) {
      const [px, py] = strokes[si - 1][strokes[si - 1].length - 1];
      cum += Math.hypot(st[0][0] - px, st[0][1] - py) * 0.4 + gap;
    }
    st.forEach(([x, y], i) => {
      if (i > 0) cum += Math.hypot(x - st[i - 1][0], y - st[i - 1][1]);
      pts.push({ x, y, c: cum, s: si });
    });
    ends.push(cum);
  });
  const total = cum || 1;
  const build = (w: number) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const nrm: number[] = [];
    const idx: number[] = [];
    let base = 0;
    for (let si = 0; si < strokes.length; si++) {
      const sp = pts.filter((p) => p.s === si);
      sp.forEach((p, i) => {
        const a = sp[Math.max(0, i - 1)];
        const b = sp[Math.min(sp.length - 1, i + 1)];
        let tx = b.x - a.x;
        let ty = b.y - a.y;
        const tl = Math.hypot(tx, ty) || 1;
        tx /= tl;
        ty /= tl;
        const nx = -ty * (w / 2);
        const ny = tx * (w / 2);
        pos.push(p.x + nx, p.y + ny, lift, p.x - nx, p.y - ny, lift);
        nrm.push(0, 0, 1, 0, 0, 1);
        uv.push(p.c / total, 0, p.c / total, 1);
        if (i > 0) {
          const k = base + (i - 1) * 2;
          idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      });
      base += sp.length * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  };
  // running sums for the centre of what is written
  const sx: number[] = [];
  const sy: number[] = [];
  let ax = 0;
  let ay = 0;
  pts.forEach((p, i) => {
    ax += p.x;
    ay += p.y;
    sx[i] = ax;
    sy[i] = ay;
  });
  const find = (d: number) => {
    let lo = 0;
    let hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].c < d) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  return {
    geo: build(width),
    halo: build(haloWidth),
    at(head, out) {
      const d = Math.min(1, Math.max(0, head)) * total;
      const i = find(d);
      const a = pts[i];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const k = (d - a.c) / (b.c - a.c || 1);
      out.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
      return a.s === b.s;
    },
    centre(head, out) {
      const i = find(Math.min(1, Math.max(0, head)) * total);
      return out.set(sx[i] / (i + 1), sy[i] / (i + 1));
    },
    strokeEnd(i) {
      return ends[Math.min(ends.length - 1, i)] / total;
    },
  };
}
