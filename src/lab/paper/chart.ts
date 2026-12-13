/**
 * The paper's chart (docs/3D-JOURNEYS.md section 17): the exponent map drawn as a hydrographic chart and
 * cut as a block diagram. The top of the block is the chart; the two faces toward the viewer are
 * sections, where depth is the exponent of rho. Each surface is drawn twice on canvas: engraved in ink
 * (with the hand-coloured washes) and only set out in pencil. ./journey.ts shows the ink behind the
 * survey and the pencil ahead of it.
 *
 * Encoding, after chart conventions: proved (P) is engraved solid; a sketch (S) is dashed, in sepia;
 * open (O) is left blank and lettered "unsurveyed". A sounding with a bar over it marks "no bottom found
 * above this depth": a lower bound. Each map row stands in its own column on a section, with no line
 * joining the columns, because no line connects the rows' precision windows. Green marks a precision
 * window; magenta is kept for the quantum side and the cautions.
 *
 * World units throughout. Every number drawn comes from the rows passed in (profile.json).
 */

export type Status = 'P' | 'S' | 'O';
export interface Row {
  id: string;
  label: string;
  task: string;
  lo: number | null;
  hi: number;
  hiBelow?: boolean;
  loStatus: Status;
  hiStatus: Status;
  bracket: string;
  window?: string;
  read: string;
}
export interface Tide {
  kappa: number;
  window: [number, number];
  above: { to: number; bracket: string };
  below: { bracket: string };
  trivialFrom: number;
  trivialNote: string;
}
type Pt = [number, number];

// ---- layout (shared with ./journey.ts) -------------------------------------------------------------
export const EXP = 0.95; // world units per power of rho
export const BLOCK = { x0: -8.4, x1: 8.4, z0: -4.8, z1: 4.2, y0: -4.4 };
export const FOOT = -3.95; // the label band at the foot of each section starts here
export const MARGIN = -7.7; // the front face's left margin: the depth scale, printed before the survey
export const CORRIDOR = { z: 1.6, x: 5.6 }; // the sounded strips along the two section faces
export const ISLE = { x0: 12.8, x1: 16.0, z0: -6.6, z1: -3.4 }; // the far coast: a sheet of its own, clear of the chart's shadow
/** The survey's baseline: along the front, then back down the right side from the corner. */
export const BASE = { x0: -8.4, xc: 7.3, zc: 2.9 };
export const LAND_Z = -3.8;
export const D6 = { x0: 1.4, w: 0.8, ks: [6, 7, 8, 9, 10, 11], end: 6.2 };
export const ceilK = (k: number) => 4 - 2 / Math.ceil(k / 2);

/** Where each row of the map lies: a reach of a section face (front: x from a to b; end: z from a to b). */
export const REACH: Record<string, { face: 1 | 2; a: number; b: number }> = {
  d2: { face: 1, a: -7.7, b: -6.2 },
  d3: { face: 1, a: -6.2, b: -3.2 },
  d4: { face: 1, a: -3.2, b: -0.9 },
  d5: { face: 1, a: -0.9, b: 1.4 },
  d6: { face: 1, a: 1.4, b: 8.4 },
  pinv: { face: 2, a: -0.6, b: 1.6 },
  pd3: { face: 2, a: -2.8, b: -0.6 },
  pdsmall: { face: 2, a: -3.8, b: -2.8 },
};

/**
 * The traverse: straight legs between stations. In each degree's reach the walk has as many legs as
 * the degree; through degree 3 it is the planted path, c at block 1, then R1, H, R2 to b at block 4.
 */
export const TRAVERSE: Pt[] = [
  [-8.1, 3.45], // run-in
  [-7.5, 3.45], // degree 2: two legs
  [-6.95, 2.4],
  [-6.4, 3.45], // station 01
  [-5.95, 3.45], // block 1, c (station 02)
  [-5.0, 2.15], // block 2
  [-4.575, 2.8], // on the H leg (station 03)
  [-4.15, 3.45], // block 3
  [-3.35, 2.15], // block 4, b (station 04)
  [-2.8, 3.45],
  [-2.25, 2.35],
  [-1.7, 3.45],
  [-1.15, 2.35],
  [-0.7, 3.45],
  [-0.25, 2.35],
  [0.2, 3.45],
  [0.65, 2.35],
  [1.1, 3.45],
  [1.75, 2.35],
  [2.4, 3.45],
  [3.05, 2.35],
  [3.7, 3.45],
  [4.35, 2.35],
  [5.0, 3.45],
  [6.4, 2.9],
  [7.3, 2.9], // the corner (station 05)
  [6.75, 1.0],
  [7.4, -0.3],
  [7.05, -1.3],
  [7.0, -1.7], // in the channel, by the tide board (station 06)
  [7.25, -2.6],
  [7.15, -3.3],
  [7.3, -3.68], // the shore (station 07)
];
export const STATION_PT = [3, 4, 6, 8, 25, 29, 32];
export const BEACON_PT = [4, 5, 7, 8];
export const CORNER_PT = 25;

export const RECTS = {
  inset: { x0: -6.7, z0: -1.65, x1: -3.5, z1: 1.25 },
  legend: { x0: -2.7, z0: -1.85, x1: 1.15, z1: 1.2 },
  title: { x0: -8.05, z0: -4.6, x1: -2.95, z1: -2.15 },
  caution: { x0: 1.6, z0: -3.75, x1: 5.3, z1: -1.95 },
};
export const RECT_LIST = [RECTS.inset, RECTS.legend, RECTS.title, RECTS.caution];

/** The far shore along the back of the chart: exponent 0, the trivial regime of the PD inverse. */
export const COAST: Pt[] = [
  [0.1, -4.8],
  [0.6, -4.52],
  [1.3, -4.38],
  [2.2, -4.22],
  [3.1, -4.3],
  [4.0, -4.12],
  [4.8, -4.02],
  [5.5, -3.93],
  [6.2, -3.86],
  [6.9, -3.8],
  [7.6, -3.74],
  [8.0, -3.79],
  [8.4, -3.8],
];
export const coastZ = (x: number) => {
  for (let i = 1; i < COAST.length; i++) {
    const [x0, z0] = COAST[i - 1];
    const [x1, z1] = COAST[i];
    if (x <= x1) return z0 + ((z1 - z0) * Math.max(0, x - x0)) / (x1 - x0);
  }
  return COAST[COAST.length - 1][1];
};
/** The intertidal flats either side of the narrow channel (PD inverse, kappa = 3). */
const FLATS: Pt[][] = [
  [
    [5.68, -0.7],
    [6.5, -0.66],
    [6.72, -1.15],
    [6.62, -1.8],
    [6.82, -2.45],
    [6.4, -2.76],
    [5.78, -2.7],
    [5.6, -1.75],
  ],
  [
    [7.78, -0.62],
    [8.4, -0.6],
    [8.4, -2.74],
    [7.72, -2.72],
    [7.6, -2.2],
    [7.42, -1.62],
    [7.52, -1.0],
  ],
];
/** The tide board: log10 of the precision from lo (foot) to hi (head). */
export const BOARD = { x: 7.9, z: -1.7, w: 0.42, h: 1.6, y0: 0.15, lo: -3.0, hi: 0.2 };

