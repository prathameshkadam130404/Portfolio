/**
 * Painted maps for the Night Studio (docs/3D-JOURNEYS.md section 18.5), made on a canvas at load.
 *
 * Each kind of surface gets three maps from one set of brush strokes: how it looks in the light (lit),
 * how it looks turned away from the light (shade: cool, saturated, never black) and a control map
 * (R: terminator bias, G: kicker mask, B: gloss). The strokes are dry-brush: several bristles each, ends
 * uneven, slightly bent. Box faces get painted bevels along their borders. This replaces a Blender bake:
 * the studio's objects are simple solids, and painting in code keeps the download at zero.
 *
 * Also here: the newspaper page's word map (words, their weight, entity rings) and its spread halo.
 */
import * as THREE from 'three';

export type Kind = 'wood' | 'slate' | 'paper' | 'card' | 'brass' | 'enamel' | 'floor';
export type Maps = { lit: THREE.Texture; shade: THREE.Texture; ctrl: THREE.Texture };

interface Recipe {
  lit: string[];
  shade: string[];
  bevelLit: string;
  bevelShade: string;
  angle: number;
  jit: number;
  len: [number, number];
  wid: [number, number];
  dabs: number;
  gloss: number;
  bevel: number;
  tile?: boolean;
  seams?: number;
  size?: number;
}

const RECIPES: Record<Kind, Recipe> = {
  wood: {
    lit: ['#6e4b35', '#7f5a3f', '#8d6646', '#5d3e2c', '#a27650'],
    shade: ['#2d2442', '#372b50', '#41315c', '#251d38', '#4a3a6e'],
    bevelLit: '#c99560',
    bevelShade: '#5e4d8c',
    angle: 0,
    jit: 0.08,
    len: [70, 210],
    wid: [8, 22],
    dabs: 460,
    gloss: 0.25,
    bevel: 0.05,
  },
  slate: {
    lit: ['#2b2c35', '#31333e', '#383a47', '#26272f', '#454857'],
    shade: ['#14131d', '#191826', '#1e1c2d', '#121119', '#24223a'],
    bevelLit: '#5d6175',
    bevelShade: '#2e2c48',
    angle: 0.6,
    jit: 1.4,
    len: [30, 120],
    wid: [12, 34],
    dabs: 380,
    gloss: 0.08,
    bevel: 0.025,
  },
  paper: {
    lit: ['#d3c9b1', '#ddd3bc', '#c4b99f', '#e6dec9', '#b9ad92'],
    shade: ['#3e3a5e', '#46426c', '#383455', '#4d4877', '#332f4e'],
    bevelLit: '#f2ead6',
    bevelShade: '#5e5990',
    angle: 1.2,
    jit: 0.5,
    len: [40, 140],
    wid: [10, 26],
    dabs: 360,
    gloss: 0.12,
    bevel: 0.02,
  },
  card: {
    lit: ['#e2d6b8', '#d6c8a6', '#ecdfc4', '#cbbd9b', '#f1e6cc'],
    shade: ['#3c3662', '#453e6e', '#352f58', '#4c4479', '#2f2a4d'],
    bevelLit: '#fff3d8',
    bevelShade: '#61589a',
    angle: 0.9,
    jit: 0.6,
    len: [30, 110],
    wid: [10, 24],
    dabs: 260,
    gloss: 0.15,
    bevel: 0.06,
    size: 256,
  },
  brass: {
    lit: ['#a8823f', '#bf9750', '#8a6a33', '#d4ad66', '#9b7638'],
    shade: ['#3b2f4f', '#30283f', '#46385a', '#2a2238', '#524268'],
    bevelLit: '#f4d38c',
    bevelShade: '#6d5d90',
    angle: 0,
    jit: 0.1,
    len: [30, 120],
    wid: [6, 16],
    dabs: 300,
    gloss: 0.85,
    bevel: 0.12,
    size: 256,
  },
  enamel: {
    lit: ['#2f4b46', '#36574f', '#29403c', '#3f6259', '#467066'],
    shade: ['#18182b', '#1d1c33', '#16152a', '#23213d', '#272448'],
    bevelLit: '#7aa696',
    bevelShade: '#38345f',
    angle: 0.3,
    jit: 0.6,
    len: [30, 100],
    wid: [8, 20],
    dabs: 280,
    gloss: 0.6,
    bevel: 0.08,
    size: 256,
  },
  floor: {
    lit: ['#3b2c23', '#45332a', '#4f3b2f', '#332620', '#5a4433'],
    shade: ['#16131e', '#1a1624', '#1f1a2b', '#13111a', '#241e33'],
    bevelLit: '#6a5040',
    bevelShade: '#2a2338',
    angle: 0,
    jit: 0.05,
    len: [90, 260],
    wid: [10, 28],
    dabs: 620,
    gloss: 0.2,
    bevel: 0,
    tile: true,
    seams: 5,
  },
};

