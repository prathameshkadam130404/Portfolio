// SkyFall world: the three layers of one screen that the assistant reads, drawn as pane textures for Blender.
// A: the pixels (a screenshot); B: the controls UI Automation numbers; C: SkyFall's own overlay as it works.
// Run: node art/blender/scripts/skyfall_panes.mjs  →  art/blender/skyfall/pane-{a,b,c}.png
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { createCanvas } = createRequire(process.cwd() + '/.astro/illustration/package.json')('@napi-rs/canvas');
const W = 1600, H = 1000;
const BLUE = '#4f8cff', CYAN = '#22c3e6', AMBER = '#f5a524', INK = '#14121c', BONE = '#f3ead8';
const ui = 'Segoe UI', mono = 'Consolas';
// The window and its controls, shared by all three layers so they register.
const win = { x: 330, y: 150, w: 940, h: 700 };
const fields = [
  ['Name', 300],
  ['Date', 400],
  ['Guests', 500],
  ['Notes', 600],
];
const fx = win.x + 210, fw = 560, fh = 56;
const send = { x: win.x + 210, y: 712, w: 180, h: 60 };
const close = { x: win.x + win.w - 64, y: win.y + 12, w: 46, h: 36 };

function pane(draw) {
  const cv = createCanvas(W, H), c = cv.getContext('2d');
  c.lineJoin = c.lineCap = 'round';
  draw(c);
  return cv.toBuffer('image/png');
}
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };

const A = pane((c) => {
  // wallpaper: a dusk sky, the desktop SkyFall is named for
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#1b2350'); g.addColorStop(0.62, '#6a3f78'); g.addColorStop(1, '#e48a5a');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // window
  c.fillStyle = 'rgba(0,0,0,.35)'; rr(c, win.x + 14, win.y + 22, win.w, win.h, 14); c.fill();
  c.fillStyle = '#f7f4ee'; rr(c, win.x, win.y, win.w, win.h, 14); c.fill();
  c.fillStyle = '#e6e0d4'; rr(c, win.x, win.y, win.w, 62, 14); c.fill(); c.fillRect(win.x, win.y + 40, win.w, 22);
  c.fillStyle = INK; c.font = `600 26px ${ui}`; c.fillText('Bistro  ·  Book a table', win.x + 28, win.y + 40);
  c.font = `28px ${ui}`; c.fillText('✕', close.x + 12, close.y + 28);
  for (const [label, y] of fields) {
    c.fillStyle = '#4a4458'; c.font = `26px ${ui}`; c.fillText(label, win.x + 48, y + 37);
    c.fillStyle = '#fff'; rr(c, fx, y, fw, fh, 8); c.fill();
    c.strokeStyle = '#b9b2a3'; c.lineWidth = 2; c.stroke();
  }
  c.fillStyle = '#2f6fe0'; rr(c, send.x, send.y, send.w, send.h, 10); c.fill();
  c.fillStyle = '#fff'; c.font = `600 28px ${ui}`; c.fillText('Send', send.x + 58, send.y + 40);
  // taskbar
  c.fillStyle = 'rgba(14,12,24,.86)'; c.fillRect(0, H - 64, W, 64);
  for (let i = 0; i < 6; i++) { c.fillStyle = i === 2 ? '#f7f4ee' : '#5b5670'; rr(c, 620 + i * 62, H - 50, 40, 36, 8); c.fill(); }
});