// ---- inks ------------------------------------------------------------------------------------------
export const INK_HEX = {
  paper: '#F3EFE4',
  ink: '#1F1C19',
  sepia: '#8A6F52',
  grey: '#A39E92',
  buff: '#E6D3A3',
  shoal: '#C9DFE6',
  tidal: '#B7C79B',
  magenta: '#9E2F6B',
  graphite: '#6E6A63',
  water: '#D3E2E6', // the sections' hand-coloured water
  earth: '#E8D8AE', // and the ground under the beds
  earthQ: '#EBD2DE', // the ground on the quantum sheet
};
const C = INK_HEX;
const statusCol = (s: Status) => (s === 'S' ? C.sepia : s === 'O' ? C.grey : C.ink);
const weakest = (a: Status, b: Status): Status => (a === 'O' || b === 'O' ? 'O' : a === 'S' || b === 'S' ? 'S' : 'P');

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const inPoly = (p: Pt, poly: Pt[]) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};

// ---- text: plain runs with ^sup and _sub (one character, or {a group}) -----------------------------
function runs(s: string) {
  const out: { t: string; m: number }[] = [];
  let buf = '';
  let i = 0;
  const flush = () => {
    if (buf) out.push({ t: buf, m: 0 });
    buf = '';
  };
  while (i < s.length) {
    const ch = s[i];
    if ((ch === '^' || ch === '_') && i + 1 < s.length) {
      flush();
      let t: string;
      if (s[i + 1] === '{') {
        const j = s.indexOf('}', i + 2);
        t = s.slice(i + 2, j);
        i = j + 1;
      } else {
        t = s[i + 1];
        i += 2;
      }
      out.push({ t, m: ch === '^' ? 1 : -1 });
    } else {
      buf += ch;
      i++;
    }
  }
  flush();
  return out;
}
interface TextOpts {
  color?: string;
  italic?: boolean;
  weight?: number;
  align?: 'left' | 'center' | 'right';
  rot?: number;
  track?: number;
  alpha?: number;
  bar?: boolean;
  fit?: number;
}

/** A canvas laid over a rectangle of world space: u runs a[0] to a[1] across, v runs b[0] to b[1] down. */
class Surface {
  readonly cv: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  readonly sx: number;
  readonly sy: number;
  constructor(
    readonly ppu: number,
    readonly a: Pt,
    readonly b: Pt,
    readonly fam: string,
  ) {
    const w = Math.abs(a[1] - a[0]);
    const h = Math.abs(b[1] - b[0]);
    this.cv = document.createElement('canvas');
    this.cv.width = Math.max(2, Math.round(w * ppu));
    this.cv.height = Math.max(2, Math.round(h * ppu));
    this.sx = (Math.sign(a[1] - a[0]) * this.cv.width) / w;
    this.sy = (Math.sign(b[1] - b[0]) * this.cv.height) / h;
    this.g = this.cv.getContext('2d')!;
    this.g.fillStyle = C.paper;
    this.g.fillRect(0, 0, this.cv.width, this.cv.height);
    this.world();
    this.g.lineCap = 'round';
    this.g.lineJoin = 'round';
  }
  world() {
    this.g.setTransform(this.sx, 0, 0, this.sy, -this.a[0] * this.sx, -this.b[0] * this.sy);
  }
  px(u: number, v: number): Pt {
    return [(u - this.a[0]) * this.sx, (v - this.b[0]) * this.sy];
  }
  path(pts: Pt[], close = false) {
    const g = this.g;
    g.beginPath();
    pts.forEach(([u, v], i) => (i ? g.lineTo(u, v) : g.moveTo(u, v)));
    if (close) g.closePath();
  }
  stroke(pts: Pt[], w: number, color: string, dash: number[] = [], alpha = 1, close = false) {
    const g = this.g;
    this.path(pts, close);
    g.lineWidth = w;
    g.strokeStyle = color;
    g.globalAlpha = alpha;
    g.setLineDash(dash);
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
  }
  line(u0: number, v0: number, u1: number, v1: number, w: number, color: string, dash: number[] = [], alpha = 1) {
    this.stroke(
      [
        [u0, v0],
        [u1, v1],
      ],
      w,
      color,
      dash,
      alpha,
    );
  }
  fill(pts: Pt[], color: string, alpha = 1) {
    const g = this.g;
    this.path(pts, true);
    g.fillStyle = color;
    g.globalAlpha = alpha;
    g.fill();
    g.globalAlpha = 1;
  }
  box(u0: number, v0: number, u1: number, v1: number): Pt[] {
    return [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    ];
  }
  clipBox(u0: number, v0: number, u1: number, v1: number) {
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(Math.min(u0, u1), Math.min(v0, v1), Math.abs(u1 - u0), Math.abs(v1 - v0));
    g.clip();
  }
  /** Parallel engraved lines over a box: gap and width in world units, angle in the canvas's own sense. */
  hatch(u0: number, v0: number, u1: number, v1: number, gap: number, ang: number, w: number, color: string, alpha = 1, dash: number[] = []) {
    const g = this.g;
    this.clipBox(u0, v0, u1, v1);
    const cu = (u0 + u1) / 2;
    const cv = (v0 + v1) / 2;
    const R = Math.hypot(u1 - u0, v1 - v0) / 2 + gap;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    g.beginPath();
    for (let t = -R; t <= R; t += gap) {
      g.moveTo(cu - dy * t - dx * R, cv + dx * t - dy * R);
      g.lineTo(cu - dy * t + dx * R, cv + dx * t + dy * R);
    }
    g.lineWidth = w;
    g.strokeStyle = color;
    g.globalAlpha = alpha;
    g.setLineDash(dash);
    g.stroke();
    g.setLineDash([]);
    g.restore();
  }
  /** A pencil line: two light passes, a hair apart. */
  pen(pts: Pt[], w: number, alpha: number, close = false, seed = 1) {
    const r = rng(seed);
    for (let k = 0; k < 2; k++) {
      const j = (k ? 1 : -1) * 0.004;
      this.stroke(
        pts.map(([u, v]) => [u + j + (r() - 0.5) * 0.004, v - j + (r() - 0.5) * 0.004] as Pt),
        w,
        C.graphite,
        [],
        alpha * 0.6,
        close,
      );
    }
  }
  text(s: string, u: number, v: number, size: number, o: TextOpts = {}) {
    const g = this.g;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    const [X, Y] = this.px(u, v);
    g.translate(X, Y);
    if (o.rot) g.rotate(o.rot);
    let pxs = size * this.ppu;
    const rs = runs(s);
    const font = (m: number) => `${o.italic ? 'italic ' : ''}${o.weight ?? 400} ${(m ? 0.66 : 1) * pxs}px ${this.fam}`;
    const trackPx = () => (o.track ?? 0) * pxs;
    const measure = () =>
      rs.map((r) => {
        g.font = font(r.m);
        return g.measureText(r.t).width + trackPx() * [...r.t].length;
      });
    let ws = measure();
    let total = ws.reduce((x, y) => x + y, 0);
    if (o.fit && total > o.fit * this.ppu) {
      pxs *= (o.fit * this.ppu) / total;
      ws = measure();
      total = ws.reduce((x, y) => x + y, 0);
    }
    const align = o.align ?? 'center';
    let x = align === 'center' ? -total / 2 : align === 'right' ? -total : 0;
    const x0 = x;
    g.fillStyle = o.color ?? C.ink;
    g.globalAlpha = o.alpha ?? 1;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    rs.forEach((r, i) => {
      g.font = font(r.m);
      const y = r.m === 1 ? -pxs * 0.32 : r.m === -1 ? pxs * 0.24 : 0;
      if (o.track) {
        let cx = x;
        for (const ch of r.t) {
          g.fillText(ch, cx, y);
          cx += g.measureText(ch).width + trackPx();
        }
      } else g.fillText(r.t, x, y);
      x += ws[i];
    });
    if (o.bar) g.fillRect(x0 - pxs * 0.06, -pxs * 0.62, total + pxs * 0.12, Math.max(1, pxs * 0.075));
    g.restore();
    return total / this.ppu;
  }
  /** Words wrapped to a width; returns the lines. */
  wrap(s: string, width: number, size: number, italic = false) {
    const g = this.g;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.font = `${italic ? 'italic ' : ''}400 ${size * this.ppu}px ${this.fam}`;
    const lines: string[] = [];
    let cur = '';
    for (const w of s.split(/\s+/)) {
      const t = cur ? `${cur} ${w}` : w;
      if (g.measureText(t).width > width * this.ppu && cur) {
        lines.push(cur);
        cur = w;
      } else cur = t;
    }
    if (cur) lines.push(cur);
    g.restore();
    return lines;
  }
}