/** Deterministic random numbers (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Stroke {
  x: number;
  y: number;
  ang: number;
  len: number;
  wid: number;
  ci: number; // palette index
  alpha: number;
  r: number; // control: terminator bias
  bevel: boolean;
  seed: number;
}

function planStrokes(rc: Recipe, size: number, rnd: () => number): Stroke[] {
  const out: Stroke[] = [];
  const n = rc.dabs;
  for (let i = 0; i < n; i++) {
    // big broad strokes first, then smaller, brighter ones on top
    const late = i / n;
    const scale = 1 - 0.45 * late;
    out.push({
      x: rnd() * size,
      y: rnd() * size,
      ang: rc.angle + (rnd() - 0.5) * 2 * rc.jit,
      len: (rc.len[0] + rnd() * (rc.len[1] - rc.len[0])) * scale * (size / 512),
      wid: (rc.wid[0] + rnd() * (rc.wid[1] - rc.wid[0])) * scale * (size / 512),
      ci: Math.min(rc.lit.length - 1, Math.floor(rnd() * rc.lit.length)),
      alpha: 0.18 + 0.3 * late + rnd() * 0.12,
      r: 0.2 + rnd() * 0.6,
      bevel: false,
      seed: (rnd() * 1e9) | 0,
    });
  }
  if (rc.bevel > 0) {
    // painted bevels: short strokes running along each border of the face
    const bw = rc.bevel * size;
    const per = 26;
    for (let side = 0; side < 4; side++) {
      for (let k = 0; k < per; k++) {
        const along = ((k + rnd() * 0.6) / per) * size;
        const inset = bw * (0.3 + 0.4 * rnd());
        const horiz = side < 2;
        const x = horiz ? along : side === 2 ? inset : size - inset;
        const y = horiz ? (side === 0 ? inset : size - inset) : along;
        out.push({
          x,
          y,
          ang: (horiz ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.12,
          len: (size / per) * (1.4 + rnd()),
          wid: bw * (0.6 + 0.4 * rnd()),
          ci: 0,
          alpha: 0.55 + rnd() * 0.25,
          r: 0.55 + rnd() * 0.3,
          bevel: true,
          seed: (rnd() * 1e9) | 0,
        });
      }
    }
  }
  return out;
}

/** One dry-brush stroke: bristles of uneven length, the whole stroke bent a little. */
function brush(ctx: CanvasRenderingContext2D, s: Stroke, color: string, alphaK: number, size: number, tile: boolean) {
  const rnd = rng(s.seed);
  const bristles = 4 + Math.floor(rnd() * 3);
  const cx = Math.cos(s.ang);
  const sy = Math.sin(s.ang);
  const nx = -sy;
  const ny = cx;
  const bend = (rnd() - 0.5) * s.wid * 0.8;
  const offs = tile ? [-size, 0, size] : [0];
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  for (let b = 0; b < bristles; b++) {
    const off = (b / (bristles - 1) - 0.5) * s.wid;
    const l0 = (-s.len / 2) * (0.65 + 0.35 * rnd());
    const l1 = (s.len / 2) * (0.65 + 0.35 * rnd());
    ctx.globalAlpha = Math.min(1, s.alpha * alphaK * (0.55 + 0.45 * rnd()));
    ctx.lineWidth = (s.wid / bristles) * (1.3 + rnd() * 0.9);
    for (const ox of offs) {
      for (const oy of offs) {
        const x = s.x + ox;
        const y = s.y + oy;
        if (tile && (x < -s.len || x > size + s.len || y < -s.len || y > size + s.len)) continue;
        ctx.beginPath();
        ctx.moveTo(x + cx * l0 + nx * off, y + sy * l0 + ny * off);
        ctx.quadraticCurveTo(x + nx * (off + bend), y + ny * (off + bend), x + cx * l1 + nx * off, y + sy * l1 + ny * off);
        ctx.stroke();
      }
    }
  }
}

