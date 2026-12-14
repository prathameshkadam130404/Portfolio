import { build, finishes } from '../../../src/bench/scene.mjs';
import { framing, makeKey, lens, aim, stops, between } from '../../../src/bench/camera.mjs';
import { plates } from '../../../src/bench/layout.mjs';
import { gouache } from '../../../src/bench/gouache.mjs';
import * as shaders from '../../../src/bench/paint.mjs';
import fs from 'node:fs';
const { root } = build(),
  shapes = [],
  models = [],
  shots = [],
  objects = [],
  frames = [];
root.updateMatrixWorld();
fs.mkdirSync('.astro', { recursive: true });
fs.writeFileSync('.astro/bench.bin', gouache());
const encode = (a) => Buffer.from(a.buffer).toString('base64');
root.traverse((o) => {
  if (o.isGroup && o !== root)
    objects.push({ name: o.name, parent: o.parent.name, local: o.matrix.elements });
  if (!o.isMesh) return;
  const g = o.geometry;
  const a = new Float32Array(g.attributes.position.count * 15);
  for (const [i, k] of ['position', 'normal', 'pigment', 'detail', 'decal'].entries()) {
    let d = g.attributes[k].array;
    for (let j = 0; j < d.length; j += 3) a.set(d.subarray(j, j + 3), j * 5 + i * 3);
  }
  if (!a.every(Number.isFinite)) throw Error(o.name);
  shapes.push([o.name, encode(a), encode(new Uint32Array(g.index.array))]);
  models.push(o.matrixWorld.elements);
});
const sun = makeKey();
// Blender's timeline uses the desktop pass first.
for (const { mobile, aspect, suffix } of [...plates].reverse()) {
  const camera = lens(aspect),
    views = framing(aspect, mobile);
  for (const [i, values] of views.entries()) {
    aim(camera, values);
    shots.push({
      key: stops[i] + suffix,
      aspect,
      cam: camera.position.toArray(),
      view: camera.matrixWorldInverse.elements.slice(),
      proj: camera.projectionMatrix.elements.slice(),
    });
    if (!mobile)
      for (let j = 0; j < 24; j++) {
        const out = between(values, views[Math.min(views.length - 1, i + 1)], Math.max(0, (j - 6) / 18));
        aim(camera, out);
        frames.push({ matrix: camera.matrix.elements.slice(), shift: out[6] });
      }
  }
}
fs.writeFileSync(
  '.astro/board.json',
  JSON.stringify({
    models,
    shapes,
    objects,
    finishes,
    frames,
    shaders,
    shots,
    sun: sun.projectionMatrix.clone().multiply(sun.matrixWorldInverse).elements,
  }),
);
