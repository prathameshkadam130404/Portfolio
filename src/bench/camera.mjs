import * as T from 'three';
import { papers, order } from './layout.mjs';
export { stops } from './layout.mjs';
export const lens = (aspect) => new T.PerspectiveCamera(36, aspect, 7, 9000);
export function makeKey() {
  const sun = new T.OrthographicCamera(-1030, 1030, 940, -940, 20, 4200);
  const target = new T.Vector3(0, 361, 102);
  sun.position.copy(target).add(new T.Vector3(-1330, 1280, 1570));
  sun.lookAt(target);
  sun.updateMatrixWorld();
  return sun;
}
const mix = T.MathUtils.lerp;
export function framing(aspect, mobile, fullDesk = mobile) {
  const wide = Math.max(0.95, 1.56 / aspect);
  const start = fullDesk
    ? [-115, 1440, 4100, 0, 315, 360, 0, 0.1]
    : [-302, 648, 1780 * wide, -35, 373, 0, 0, -0.018];
  const views = order.map((i, j) => {
    const [, x, y, w, h] = papers[i];
    const depth =
      Math.max(
        mobile ? h / 0.382 : h / 0.68,
        mobile ? w / (aspect * 0.84) : w / (aspect * 0.51),
        mobile ? 595 : 397,
      ) / 0.65;
    const dx = (j % 2 === 0 ? -0.115 : 0.09) * depth;
    return [x + dx, y + depth * 0.1, depth + 22, x, y, 17, mobile ? 0 : 0.39, mobile ? 0.335 : 0.005];
  });
  const desk = (x, y, z, reach, side) => [
    x + side,
    y + reach * 0.88,
    z + reach * 0.55,
    x,
    y,
    z,
    mobile ? 0 : 0.38,
    mobile ? 0.32 : 0,
  ];
  const span = mobile ? Math.max(850, 540 / (aspect * 0.65)) : Math.max(751, 1010 / aspect);
  const shots = [
    start,
    ...views,
    desk(2, 43, 329, span, -41),
    desk(-426, 16, 506, span * 0.7, -29),
    desk(484, 15, 470, span * 0.69, 40),
  ];
  // Fit the entire tabletop by width on a phone. Widen the lens instead
  // of backing through the far clip plane, then ease into the usual lens.
  return shots.map((shot, i) => [...shot, fullDesk && !i ? Math.min(0.82, aspect) : 1]);
}
export function aim(camera, values, t = 0, dx = 0, dy = 0, weight = 0) {
  const [x, y, z, a, b, c, u, v, scale = 1] = values;
  camera.position.set(
    x + weight * (6 * Math.sin(t * 0.73) + dx * 22),
    y + weight * (3 * Math.cos(t * 0.49) + dy * 15),
    z + weight * 4 * Math.sin(t * 0.43),
  );
  camera.lookAt(a + weight * dx * 6, b + weight * dy * 4, c);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[0] *= scale;
  camera.projectionMatrix.elements[5] *= scale;
  camera.projectionMatrix.elements[8] = -u;
  camera.projectionMatrix.elements[9] = -v;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
export function between(A, B, t) {
  const eased = t * t * (3 - 2 * t),
    arc = 4 * t * (1 - t),
    out = A.map((v, i) => mix(v, B[i], eased));
  const distance = Math.hypot(A[3] - B[3], A[4] - B[4], A[5] - B[5]);
  out[2] += arc * Math.min(220, distance * 0.25);
  out[1] += arc * Math.min(90, distance * 0.17);
  return out;
}

// Project the same sheet corners for interactive meshes and pre-rendered views.
// Output uses fractions of the camera frame, before object-fit cropping.
export function sheetBounds(camera, i, mesh) {
  const [, x, y, width, height, degrees, z] = papers[i];
  const angle = (degrees * Math.PI) / 180;
  const v = new T.Vector3();
  return [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ].map(([sx, sy]) => {
    const u = (sx * width) / 2,
      w = (sy * height) / 2;
    if (mesh) v.set(u, w, 0).applyMatrix4(mesh.matrixWorld);
    else
      v.set(
        x + u * Math.cos(angle) - w * Math.sin(angle),
        y + u * Math.sin(angle) + w * Math.cos(angle),
        z,
      );
    v.project(camera);
    return [(1 + v.x) / 2, (1 - v.y) / 2];
  });
}

// Only the visible prints are serialized. The still edition needs no WebGL bundle.
export function stillBounds({ mobile, aspect }) {
  const camera = lens(aspect);
  const frames = framing(aspect, mobile)
    .slice(0, order.length + 1)
    .map((view, stop) => {
      aim(camera, view);
      return order.map((i, j) => (stop === 0 || stop === j + 1 ? sheetBounds(camera, i) : null));
    });
  return { aspect, frames };
}