const B = pane((c) => {
  // only what UI Automation reports: rectangles, roles and numbers. No pixels.
  const tag = (n, x, y) => {
    c.fillStyle = CYAN; rr(c, x - 22, y - 22, 44, 44, 10); c.fill();
    c.fillStyle = INK; c.font = `700 28px ${mono}`; c.textAlign = 'center'; c.fillText(String(n), x, y + 10); c.textAlign = 'left';
  };
  const outline = (x, y, w, h, dash = []) => { c.setLineDash(dash); c.strokeStyle = CYAN; c.lineWidth = 4; rr(c, x, y, w, h, 8); c.stroke(); c.setLineDash([]); };
  outline(win.x, win.y, win.w, win.h, [18, 12]);
  c.fillStyle = CYAN; c.font = `24px ${mono}`; c.fillText('Window "Bistro · Book a table"', win.x + 4, win.y - 18);
  fields.forEach(([label, y], i) => {
    outline(fx, y, fw, fh); tag(i + 1, fx - 40, y + fh / 2);
    c.fillStyle = CYAN; c.font = `22px ${mono}`; c.fillText(`Edit "${label}"`, fx + fw + 20, y + 36);
  });
  outline(send.x, send.y, send.w, send.h); tag(5, send.x - 40, send.y + send.h / 2);
  c.fillStyle = CYAN; c.font = `22px ${mono}`; c.fillText('Button "Send"', send.x + send.w + 20, send.y + 38);
  outline(close.x, close.y, close.w, close.h); tag(6, close.x - 32, close.y + close.h / 2);
});

const C = pane((c) => {
  // SkyFall's overlay: the status capsule, typed values, a note beside the target, a circle and its own pointer.
  c.fillStyle = INK; rr(c, W / 2 - 150, 34, 300, 64, 32); c.fill();
  c.fillStyle = AMBER; c.beginPath(); c.arc(W / 2 - 108, 66, 13, 0, 7); c.fill();
  c.fillStyle = BONE; c.font = `600 28px ${ui}`; c.fillText('needs you', W / 2 - 80, 76);
  // what it typed, in its own light ink
  c.font = `600 30px ${ui}`; c.lineWidth = 6; c.strokeStyle = INK; c.fillStyle = BONE;
  ['Asha Kulkarni', 'Fri, 20 Dec · 8 pm', '4', 'Window seat if possible'].forEach((v, i) => { c.strokeText(v, fx + 18, fields[i][1] + 39); c.fillText(v, fx + 18, fields[i][1] + 39); });
  // note beside the target
  const nx = send.x + send.w + 60, ny = send.y - 24;
  c.fillStyle = BONE; rr(c, nx, ny, 430, 108, 14); c.fill();
  c.strokeStyle = AMBER; c.lineWidth = 5; c.stroke();
  c.fillStyle = INK; c.font = `600 27px ${ui}`; c.fillText('Send the booking?', nx + 24, ny + 44);
  c.font = `24px ${ui}`; c.fillText('Sending waits for your OK.', nx + 24, ny + 82);
  // circle mark, drawn by hand
  c.strokeStyle = AMBER; c.lineWidth = 7; c.beginPath();
  for (let a = 0; a <= 6.6; a += 0.05) { const r = 1 + 0.06 * Math.sin(a * 3); const x = send.x + send.w / 2 + 128 * r * Math.cos(a), y = send.y + send.h / 2 + 58 * r * Math.sin(a); a ? c.lineTo(x, y) : c.moveTo(x, y); }
  c.stroke();
  // its own pointer, in the status blue so you can tell it from yours
  const px = send.x + 132, py = send.y + 40;
  c.save(); c.translate(px, py); c.scale(2.2, 2.2);
  c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 24); c.lineTo(6.5, 18); c.lineTo(11, 28); c.lineTo(15, 26.5); c.lineTo(10.5, 17); c.lineTo(18, 16.5); c.closePath();
  c.fillStyle = BLUE; c.fill(); c.strokeStyle = BONE; c.lineWidth = 1.6; c.stroke(); c.restore();
});

writeFileSync('art/blender/skyfall/pane-a.png', A);
writeFileSync('art/blender/skyfall/pane-b.png', B);
writeFileSync('art/blender/skyfall/pane-c.png', C);
// a clear plate: the page draws the controls, plan and overlay layers live on top of it
writeFileSync('art/blender/skyfall/pane-glass.png', pane(() => {}));
console.log('panes written');
