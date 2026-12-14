// Seamless paint control texture. R: broad opaque planes, G: broken dry brush,
// B: pigment drag. Every mark has a tapered tip and a shared bristle profile.
export function gouache() {
  const size = 512,
    bytes = new Uint8Array(size * size * 4).fill(128);
  let seed = 812;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  function stroke(channel, len, width, angle, opacity) {
    const ca = Math.cos(angle),
      sa = Math.sin(angle),
      cx = rnd() * size,
      cy = rnd() * size;
    const tone = rnd() * 255,
      bristles = Array.from({ length: Math.ceil(width) + 2 }, () => rnd());
    const reachX = Math.ceil(Math.abs(len * ca) + Math.abs(width * sa)) * 0.5;
    const reachY = Math.ceil(Math.abs(len * sa) + Math.abs(width * ca)) * 0.5;
    const slope = rnd() - 0.5;
    for (let y = -reachY; y <= reachY; y++)
      for (let x = -reachX; x <= reachX; x++) {
        const u = (ca * x + sa * y) / len,
          v = (ca * y - sa * x) / width;
        if (Math.abs(v) > 0.5 || Math.abs(u) > 0.5) continue;
        const hair = bristles[Math.floor((v + 0.5) * width)];
        if (Math.abs(v + u * slope) > 0.48 - u * 0.14 || u > 0.31 + hair * 0.18 || u < -0.48 + 0.14 * hair)
          continue;
        const k = 4 * ((Math.floor(cx + x) & 511) + size * (Math.floor(cy + y) & 511)) + channel;
        bytes[k] += Math.round((tone - bytes[k]) * opacity * (0.62 + 0.38 * hair));
      }
  }
  for (let i = 0; i < 520; i++) stroke(0, 44 + rnd() * 128, 10 + rnd() * 45, rnd() * 1.6 - 0.8, 0.88);
  for (let i = 0; i < 3100; i++) stroke(1, 11 + rnd() * 76, 1 + rnd() * 6, 0.1 + rnd() * 0.31, 0.99);
  for (let i = 0; i < 920; i++) stroke(2, 25 + rnd() * 87, 6 + rnd() * 21, -0.6 + rnd() * 0.24, 0.82);
  return bytes;
}
