// World dimensions are millimetres. Positive Z points toward the seated visitor.
// key, centre x/y, width, height, rotation (degrees), distance from the panel, attachment
export const papers = [
  ['acr', -405, 327, 357, 460, 8, 21, 'clip'],
  ['mlops', 58, 588, 571, 348, 3, 9, 'pair'],
  ['governor', 443, 489, 147, 263, 6, 12, 'pin'],
  ['gateway', 95, 211, 513, 271, 3, 12, 'clip'],
  ['ai-calc', -460, 675, 194, 161, 5, 11, 'pin'],
  ['fake-news', 560, 209, 340, 216, 6, 14, 'pin'],
  ['dsa-prep', 625, 598, 182, 236, 9, 10, 'pin'],
  ['skyfall', -295, 700, 116, 186, -3, 10, 'pin'],
];
export const order = [0, 4, 7, 1, 3, 2, 6, 5];
// Artwork index of paper i. Indices 7-12 belong to the journal, notes and labels.
export const art = (i) => (i < 7 ? i : i + 6);
// Pixel rectangles on a square 3072px atlas. Leave a bleed border for mipmaps.
export const rects = [
  [8, 8, 938, 1190],
  [962, 8, 1504, 912],
  [2480, 8, 540, 940],
  [8, 1216, 1320, 700],
  [1344, 976, 623, 518],
  [1980, 968, 1060, 677],
  [8, 1932, 704, 868],
  [728, 1932, 746, 1036],
  [1490, 1932, 746, 1036],
  [1344, 1510, 614, 124],
  [2250, 1932, 800, 464],
  [2250, 2412, 800, 442],
  [1344, 1656, 1660, 252],
  [8, 2816, 330, 528],
];
export const atlasSize = 3072;
export const atlasHeight = 3352;

export const stops = ['home', ...order.map((i) => papers[i][0]), 'research', 'about', 'contact'];

// First match wins, as in <picture>. Share framing across renders, markup and hit testing.
// Short landscape phones can exceed the regular 760px breakpoint.
// Only the establishing shot changes there, preserving desktop-style close-ups.
export const shortLandscape = '(min-width:761px) and (max-height:500px)';
export const plates = [
  { media: '(max-width:760px) and (min-aspect-ratio:4/5)', aspect: 1.42, suffix: '-wide', mobile: true },
  { media: '(max-width:760px)', aspect: 0.48, suffix: '-m', mobile: true },
  { media: 'all', aspect: 16 / 9, suffix: '', mobile: false },
];
