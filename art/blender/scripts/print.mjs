// Rebuild only when the artwork changes. See Workbench.md for dependencies.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { rects, atlasSize, atlasHeight } from '../../../src/bench/layout.mjs';
const { createCanvas } = createRequire(process.cwd() + '/.astro/illustration/package.json')(
  '@napi-rs/canvas',
);
const { person, contact } = JSON.parse(readFileSync('src/data/profile.json'));
const ctx = createCanvas(atlasSize, atlasHeight),
  c = ctx.getContext('2d');
const black = '#24212b',
  red = '#ac241b',
  white = '#ffefcb',
  blue = '#1e4268',
  pen = 'Segoe Print',
  ink = 'Ink Free',
  mono = 'Consolas',
  serif = 'Georgia';
let seed = 6127;
const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
c.lineCap = 'round';
c.lineJoin = 'round';
function sheet(index, w, h, color, draw) {
  const [x, y, p, q] = rects[index];
  c.save();
  c.translate(x, y);
  c.fillStyle = color;
  c.fillRect(-6, -6, p + 12, q + 12);
  c.scale(p / w, q / h);
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  draw();
  c.restore();
}
function text(s, x, y, size, font = ink, color = black, align = 'left', bold = true, angle = 0, max = 999) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.font = (bold ? 'bold ' : '') + size + 'px "' + font + '"';
  c.fillStyle = color;
  c.textAlign = align;
  c.fillText(s, 0, 0, max);
  c.restore();
}
function line(p, color = black, width = 1) {
  c.beginPath();
  c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
function stroke(x, y, X, Y, color = black, width = 1) {
  let path = [];
  for (let i = 0; i <= 12; i++)
    path.push(
      x + ((X - x) * i) / 12 + (random() - 0.5) * 0.8,
      y + ((Y - y) * i) / 12 + (random() - 0.5) * 0.8,
    );
  line(path, color, width);
}
function ring(x, y, r, color = black, w = 1, fill = false, ry = r) {
  c.beginPath();
  c.ellipse(x, y, r, ry, 0, 0, Math.PI * 2);
  c.lineWidth = w;
  c.strokeStyle = color;
  c.stroke();
  if (fill) {
    c.fillStyle = color;
    c.fill();
  }
}
function box(x, y, w, h, color = black, size = 1, fill = false) {
  if (fill) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  } else {
    c.strokeStyle = color;
    c.lineWidth = size;
    c.strokeRect(x, y, w, h);
  }
}
function arrow(a, b, x, y, col = black, w = 1.4) {
  const t = Math.atan2(y - b, x - a);
  stroke(a, b, x, y, col, w);
  for (const v of [-0.53, 0.53]) line([x, y, x - 8 * Math.cos(t + v), y - 8 * Math.sin(t + v)], col, w);
}
function grid(w, h, s, color) {
  for (let i = 0; i < w; i += s) line([i, 0, i, h], color, 0.53);
  for (let i = 0; i < h; i += s) line([0, i, w, i], color, 0.53);
}
function under(x, y, w, col = red) {
  stroke(x, y, x + w, y - 2, col, 2);
  stroke(x + 3, y + 2, x + w * 0.86, y - 2, col, 0.83);
}
sheet(0, 374, 475, '#f8e4bc', () => {
  text('Corrective RAG', 27, 65, 39, pen, black, 'left', true, -0.02, 326);
  under(28, 76, 316);
  for (const [i, t] of ['Query', 'Retrieve', 'Grade', 'Answer'].entries()) {
    const y = [98, 171, 249, 339][i],
      x = 50;
    if (i !== 2) {
      stroke(x, y, x + 122, y);
      stroke(x + 122, y, x + 122, y + 40);
      stroke(x + 122, y + 40, x, y + 40);
      stroke(x, y + 40, x, y);
    } else line([111, 233, 185, 269, 111, 304, 36, 269, 111, 233], black, 1.6);
    text(t, 111, y + 27, 22, ink, black, 'center');
    if (i < 3) arrow(111, y + (i === 2 ? 55 : 41), 111, [168, 230, 336][i]);
  }
  text('FastAPI docs', 194, 194, 15, mono, blue);
  stroke(190, 201, 306, 201, blue);
  text('Weak', 197, 253, 16, ink, red);
  text('OK', 125, 326, 16, ink);
  box(245, 249, 105, 40, red, 1.6);
  text('Rewrite', 297, 275, 21, ink, red, 'center');
  arrow(185, 269, 242, 269, red, 1.9);
  line([329, 249, 329, 151, 198, 151], red, 2.3);
  arrow(198, 151, 173, 176, red, 2.3);
  text('Trust the source?', 191, 121, 17, pen, black, 'left', false, -0.09, 160);
  text('Still weak?', 208, 333, 16, pen, blue, 'left', false, -0.08);
  text('Abstain.', 218, 365, 24, ink, red, 'left', true, -0.08);
  text('Open project', 81, 437, 28, pen, red, 'left', true, -0.018, 200);
  arrow(293, 432, 316, 411, red, 2.6);
  under(76, 447, 240);
});
sheet(1, 598, 363, '#173459', () => {
  grid(598, 363, 12, '#93bcef38');
  box(11, 12, 576, 339, '#accbf0', 0.7);
  text('Predictive Maintenance', 30, 58, 31, pen, white, 'left', false, -0.015, 483);
  text('C-MAPSS', 564, 55, 13, mono, white, 'right');
  line([25, 68, 573, 68], white, 0.75);
  // Two-spool turbofan section drawn in axial stations, with a centreline and bypass duct.
  c.save();
  c.translate(39, 179);
  c.scale(0.922, 0.857);
  const chalk = '#d7e6f3';
  for (const d of [-1, 1]) {
    c.save();
    c.scale(1, d);
    const L = (p, w = 0.84, col = chalk) => line(p, col, w);
    L(
      [
        5, 80, 8, 92, 16, 99, 44, 102, 94, 102, 135, 95, 204, 76, 284, 64, 294, 56, 221, 61, 137, 80, 47, 86,
        9, 79, 5, 80,
      ],
      1.65,
    );
    L([18, 97, 100, 94, 140, 88, 213, 68, 290, 60]);
    L([35, 0, 51, 22, 118, 29, 145, 44, 173, 47, 232, 44, 289, 41, 343, 40, 411, 34, 485, 22, 511, 15], 1.5);
    L([47, 16, 125, 20, 171, 32, 219, 38, 267, 33, 321, 32, 377, 28, 460, 19, 514, 12]);
    L([0, 0, 28, 18, 46, 18, 46, 9, 378, 9, 410, 16, 499, 6, 540, 0], 1.4);
    for (let j = 0; j < 15; j++) L([3 + j * 2, j * 1.12, 26 + j, Math.min(17, j * 1.3)], 0.5);
    for (let j = 0; j < 18; j++)
      L([43, 17 + j * 0.31, 58, 21 + j * 3.62, 74, 21 + j * 3.61, 59, 16 + j * 0.22], 0.85);
    for (let j = 0; j < 17; j++) {
      const x = 110 + 8.4 * j,
        h = 23 + Math.min(18, j * 1.65);
      L([x, 10, x - 4, h, x + 1, h, x + 6, 10, x, 10], 1);
      L([x - 3, h - 2, x + 4, h - 3]);
      L([x - 1, 15, x + 1, h - 4], 0.55);
    }
    for (let j = 0; j < 10; j++) {
      const x = 329 + 11.8 * j,
        h = 31 - j * 0.92;
      L([x, 10, x + 3, h, x + 9, h, x + 7, 10, x, 10], 0.94);
      L([x + 4, 11, x + 6, h - 2], 0.61);
    }
    for (let j = 0; j < 6; j++) L([257, 16 + j * 2, 281, 22 + j, 296, 13 + j * 2, 320, 17 + j * 2], 0.85);
    for (const [x, y] of [
      [41, 100],
      [49, 100],
      [81, 101],
      [98, 100],
      [125, 96],
      [146, 43],
      [178, 47],
      [226, 44],
      [243, 44],
      [305, 41],
      [317, 41],
      [367, 39],
      [411, 33],
      [455, 26],
      [491, 20],
    ]) {
      L([x, 4, x, y], 0.6);
      L([x + 3, 6, x + 3, y], 0.65);
      ring(x + 1, y - 5, 1.8, chalk, 0.6);
    }
    for (let j = 0; j < 4; j++) L([65, 2 * j, 422, 2 * j], 0.77);
    L([180, 51, 296, 49, 374, 44, 460, 31], 0.5);
    c.restore();
  }
  for (const [x, r] of [
    [17, 95],
    [40, 100],
    [67, 85],
    [86, 81],
    [108, 72],
    [147, 45],
    [252, 44],
    [329, 39],
    [451, 28],
    [497, 21],
  ])
    ring(x, 0, r * 0.16, chalk, 0.83, false, r);
  c.restore();
  for (const [x, y, l] of [
    [86, 90, 'Fan'],
    [215, 107, 'Compressor'],
    [303, 121, 'Core'],
    [408, 102, 'Turbine'],
  ]) {
    text(l, x + 11, y, 12, ink, white);
    line([x + 7, y - 4, x - 2, y - 4, x - 11, 147], white, 0.8);
  }
  text('Remaining useful life', 188, 290, 14, mono, white);
  text('Sensor stream', 31, 301, 15, ink, white);
  text('Drift monitor', 31, 326, 15, ink, white);
  for (const y of [299, 324]) box(19, y - 8, 7, 7, white, 0.9);
  const a = [];
  for (let i = 0; i <= 88; i++) a.push(382 + i * 2, 276 + Math.pow(i / 88, 0.7) * 47 + random() * 6);
  line(a, white, 1.6);
  line([378, 267, 378, 332, 570, 332], white, 0.75);
  text('cycles', 543, 344, 10, mono, white);
});
sheet(2, 151, 263, '#e7c398', () => {
  text('Governor', 14, 48, 23, pen, black, 'left', true, -0.04, 127);
  under(15, 56, 120);
  for (let i = 0; i <= 40; i++) {
    const a = -Math.PI + (Math.PI * i) / 40,
      x = Math.cos(a),
      y = Math.sin(a),
      l = i % 5 ? 54 : 49;
    line([75 + 59 * x, 153 + 59 * y, 75 + l * x, 153 + l * y], i >= 36 ? red : black, i % 5 ? 0.81 : 2);
  }
  ring(75, 153, 3.5, red, 1, true);
  text('quota used', 75, 174, 13, mono, black, 'center');
  for (const [i, t] of ['70%  Economy', '90%  Wind down', '97%  Checkpoint'].entries())
    text(t, 14, 201 + 19 * i, 13.5, mono, i === 2 ? red : black);
});
sheet(3, 518, 275, '#ece2ce', () => {
  for (let i = 0; i < 20; i++) line([5, i * 14, 512, i * 14], '#69738c40', 0.75);
  text('Inference Gateway', 35, 53, 31, pen, black, 'left', true, -0.01);
  under(33, 62, 327);
  for (const [i, t] of ['request A', 'request B', 'request C'].entries()) {
    box(34, 80 + i * 32, 94, 23, black);
    text(t, 81, 96 + i * 32, 13, mono, black, 'center');
    arrow(130, 91 + i * 32, 171, 122);
  }
  for (const [x, l] of [
    [173, 'Java'],
    [281, 'Batch'],
    [398, 'ONNX'],
  ]) {
    box(x, 99, 84, 46, black, 1.4);
    text(l, x + 42, 128, 19, ink, black, 'center');
    if (x < 398) arrow(x + 85, 122, x + 106, 122);
  }
  text('16 requests or 15 ms', 225, 173, 16, pen, red);
  for (let i = 0; i < 16; i++) box(118 + i * 20, 191, 13, 25, blue, 1.2);
  text('QUEUE', 36, 208, 13, mono);
  line([117, 221, 117, 227, 432, 227, 432, 221], red, 1.6);
  text('dispatch', 276, 249, 16, ink, red, 'center');
});
sheet(4, 194, 161, '#ffeac9', () => {
  grid(194, 161, 10, '#35789372');
  text('AI-Calc', 21, 43, 24, pen);
  under(19, 51, 107);
  text('∫ x e⁻ˣ² dx', 25, 95, 26, serif, black, 'left', false);
  text('= −½ e⁻ˣ² + C', 25, 134, 21, serif, blue, 'left', false);
});
sheet(5, 340, 216, '#dfd2b7', () => {
  text('Fake News Detection', 15, 43, 27, serif, black, 'left', true, -0.008, 309);
  line([14, 53, 325, 53], black, 1.7);
  line([14, 56, 325, 56], black, 0.5);
  text('LANGUAGE  /  LIAR BENCHMARK', 16, 73, 10, mono);
  line([169, 80, 169, 199], black, 0.65);
  for (const [j, words] of [
    'The claim is encoded with TF-IDF. Which terms help the classifier assess a statement? Inspect the language alongside its source.',
    'The model adds 27 features from the speaker’s history. Compare the signals before drawing a conclusion about credibility.',
  ].entries()) {
    let row = '',
      y = 96;
    c.font = '13px Georgia';
    for (const word of words.split(' ').concat([''])) {
      if (!word || c.measureText(row + word).width > 142) {
        text(row, 15 + j * 164, y, 13, serif, black, 'left', false);
        y += 15.4;
        row = '';
      }
      row += word + ' ';
    }
  }
  under(185, 99, 95, blue);
});
sheet(6, 192, 236, '#efce93', () => {
  for (let j = 0; j < 11; j++) line([0, 59 + j * 17, 192, 59 + j * 17], '#54748c70', 0.7);
  text('DSA Prep', 19, 44, 25, pen);
  under(18, 52, 145);
  const nodes = [
    [96, 86],
    [55, 132],
    [137, 132],
    [31, 178],
    [78, 178],
    [116, 178],
    [162, 178],
  ];
  nodes.forEach(([x, y], i) => {
    if (i) {
      const [u, v] = nodes[Math.floor((i - 1) / 2)];
      line([x, y, u, v], black, 1.3);
    }
  });
  nodes.forEach(([x, y], i) => {
    ring(x, y, 13, '#efce93', 1, true);
    ring(x, y, 13, black, 1.3);
    text('ABCDEFG'[i], x, y + 5, 14, ink, black, 'center');
  });
  text('revisit depth first', 23, 216, 13, pen, red);
});
for (let i = 0; i < 2; i++)
  sheet(7 + i, 205, 284, '#f4dfba', () => {
    grid(205, 284, 6, '#6b83a250');
    text(i ? 'The ρ-exponent map' : 'Fake news paper', 15, 32, 17, pen, black, 'left', true, 0, 176);
    under(14, 39, 153);
    if (!i) {
      // the fake-news paper: text features and 27 speaker-credibility features feed one classifier
      text('TF-IDF + 27 speaker features', 18, 66, 12, serif, blue, 'left', false, 0, 172);
      for (let j = 0; j < 9; j++) {
        const h = 18 + 70 * Math.abs(Math.sin(j * 1.9 + 0.4));
        box(26 + j * 17, 186 - h, 11, h, j < 4 ? blue : red, 1, true);
      }
      line([20, 187, 184, 187], black, 1.2);
      text('text', 40, 203, 10, mono);
      text('speaker', 112, 203, 10, mono);
      text('XGBoost on LIAR', 19, 232, 13, pen);
      text('Submitted 2024', 19, 254, 13, mono, red);
    } else {
      text('ρ = ‖A‖F / ‖A‖', 18, 66, 16, serif, blue);
      line([25, 86, 25, 193, 179, 193], black, 1.2);
      for (let j = 1; j <= 5; j++) {
        const x = 22 + j * 28;
        line([x, 160, x, 160 - 65 * (1 - 2 / Math.ceil((j + 2) / 2))], blue, 2);
        ring(x, 160, 3, red, 1, true);
        text(String(j + 2), x, 207, 10, mono);
      }
      text('degree', 126, 222, 10, mono);
      text('Which bounds match?', 15, 253, 13, pen, red);
    }
  });
