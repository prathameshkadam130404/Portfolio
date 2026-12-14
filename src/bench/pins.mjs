import { order, plates, shortLandscape } from './layout.mjs';

// SVG links stay native even when WebGL is unavailable. Clip the still frame
// like the object-fit:cover image under it, including its focal point.
export function pins(layer) {
  const stills = JSON.parse(layer.dataset.stills);
  const targets = [...layer.querySelectorAll('[data-print]')].map((link) => ({
    link,
    poly: link.querySelector('polygon'),
    seal: link.querySelector('g'),
  }));

  function place(position, project, entering = false, aspect = 0, mobile = false) {
    const { clientWidth: w, clientHeight: h } = layer;
    // Against the extremes of portrait and landscape, contain the opening
    // plate so the tabletop cannot be cropped by object-fit:cover.
    const fit = !position && mobile && (w / h <= 0.48 || w / h >= 1.42) ? Math.min : Math.max;
    const width = aspect ? fit(w, h * aspect) : w;
    const height = aspect ? width / aspect : h;
    const ox = position && !mobile ? 0.695 : 0.5;
    const oy = mobile ? (position ? 0.3325 : 0.45) : 0.5;
    for (const [j, { link, poly, seal }] of targets.entries()) {
      const shown = !entering && (position < 0.25 || Math.abs(position - j - 1) < 0.38);
      const corners = shown && project(order[j], j);
      if (!corners) {
        link.removeAttribute('data-visible');
        continue;
      }
      const pts = corners.map(([u, v]) => [(u - ox) * width + w * ox, (v - oy) * height + h * oy]);
      const [tl, tr, br, bl] = pts;
      // Keep a marker on the right edge. On cropped stills pull it back
      // into view, without making off-screen sheets keyboard stops.
      const x = 0.23 * tr[0] + 0.77 * br[0],
        y = 0.23 * tr[1] + 0.77 * br[1];
      if (x < 20 || Math.min(tl[0], bl[0]) > w - 36 || y < 48 || Math.min(tl[1], tr[1]) > h - 40) {
        link.removeAttribute('data-visible');
        continue;
      }
      const size = position < 0.25 ? Math.min(1.05, Math.max(0.53, w / 840)) : 1.16;
      poly.setAttribute('points', pts.map(([a, b]) => a.toFixed(1) + ',' + b.toFixed(1)).join(' '));
      seal.setAttribute(
        'transform',
        'translate(' +
          Math.min(w - 22, x).toFixed(1) +
          ' ' +
          Math.min(h - 22, y).toFixed(1) +
          ') scale(' +
          size +
          ')',
      );
      if (!link.hasAttribute('data-visible')) link.setAttribute('data-visible', '');
    }
  }

  function still(stop) {
    const index =
      !stop && matchMedia(shortLandscape).matches
        ? 0
        : plates.findIndex((p) => matchMedia(p.media).matches);
    const { aspect, frames } = stills[index];
    place(stop, (_, j) => frames[stop]?.[j], false, aspect, plates[index].mobile);
  }
  return { place, still };
}