function canvas(size: number) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  return cv;
}
function tex(cv: HTMLCanvasElement, srgb: boolean, tile: boolean) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.wrapS = t.wrapT = tile ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/** The three painted maps for one kind of surface. */
export function paintMaps(kind: Kind, seed = 1): Maps {
  const rc = RECIPES[kind];
  const size = rc.size ?? 512;
  const tile = !!rc.tile;
  const strokes = planStrokes(rc, size, rng(seed * 977 + kind.length * 31));
  const paint = (pal: string[], bevelCol: string) => {
    const cv = canvas(size);
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = pal[0];
    ctx.fillRect(0, 0, size, size);
    for (const s of strokes) brush(ctx, s, s.bevel ? bevelCol : pal[s.ci], 1, size, tile);
    if (rc.seams) {
      // plank seams: thin dark lines, a little broken
      const r2 = rng(seed + 5);
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = '#0e0b12';
      for (let k = 0; k < rc.seams; k++) {
        const y = ((k + 0.5) / rc.seams) * size;
        ctx.lineWidth = 2 + r2() * 1.5;
        ctx.beginPath();
        for (let x = 0; x <= size; x += 32) ctx.lineTo(x, y + (r2() - 0.5) * 2.5);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    return cv;
  };
  const litCv = paint(rc.lit, rc.bevelLit);
  const shadeCv = paint(rc.shade, rc.bevelShade);
  // control: R terminator bias per stroke, G kicker mask, B gloss
  const ctrlCv = canvas(size);
  const cx = ctrlCv.getContext('2d')!;
  cx.fillStyle = `rgb(128, 190, ${Math.round(rc.gloss * 120)})`;
  cx.fillRect(0, 0, size, size);
  const r3 = rng(seed + 11);
  for (const s of strokes) {
    const gloss = rc.gloss * (s.bevel ? 1 : 0.5 + 0.7 * r3());
    brush(cx, s, `rgb(${Math.round(s.r * 255)}, ${s.bevel ? 255 : 170 + Math.round(r3() * 60)}, ${Math.round(Math.min(1, gloss) * 255)})`, 1.4, size, tile);
  }
  return { lit: tex(litCv, true, tile), shade: tex(shadeCv, true, tile), ctrl: tex(ctrlCv, false, tile) };
}

// ---- the newspaper page ------------------------------------------------------------------------------
export interface Page {
  /** r: word, g: weight (TF-IDF, as drawn), b: entity ring. */
  emit: THREE.Texture;
  /** The lit words' weight, spread: the halo on the page. */
  halo: THREE.Texture;
  /** Where the entity rings are, in page uv (for tags). */
  entities: [number, number][];
  /** The strongest word's uv (for a tag). */
  top: [number, number];
}

/** A page of greeked type: masthead, headline, three columns; weights mostly low, a few high. */
export function pageMaps(seed = 3, W = 384, H = 524): Page {
  const rnd = rng(seed);
  const word = new Float32Array(W * H);
  const weight = new Float32Array(W * H);
  const ring = new Float32Array(W * H);
  type Rect = { x: number; y: number; w: number; h: number; wt: number; ent: boolean };
  const rects: Rect[] = [];
  const line = (x0: number, x1: number, y: number, h: number, minW: number, maxW: number, gap: number, ents: number) => {
    let x = x0;
    while (x < x1 - minW) {
      const w = Math.min(x1 - x, minW + rnd() * (maxW - minW));
      const r = rnd();
      // TF-IDF, as drawn: most words weigh little, a few weigh a lot
      const wt = r < 0.72 ? rnd() * 0.25 : r < 0.92 ? 0.3 + rnd() * 0.35 : 0.65 + rnd() * 0.35;
      rects.push({ x, y, w, h, wt, ent: rnd() < ents });
      x += w + gap;
    }
  };
  const M = 18;
  // masthead and rule
  line(M + 40, W - M - 40, 18, 16, 60, 110, 10, 0);
  // headline: two lines of large words
  line(M, W - M, 58, 11, 30, 70, 7, 0.08);
  line(M, W - M - 80, 76, 11, 30, 70, 7, 0.08);
  // three columns of body type; a picture box in the right two columns
  const colW = (W - 2 * M - 2 * 12) / 3;
  for (let c = 0; c < 3; c++) {
    const x0 = M + c * (colW + 12);
    let y = 104;
    while (y < H - 22) {
      if (c > 0 && y > 110 && y < 190) {
        y += 9;
        continue;
      }
      const end = rnd() < 0.12 ? x0 + colW * (0.3 + rnd() * 0.5) : x0 + colW;
      line(x0, end, y, 4, 8, 26, 4, 0.035);
      y += rnd() < 0.08 ? 15 : 9;
    }
  }
  for (const r of rects) {
    for (let y = r.y; y < r.y + r.h && y < H; y++) {
      for (let x = Math.floor(r.x); x < r.x + r.w && x < W; x++) {
        const i = y * W + x;
        word[i] = 1;
        weight[i] = r.wt;
      }
    }
  }
  // entity rings: a hand-drawn ellipse round the word
  const entities: [number, number][] = [];
  for (const r of rects) {
    if (!r.ent) continue;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const rx = r.w / 2 + 5;
    const ry = r.h / 2 + 4;
    entities.push([cx / W, 1 - cy / H]);
    for (let y = Math.floor(cy - ry - 3); y <= cy + ry + 3; y++) {
      for (let x = Math.floor(cx - rx - 3); x <= cx + rx + 3; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const e = Math.hypot((x - cx) / rx, (y - cy) / ry);
        const ang = Math.atan2(y - cy, x - cx);
        if (Math.abs(e - 1) < 1.3 / Math.min(rx, ry) + 0.04 && ang > -2.7) ring[y * W + x] = 1; // left open, as drawn
      }
    }
  }
  let top: [number, number] = [0.5, 0.5];
  let best = 0;
  for (const r of rects) {
    if (r.wt > best && r.h <= 5) {
      best = r.wt;
      top = [(r.x + r.w / 2) / W, 1 - (r.y + r.h / 2) / H];
    }
  }
  const emitData = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const o = ((H - 1 - y) * W + x) * 4; // flip: uv.y up
      emitData[o] = word[i] * 255;
      emitData[o + 1] = Math.round(weight[i] * 255);
      emitData[o + 2] = ring[i] * 255;
      emitData[o + 3] = 255;
    }
  }
  const emit = new THREE.DataTexture(emitData, W, H, THREE.RGBAFormat);
  emit.magFilter = THREE.LinearFilter;
  emit.minFilter = THREE.LinearMipmapLinearFilter;
  emit.generateMipmaps = true;
  emit.anisotropy = 4;
  emit.needsUpdate = true;

  // halo: weighted words (stepped as the page draws them), spread by a box blur
  let a = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const wt = weight[i];
    const lev = (wt >= 0.3 ? 1 : 0) + (wt >= 0.58 ? 1 : 0) + (wt >= 0.82 ? 1 : 0);
    a[i] = word[i] * lev * 0.45 + ring[i] * 0.4;
  }
  const blur = (src: Float32Array, r: number) => {
    const tmp = new Float32Array(W * H);
    const dst = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += src[y * W + Math.min(W - 1, Math.max(0, x))];
      for (let x = 0; x < W; x++) {
        tmp[y * W + x] = acc / (2 * r + 1);
        acc += src[y * W + Math.min(W - 1, x + r + 1)] - src[y * W + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < W; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
      for (let y = 0; y < H; y++) {
        dst[y * W + x] = acc / (2 * r + 1);
        acc += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
      }
    }
    return dst;
  };
  a = blur(blur(a, 7), 7);
  const haloData = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = Math.min(1, a[y * W + x] * 2.2);
      const o = ((H - 1 - y) * W + x) * 4;
      haloData[o] = Math.round(v * 255);
      haloData[o + 3] = 255;
    }
  }
  const halo = new THREE.DataTexture(haloData, W, H, THREE.RGBAFormat);
  halo.magFilter = THREE.LinearFilter;
  halo.minFilter = THREE.LinearFilter;
  halo.needsUpdate = true;
  return { emit, halo, entities, top };
}
