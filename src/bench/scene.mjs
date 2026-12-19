import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { papers, rects, atlasSize, atlasHeight, art as artOf } from './layout.mjs';
export const finishes = [
  'Blue steel',
  'Steel',
  'Brass',
  'Enamel',
  'Rubber',
  'Walnut',
  'Mat',
  'Paper',
  'Masking tape',
  'Circuit',
  'Pilot light',
  'Pencil',
  'Chrome',
];
const paint = [0, 0x273447],
  dark = [0, 0x171e2b],
  steel = [1, 0x919499],
  chrome = [12, 0xcdd1cc],
  gold = [2, 0xe4a350],
  red = [3, 0xc32c21],
  black = [4, 0x161525],
  wood = [5, 0x693926],
  mat = [6, 0x245050],
  paper = [7, 0xffedc3],
  tape = [8, 0xe2bc7d],
  pcb = [9, 0x195049],
  led = [10, 0x75fed8],
  yellow = [11, 0xe69832],
  brass = [2, 0x895237];
const pi = Math.PI,
  H = pi / 2,
  radians = pi / 180,
  axis = new T.Vector3(0, 1, 0);
const point = (...a) => new T.Vector3(...a);
export function build(material) {
  const root = new T.Group(),
    parts = {},
    sheets = [],
    cache = new Map();
  const unitBox = new T.BoxGeometry(),
    v = new T.Vector3(),
    normal = new T.Vector3(),
    rotation = new T.Quaternion(),
    matrix = new T.Matrix4(),
    nmat = new T.Matrix3();
  let group = root,
    batch,
    seed = 137;
  const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  function assembly(name, x, y, z, fn, rx = 0, ry = 0, rz = 0) {
    const parent = group,
      before = batch;
    group = new T.Group();
    group.name = name;
    group.position.set(x, y, z);
    group.rotation.set(rx, ry, rz, 'YXZ');
    parts[name] = group;
    parent.add(group);
    batch = { position: [], normal: [], pigment: [], detail: [], decal: [], index: [] };
    fn();
    if (batch.index.length) {
      const g = new T.BufferGeometry();
      for (const k of ['position', 'normal', 'pigment', 'detail', 'decal'])
        g.setAttribute(k, new T.Float32BufferAttribute(batch[k], 3));
      g.setIndex(batch.index);
      g.computeBoundingSphere();
      const o = new T.Mesh(g, material);
      o.name = name;
      group.add(o);
    }
    const result = group;
    group = parent;
    batch = before;
    return result;
  }
  function add(g, [kind, color], x, y, z, a = 1, b = 1, d = 1, rx = 0, ry = 0, rz = 0, art = -1, q = null) {
    matrix.compose(
      point(x, y, z),
      q || rotation.setFromEuler(new T.Euler(rx, ry, rz, 'YXZ')),
      point(a, b, d),
    );
    nmat.getNormalMatrix(matrix);
    const { position: p, normal: n, uv } = g.attributes,
      k = batch.position.length / 3;
    const [l, t, w, h] = rects[art] || [0, 0, 0, 0],
      R = (color >> 16) / 255,
      G = ((color >> 8) & 255) / 255,
      B = (color & 255) / 255;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      normal.fromBufferAttribute(n, i).applyNormalMatrix(nmat);
      batch.position.push(v.x, v.y, v.z);
      batch.normal.push(normal.x, normal.y, normal.z);
      batch.pigment.push(R, G, B);
      const u = uv?.getX(i) || 0,
        f = 1 - (uv?.getY(i) || 0);
      batch.detail.push(u, f, kind);
      batch.decal.push((l + u * w) / atlasSize, (t + f * h) / atlasHeight, art);
    }
    if (g.index) for (const i of g.index.array) batch.index.push(i + k);
    else for (let i = 0; i < p.count; i++) batch.index.push(i + k);
  }
  function cached(key, f) {
    if (!cache.has(key)) cache.set(key, f());
    return cache.get(key);
  }
  const box = (m, x, y, z, w, h, d, ...r) => add(unitBox, m, x, y, z, w, h, d, ...r);
  function round(m, x, y, z, w, h, d, r, ...rot) {
    add(
      cached([w, h, d, r].join(), () => new RoundedBoxGeometry(w, h, d, 1, r)),
      m,
      x,
      y,
      z,
      1,
      1,
      1,
      ...rot,
    );
  }
  const cylinder = (s, t = 1) => cached('c' + s + ':' + t, () => new T.CylinderGeometry(t, 1, 1, s));
  const cyl = (m, x, y, z, r, l, rx = 0, rz = 0, t = 1, s = 20) =>
    add(cylinder(s, t), m, x, y, z, r, l, r, rx, 0, rz);
  const ball = (m, x, y, z, r, b = r, d = r) =>
    add(
      cached('s', () => new T.SphereGeometry(1, 16, 12)),
      m,
      x,
      y,
      z,
      r,
      b,
      d,
    );
  const ring = (m, x, y, z, r, t, rx = 0, ry = 0) =>
    add(
      cached('o' + r + ':' + t, () => new T.TorusGeometry(r, t, 8, 44)),
      m,
      x,
      y,
      z,
      1,
      1,
      1,
      rx,
      ry,
    );
  function bar(m, p, q, r, t = 1) {
    const a = point(...p),
      b = point(...q),
      dir = b.clone().sub(a);
    add(
      cylinder(12, t),
      m,
      ...a.lerp(b, 0.5).toArray(),
      r,
      dir.length(),
      r,
      0,
      0,
      0,
      -1,
      new T.Quaternion().setFromUnitVectors(axis, dir.normalize()),
    );
  }
  function tube(m, coords, r, steps = 32) {
    const curve = new T.CatmullRomCurve3(coords.map((p) => point(...p)));
    add(new T.TubeGeometry(curve, steps, r, 8, false), m, 0, 0, 0);
  }
  function profile(m, pts, z, d, bevel = 1) {
    const s = new T.Shape(pts.map((u) => new T.Vector2(...u)));
    add(
      new T.ExtrudeGeometry(s, {
        depth: d,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
        steps: 1,
      }),
      m,
      0,
      0,
      z,
    );
  }
  function fastener(x, y, z, r = 6) {
    cyl(steel, x, y, z, r, 4, H);
    cyl(dark, x, y, z + 2.2, r * 0.53, 0.75, H, 0, 1, 6);
    box(black, x, y, z + 2.8, 1.8 * r, 1.1, 0.6, 0, 0, (x + y) * 0.07);
  }
  const print = (i, x, y, z, w, h, m = paper, rx = 0, rz = 0) =>
    add(
      cached('plane', () => new T.PlaneGeometry()),
      m,
      x,
      y,
      z,
      w,
      h,
      1,
      rx,
      0,
      rz,
      i,
    );
  // Steel folds, 25mm pitch. Each opening has a rolled lip and an actual dark cavity behind it.
  assembly('Perforated panel', 0, 0, 0, () => {
    box([0, 0x101224], 0, 380, -96, 12800, 14000, 65);
    box(black, 0, 410, -14, 1750, 870, 9);
    const pos = [],
      uv = [],
      indices = [];
    const addVertex = (x, y, z) => {
      pos.push(x, y, z);
      uv.push(x / 1700, y / 850);
    };
    for (let ix = -34; ix < 34; ix++)
      for (let iy = 0; iy < 34; iy++) {
        const x = ix * 25 + 12.5,
          y = iy * 25 + 12.5;
        for (let a = 0; a < 8; a++) {
          const k = pos.length / 3;
          for (let j = 0; j < 2; j++) {
            const t = ((a + j) * pi) / 4,
              dx = Math.cos(t),
              dy = Math.sin(t),
              r = 12.5 / Math.max(Math.abs(dx), Math.abs(dy));
            for (const [radius, z] of [
              [r, 0],
              [4.1, 0],
              [3.42, -1.35],
              [3.42, -6],
            ])
              addVertex(x + radius * dx, y + radius * dy, z);
          }
          for (let j = 0; j < 3; j++) {
            const o = k + j;
            indices.push(o, o + 4, o + 5, o, o + 5, o + 1);
          }
        }
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    add(g, paint, 0, 0, 0);
    for (const x of [-848, 848]) {
      round(dark, x, 421, 0, 34, 890, 39, 4);
      box(steel, x - 9, 421, 20, 1.2, 873, 1);
    }
    for (const y of [12, 840]) {
      round(dark, 0, y, 2, 1710, 34, 32, 4);
      box(steel, 0, y + 14, 18, 1700, 1.8, 1);
      for (let x = -814; x < 840; x += 203) fastener(x, y, 18);
    }
    round(brass, -698, 768, 10, 249, 62, 12, 4);
    print(9, -698, 768, 16.2, 246, 59, gold);
    for (const x of [-812, -584]) for (const y of [748, 788]) fastener(x, y, 16, 3.4);
    for (const x of [-770, 770]) for (const y of [157, 705]) box(dark, x, y, 6, 124, 13, 12);
  });
  // Thin prints deform in local space. Two surfaces and a narrow edge give the curled page thickness.
  function page(i, w, h, curl = 1, book = 0) {
    const g = new T.PlaneGeometry(w, h, 38, 44),
      p = g.attributes.position,
      uv = g.attributes.uv;
    for (let j = 0; j < p.count; j++) {
      const u = uv.getX(j),
        f = 1 - uv.getY(j),
        x = p.getX(j),
        y = p.getY(j);
      const tear = i === 5 || i === 4 ? 4.7 : i === 0 ? 2.3 : 0.64;
      const lift = Math.max(0, 1 - ((i % 2 ? u : 1 - u) * w + (1 - f) * h) / 71);
      const z = book
        ? 8 * Math.sin(pi * u) + 3 * u + 1.5 * Math.cos(f * 4)
        : curl *
          (1.8 * Math.sin(6 * u + i) * Math.sin(5 * f) +
            1.4 * Math.cos(10 * u + f * 5) +
            0.68 * Math.sin(19 * f + u * 3) +
            f * f * (4 + 3 * Math.sin(12 * u)) +
            lift * lift * 21);
      p.setXYZ(
        j,
        x + (u === 0 || u === 1 ? (rnd() - 0.5) * tear : 0),
        y + (f === 0 || f === 1 ? (rnd() - 0.5) * tear : 0),
        z,
      );
    }
    g.computeVertexNormals();
    add(g, paper, 0, 0, 0, 1, 1, 1, 0, 0, 0, i);
    add(g, i === 1 ? [7, 0x223454] : [7, 0xc3a77c], 0, 0, -0.95);
    for (const [start, count, step] of [
      [0, 38, 1],
      [44 * 39, 38, 1],
      [0, 44, 39],
      [38, 44, 39],
    ]) {
      const edge = new T.PlaneGeometry(1, 1, count, 1),
        e = edge.attributes.position;
      for (let j = 0; j <= count; j++) {
        const k = start + j * step;
        for (let a = 0; a < 2; a++)
          e.setXYZ(j + a * (count + 1), p.getX(k), p.getY(k), p.getZ(k) - a * 0.95);
      }
      edge.computeVertexNormals();
      add(edge, i === 1 ? paint : [7, 0xb59872], 0, 0, 0);
    }
  }
  function clip(x, y, z) {
    round(dark, x, y, z + 6, 47, 23, 13, 2.4);
    round(brass, x, y - 8, z + 13, 47, 3, 3, 1);
    for (const s of [-1, 1]) cyl(gold, x + s * 16, y - 10, z + 14, 2, 12, 0, H);
    tube(
      steel,
      [
        [-13, -10],
        [-9, 3],
        [-6, 19],
        [-10, 31],
        [-7, 38],
        [0, 41],
        [7, 38],
        [10, 31],
        [6, 19],
        [9, 3],
        [13, -10],
      ].map(([u, v]) => [x + u, y + v, z + 14 - v * 0.19]),
      1.65,
      40,
    );
    cyl(brass, x, y + 31, (z + 7) / 2, 3, z + 8, H);
  }
  for (const [i, [key, x, y, w, h, rz, z, holder]] of papers.entries()) {
    assembly(
      'Pin ' + key,
      x,
      y,
      z,
      () => {
        assembly('Print ' + i, 0, h / 2 - 12, 0, () =>
          assembly('Leaf ' + i, 0, 12 - h / 2, 0, () => page(artOf(i), w, h)),
        );
        const leaf = parts['Leaf ' + i].children[0];
        leaf.userData.index = i;
        sheets.push(leaf);
        if (holder === 'clip') clip(i === 3 ? -65 : 0, h / 2 - 4, 1);
        else if (holder === 'pair') for (const u of [-199, 194]) clip(u, h / 2 - 5, 0);
        else {
          const u = (i === 5 ? 0.27 : i === 4 ? -0.04 : 0.11) * w;
          cyl(gold, u, h / 2 - 14, -z / 2 + 5, 1.7, z + 14, H);
          ball(i === 6 ? gold : red, u, h / 2 - 14, 13, 10, 10, 9);
          cyl(brass, u, h / 2 - 14, 4, 6, 3, H);
        }
        if ([0, 3, 5].includes(i)) {
          const s = i === 3 ? -1 : 1;
          box(tape, s * (w / 2 - 11), -h / 2 + 15, 11, 68, 19, 1.3, 0, 0, 0.69 * s);
        }
      },
      0,
      0,
      rz * radians,
    );
  }
  function hook(x, y) {
    tube(
      steel,
      [
        [x, y, -5],
        [x, y, 15],
        [x, y, 50],
        [x, y + 4, 59],
        [x, y + 22, 59],
      ],
      3.3,
      18,
    );
    ball(gold, x, y + 22, 59, 4);
    cyl(brass, x, y, 3, 6, 5, H);
  }
  for (const [i, x, y] of [
    [0, -748, 594],
    [1, -693, 292],
  ]) {
    assembly(
      'Pliers ' + i,
      x,
      y,
      39,
      () => {
        for (const s of [-1, 1]) {
          const at = (a, b) => [a * s, b];
          const jaw = i
            ? [at(2, 7), at(4, 94), at(10, 62), at(19, 18), at(16, -5)]
            : [at(1, 4), at(2, 53), at(19, 38), at(24, 17), at(17, -7)];
          profile(steel, jaw, -6, 12, 1.3);
          bar(chrome, [s * 3, 12, 7], [s * 3, i ? 87 : 49, 7], 1.35, 0.4);
          bar(steel, [-s * 6, 0, 0], [s * 25, -57, 0], 8);
          const handle = [
            [s * 20, -37, 0],
            [s * 32, -75, 0],
            [s * 39, -117, 1],
            [s * 39, -155, 3],
            [s * 35, -171, 3],
          ];
          tube(i ? red : [3, 0x952721], handle, 10);
          ball(red, ...handle[4], 10);
          bar(black, [s * 19, -34, 0], [s * 21, -43, 0], 12);
        }
        cyl(steel, 0, 0, 0, 21, 18, H);
        cyl(black, 0, 0, 10, 13, 3, H);
        fastener(0, 0, 13, 10);
      },
      0,
      0,
      i ? 0.092 : -0.1,
    );
    assembly('Tool hook ' + i, 0, 0, 0, () => hook(x, y + 27));
  }
  assembly('Square and shelf', 0, 0, 0, () => {
    hook(-775, 368);
    box(steel, -777, 278, 29, 21, 192, 7);
    round(brass, -746, 371, 29, 101, 12, 13, 2);
    for (let i = 0; i < 26; i++) box(black, -784, 190 + 6 * i, 33, i % 5 ? 6 : 12, 1, 0.8);
    round(dark, -701, 65, 52, 244, 12, 108, 4);
    box(paint, -701, 85, 101, 244, 41, 9);
    for (let s of [-1, 1]) box(paint, -701 + s * 119, 86, 51, 7, 45, 105);
    ring(tape, -750, 104, 54, 33, 12, 0, 0.44);
    ring(paper, -750, 104, 54, 21, 2, 0, 0.44);
    for (let x = -700; x <= -637; x += 17) cyl(steel, x, 102, 58, 5, 58);
  });
  assembly(
    'Patch cable',
    782,
    600,
    40,
    () => {
      hook(0, 95);
      for (let i = 0; i < 5; i++) {
        const pts = [];
        for (let j = 0; j <= 40; j++) {
          const a = (j * pi) / 20;
          pts.push([
            Math.sin(a) * (49 + i * 3),
            Math.cos(a) * (101 + i * 2),
            i * 6 + 4 * Math.sin(2 * a + i),
          ]);
        }
        tube(black, pts, 5, 56);
      }
      tube(
        black,
        [
          [0, 100, 25],
          [-44, 61, 38],
          [-53, -99, 54],
          [-32, -159, 60],
        ],
        5,
      );
      round(black, -31, -172, 60, 18, 34, 15, 2);
      box(chrome, -31, -195, 60, 14, 14, 8);
      round(brass, 0, -65, 15, 127, 17, 89, 4);
      box(red, 0, -65, 60, 76, 5, 2);
    },
    0,
    0,
    0.05,
  );
  assembly('Driver rack', 0, 0, 0, () => {
    round(paint, 787, 261, 44, 105, 54, 82, 4);
    for (let j = 0; j < 4; j++) {
      const x = 748 + j * 26,
        y = 349 + 18 * Math.sin(j * 4);
      cyl(steel, x, y - 52, 45, 3, 69);
      cyl(j % 2 ? black : red, x, y, 45, 9, 79);
      cyl(chrome, x, y + 33, 45, 9.5, 8);
      cyl(gold, x, y - 29, 45, 9.5, 6);
      for (let i = 0; i < 4; i++) cyl(black, x, y - 18 + 4 * i, 45, 9.3, 1.6);
    }
    for (const x of [750, 824]) fastener(x, 260, 85);
  });
  // Visible in the pulled-back opening view. The steel frame ends at
  // the underside of the original slab, with an inset drawer pedestal.
  assembly('Bench base', 0, 0, 0, () => {
    box(black, 0, -856, 2500, 14000, 40, 5200);
    for (const x of [-954, 954]) {
      for (const z of [98, 735]) {
        round(dark, x, -431, z, 72, 770, 72, 5);
        round(black, x, -813, z, 86, 46, 86, 5);
        round(brass, x, -100, z, 74, 6, 74, 2);
      }
      round(dark, x, -694, 415, 60, 48, 640, 4);
    }
    round(dark, 0, -96, 725, 1860, 100, 57, 3);
    round(dark, 0, -578, 99, 1860, 86, 57, 3);
    round(dark, -681, -418, 415, 460, 558, 620, 8);
    for (const [y, height] of [
      [-210, 114],
      [-336, 114],
      [-541, 270],
    ]) {
      round([5, 0x392528], -681, y, 732, 434, height, 18, 4);
      round(black, -681, y + height / 2 - 46, 746, 160, 30, 12, 4);
      round(brass, -681, y + height / 2 - 36, 755, 170, 10, 17, 3);
    }
  });
  assembly('Bench', 0, 0, 0, () => {
    for (let j = 0; j < 10; j++) round(j % 2 ? wood : [5, 0x583528], 0, -23, j * 84 + 30, 2150, 46, 84, 2);
    round(mat, 0, 2.2, 358, 1540, 4, 661, 1.7);
    for (const x of [-842, 842]) round(brass, x, 1, 421, 15, 3, 840, 1);
  });
  assembly(
    'Vernier',
    -426,
    14,
    305,
    () => {
      round(steel, 0, 0, 0, 348, 8, 30, 2);
      print(12, 0, 4.15, 0, 342, 29, steel, -H);
      for (const [i, x] of [
        [0, -160],
        [1, -81],
      ]) {
        const s = i ? 1 : -1;
        profile(
          chrome,
          [
            [x, 14],
            [x, -69],
            [x + s * 7, -62],
            [x + s * 17, -12],
            [x + s * 19, 16],
            [x + s * 3, 43],
            [x - s * 8, 43],
            [x, 29],
          ],
          -3,
          9,
        );
        round(steel, x, 0, 0, i ? 83 : 34, i ? 20 : 14, 42, 2);
        if (i) {
          box(dark, x, 0, 11, 67, 23, 2);
          for (let a = -28; a <= 28; a += 2.4) box(chrome, x + a, -6, 12, 1, 6, 1);
          cyl(brass, x, 26, 0, 6, 13);
        }
        fastener(x + 4, 5, 12, 4);
      }
    },
    -H,
    0.38,
  );
  assembly(
    'Compute module',
    504,
    0,
    179,
    () => {
      for (const x of [-96, 96])
        for (const z of [-67, 67]) {
          cyl(brass, x, 11, z, 5, 15);
          cyl(chrome, x, 21, z, 5, 5);
        }
      box(pcb, 0, 17, 0, 214, 4, 151);
      for (let i = 0; i < 84; i++) {
        const x = (rnd() - 0.5) * 188,
          z = (rnd() - 0.5) * 130;
        box(steel, x, 19.2, z, 3 + rnd() * 25, 0.22, 0.48);
        box(rnd() > 0.26 ? dark : gold, x, 21, z, 3 + rnd() * 8, 4, 4);
      }
      for (const x of [-75, -39, 6, 65]) {
        round(steel, x, 32, 65, 32, 26, 28, 2.3);
        for (const y of [26, 37]) {
          box(black, x, y, 79, 26, 8, 2);
          box(x < 0 ? blueMetal() : gold, x, y + 1, 80, 22, 2, 1);
        }
      }
      function blueMetal() {
        return [3, 0x304c8a];
      }
      box(steel, -5, 27, -7, 111, 15, 85);
      for (let i = 0; i < 19; i++) round(i % 4 ? steel : chrome, -55 + i * 5.5, 53, -7, 2.5, 43, 83, 1);
      for (let i = 0; i < 21; i++) for (const z of [-67, -62]) cyl(gold, -47 + 4.6 * i, 26, z, 1, 14);
      for (let i = 0; i < 5; i++) {
        cyl(black, -78, 28, i * 20 - 45, 7, 19);
        cyl(chrome, -78, 38, i * 20 - 45, 6, 1);
      }
      ring(dark, -5, 79, -7, 35, 4, H);
      assembly('Cooling fan', -5, 80, -7, () => {
        cyl(brass, 0, 0, 0, 9, 8);
        for (let i = 0; i < 7; i++) {
          const a = (i * 2 * pi) / 7;
          round(paint, 18 * Math.cos(a), 0, 18 * Math.sin(a), 24, 3, 10, 1, 0.24, -a + 0.27, 0);
        }
      });
      cyl(led, 88, 23, 42, 4, 3);
      box(black, 110, 28, -24, 40, 18, 19);
      tube(
        black,
        [
          [123, 27, -24],
          [225, 23, -30],
          [235, 18, -105],
          [110, 12, -142],
          [-60, 12, -130],
        ],
        5,
      );
    },
    0,
    -0.14,
  );
  function note(name, x, z, a, i, w, h, y) {
    assembly(
      name,
      x,
      y,
      z,
      () => {
        round(i === 10 ? dark : wood, 0, 0, 0, w + 7, h + 8, 7, 3);
        print(i, 0, 0, 3.8, w, h);
      },
      -H,
      a,
    );
  }
  note('Contact card', 484, 472, -0.23, 10, 257, 148, 8);
  note('Pocket notes', -429, 524, 0.19, 11, 243, 135, 8);
  assembly(
    'Field journal',
    -5,
    17,
    333,
    () => {
      round(wood, 0, 0, 0, 453, 314, 14, 6);
      for (const s of [-1, 1]) {
        for (let j = 0; j < 6; j++)
          round(j % 2 ? paper : [7, 0xd6ba8a], s * 110, 0, 8 + j * 2, 215 - j, 302 - j * 0.9, 2, 0.5);
        assembly('Page ' + s, s * 110, 0, 22, () => page(s < 0 ? 7 : 8, 211, 296, 1, s));
      }
      cyl(wood, 0, 0, 10, 7, 300);
    },
    -H,
    0.12,
  );
  for (let i = 0; i < 2; i++)
    assembly(
      'Graphite ' + i,
      283 + i * 36,
      11,
      344 + i * 25,
      () => {
        cyl(i ? yellow : dark, 0, 0, 0, 6, 207, 0, 0, 1, 6);
        cyl(tape, 0, 117, 0, 6, 27, 0, 0, 0.17, 6);
        cyl(black, 0, 132, 0, 1.1, 6, 0, 0, 0.1, 6);
        cyl(brass, 0, -110, 0, 6, 14);
        cyl(red, 0, -122, 0, 6, 10);
      },
      -H,
      -0.44 - i * 0.14,
    );
  assembly(
    'Loose tools',
    638,
    10,
    323,
    () => {
      for (let i = 0; i < 6; i++) {
        const x = (rnd() - 0.5) * 130,
          z = (rnd() - 0.5) * 83;
        cyl(steel, x, 0, z, 6, 8, 0, 0, 1, 6);
        cyl(black, x, 4, z, 3, 1);
      }
      cyl(steel, 0, 88, 3, 3, 174, 0, H);
      cyl(red, 88, 88, 4, 11, 103, 0, H);
      cyl(black, 40, 88, 4, 12, 14, 0, H);
      for (let i = 0; i < 9; i++) cyl(dark, 58 + i * 7, 88, 4, 11.1, 2, 0, H);
    },
    -H,
    -0.42,
  );
  return { root, parts, sheets };
}
