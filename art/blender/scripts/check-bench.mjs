import assert from 'node:assert/strict';
import { MeshBasicMaterial, DoubleSide, Raycaster, Vector3 } from 'three';
import { build } from '../../../src/bench/scene.mjs';
import {
  between,
  aim,
  lens,
  framing,
  stops,
  sheetBounds,
  stillBounds,
} from '../../../src/bench/camera.mjs';
import { order, papers, plates } from '../../../src/bench/layout.mjs';
import { existsSync } from 'node:fs';
const { root, sheets, parts } = build(new MeshBasicMaterial({ side: DoubleSide }));
root.updateMatrixWorld();
const pick = new Raycaster(),
  ids = new Set();
root.traverse((o) => {
  if (!o.isMesh) return;
  for (const a of Object.values(o.geometry.attributes)) assert(a.array.every(Number.isFinite), o.name);
  const d = o.geometry.attributes.detail;
  for (let i = 0; i < d.count; i++) ids.add(d.getZ(i));
});
assert.equal(sheets.length, papers.length);
for (const k of stops)
  for (const { suffix } of plates) assert(existsSync('public/bench/' + k + suffix + '.webp'));
let checked = 0,
  min = Infinity;
for (const [ratio, mobile] of [
  [0.38, true],
  [0.46, true],
  [0.74, true],
  [0.8, true],
  [1.8, true],
  [2.3, true],
  [1.06, false],
  [1.35, false],
  [16 / 9, false],
  [2.18, false],
]) {
  const camera = lens(ratio),
    views = framing(ratio, mobile);
  if (mobile) {
    // Test the outer tabletop, feet and board edges including parallax.
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        aim(camera, views[0], 2, x, y, 1);
        for (const side of [-1, 1]) {
          for (const [u, v, z] of [
            [1075, 0, 828],
            [1075, 0, -12],
            [997, -836, 778],
            [865, 857, 20],
          ]) {
            const pt = new Vector3(side * u, v, z).project(camera);
            assert(
              Math.abs(pt.x) < 0.99 && Math.abs(pt.y) < 0.96 && pt.z < 1,
              'Mobile desk crop at ' + ratio,
            );
          }
        }
      }
  }
  for (let j = 0; j < views.length - 1; j++)
    for (let i = 0; i < 16; i++) {
      aim(camera, between(views[j], views[j + 1], i / 16), j + i / 16, 1, -1, 0.3);
      checked++;
      // Distances to every object's bounding box are conservative.
      root.traverse((o) => {
        if (!o.isMesh) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const pt = o.worldToLocal(camera.position.clone());
        min = Math.min(min, o.geometry.boundingBox.distanceToPoint(pt));
      });
    }
  for (let i = 0; i < 7; i++) {
    const [key, , , w, h] = papers[i];
    for (const stop of [0, order.indexOf(i) + 1]) {
      aim(camera, views[stop]);
      const pt = parts['Leaf ' + i].localToWorld(new Vector3()).project(camera);
      assert(Math.abs(pt.x) < 1 && Math.abs(pt.y) < 1, key);
      pick.setFromCamera(pt, camera);
      const [first] = pick.intersectObjects(sheets, false);
      assert.equal(first?.object.userData.index, i, key);
      const hits = pick.intersectObject(root, true);
      assert.equal(hits[0]?.object.userData.index, i, key + ' obstructed by ' + hits[0]?.object.name);
      if (stop > 0) {
        for (const dx of [-0.43, 0.43])
          for (const dy of [-0.39, 0.39]) {
            const corner = parts['Leaf ' + i].localToWorld(new Vector3(w * dx, h * dy, 0)).project(camera);
            if (Math.abs(corner.x) > 1 || Math.abs(corner.y) > 1)
              throw Error(key + ' crop at ' + ratio + ': ' + corner.toArray());
          }
      }
    }
  }
}
assert(min > 7);
console.log(
  checked,
  'poses, nearest bounds',
  min.toFixed(2),
  'mm,',
  ids.size,
  'finishes, all sheets visible and selectable.',
);

// Check print geometry for all still layouts, including narrow landscape phones.
for (const plate of plates) {
  const { frames, aspect } = stillBounds(plate);
  const camera = lens(aspect),
    views = framing(aspect, plate.mobile);
  for (const [stop, frame] of frames.entries()) {
    aim(camera, views[stop]);
    for (const [j, points] of frame.entries()) {
      if (!stop || stop === j + 1) {
        const i = order[j];
        const live = sheetBounds(camera, i, sheets[i]);
        for (const [k, [x, y]] of live.entries()) {
          assert(Math.hypot(points[k][0] - x, points[k][1] - y) < 0.0001);
        }
      } else assert.equal(points, null);
    }
  }
}
console.log('Verified projected links against live meshes in all three still layouts.');