// ---- sections ------------------------------------------------------------------------------------
interface Col {
  u0: number;
  u1: number;
  lo: number | null;
  hi: number;
  loS: Status;
  hiS: Status;
  below?: boolean;
  tint?: string;
  label: string;
  window?: string;
  open?: string;
  narrow?: boolean;
  land?: boolean;
  mag?: boolean;
}

/** Water ruling from the surface down to y: horizontal engraved lines, the surface line heavier. */
function water(S: Surface, u0: number, u1: number, y: number, color: string) {
  S.line(u0, -0.012, u1, -0.012, 0.012, color);
  const g = S.g;
  g.beginPath();
  for (let v = -0.075; v > y + 0.03; v -= 0.07) {
    g.moveTo(u0, v);
    g.lineTo(u1, v);
  }
  g.lineWidth = 0.0055;
  g.strokeStyle = color;
  g.globalAlpha = 0.9;
  g.stroke();
  g.globalAlpha = 1;
}
/** The lead found no bottom above y: a heavy bar with a comb of short strokes below it. */
function bar(S: Surface, u0: number, u1: number, y: number, color: string) {
  S.line(u0, y, u1, y, 0.024, color);
  const g = S.g;
  g.beginPath();
  for (let u = u0 + 0.04; u < u1 - 0.02; u += 0.075) {
    g.moveTo(u, y);
    g.lineTo(u, y - 0.05);
  }
  g.lineWidth = 0.008;
  g.strokeStyle = color;
  g.stroke();
}
function bed(S: Surface, u0: number, u1: number, y: number, kind: 'solid' | 'dash' | 'dot', color: string) {
  if (kind === 'solid') S.line(u0, y, u1, y, 0.017, color);
  else if (kind === 'dash') S.line(u0, y, u1, y, 0.014, color, [0.07, 0.045]);
  else S.line(u0, y, u1, y, 0.018, color, [0.0005, 0.036]);
}
/** The bed and what lies under it: diagonal hatch, a few strata, a stipple of sand along the top. */
function ground(S: Surface, u0: number, u1: number, yTop: number, color: string, sketch: boolean, seed: number, wash: string = C.earth, hatchA = 1) {
  const r = rng(seed);
  const g = S.g;
  S.fill(S.box(u0, yTop - 0.012, u1, FOOT), wash, 0.9);
  S.hatch(u0, yTop - 0.012, u1, FOOT, 0.05, Math.PI / 4, 0.0055, color, (sketch ? 0.55 : 0.85) * hatchA);
  S.clipBox(u0, yTop - 0.012, u1, FOOT);
  for (let v = yTop - 0.3; v > FOOT + 0.05; v -= 0.34) {
    const pts: Pt[] = [];
    const ph = r() * 6;
    for (let u = u0; u <= u1 + 0.05; u += 0.05) pts.push([u, v + Math.sin(u * 3.1 + ph) * 0.025]);
    // a stratum: a clear band, then the line
    S.stroke(pts, 0.05, wash, [], 1);
    S.stroke(pts, 0.008, color, sketch ? [0.06, 0.04] : []);
  }
  g.fillStyle = color;
  const n = Math.round((u1 - u0) * 90);
  for (let i = 0; i < n; i++) {
    const u = u0 + r() * (u1 - u0);
    const v = yTop - 0.02 - r() * r() * 0.16;
    g.beginPath();
    g.arc(u, v, 0.004 + r() * 0.004, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}
function arrow(S: Surface, u: number, y0: number, y1: number, color: string) {
  if (Math.abs(y1 - y0) < 0.12) return;
  S.line(u, y0 - 0.06, u, y1 + 0.06, 0.006, color);
  for (const [y, s] of [
    [y0 - 0.06, -1],
    [y1 + 0.06, 1],
  ] as Pt[]) {
    S.stroke(
      [
        [u - 0.025, y - s * 0.045],
        [u, y],
        [u + 0.025, y - s * 0.045],
      ],
      0.006,
      color,
    );
  }
}
function column(S: Surface, c: Col, seed: number) {
  const u0 = Math.min(c.u0, c.u1) + 0.05;
  const u1 = Math.max(c.u0, c.u1) - 0.05;
  const mid = (u0 + u1) / 2;
  if (c.land) {
    ground(S, u0, u1, 0, C.ink, false, seed, C.buff);
    S.line(u0, -0.008, u1, -0.008, 0.016, C.ink);
  } else {
    const yLo = c.lo == null ? 0 : -c.lo * EXP;
    const yHi = -c.hi * EXP;
    const loC = c.mag ? C.magenta : statusCol(c.loS);
    const hiC = c.mag ? C.magenta : c.below ? C.ink : statusCol(c.hiS);
    if (c.lo != null && c.lo > 0) S.fill(S.box(u0, 0, u1, yLo), c.tint ?? C.water, c.tint ? 0.8 : 0.75);
    if (c.lo != null) water(S, u0, u1, yLo, loC);
    else if (!c.mag) S.text('unsurveyed', mid, yHi / 2, 0.1, { italic: true, color: C.grey, fit: u1 - u0 - 0.12 });
    else S.text('upper bound only', mid, yHi / 2, 0.08, { italic: true, color: C.magenta, fit: u1 - u0 - 0.12 });
    if (c.lo != null && c.lo < c.hi) {
      bar(S, u0, u1, yLo, loC);
      arrow(S, mid, yLo, yHi, c.narrow ? C.ink : C.grey);
      if (c.open && !c.narrow) S.text(c.open, mid + 0.1, (yLo + yHi) / 2, 0.085, { italic: true, color: c.below ? C.ink : C.grey, align: 'left', fit: u1 - mid - 0.14 });
    }
    bed(S, u0, u1, yHi, c.below ? 'dot' : c.hiS === 'S' ? 'dash' : 'solid', hiC);
    ground(S, u0, u1, yHi, hiC, c.hiS === 'S' && !c.below, seed, c.mag ? C.earthQ : C.earth, c.mag ? 0.45 : 1);
  }
  const w = u1 - u0 - 0.06;
  S.text(c.label, mid, -4.085, c.narrow ? 0.08 : 0.095, { fit: w, color: c.mag ? C.magenta : C.ink });
  if (c.window) S.text(c.window, mid, -4.255, 0.072, { italic: true, fit: w, color: c.mag ? C.magenta : C.ink });
}
function sectionFrame(S: Surface, u0: number, u1: number) {
  S.line(u0, FOOT, u1, FOOT, 0.009, C.ink);
  S.stroke(S.box(u0 + 0.01, -0.006, u1 - 0.01, BLOCK.y0 + 0.008), 0.014, C.ink, [], 1, true);
}

/** The depth scale in the front face's margin: rho to the power of the depth. */
function depthScale(S: Surface) {
  const bx0 = -8.29;
  const bx1 = -8.21;
  for (let e = 0; e < 4; e++) {
    const pts = S.box(bx0, -e * EXP, bx1, -(e + 1) * EXP);
    if (e % 2 === 0) S.fill(pts, C.ink);
    else S.stroke(pts, 0.006, C.ink, [], 1, true);
  }
  const labels = ['1', 'ρ', 'ρ^2', 'ρ^3', 'ρ^4'];
  labels.forEach((l, e) => {
    const y = e === 0 ? -0.07 : -e * EXP;
    S.line(bx1, -e * EXP, bx1 + 0.05, -e * EXP, 0.006, C.ink);
    S.text(l, -8.12, y, 0.12, { italic: true, align: 'left' });
  });
  S.text('cost', -8.05, -4.085, 0.085, { italic: true });
  S.text('in powers of ρ', -8.05, -4.255, 0.06, { italic: true, fit: 0.6 });
}

// ---- the chart on top --------------------------------------------------------------------------------
const landPoly = (): Pt[] => [...COAST, [BLOCK.x1, BLOCK.z0], [COAST[0][0], BLOCK.z0]];

function reachAt(x: number, z: number) {
  if (z >= CORRIDOR.z - 0.02 || x < CORRIDOR.x) {
    for (const id of ['d2', 'd3', 'd4', 'd5', 'd6']) if (x >= REACH[id].a && x <= REACH[id].b) return id;
    return null;
  }
  if (z < coastZ(x)) return null;
  for (const id of ['pinv', 'pd3', 'pdsmall']) if (z >= REACH[id].a && z <= REACH[id].b) return id;
  return null;
}
function soundingOf(r: Row | undefined) {
  if (!r || r.lo == null) return null;
  if (r.lo === r.hi) return { t: String(r.lo), bar: false, color: weakest(r.loStatus, r.hiStatus) === 'S' ? C.sepia : C.ink };
  return { t: String(r.lo), bar: true, color: statusCol(r.loStatus) };
}
function triangle(S: Surface, x: number, z: number, r: number, w: number) {
  S.stroke(
    [
      [x, z - r],
      [x + r * 0.87, z + r * 0.5],
      [x - r * 0.87, z + r * 0.5],
    ],
    w,
    C.ink,
    [],
    1,
    true,
  );
  S.g.beginPath();
  S.g.arc(x, z, w * 1.4, 0, Math.PI * 2);
  S.g.fillStyle = C.ink;
  S.g.fill();
}
function frame(S: Surface, r: { x0: number; z0: number; x1: number; z1: number }, color = C.ink) {
  S.fill(S.box(r.x0, r.z0, r.x1, r.z1), C.paper, 0.92);
  S.stroke(S.box(r.x0, r.z0, r.x1, r.z1), 0.014, color, [], 1, true);
  S.stroke(S.box(r.x0 + 0.05, r.z0 + 0.05, r.x1 - 0.05, r.z1 - 0.05), 0.005, color, [], 1, true);
}
function granulate(S: Surface, poly: Pt[], color: string, seed: number, density = 500) {
  const r = rng(seed);
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const n = Math.round((x1 - x0) * (z1 - z0) * density);
  const g = S.g;
  g.fillStyle = color;
  g.globalAlpha = 0.22;
  for (let i = 0; i < n; i++) {
    const p: Pt = [x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)];
    if (!inPoly(p, poly)) continue;
    g.beginPath();
    g.arc(p[0], p[1], 0.004 + r() * 0.006, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}
/** Water-lining: rings along the coast, wider apart offshore, on the sea side only. */
function waterline(S: Surface) {
  const off = document.createElement('canvas');
  off.width = S.cv.width;
  off.height = S.cv.height;
  const g = off.getContext('2d')!;
  g.setTransform(S.sx, 0, 0, S.sy, -S.a[0] * S.sx, -S.b[0] * S.sy);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const D = [0.045, 0.1, 0.165, 0.24, 0.33, 0.44];
  const w = 0.006;
  const coast = () => {
    g.beginPath();
    COAST.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
  };
  for (let i = D.length - 1; i >= 0; i--) {
    coast();
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = C.ink;
    g.globalAlpha = 0.95 - i * 0.1;
    g.lineWidth = 2 * D[i] + w;
    g.stroke();
    coast();
    g.globalCompositeOperation = 'destination-out';
    g.globalAlpha = 1;
    g.lineWidth = 2 * D[i] - w;
    g.stroke();
  }
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  landPoly().forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
  g.closePath();
  g.fill();
  S.g.save();
  S.g.setTransform(1, 0, 0, 1, 0, 0);
  S.g.drawImage(off, 0, 0);
  S.g.restore();
}
const upperLatin = (s: string) => s.replace(/[a-z]/g, (ch) => ch.toUpperCase());

function topInk(S: Surface, rows: Record<string, Row>, o: { caveat: string; title: string; tide: Tide }) {
  const r = rng(7);
  // washes: the shore, the shoal (exponent 2), the flats either side of the narrow channel
  S.fill(landPoly(), C.buff, 0.95);
  granulate(S, landPoly(), '#b99a5c', 3, 700);
  const shoalEdge: Pt[] = [
    [5.0, coastZ(5.0)],
    [5.25, -3.35],
    [5.75, -2.92],
    [6.6, -2.8],
    [7.5, -2.84],
    [8.4, -2.76],
  ];
  const shoal: Pt[] = [...shoalEdge, [8.4, coastZ(8.4)], ...COAST.filter((p) => p[0] > 5.0 && p[0] < 8.4).reverse()];
  S.fill(shoal, C.shoal, 0.95);
  granulate(S, shoal, '#7fa6b3', 4);
  for (const f of FLATS) {
    S.fill(f, C.tidal, 0.95);
    granulate(S, f, '#7d8f5c', 5, 700);
    S.stroke(f, 0.008, C.ink, [0.0005, 0.03], 0.85, true);
  }
  // the 2 contour round the shoal: dashed in sepia, its upper end being a sketch
  S.stroke(shoalEdge, 0.012, C.sepia, [0.07, 0.045]);
  waterline(S);
  S.stroke(COAST, 0.016, C.ink);
  // hachures on the shore
  {
    const g = S.g;
    g.beginPath();
    for (let i = 1; i < COAST.length; i++) {
      const [x0, z0] = COAST[i - 1];
      const [x1, z1] = COAST[i];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const tx = (x1 - x0) / len;
      const tz = (z1 - z0) / len;
      for (let t = 0; t < len; t += 0.045) {
        const x = x0 + tx * t;
        const z = z0 + tz * t;
        const l = 0.05 + r() * 0.09;
        g.moveTo(x + tz * 0.025, z - tx * 0.025);
        g.lineTo(x + tz * l, z - tx * l);
      }
    }
    g.lineWidth = 0.005;
    g.strokeStyle = C.ink;
    g.globalAlpha = 0.8;
    g.stroke();
    g.globalAlpha = 1;
  }
  const trivial = o.tide.trivialNote.split(':')[0];
  S.text('EXPONENT 0', 4.3, -4.42, 0.1, { track: 0.25, weight: 500 });
  S.text(`PD inverse, ${trivial}: trivial`, 4.3, -4.6, 0.072, { italic: true });

  // the limit of the sounded strips, and the limits between reaches
  S.stroke(
    [
      [BLOCK.x0 + 0.16, CORRIDOR.z],
      [CORRIDOR.x, CORRIDOR.z],
      [CORRIDOR.x, -0.6],
    ],
    0.008,
    C.ink,
    [0.0005, 0.05],
  );
  for (const x of [-6.2, -3.2, -0.9, 1.4]) S.line(x, CORRIDOR.z, x, BLOCK.z1 - 0.16, 0.007, C.ink, [0.1, 0.04, 0.01, 0.04]);
  for (const z of [CORRIDOR.z, -0.6]) S.line(CORRIDOR.x, z, BLOCK.x1 - 0.16, z, 0.007, C.ink, [0.1, 0.04, 0.01, 0.04]);
  const names: [string, number][] = [
    ['d2', -6.95],
    ['d3', -4.7],
    ['d4', -2.05],
    ['d5', 0.25],
    ['d6', 3.8],
  ];
  for (const [id, x] of names) if (rows[id]) S.text(upperLatin(rows[id].label), x, 3.93, 0.095, { italic: true, track: 0.18 });
  for (const id of ['pinv', 'pd3', 'pdsmall']) {
    const R = REACH[id];
    if (rows[id]) S.text(upperLatin(rows[id].label), 8.13, (R.a + R.b) / 2, 0.08, { italic: true, track: 0.12, rot: -Math.PI / 2, fit: R.b - R.a - 0.2 });
  }
  S.text('unsurveyed', -6.95, 1.9, 0.1, { italic: true, color: C.grey });

  // the traverse and its stations
  S.stroke(TRAVERSE.slice(1), 0.011, C.ink);
  TRAVERSE.forEach(([x, z], i) => {
    if (i === 0 || i === 6) return;
    triangle(S, x, z, BEACON_PT.includes(i) ? 0.085 : 0.055, 0.007);
  });
  BEACON_PT.forEach((i, k) => {
    const [x, z] = TRAVERSE[i];
    S.text(String(k + 1), x, z + (z > 3 ? 0.27 : -0.22), 0.11, { weight: 600 });
  });
  S.text('c', TRAVERSE[4][0] - 0.24, TRAVERSE[4][1], 0.13, { italic: true });
  S.text('b', TRAVERSE[8][0] + 0.24, TRAVERSE[8][1], 0.13, { italic: true });
  const legLabel = (a: number, b: number, s: string, side: number) => {
    const [x0, z0] = TRAVERSE[a];
    const [x1, z1] = TRAVERSE[b];
    const l = Math.hypot(x1 - x0, z1 - z0);
    S.text(s, (x0 + x1) / 2 + ((z1 - z0) / l) * side, (z0 + z1) / 2 - ((x1 - x0) / l) * side, 0.13, { italic: true });
  };
  legLabel(4, 5, 'R_1', -0.22);
  legLabel(5, 7, 'H', 0.3);
  legLabel(7, 8, 'R_2', -0.22);

  // soundings along the legs, and a few more across each reach
  const marks: Pt[] = TRAVERSE.slice(1);
  const put = (x: number, z: number) => {
    if (marks.some(([mx, mz]) => Math.hypot(mx - x, mz - z) < 0.16)) return;
    const id = reachAt(x, z);
    if (!id || FLATS.some((f) => inPoly([x, z], f))) return;
    const s = soundingOf(rows[id]);
    if (!s) return;
    S.text(s.t, x, z, 0.105, { italic: true, color: s.color, bar: s.bar });
    marks.push([x, z]);
  };
  for (let i = 1; i < TRAVERSE.length - 1; i++) {
    const [x0, z0] = TRAVERSE[i];
    const [x1, z1] = TRAVERSE[i + 1];
    const l = Math.hypot(x1 - x0, z1 - z0);
    let side = 1;
    for (let t = 0.16; t < l - 0.1; t += 0.3) {
      const k = t / l;
      put(x0 + (x1 - x0) * k + ((z1 - z0) / l) * 0.13 * side, z0 + (z1 - z0) * k - ((x1 - x0) / l) * 0.13 * side);
      side = -side;
    }
  }
  for (let x = -6.05; x < 8.2; x += 0.5) put(x + (r() - 0.5) * 0.2, 1.92 + (r() - 0.5) * 0.12);
  for (let z = 1.3; z > -3.6; z -= 0.45) {
    put(5.95 + (r() - 0.5) * 0.15, z + (r() - 0.5) * 0.1);
    put(8.12 - 0.3 + (r() - 0.5) * 0.1, z - 0.2);
  }

  // the inset: the planted family, as a matrix
  {
    const R = RECTS.inset;
    frame(S, R);
    S.text('THE PLANTED FAMILY', (R.x0 + R.x1) / 2, R.z0 + 0.22, 0.095, { track: 0.18, weight: 500 });
    const cell = 0.4;
    const gx = R.x0 + 0.38;
    const gz = R.z0 + 0.5;
    const M: Record<string, string> = { '0,1': 'R_1', '1,0': 'R_1^T', '1,2': 'H', '2,1': 'H', '2,3': 'R_2', '3,2': 'R_2^T' };
    for (let i = 0; i < 4; i++) {
      S.text(String(i + 1), gx - 0.17, gz + (i + 0.5) * cell, 0.07, { color: C.grey });
      S.text(String(i + 1), gx + (i + 0.5) * cell, gz - 0.14, 0.07, { color: C.grey });
      for (let j = 0; j < 4; j++) {
        const m = M[`${i},${j}`];
        S.text(m ?? '0', gx + (j + 0.5) * cell, gz + (i + 0.5) * cell, m ? 0.12 : 0.08, { italic: !!m, color: m ? C.ink : C.grey });
      }
    }
    for (const [x, s] of [
      [gx - 0.04, 1],
      [gx + 4 * cell + 0.04, -1],
    ] as Pt[]) {
      S.stroke(
        [
          [x + s * 0.06, gz - 0.02],
          [x, gz - 0.02],
          [x, gz + 4 * cell + 0.02],
          [x + s * 0.06, gz + 4 * cell + 0.02],
        ],
        0.008,
        C.ink,
      );
    }
    // the one walk of length 3: block 1 to 2 to 3 to 4
    const ctr = (i: number, j: number): Pt => [gx + (j + 0.5) * cell, gz + (i + 0.5) * cell];
    const walk = [ctr(0, 1), ctr(1, 2), ctr(2, 3)];
    for (const [x, z] of walk) {
      S.g.beginPath();
      S.g.ellipse(x, z, 0.17, 0.15, 0, 0, Math.PI * 2);
      S.g.lineWidth = 0.007;
      S.g.strokeStyle = C.ink;
      S.g.stroke();
    }
    for (let k = 0; k < 2; k++) {
      const [a, b] = [walk[k], walk[k + 1]];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / d;
      const uz = (b[1] - a[1]) / d;
      S.line(a[0] + ux * 0.2, a[1] + uz * 0.2, b[0] - ux * 0.2, b[1] - uz * 0.2, 0.008, C.ink);
    }
    const tx = gx + 4 * cell + 0.22;
    const tw = R.x1 - tx - 0.1;
    S.text('c = (u, 0, 0, 0)', tx, gz + 0.3, 0.08, { italic: true, align: 'left', fit: tw });
    S.text('b = (0, 0, 0, u)', tx, gz + 0.55, 0.08, { italic: true, align: 'left', fit: tw });
    S.text('H: Walsh–Hadamard', tx, gz + 0.95, 0.075, { italic: true, align: 'left', fit: tw });
    const cx = (R.x0 + R.x1) / 2;
    S.text('only the signs in R_1 and R_2 are hidden', cx, gz + 4 * cell + 0.24, 0.078, { italic: true, fit: R.x1 - R.x0 - 0.3 });
    S.text('one walk of length 3: 1 → 2 → 3 → 4', cx, gz + 4 * cell + 0.44, 0.078, { italic: true, fit: R.x1 - R.x0 - 0.3 });
  }

  // the legend
  {
    const R = RECTS.legend;
    frame(S, R);
    const cx = (R.x0 + R.x1) / 2;
    S.text('LEGEND', cx, R.z0 + 0.24, 0.1, { track: 0.3, weight: 500 });
    S.text('soundings in powers of ρ = ‖A‖_F / ‖A‖', cx, R.z0 + 0.46, 0.078, { italic: true, fit: R.x1 - R.x0 - 0.3 });
    const sx = R.x0 + 0.25;
    const tx = R.x0 + 0.9;
    const tw = R.x1 - tx - 0.12;
    const row = (i: number) => R.z0 + 0.8 + i * 0.355;
    S.line(sx, row(0), sx + 0.5, row(0), 0.017, C.ink);
    S.text('proved (P): engraved solid', tx, row(0), 0.082, { align: 'left', fit: tw });
    S.line(sx, row(1), sx + 0.5, row(1), 0.014, C.sepia, [0.07, 0.045]);
    S.text('sketch (S): dashed, in sepia', tx, row(1), 0.082, { align: 'left', fit: tw });
    S.text('unsurveyed', sx + 0.25, row(2), 0.07, { italic: true, color: C.grey, fit: 0.55 });
    S.text('open (O): left blank', tx, row(2), 0.082, { align: 'left', fit: tw });
    S.text('3', sx + 0.25, row(3), 0.105, { italic: true, bar: true });
    S.text('no bottom found above ρ^3: a lower bound', tx, row(3), 0.082, { align: 'left', fit: tw });
    S.fill(S.box(sx, row(4) - 0.08, sx + 0.5, row(4) + 0.08), C.tidal);
    S.text('exponent 3 only between two precisions', tx, row(4), 0.082, { align: 'left', fit: tw });
    S.fill(S.box(sx, row(5) - 0.08, sx + 0.5, row(5) + 0.08), C.magenta);
    S.text('the quantum side, and cautions', tx, row(5), 0.082, { align: 'left', fit: tw });
  }

  // the title
  {
    const R = RECTS.title;
    frame(S, R);
    S.stroke(S.box(R.x0 + 0.12, R.z0 + 0.12, R.x1 - 0.12, R.z1 - 0.12), 0.01, C.ink, [], 1, true);
    for (const [x, z] of [
      [R.x0 + 0.12, R.z0 + 0.12],
      [R.x1 - 0.12, R.z0 + 0.12],
      [R.x1 - 0.12, R.z1 - 0.12],
      [R.x0 + 0.12, R.z1 - 0.12],
    ] as Pt[])
      S.fill(S.box(x - 0.045, z - 0.045, x + 0.045, z + 0.045), C.ink);
    const cx = (R.x0 + R.x1) / 2;
    const k = o.title.indexOf(' for ');
    const main = k > 0 ? o.title.slice(0, k) : o.title;
    const sub = k > 0 ? o.title.slice(k + 1) : '';
    S.text(upperLatin(main), cx, R.z0 + 0.72, 0.3, { track: 0.12, weight: 500, fit: R.x1 - R.x0 - 0.6 });
    if (sub) S.text(sub, cx, R.z0 + 1.12, 0.12, { italic: true, fit: R.x1 - R.x0 - 0.6 });
    S.line(cx - 1.2, R.z0 + 1.38, cx + 1.2, R.z0 + 1.38, 0.007, C.ink);
    S.text('Classical cost, worst case. Soundings in powers of ρ = ‖A‖_F / ‖A‖', cx, R.z0 + 1.62, 0.085, { fit: R.x1 - R.x0 - 0.6 });
    S.text('Manuscript', cx, R.z0 + 1.92, 0.08, { italic: true, color: C.sepia });
  }

  // the caution, in magenta
  {
    const R = RECTS.caution;
    frame(S, R, C.magenta);
    S.text('CAUTION', (R.x0 + R.x1) / 2, R.z0 + 0.25, 0.11, { track: 0.3, weight: 600, color: C.magenta });
    const lines = S.wrap(o.caveat, R.x1 - R.x0 - 0.36, 0.085, true);
    lines.slice(0, 6).forEach((l, i) => S.text(l, (R.x0 + R.x1) / 2, R.z0 + 0.52 + i * 0.19, 0.085, { italic: true, color: C.magenta }));
  }

  // the neatline: a ruled border with a graduated band
  const { x0, x1, z0, z1 } = BLOCK;
  S.stroke(S.box(x0 + 0.04, z0 + 0.04, x1 - 0.04, z1 - 0.04), 0.012, C.ink, [], 1, true);
  S.stroke(S.box(x0 + 0.14, z0 + 0.14, x1 - 0.14, z1 - 0.14), 0.006, C.ink, [], 1, true);
  for (let x = x0 + 0.14, k = 0; x < x1 - 0.14; x += 0.5, k++) {
    if (k % 2) continue;
    S.fill(S.box(x, z0 + 0.04, Math.min(x + 0.5, x1 - 0.14), z0 + 0.14), C.ink);
    S.fill(S.box(x, z1 - 0.14, Math.min(x + 0.5, x1 - 0.14), z1 - 0.04), C.ink);
  }
  for (let z = z0 + 0.14, k = 0; z < z1 - 0.14; z += 0.5, k++) {
    if (k % 2) continue;
    S.fill(S.box(x0 + 0.04, z, x0 + 0.14, Math.min(z + 0.5, z1 - 0.14)), C.ink);
    S.fill(S.box(x1 - 0.14, z, x1 - 0.04, Math.min(z + 0.5, z1 - 0.14)), C.ink);
  }
}

/**
 * Trace an inked sheet into a pencil one: every line kept, in graphite and lighter; the washes, which
 * are put on after the engraving, left out.
 */
function trace(S: Surface, ink: HTMLCanvasElement, k = 0.8) {
  const g = S.g;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(ink, 0, 0, S.cv.width, S.cv.height);
  const img = g.getImageData(0, 0, S.cv.width, S.cv.height);
  const d = img.data;
  const pr = 243;
  const pg = 239;
  const pb = 228;
  const PL = 0.3 * pr + 0.55 * pg + 0.15 * pb;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.3 * d[i] + 0.55 * d[i + 1] + 0.15 * d[i + 2];
    let t = Math.min(1, Math.max(0, (PL - lum) / 170));
    t = t < 0.16 ? 0 : Math.min(1, (t - 0.16) / 0.6);
    t *= k;
    d[i] = pr + (110 - pr) * t;
    d[i + 1] = pg + (106 - pg) * t;
    d[i + 2] = pb + (99 - pb) * t;
  }
  g.putImageData(img, 0, 0);
  g.restore();
}

function topPencil(S: Surface) {
  const { x0, x1, z0, z1 } = BLOCK;
  // the engraver's squaring-up grid, under the traced drawing
  const g = S.g;
  g.save();
  g.globalCompositeOperation = 'multiply';
  for (let x = Math.ceil(x0); x <= x1; x++) S.line(x, z0, x, z1, 0.005, C.graphite, [], 0.14);
  for (let z = Math.ceil(z0); z <= z1; z++) S.line(x0, z, x1, z, 0.005, C.graphite, [], 0.14);
  g.restore();
}

// ---- the far coast -------------------------------------------------------------------------------------
function isleTop(S: Surface, ink: boolean, caution: string) {
  const { x0, x1, z0, z1 } = ISLE;
  if (!ink) {
    S.pen(S.box(x0 + 0.08, z0 + 0.08, x1 - 0.08, z1 - 0.08), 0.01, 0.6, true, 9);
    return;
  }
  S.fill(S.box(x0, z0, x1, z1), C.shoal, 0.9);
  granulate(S, S.box(x0, z0, x1, z1), '#7fa6b3', 11);
  S.stroke(S.box(x0 + 0.05, z0 + 0.05, x1 - 0.05, z1 - 0.05), 0.014, C.magenta, [], 1, true);
  S.stroke(S.box(x0 + 0.14, z0 + 0.14, x1 - 0.14, z1 - 0.14), 0.005, C.magenta, [0.06, 0.04], 1, true);
  const cx = (x0 + x1) / 2;
  const w = x1 - x0 - 0.5;
  S.text('QUANTUM', cx, z0 + 0.5, 0.2, { track: 0.3, weight: 600, color: C.magenta, fit: w });
  S.text('degree 3, exact block-encoding assumed', cx, z0 + 0.8, 0.095, { italic: true, color: C.magenta, fit: w });
  for (let i = 0; i < 5; i++) S.text('1', x0 + 0.55 + i * 0.52, z0 + 1.17 + (i % 2) * 0.12, 0.15, { italic: true, color: C.magenta });
  S.line(x0 + 0.4, z0 + 1.5, x1 - 0.4, z0 + 1.5, 0.006, C.magenta);
  S.fill(S.box(x0 + 0.3, z0 + 1.62, x1 - 0.3, z1 - 0.25), C.paper, 0.9);
  S.text('CAUTION', cx, z0 + 1.82, 0.1, { track: 0.3, weight: 600, color: C.magenta });
  const lines = S.wrap(caution, w - 0.1, 0.078, true);
  lines.slice(0, 6).forEach((l, i) => S.text(l, cx, z0 + 2.04 + i * 0.165, 0.078, { italic: true, color: C.magenta }));
}
function isleSection(S: Surface, u0: number, u1: number) {
  const c: Col = { u0, u1, lo: null, hi: 1, loS: 'O', hiS: 'P', label: 'Quantum, degree 3', window: 'exact block-encoding assumed', mag: true };
  column(S, c, 31);
  S.line(Math.min(u0, u1), FOOT, Math.max(u0, u1), FOOT, 0.009, C.magenta);
  S.stroke(S.box(Math.min(u0, u1) + 0.01, -0.006, Math.max(u0, u1) - 0.01, BLOCK.y0 + 0.008), 0.014, C.magenta, [], 1, true);
}

// ---- the left face: the chart's scale, printed before the survey -----------------------------------------
function leftFace(S: Surface) {
  const { z0, z1 } = BLOCK;
  const mid = (z0 + z1) / 2 - 0.4;
  // the staff at the front edge: a block every tenth of a power, the powers numbered
  const sx0 = z1 - 0.3;
  const sx1 = z1 - 0.16;
  for (let k = 0; k < 40; k++) {
    const pts = S.box(sx0, -k * EXP * 0.1, k % 10 === 0 ? sx0 - 0.08 : sx1 - 0.02, -(k + 1) * EXP * 0.1);
    if (k % 2 === 0) S.fill(S.box(sx0, -k * EXP * 0.1, sx1, -(k + 1) * EXP * 0.1), C.ink);
    else S.stroke(pts.slice(0, 2), 0.004, C.ink);
  }
  S.stroke(S.box(sx0, 0, sx1, -4 * EXP), 0.006, C.ink, [], 1, true);
  ['1', 'ρ', 'ρ^2', 'ρ^3', 'ρ^4'].forEach((l, e) => {
    if (e > 0) S.line(z0 + 0.25, -e * EXP, sx0 - 0.08, -e * EXP, 0.005, C.ink, [0.08, 0.06], 0.55);
    S.text(l, sx0 - 0.14, e === 0 ? -0.17 : -e * EXP - 0.15, 0.26, { italic: true, align: 'right' });
  });
  // the title of the scale, as a chart's margin note
  S.text('DEPTH IS COST', mid, -1.55, 0.44, { track: 0.2, weight: 500 });
  S.line(mid - 2.2, -1.9, mid + 2.2, -1.9, 0.008, C.ink);
  S.text('soundings in powers of ρ = ‖A‖_F / ‖A‖', mid, -2.18, 0.17, { italic: true });
  S.text('the deeper, the costlier', mid, -2.46, 0.14, { italic: true, color: C.sepia });
  S.line(z0 + 0.1, FOOT, z1 - 0.1, FOOT, 0.009, C.ink);
  S.text('Classical sample-and-query cost, worst case', mid, -4.17, 0.11, { italic: true });
  S.stroke(S.box(z0 + 0.03, -0.012, z1 - 0.03, BLOCK.y0 + 0.012), 0.016, C.ink, [], 1, true);
}

// ---- the tide board (PD inverse, kappa = 3): the precision on a log scale, foot to head -------------------
function drawBoard(t: Tide, fam: string) {
  const W = 256;
  const H = Math.round((W * BOARD.h) / BOARD.w);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  g.fillStyle = C.paper;
  g.fillRect(0, 0, W, H);
  const y = (lg: number) => H * (1 - (lg - BOARD.lo) / (BOARD.hi - BOARD.lo));
  const L = Math.log10;
  const w0 = y(L(t.window[0]));
  const w1 = y(L(t.window[1]));
  const a1 = y(L(t.above.to));
  const tr = y(L(t.trivialFrom));
  const bx = 92;
  g.fillStyle = C.tidal;
  g.fillRect(bx, w1, W - bx - 10, w0 - w1);
  g.fillStyle = C.buff;
  g.fillRect(bx, 10, W - bx - 10, tr - 10);
  const txt = (s: string, x: number, yy: number, px: number, italic = false, color = C.ink, align: CanvasTextAlign = 'center') => {
    g.font = `${italic ? 'italic ' : ''}400 ${px}px ${fam}`;
    g.fillStyle = color;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillText(s, x, yy);
  };
  const mid = (bx + W - 10) / 2;
  txt('3', mid, (w0 + w1) / 2, 54);
  txt(t.above.bracket, mid, (w1 + a1) / 2, 34, true, C.sepia);
  txt(t.below.bracket, mid, (w0 + H) / 2, 34, true, C.sepia);
  txt('0', mid, (tr + 10) / 2, 40);
  g.strokeStyle = C.ink;
  g.lineWidth = 2;
  const edges: [number, string][] = [
    [w0, String(t.window[0])],
    [w1, String(t.window[1])],
    [a1, String(t.above.to)],
    [tr, String(t.trivialFrom)],
  ];
  for (const [yy, s] of edges) {
    g.beginPath();
    g.moveTo(bx, yy);
    g.lineTo(W - 10, yy);
    g.stroke();
    txt(s, W - 16, yy + (yy === w0 ? 15 : -15), 21, true, C.ink, 'right');
  }
  // the staff's graduation: a block every tenth of a decade, the decades numbered
  for (let k = 0; BOARD.lo + k * 0.1 < BOARD.hi - 1e-6; k++) {
    if (k % 2) continue;
    const ya = y(BOARD.lo + (k + 1) * 0.1);
    const yb = y(BOARD.lo + k * 0.1);
    g.fillStyle = C.ink;
    g.fillRect(14, ya, k % 10 === 0 ? 44 : 30, yb - ya);
  }
  const dec = ['10⁻³', '10⁻²', '10⁻¹', '1'];
  dec.forEach((s, i) => txt(s, 62, y(-3 + i) - (i === 0 ? 16 : 0), 22, false, C.ink, 'left'));
  txt('ε', 36, 26, 30, true);
  txt(`κ = ${t.kappa}`, mid, H - 20, 24, true);
  g.lineWidth = 6;
  g.strokeRect(3, 3, W - 6, H - 6);
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(bx - 6, 10);
  g.lineTo(bx - 6, H - 10);
  g.stroke();
  return cv;
}

// ---- all of it -----------------------------------------------------------------------------------------
export interface Pair {
  ink: HTMLCanvasElement;
  pencil: HTMLCanvasElement;
}
export interface Charts {
  top: Pair;
  front: Pair;
  end: Pair;
  isleTop: Pair;
  isleFront: Pair;
  isleEnd: Pair;
  left: HTMLCanvasElement;
  board: HTMLCanvasElement;
}

async function loadFont() {
  // The chart is lettered in the paper world's face (set on .jr.paper), not the site's.
  const host = document.querySelector('.jr.paper') ?? document.documentElement;
  const fam = getComputedStyle(host).getPropertyValue('--font-body').trim() || 'Georgia, serif';
  try {
    // The sample text includes rho and the norm bar so the Greek face and the symbol fallback
    // (separate files) are fetched before drawing.
    await Promise.all(['400', 'italic 400', '500', '600', 'italic 300'].map((s) => document.fonts.load(`${s} 32px ${fam}`, 'Aaρ‖1')));
  } catch {
    /* the fallback serif will do */
  }
  return fam;
}

export async function drawCharts(o: { rows: Row[]; tide: Tide; caution: string; caveat: string; title: string; ppu: number }): Promise<Charts> {
  const fam = await loadFont();
  const rows = Object.fromEntries(o.rows.map((r) => [r.id, r])) as Record<string, Row>;
  const P = o.ppu;
  const Q = Math.round(o.ppu * 0.5);
  const { x0, x1, z0, z1, y0 } = BLOCK;

  const top = new Surface(P, [x0, x1], [z0, z1], fam);
  const topP = new Surface(Q, [x0, x1], [z0, z1], fam);
  topInk(top, rows, o);
  trace(topP, top.cv);
  topPencil(topP);

  // the front section: the polynomial degrees, then k >= 6 step by step to the corner
  const col = (id: string, extra: Partial<Col> = {}): Col | null => {
    const r = rows[id];
    if (!r) return null;
    const R = REACH[id];
    return { u0: R.a, u1: R.b, lo: r.lo, hi: r.hi, loS: r.loStatus, hiS: r.hiStatus, below: r.hiBelow, label: r.label, window: r.window, ...extra };
  };
  const d5 = rows.d5;
  const frontCols: Col[] = [
    col('d2'),
    col('d3'),
    col('d4'),
    col('d5', { hi: d5 ? 10 / 3 : 0, open: 'open' }),
    ...D6.ks.map(
      (k, i): Col => ({
        u0: D6.x0 + i * D6.w,
        u1: D6.x0 + (i + 1) * D6.w,
        lo: 3,
        hi: ceilK(k),
        loS: rows.d6?.loStatus ?? 'P',
        hiS: rows.d6?.hiStatus ?? 'P',
        label: `k = ${k}`,
        narrow: true,
      }),
    ),
    { ...col('d6')!, u0: D6.end, u1: x1, hi: 4, below: true, open: 'ceiling 4 − 2/⌈k/2⌉' },
  ].filter(Boolean) as Col[];
  const end = new Surface(P, [z1, z0], [0, y0], fam);
  const endP = new Surface(Q, [z1, z0], [0, y0], fam);
  const front = new Surface(P, [x0, x1], [0, y0], fam);
  const frontP = new Surface(Q, [x0, x1], [0, y0], fam);
  frontCols.forEach((c, i) => column(front, c, 40 + i));
  sectionFrame(front, x0, x1);
  depthScale(front);
  trace(frontP, front.cv, 0.62);

  // the end section: k >= 6 carried round the corner, then the inverses, then the shore
  const tideNote = o.tide.trivialNote.split(':')[0];
  const endCols: Col[] = [
    { u0: CORRIDOR.z, u1: z1, lo: 3, hi: 4, loS: 'P', hiS: 'P', below: true, label: 'k ≥ 6, continued', open: 'ceiling 4 − 2/⌈k/2⌉' },
    col('pinv', { open: '< 4' }),
    col('pd3', { tint: C.tidal }),
    col('pdsmall', { tint: C.shoal }),
    { u0: z0, u1: LAND_Z, lo: 0, hi: 0, loS: 'P', hiS: 'P', label: 'Exponent 0', window: tideNote, land: true },
  ].filter(Boolean) as Col[];
  endCols.forEach((c, i) => column(end, c, 60 + i));
  sectionFrame(end, z0, z1);
  trace(endP, end.cv, 0.62);

  const left = new Surface(P, [z0, z1], [0, y0], fam);
  leftFace(left);

  const iT = new Surface(P, [ISLE.x0, ISLE.x1], [ISLE.z0, ISLE.z1], fam);
  const iTP = new Surface(Q, [ISLE.x0, ISLE.x1], [ISLE.z0, ISLE.z1], fam);
  isleTop(iT, true, o.caution);
  trace(iTP, iT.cv, 0.6);
  isleTop(iTP, false, o.caution);
  const iF = new Surface(P, [ISLE.x0, ISLE.x1], [0, y0], fam);
  const iFP = new Surface(Q, [ISLE.x0, ISLE.x1], [0, y0], fam);
  isleSection(iF, ISLE.x0, ISLE.x1);
  trace(iFP, iF.cv, 0.6);
  const iE = new Surface(P, [ISLE.z1, ISLE.z0], [0, y0], fam);
  const iEP = new Surface(Q, [ISLE.z1, ISLE.z0], [0, y0], fam);
  isleSection(iE, ISLE.z0, ISLE.z1);
  trace(iEP, iE.cv, 0.6);

  return {
    top: { ink: top.cv, pencil: topP.cv },
    front: { ink: front.cv, pencil: frontP.cv },
    end: { ink: end.cv, pencil: endP.cv },
    isleTop: { ink: iT.cv, pencil: iTP.cv },
    isleFront: { ink: iF.cv, pencil: iFP.cv },
    isleEnd: { ink: iE.cv, pencil: iEP.cv },
    left: left.cv,
    board: drawBoard(o.tide, fam),
  };
}