sheet(9, 320, 66, '#d99b5d', () => {
  text(person.shortName, 160, 32, 19, serif, black, 'center', true, 0, 279);
  text('AI & DATA SCIENCE ENGINEER', 160, 52, 12, mono, black, 'center');
});
sheet(10, 280, 162, '#ffe8c0', () => {
  text(person.shortName, 18, 42, 18, serif, black, 'left', true, 0, 244);
  text('AI & Data Science Engineer', 18, 66, 14, mono);
  under(17, 82, 244);
  text(contact.email, 18, 121, 14.6, mono, black, 'left', true, 0, 246);
  text('Pune, India', 18, 142, 12, mono, blue);
});
sheet(11, 280, 154, '#ebc484', () => {
  text('Build, measure, correct.', 18, 49, 18, pen);
  under(17, 58, 214);
  text('Retrieval systems', 24, 83, 14, mono);
  text('Production ML', 24, 106, 14, mono);
  text('Quantum machine learning', 24, 129, 14, mono);
});
sheet(12, 830, 126, '#c7cbd0', () => {
  for (let i = 0; i < 155; i++) {
    line(
      [6 + i * 5.27, 0, 6 + i * 5.27, i % 10 === 0 ? 45 : i % 5 === 0 ? 31 : 19],
      black,
      i % 5 ? 0.9 : 1.6,
    );
    if (i % 10 === 0) text(String(i), 7 + i * 5.27, 65, 17, mono);
  }
  text('0.02 mm', 425, 106, 19, mono);
});
// SkyFall: a voice assistant that reads the screen, numbers its controls and clicks for you.
sheet(13, 116, 186, '#a8c4e0', () => {
  text('SkyFall', 9, 46, 18, pen, black, 'left', true, -0.03, 96);
  under(9, 52, 82);
  // the status capsule at the top of the screen
  c.fillStyle = '#24212b';
  c.beginPath();
  c.roundRect(30, 58, 56, 13, 6.5);
  c.fill();
  ring(38, 64.5, 3, '#3f7ff0', 1, true);
  text('listening', 45, 68, 7.5, mono, white);
  // the front window, its controls numbered from UI Automation
  box(10, 78, 96, 74, black, 1.1);
  line([10, 85, 106, 85], black, 1);
  for (const [i, y] of [[1, 92], [2, 107], [3, 122]]) {
    text(String(i), 15, y + 7, 8, mono, blue);
    box(24, y, 62 - (i === 3 ? 26 : 0), 10, black, 0.8);
  }
  box(24, 137, 30, 10, black, 0.9, false);
  text('Send', 28, 145, 7.5, mono);
  // its own pointer, as SkyFall's overlay draws it: dark rounded arrowhead with a white keyline
  c.save();
  c.translate(70, 111);
  c.scale(0.78, 0.78);
  const head = () => {
    c.beginPath();
    c.moveTo(1.6, 1.6);
    c.lineTo(18, 6.5);
    c.lineTo(10, 10);
    c.lineTo(6.5, 18);
    c.closePath();
  };
  c.lineJoin = 'round';
  head();
  c.strokeStyle = '#ffffff';
  c.lineWidth = 5.5;
  c.stroke();
  c.fillStyle = '#ffffff';
  c.fill();
  head();
  c.strokeStyle = '#050507';
  c.lineWidth = 2.9;
  c.stroke();
  c.fillStyle = '#050507';
  c.fill();
  c.restore();
  text('Ctrl + Space', 10, 166, 9, mono);
  text('your mouse wins', 10, 180, 10.5, pen, red);
});
mkdirSync('public/bench', { recursive: true });
await sharp(ctx.toBuffer('image/png'))
  .webp({ quality: 94, alphaQuality: 100 })
  .toFile('public/bench/print.webp');
