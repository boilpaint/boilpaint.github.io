// Pixel-art icons, 16x16, built from tiny grids and rendered as crisp SVG.
// Tool icons get an automatic dark outline (classic sprite look); the other icons are flat glyphs.

type Px = (string | null)[][];
const N = 16;
const INK = '#2b2840';
const GLYPH = 'currentColor'; // a glyph is as dark as the word beside it, and white on a button that is on

const blank = (): Px => Array.from({ length: N }, () => Array<string | null>(N).fill(null));

/** Rows of chars -> pixels. '.' is empty. Palette values starting with '!' are drawn but never outlined. */
function grid(rows: string[], pal: Record<string, string>): { px: Px; raw: boolean[][] } {
  const px = blank();
  const raw = Array.from({ length: N }, () => Array<boolean>(N).fill(false));
  rows.forEach((row, y) => {
    for (let x = 0; x < Math.min(N, row.length); x++) {
      const v = pal[row[x]];
      if (!v) continue;
      px[y][x] = v.replace('!', '');
      raw[y][x] = v.startsWith('!');
    }
  });
  return { px, raw };
}

interface Seg { len: number; w: number; c: string; shade?: string; hi?: string }

/** A tool lying on the diagonal, tip at bottom-left, segments listed from the tip up. */
function diag(segs: Seg[], start = 2): Px {
  const px = blank();
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = x + y - 15;
      let k = Math.floor((x - y + 15) / 2) - start;
      if (k < 0) continue;
      for (const s of segs) {
        if (k < s.len) {
          if (Math.abs(d) <= s.w) px[y][x] = d > 0 && s.shade ? s.shade : d < 0 && s.hi ? s.hi : s.c;
          break;
        }
        k -= s.len;
      }
    }
  }
  return px;
}

function outline(px: Px, raw?: boolean[][]): Px {
  const out = px.map((r) => r.slice());
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (px[y][x]) continue;
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const nx = x + dx, ny = y + dy;
        return nx >= 0 && ny >= 0 && nx < N && ny < N && px[ny][nx] && !raw?.[ny][nx];
      });
      if (near) out[y][x] = INK;
    }
  }
  return out;
}

function svg(px: Px): string {
  let rects = '';
  for (let y = 0; y < N; y++) {
    let x = 0;
    while (x < N) {
      const c = px[y][x];
      if (!c) { x++; continue; }
      let e = x + 1;
      while (e < N && px[y][e] === c) e++;
      rects += `<rect x="${x}" y="${y}" width="${e - x}" height="1" fill="${c}"/>`;
      x = e;
    }
  }
  return `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}

const sprite = (rows: string[], pal: Record<string, string>) => {
  const g = grid(rows, pal);
  return svg(outline(g.px, g.raw));
};
const glyph = (rows: string[]) => svg(grid(rows, { k: GLYPH }).px);
const mirror = (rows: string[]) => rows.map((r) => r.padEnd(N, '.').split('').reverse().join(''));

const UNDO = [
  '................',
  '................',
  '.....k..........',
  '....kk..........',
  '...kkkkkkkkk....',
  '..kkkkkkkkkkk...',
  '...kkkkkkkkkkk..',
  '....kk.....kkk..',
  '.....k......kk..',
  '............kk..',
  '............kk..',
  '...........kkk..',
  '.....kkkkkkkk...',
  '.....kkkkkkk....',
  '................',
  '................',
];

const BACK = [
  '................',
  '................',
  '................',
  '.........kk.....',
  '........kkk.....',
  '.......kkk......',
  '......kkk.......',
  '.....kkk........',
  '.....kkk........',
  '......kkk.......',
  '.......kkk......',
  '........kkk.....',
  '.........kk.....',
  '................',
];
const MARK = [
  '................',
  '................',
  '................',
  '..kk....k.......',
  '..kk...kk.......',
  '..kk..kkk.......',
  '..kk.kkkkkkkkkk.',
  '..kkkkkkkkkkkk..',
  '..kkkkkkkkkkkk..',
  '..kk.kkkkkkkkkk.',
  '..kk..kkk.......',
  '..kk...kk.......',
  '..kk....k.......',
  '................',
  '................',
  '................',
];

const PIXEL_ICONS = {
  pencil: svg(outline(diag([
    { len: 1, w: 0, c: '#3a3a48' },
    { len: 2, w: 1, c: '#f6d2a2', shade: '#e0a970' },
    { len: 7, w: 1, c: '#ffd23f', shade: '#e8a700', hi: '#fff09a' },
    { len: 1, w: 1, c: '#c9ccd6', shade: '#9a9eac' },
    { len: 2, w: 1, c: '#ff8fab', shade: '#e0607e' },
  ]))),
  pen: svg(outline(diag([
    { len: 1, w: 0, c: '#2b2840' },
    { len: 2, w: 1, c: '#d9dce6', shade: '#a6aab8' },
    { len: 7, w: 1, c: '#9b6be0', shade: '#7340c0', hi: '#c19cf5' },
    { len: 3, w: 1, c: '#5a3ea0', shade: '#3f2a78' },
  ]))),
  marker: svg(outline(diag([
    { len: 2, w: 0, c: '#3a86e0' },
    { len: 1, w: 1, c: '#eef3f9', shade: '#c2cad6' },
    { len: 7, w: 2, c: '#7cc6f2', shade: '#3a8fd0', hi: '#c4e6fb' },
    { len: 2, w: 2, c: '#2459c4', shade: '#1a3a8f' },
  ], 1))),
  crayon: svg(outline(diag([
    { len: 1, w: 0, c: '#f25f5c' },
    { len: 2, w: 1, c: '#f25f5c', shade: '#c1121f' },
    { len: 5, w: 1, c: '#ffe3a3', shade: '#e8c070' },
    { len: 1, w: 1, c: '#f25f5c', shade: '#c1121f' },
    { len: 2, w: 1, c: '#ffe3a3', shade: '#e8c070' },
    { len: 1, w: 1, c: '#f25f5c', shade: '#c1121f' },
  ], 3))),
  spray: sprite([
    '..........s.s...',
    '...........s.s..',
    '......n...s.s...',
    '.....ccc........',
    '....ccccc.......',
    '....rrrrr.......',
    '....rrrrR.......',
    '....ooooO.......',
    '....yyyyY.......',
    '....ggggG.......',
    '....bbbbB.......',
    '....ppppP.......',
    '....cccccc......',
    '................',
  ], {
    s: '!#9b6be0', n: '#5e5e5e', c: '#c9ccd6', r: '#ff6b6b', R: '#e63946', o: '#ffb35c', O: '#f77f00',
    y: '#ffe14d', Y: '#ffc800', g: '#8fd16a', G: '#3fa34d', b: '#66aaf0', B: '#2459c4', p: '#c19cf5', P: '#7340c0',
  }),
  pixel: sprite([
    '................',
    '................',
    '................',
    '....rrr...rrr...',
    '...rrrrr.rrrrr..',
    '...rwwrrrrrrrr..',
    '...rwrrrrrrrrr..',
    '...rrrrrrrrrrR..',
    '...rrrrrrrrrrR..',
    '....rrrrrrrrR...',
    '.....rrrrrrR....',
    '......rrrrR.....',
    '.......rrR......',
    '........R.......',
  ], { r: '#ff6b8a', R: '#d63e62', w: '#ffffff' }),
  eraser: svg(outline(diag([
    { len: 6, w: 2, c: '#ffadc2', shade: '#e8708f', hi: '#ffd6e0' },
    { len: 5, w: 2, c: '#7fb3ea', shade: '#4f86c6', hi: '#cfe8ff' },
  ], 2))),
  fill: sprite([
    '................',
    '................',
    '.....kkkkkk.....',
    '....k......k....',
    '....k......k....',
    '..gggggggggggg..',
    '..bbbbbbbbbbbbb.',
    '..gwggggggggg.b.',
    '...wggggggggg.b.',
    '...gggggggggg.bb',
    '...ggggggggGg...',
    '....ggggggGg....',
    '....gggggggg....',
    '................',
  ], { k: '!#5e5e5e', g: '#d9dce6', G: '#a6aab8', w: '#ffffff', b: '#3a86e0' }),
  lasso: sprite([
    '................',
    '....oooooo......',
    '..oooooooooo....',
    '.oooooooooooo...',
    '.ooowoooooooo...',
    '.oowoooooooooo..',
    '.ooooooooooooO..',
    '..ooooooooooOO..',
    '...ooooooooOO...',
    '.....OOOOOO.....',
    '......k.........',
    '.....k..........',
    '.....k..........',
    '......kk........',
    '........k.......',
    '................',
  ], { o: '#ffb347', O: '#d9822b', w: '#ffe2b8', k: '!#5e5e5e' }),
  eyedropper: svg(outline(diag([
    { len: 1, w: 0, c: '#3a86e0' },
    { len: 4, w: 1, c: '#e6f2ff', shade: '#9fcdf5' },
    { len: 1, w: 2, c: '#5e5e5e', shade: '#3a3a3a' },
    { len: 4, w: 2, c: '#ff7aa2', shade: '#d6487a', hi: '#ffb3c9' },
  ], 2))),
  shape: sprite([
    '................',
    '.bbbbb....yyy...',
    '.bbbbb...yyyyy..',
    '.bbbbb...yyyyy..',
    '.bbbbb...yyyyY..',
    '.bbbbB....yyY...',
    '................',
    '................',
    '.......p........',
    '......ppp.......',
    '.....ppppp......',
    '....pppppPP.....',
    '...pppppppPP....',
    '................',
  ], { b: '#66aaf0', B: '#2459c4', y: '#ffe14d', Y: '#d4a000', p: '#ff8fab', P: '#e0607e' }),
  select: glyph([
    '................',
    '....kk.kk.kk....',
    '..k..........k..',
    '.k............k.',
    '................',
    '.k............k.',
    '..k..........k..',
    '....kk.kk.kk....',
    '.......k........',
    '......k.........',
    '.....kkk........',
    '.....kkk........',
    '......k.........',
    '.......k........',
    '........k.......',
    '................',
  ]),
  undo: glyph(UNDO),
  redo: glyph(mirror(UNDO)),
  back: glyph(BACK),
  forward: glyph(mirror(BACK)),
  markprev: glyph(MARK),
  marknext: glyph(mirror(MARK)),
  layers: glyph([
    '................',
    '................',
    '.......kk.......',
    '.....kkkkkk.....',
    '...kkkkkkkkkk...',
    '.kkkkkkkkkkkkkk.',
    '...kkkkkkkkkk...',
    '.k...kkkkkk...k.',
    '..kk...kk...kk..',
    '....kk....kk....',
    '.k....kkkk....k.',
    '..kk........kk..',
    '....kk....kk....',
    '......kkkk......',
    '................',
  ]),
  image: glyph([
    '................',
    '............kk..',
    '............kk..',
    '..........kkkkkk',
    '.kkkkkkkk.kkkkkk',
    '.k..........kk..',
    '.k..........kk..',
    '.k...kk.......k.',
    '.k...kk.......k.',
    '.k......k.....k.',
    '.k.....kkk..k.k.',
    '.k....kkkkkkkkk.',
    '.k...kkkkkkkkkk.',
    '.kkkkkkkkkkkkkk.',
    '................',
  ]),
  sticker: glyph([
    '................',
    '..kkkkkkkkkk....',
    '.k..........k...',
    '.k...........k..',
    '.k...k...k....k.',
    '.k............k.',
    '.k............k.',
    '.k..k......k..k.',
    '.k...kkkkkk...k.',
    '.k............k.',
    '.k.........kkkk.',
    '.k........k..k..',
    '.k........k.k...',
    '..k.......kk....',
    '...kkkkkkkk.....',
    '................',
  ]),
  export: glyph([
    '................',
    '.......kk.......',
    '......kkkk......',
    '.....kkkkkk.....',
    '....kk.kk.kk....',
    '.......kk.......',
    '.......kk.......',
    '.......kk.......',
    '.......kk.......',
    '..kk...kk...kk..',
    '..kk........kk..',
    '..kk........kk..',
    '..kkkkkkkkkkkk..',
    '..kkkkkkkkkkkk..',
    '................',
  ]),
  timing: glyph([
    '................',
    '.....kkkkkk.....',
    '...kk......kk...',
    '..k....k.....k..',
    '..k....k.....k..',
    '.k.....k......k.',
    '.k.....k......k.',
    '.k.....kkkk...k.',
    '.k............k.',
    '.k............k.',
    '..k..........k..',
    '..k..........k..',
    '...kk......kk...',
    '.....kkkkkk.....',
    '................',
  ]),
  trace: glyph([
    '................',
    '................',
    '..........kkk...',
    '.........k...k..',
    '.............k..',
    '............k...',
    '...kkk.....k....',
    '..k...k...k.....',
    '..k....kkk......',
    '..k.............',
    '...k........k...',
    '....k.......kk..',
    '..kkkkkkkkkkkkk.',
    '............kk..',
    '............k...',
    '................',
  ]),
  paper: glyph([
    '................',
    '..kkkkkkkk......',
    '..k......kk.....',
    '..k..k.k.k.k....',
    '..k......kkkk...',
    '..k.k.......k...',
    '..k.....k...k...',
    '..k..k......k...',
    '..k.......k.k...',
    '..k...k.....k...',
    '..k.........k...',
    '..k.k....k..k...',
    '..k.........k...',
    '..kkkkkkkkkkk...',
    '................',
    '................',
  ]),
  studio: glyph([
    '................',
    '.kkkkkkkkkkkkkk.',
    '.k...k....k...k.',
    '.k.k.k....k.k.k.',
    '.k...k....k...k.',
    '.k.k.k....k.k.k.',
    '.k...k....k...k.',
    '.k.k.k....k.k.k.',
    '.k...k....k...k.',
    '.k.k.k....k.k.k.',
    '.k...k....k...k.',
    '.k.k.k....k.k.k.',
    '.k...k....k...k.',
    '.kkkkkkkkkkkkkk.',
    '................',
    '................',
  ]),
  focus: glyph([
    '................',
    '.kkkkk....kkkkk.',
    '.kkkkk....kkkkk.',
    '.kk..........kk.',
    '.kk..........kk.',
    '.kk..........kk.',
    '................',
    '................',
    '................',
    '................',
    '.kk..........kk.',
    '.kk..........kk.',
    '.kk..........kk.',
    '.kkkkk....kkkkk.',
    '.kkkkk....kkkkk.',
    '................',
  ]),
  unfocus: glyph([
    '................',
    '....kk....kk....',
    '....kk....kk....',
    '....kk....kk....',
    '.kkkkk....kkkkk.',
    '.kkkkk....kkkkk.',
    '................',
    '................',
    '................',
    '................',
    '.kkkkk....kkkkk.',
    '.kkkkk....kkkkk.',
    '....kk....kk....',
    '....kk....kk....',
    '....kk....kk....',
    '................',
  ]),
  swap: glyph([
    '................',
    '................',
    '..........kk....',
    '...........kk...',
    '..kkkkkkkkkkkk..',
    '..kkkkkkkkkkkk..',
    '...........kk...',
    '..........kk....',
    '....kk..........',
    '...kk...........',
    '..kkkkkkkkkkkk..',
    '..kkkkkkkkkkkk..',
    '...kk...........',
    '....kk..........',
    '................',
    '................',
  ]),
  play: glyph([
    '................',
    '................',
    '...kk...........',
    '...kkkk.........',
    '...kkkkkk.......',
    '...kkkkkkkk.....',
    '...kkkkkkkkkk...',
    '...kkkkkkkkkkk..',
    '...kkkkkkkkkkk..',
    '...kkkkkkkkkk...',
    '...kkkkkkkk.....',
    '...kkkkkk.......',
    '...kkkk.........',
    '...kk...........',
    '................',
    '................',
  ]),
  pause: glyph([
    '................',
    '................',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '...kkkk..kkkk...',
    '................',
    '................',
  ]),
  plus: glyph([
    '................',
    '................',
    '.......kk.......',
    '.......kk.......',
    '.......kk.......',
    '.......kk.......',
    '.......kk.......',
    '..kkkkkkkkkkkk..',
    '..kkkkkkkkkkkk..',
    '.......kk.......',
    '.......kk.......',
    '.......kk.......',
    '.......kk.......',
    '.......kk.......',
    '................',
    '................',
  ]),
  link: glyph([
    '................',
    '................',
    '................',
    '................',
    '..kkkkk..kkkkk..',
    '.kkkkkk..kkkkkk.',
    '.kk..........kk.',
    '.kk..kkkkkk..kk.',
    '.kk..kkkkkk..kk.',
    '.kk..........kk.',
    '.kkkkkk..kkkkkk.',
    '..kkkkk..kkkkk..',
    '................',
    '................',
    '................',
    '................',
  ]),
  copy: glyph([
    '................',
    '..kkkkkkkkk.....',
    '..kkkkkkkkk.....',
    '..kk.....kk.....',
    '..kk.....kk.....',
    '..kk..kkkkkkkkk.',
    '..kk..kkkkkkkkk.',
    '..kk..kk.....kk.',
    '..kk..kk.....kk.',
    '..kkkkkk.....kk.',
    '..kkkkkk.....kk.',
    '......kk.....kk.',
    '......kkkkkkkkk.',
    '......kkkkkkkkk.',
    '................',
    '................',
  ]),
  empty: glyph([
    '................',
    '.......kk.......',
    '......kkkk......',
    '.....kk..kk.....',
    '....kk....kk....',
    '...kk......kk...',
    '..kk........kk..',
    '.kk..........kk.',
    '.kk..........kk.',
    '..kk........kk..',
    '...kk......kk...',
    '....kk....kk....',
    '.....kk..kk.....',
    '......kkkk......',
    '.......kk.......',
    '................',
  ]),
  onion: glyph([
    '................',
    '................',
    '..k.k.k.........',
    '........k.......',
    'k....kkkkkkkk...',
    '.....kk....kk...',
    'k...kk......kk..',
    '....kk......kk..',
    'k...kk......kk..',
    '....kk......kk..',
    'k....kk....kk...',
    '.....kkkkkkkk...',
    '.k.....k........',
    '...k.k..........',
    '................',
    '................',
  ]),
  loop: glyph([
    '................',
    '.....kkkkkk..k..',
    '...kkk....kkkk..',
    '..kk.......kkk..',
    '..k.......kkkk..',
    '.kk.............',
    '.kk.............',
    '.kk.............',
    '.kk..........kk.',
    '.kk..........kk.',
    '..kk........kk..',
    '..kkk......kkk..',
    '...kkk....kkk...',
    '.....kkkkkk.....',
    '................',
    '................',
  ]),
  flag: glyph([
    '................',
    '...kk...........',
    '...kkkkkkkkkk...',
    '...kkkkkkkkkkk..',
    '...kkkkkkkkkk...',
    '...kkkkkkkkk....',
    '...kkkkkkkkkk...',
    '...kkkkkkkkkkk..',
    '...kk...........',
    '...kk...........',
    '...kk...........',
    '...kk...........',
    '...kk...........',
    '...kk...........',
    '................',
    '................',
  ]),
  rename: glyph([
    '................',
    '...........kk...',
    '..........kkkk..',
    '.........k.kkkk.',
    '........kkk.kkk.',
    '.......kkkkk.k..',
    '......kkkkkkk...',
    '.....kkkkkkk....',
    '....kkkkkkk.....',
    '...kkkkkkk......',
    '..k.kkkkk.......',
    '..kk.kkk........',
    '..kkk.k.........',
    '..kkkk..........',
    '................',
    '................',
  ]),
  more: glyph([
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '..kk...kk...kk..',
    '..kk...kk...kk..',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
  ]),
  trash: glyph([
    '................',
    '......kkkk......',
    '..kkkkkkkkkkkk..',
    '................',
    '...kkkkkkkkkk...',
    '...k.kk..kk.k...',
    '...k.kk..kk.k...',
    '...k.kk..kk.k...',
    '...k.kk..kk.k...',
    '...k.kk..kk.k...',
    '...k.kk..kk.k...',
    '...k.kk..kk.k...',
    '...kkkkkkkkkk...',
    '....kkkkkkkk....',
    '................',
    '................',
  ]),
  merge: glyph([
    '................',
    '.......kk.......',
    '.......kk.......',
    '.......kk.......',
    '.......kk.......',
    '...kk..kk..kk...',
    '....kk.kk.kk....',
    '.....kkkkkk.....',
    '......kkkk......',
    '.......kk.......',
    '................',
    '..kkkkkkkkkkkk..',
    '..kkkkkkkkkkkk..',
    '................',
    '................',
    '................',
  ]),
  eye: glyph([
    '................',
    '................',
    '................',
    '.....kkkkkk.....',
    '...kk......kk...',
    '..k...kkkk...k..',
    '.k...kkkkkk...k.',
    'k....kkkkkk....k',
    'k....kkkkkk....k',
    '.k...kkkkkk...k.',
    '..k...kkkk...k..',
    '...kk......kk...',
    '.....kkkkkk.....',
    '................',
    '................',
    '................',
  ]),
  eyeoff: glyph([
    '................',
    '................',
    '................',
    '................',
    '................',
    '.k............k.',
    '.kk..........kk.',
    '..kkk......kkk..',
    '...kkkkkkkkkk...',
    '..k..kkkkkk..k..',
    '.k..k......k..k.',
    '....k......k....',
    '...k........k...',
    '................',
    '................',
    '................',
  ]),
  sound: glyph([
    '................',
    '......kkkkkkkk..',
    '......kkkkkkkk..',
    '......kk....kk..',
    '......kk....kk..',
    '......kk....kk..',
    '......kk....kk..',
    '......kk....kk..',
    '......kk....kk..',
    '...kkkkk..kkkkk.',
    '..kkkkkk.kkkkkk.',
    '..kkkkkk.kkkkkk.',
    '...kkkk...kkkk..',
    '................',
    '................',
    '................',
  ]),
  check: glyph([
    '................',
    '................',
    '................',
    '.............kk.',
    '............kk..',
    '...........kk...',
    '..........kk....',
    '.........kk.....',
    '..kk....kk......',
    '...kk..kk.......',
    '....kkkk........',
    '.....kk.........',
    '................',
    '................',
    '................',
    '................',
  ]),
} as const;

/**
 * Tool icons: simple shapes with a dark outline (the current text color, so the active tool's outline turns accent)
 * and cheerful flat colors inside, like the old pixel sprites but cleaner. 24×24.
 */
const line = (body: string) =>
  `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const YELLOW = '#ffd23f', PINK = '#ff8fab', RED = '#ff5d5d', BLUE = '#5b9dff', SKY = '#cfe8ff', MINT = '#45c9a0';
const ORANGE = '#ff9f40', WOOD = '#f6c99a', STEEL = '#c3cad6', PURPLE = '#9b7bff', WHITE = '#ffffff';

const TOOL_ICONS: Partial<Record<keyof typeof PIXEL_ICONS, string>> = {
  // a yellow pencil with a pink eraser, point down-left
  pencil: line(`<path d="M15 5l4 4-9.5 9.5-4-4z" fill="${YELLOW}"/><path d="M15 5l2-2a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2l-2 2z" fill="${PINK}"/>`
    + `<path d="M13.5 6.5l4 4" /><path d="M5.5 14.5l4 4L4 21l-1-1z" fill="${WOOD}"/><path d="M3.6 18.6L3 21l2.4-.6z" fill="currentColor"/>`),
  // a gold pen nib with a drop of blue ink
  pen: line(`<path d="M12 3l6 7.5-3.5 9.5h-5L6 10.5z" fill="${YELLOW}"/><path d="M12 3v9"/><circle cx="12" cy="13.2" r="1.6" fill="${WHITE}"/>`
    + `<path d="M9.5 20h5v1.5h-5z" fill="${BLUE}"/>`),
  // a felt marker: white barrel, red cap and tip
  marker: line(`<rect x="8" y="2.5" width="8" height="5" rx="1.5" fill="${RED}"/><rect x="8" y="7.5" width="8" height="7" fill="${WHITE}"/>`
    + `<path d="M8.5 14.5h7l-1.5 4h-4z" fill="${STEEL}"/><path d="M10.5 18.5h3l-.8 3h-1.4z" fill="${RED}"/>`),
  // an orange wax crayon with its paper band
  crayon: line(`<path d="M12 2.5l3 5H9z" fill="${ORANGE}"/><rect x="9" y="7.5" width="6" height="14" rx="1" fill="${ORANGE}"/>`
    + `<rect x="9" y="11" width="6" height="7" fill="#fff1d6"/><path d="M10.5 13.5h3M10.5 15.5h3"/>`),
  // a pink spray can and colored mist
  spray: line(`<rect x="4.5" y="9" width="9" height="12.5" rx="2" fill="${PINK}"/><path d="M6.5 9V6.5h5V9" fill="${STEEL}"/><path d="M11.5 7.5H14"/>`
    + `<rect x="6.5" y="13" width="5" height="4" rx="1" fill="${WHITE}"/>`
    + `<circle cx="17.5" cy="4.5" r="1" fill="${YELLOW}" stroke="none"/><circle cx="20.5" cy="7" r="1" fill="${BLUE}" stroke="none"/>`
    + `<circle cx="17" cy="9" r="1" fill="${MINT}" stroke="none"/><circle cx="21" cy="11" r="1" fill="${PINK}" stroke="none"/>`),
  // blocky pixels in two colors
  pixel: line(`<rect x="3.5" y="3.5" width="8" height="8" rx="1" fill="${PURPLE}"/><rect x="12.5" y="3.5" width="8" height="8" rx="1" fill="${WHITE}"/>`
    + `<rect x="3.5" y="12.5" width="8" height="8" rx="1" fill="${WHITE}"/><rect x="12.5" y="12.5" width="8" height="8" rx="1" fill="${MINT}"/>`),
  // a pink and blue eraser on a slant
  eraser: line(`<path d="M14.5 3.5l6 6-5.2 5.2-6-6z" fill="${PINK}"/><path d="M9.3 8.7l6 6L11 19H6.5l-3-3z" fill="${BLUE}"/><path d="M12 19h8.5"/>`),
  // a blue paint bucket pouring a red drop
  fill: line(`<path d="M11 3.5l7.5 7.5-6.8 6.8a2 2 0 0 1-2.8 0l-4.7-4.7a2 2 0 0 1 0-2.8z" fill="${SKY}"/><path d="M4.5 10.5h13.5l-6.3 6.3a2 2 0 0 1-2.8 0l-4.7-4.7z" fill="${BLUE}"/>`
    + `<path d="M8 2l3 3"/><path d="M20.5 14.5c1.2 1.9 1.8 3 1.8 3.9a1.8 1.8 0 0 1-3.6 0c0-.9.6-2 1.8-3.9z" fill="${RED}"/>`),
  // an orange lasso loop with its rope
  lasso: line(`<ellipse cx="13" cy="9" rx="8" ry="5.5" fill="${ORANGE}"/><ellipse cx="13" cy="9" rx="4.5" ry="2.5" fill="#ffd9a8" stroke="none"/>`
    + `<path d="M7.5 13c-1.5 1.5-2 3.5-.5 5s.5 3.5-2 3.5" stroke="#a0653a"/>`),
  // an eyedropper with a red bulb and a drop
  eyedropper: line(`<path d="M14 6.5l3.5-3.5a2.1 2.1 0 0 1 3 3L17 9.5z" fill="${RED}"/><path d="M12.5 5l6.5 6.5"/>`
    + `<path d="M15.5 8.5L7 17l-3 1 1-3 8.5-8.5z" fill="${SKY}"/><path d="M5 18l2-2" stroke="${RED}" stroke-width="2.2"/>`),
  // a blue square, a yellow circle and a pink triangle
  shape: line(`<rect x="2.5" y="10" width="9.5" height="9.5" rx="1.5" fill="${BLUE}"/><circle cx="16.5" cy="7.5" r="5" fill="${YELLOW}"/>`
    + `<path d="M17 13.5l4.5 7.5h-9z" fill="${PINK}"/>`),
  // a dashed box and a white pointer
  select: line(`<rect x="3" y="3" width="14" height="14" rx="1" fill="${SKY}" fill-opacity=".5" stroke-dasharray="3 3"/>`
    + `<path d="M12.5 12.5l8 3-3.5 1.5-1.5 3.5z" fill="${WHITE}"/>`),
};

/** Brushes that only have the line style. */
const MIXED_MEDIA_ICONS = {
  // newspaper dots: big in the middle, small at the edge
  halftone: line(`<rect x="3" y="3" width="18" height="18" rx="2" fill="${WHITE}"/>`
    + `<g fill="${RED}" stroke="none"><circle cx="8" cy="8" r="1"/><circle cx="12" cy="8" r="1.5"/><circle cx="16" cy="8" r="1"/>`
    + `<circle cx="8" cy="12" r="1.5"/><circle cx="12" cy="12" r="2.2"/><circle cx="16" cy="12" r="1.5"/>`
    + `<circle cx="8" cy="16" r="1"/><circle cx="12" cy="16" r="1.5"/><circle cx="16" cy="16" r="1"/></g>`),
  // a strip of mint washi tape with torn ends
  tape: line(`<path d="M3.5 13.5l1.2-1.6-.9-1.4L5 9l11.5-5.5 1.2 1.6.9-.2.4 1.8 1.5 1.2-.7 1.4L8 15.5l-1.4-.5-1 1.3z" fill="${MINT}" fill-opacity=".85"/>`
    + `<path d="M6.5 11.5l11-5.3" stroke="${WHITE}" stroke-width="1"/><path d="M8 20.5h12" stroke-dasharray="2 2"/>`),
  // a sheet folded corner-down, crease shaded
  fold: line(`<path d="M4 4h16v10l-6 6H4z" fill="${WHITE}"/><path d="M14 20v-6h6z" fill="${STEEL}"/><path d="M4 12l10 2" stroke-dasharray="2 2"/>`),
  // two out-of-line print layers, pink and blue
  riso: line(`<circle cx="10" cy="11" r="6.5" fill="#ff4fa3" fill-opacity=".85" stroke="none"/><circle cx="14" cy="13" r="6.5" fill="${BLUE}" fill-opacity=".75"/>`),
  // a carving gouge on a dark block with white cuts
  linocut: line(`<rect x="3" y="11" width="13" height="10" rx="1.5" fill="#2b2840"/><path d="M6 14.5l4-1M7 17.5l5-1.5" stroke="${WHITE}"/>`
    + `<path d="M13 9l6-6 2 2-6 6z" fill="${WOOD}"/><path d="M13 9l-2 3 3-1" fill="${STEEL}"/>`),
  // a copied page with toner specks
  photocopy: line(`<rect x="5" y="3" width="14" height="18" rx="1.5" fill="${WHITE}"/><path d="M8 8h8M8 11h8M8 14h5" stroke-width="2.2"/>`
    + `<circle cx="15.5" cy="17" r=".8" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r=".6" fill="currentColor" stroke="none"/>`),
  // a flat brush with a thick, opaque yellow tip
  gouache: line(`<path d="M15 3l6 6-4 4-6-6z" fill="${WOOD}"/><path d="M11 7l6 6-3 3-6-6z" fill="${STEEL}"/><path d="M8 10l6 6c-2 3-6 5-11 5 0-5 2-9 5-11z" fill="${YELLOW}"/>`),
  // a soft blue wash with a darker pooled rim
  watercolor: line(`<path d="M4 15c0-5 4-10 9-10s7 4 7 8-4 7-9 7-7-1-7-5z" fill="${SKY}" stroke="${BLUE}"/><path d="M8 12c2-2 5-3 8-2" stroke="${WHITE}"/>`),
  // a black charcoal stick with smudge
  charcoal: line(`<path d="M4 20c4-1 8-3 12-6" stroke="${STEEL}" stroke-width="4" opacity=".6"/><path d="M13 5l6 6-5 5-6-6z" fill="#3a3a48"/>`),
  // sparkly flakes
  glitter: line(`<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" fill="${YELLOW}"/><path d="M18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z" fill="${PINK}"/><circle cx="6" cy="18" r="1.3" fill="${PURPLE}"/>`),
  // a needle and a dashed red thread
  stitch: line(`<path d="M3 18c4-6 10-8 18-9" stroke="${RED}" stroke-dasharray="3 2.5" stroke-width="2"/><path d="M15 4l5 5" stroke-width="2"/><circle cx="16.3" cy="5.3" r=".7" fill="${WHITE}"/>`),
  // a metal staple
  staple: line(`<path d="M5 15V9h14v6" fill="none" stroke-width="2.4"/><path d="M5 9h14" stroke="${STEEL}" stroke-width="1.2"/>`),
  // a brown coffee ring stain
  coffee: line(`<circle cx="12" cy="12" r="7.5" fill="#f3e3cc" stroke="#8a5a2b" stroke-width="2"/><path d="M6.5 9a7 7 0 0 1 6-4" stroke="#8a5a2b" stroke-width="1" opacity=".5"/><circle cx="20.5" cy="18" r="1" fill="#8a5a2b" stroke="none"/>`),
  // a beige roll-off strip of masking tape
  masking: line(`<path d="M3.5 13.5l1.2-1.6-.9-1.4L5 9l11.5-5.5 1.2 1.6.9-.2.4 1.8 1.5 1.2-.7 1.4L8 15.5l-1.4-.5-1 1.3z" fill="#e6d7a8" stroke="#a8925a"/>`),
  // a watercolor blot with a cauliflower bloom inside
  bloom: line(`<path d="M4 15c0-5 4-10 9-10s7 4 7 8-4 7-9 7-7-1-7-5z" fill="${SKY}" stroke="${BLUE}"/><path d="M10 10.5c1-1.5 2.5-1 3 0 1.4-.6 2.4.6 2 1.8 1 .8.4 2.4-.9 2.3-.6 1.2-2.3 1.2-2.8 0-1.3.3-2.2-1-1.5-2 -.7-.8-.4-1.9.2-2.1z" fill="${WHITE}" fill-opacity=".7" stroke="${BLUE}" stroke-width="1"/>`),
  torn: line(`<path d="M5 6l3 1 2-1.5 3 1.2 2.5-1 3.5 1.3-.8 3 1 2.5-1 3 .7 3-3 .7-2.5-1-3 1.2-2-1-3 .8.6-3-1-2.5 1-3z" fill="none" stroke-width="2.6"/><path d="M8.5 9.5h7v5h-7z" stroke="none" fill="none"/>`),
  torn2: line(`<path d="M5 6l3 1 2-1.5 3 1.2 2.5-1 3.5 1.3-.8 3 1 2.5-1 3 .7 3-3 .7-2.5-1-3 1.2-2-1-3 .8.6-3-1-2.5 1-3z" fill="#f3e3cc" stroke-width="2.6"/>`),
};

/** The craft materials (render/materials.ts). */
const MATERIAL_ICONS = {
  // a splat with drops flung out of it
  splatter: line(`<path d="M12 6.5c1.6 0 1.9-2.6 3.4-2.2 1.4.4.2 2.7 1.4 3.7 1.1.9 3.3-.6 3.8.8.5 1.3-1.9 1.7-2 3.2-.1 1.6 2.2 2.5 1.4 3.8-.8 1.2-2.4-.5-3.8.3-1.5.8-.9 3.5-2.5 3.6-1.5.1-1.3-2.4-2.8-2.9-1.6-.5-3 1.6-4.2.6-1.2-1.1 1-2.3.7-3.8-.3-1.6-3-1.6-2.9-3.1.1-1.6 2.6-.7 3.7-1.8.9-.9.2-2.2 1.3-2.5z" fill="${RED}"/>`
    + `<circle cx="4.5" cy="5" r="1.5" fill="${RED}"/><circle cx="20.5" cy="20" r="1.3" fill="${RED}"/><path d="M10 10.5c.6-.7 1.3-1 2.2-1" stroke="${WHITE}"/>`),
  // a loaded palette knife stroke with ridges
  acrylic: line(`<path d="M3 15.5c1-5 5-9.5 10-10 4.5-.5 8 2 8 5.5s-3 4-5.5 5.5S9 21 6 20s-3.5-2.5-3-4.5z" fill="${BLUE}"/>`
    + `<path d="M6.5 16c1-3.5 4-6.5 8-7.2M9.5 17c1-2.5 3.5-4.5 7.5-5.5" stroke="${SKY}"/>`),
  // a finger and the streak it leaves
  finger: line(`<path d="M3 19c3-1 5.5-3 7.5-5.5" stroke="${ORANGE}" stroke-width="5.5"/><path d="M3.5 18.5c2.5-1 4.5-2.5 6-4.3" stroke="#ffd9a8" stroke-width="1.2"/>`
    + `<path d="M10.5 14.5c-1.5-1.5-1-3.2.2-4.4l5.6-5.6a2.9 2.9 0 0 1 4.1 4.1l-5.6 5.6c-1.2 1.2-2.9 1.7-4.3.3z" fill="${WOOD}"/><path d="M11.3 11.2l2.4 2.4" stroke-width="1.2"/>`),
  // a squeezy tube and its raised line
  puffy: line(`<path d="M3 18.5c2-3 4 2 6.5-.5s3.5 1.5 6-.5 3 .5 5-.5" stroke="${PINK}" stroke-width="4.5"/><path d="M4 17.5c1.5-1.5 3 1 5-.7" stroke="${WHITE}" stroke-width="1.2"/>`
    + `<path d="M9.5 13.5l1-3.5L15.5 3.5l4 3.5-5.5 6z" fill="${PURPLE}"/><path d="M10.5 10l3.5 3"/>`),
  // a glue bottle full of glitter
  glue: line(`<path d="M12 2.5l1.3 4h-2.6z" fill="${YELLOW}"/><path d="M8.5 9.5a3 3 0 0 1 3-3h1a3 3 0 0 1 3 3V20a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 8.5 20z" fill="${SKY}"/>`
    + `<g stroke="none"><circle cx="10.7" cy="12" r=".9" fill="${PINK}"/><circle cx="13.3" cy="14" r=".9" fill="${ORANGE}"/><circle cx="10.8" cy="16.3" r=".9" fill="${PURPLE}"/><circle cx="13.2" cy="18.5" r=".9" fill="${MINT}"/></g>`),
  // three shiny discs with their holes
  sequins: line(`<circle cx="8.5" cy="8.5" r="5.2" fill="${PINK}"/><circle cx="16" cy="13" r="5.2" fill="${SKY}"/><circle cx="8.5" cy="17" r="4.2" fill="${YELLOW}"/>`
    + `<g fill="${WHITE}" stroke-width="1.1"><circle cx="8.5" cy="8.5" r="1.1"/><circle cx="16" cy="13" r="1.1"/><circle cx="8.5" cy="17" r=".9"/></g>`),
  // a cut gem seen from above
  gems: line(`<path d="M8 3.5h8l4.5 4.5v8L16 20.5H8L3.5 16V8z" fill="${SKY}"/><path d="M9.5 8h5L16.5 10v4.5l-2 2h-5l-2-2V10z" fill="${WHITE}"/><path d="M8 3.5L9.5 8M16 3.5L14.5 8M20.5 8l-4 2M20.5 16l-4-1.5M16 20.5l-1.5-4M8 20.5l1.5-4M3.5 16l4-1.5M3.5 8l4 2" stroke-width="1.1"/>`),
  // sugar strands
  sprinkles: line(`<g stroke-width="3.4"><path d="M5 6.5l3.5-2" stroke="${PINK}"/><path d="M14.5 4.5l3.2 2.3" stroke="${BLUE}"/><path d="M4.5 13.5l2 3.2" stroke="${MINT}"/><path d="M11 10.5l3.5 1.2" stroke="${ORANGE}"/><path d="M19 12l.8 3.8" stroke="${PURPLE}"/><path d="M10.5 18.8l3.8-1.3" stroke="${RED}"/></g>`),
  // paper bits falling
  confetti: line(`<rect x="4" y="4" width="4.5" height="4.5" rx=".6" transform="rotate(20 6.2 6.2)" fill="${YELLOW}"/><circle cx="16" cy="6" r="2.3" fill="${RED}"/><path d="M11.5 10.5c1.5-1 2 1.5 3.5.5s2 1.5 3.5.5" stroke="${BLUE}" stroke-width="2.4"/>`
    + `<rect x="5" y="13.5" width="2.8" height="6.5" rx=".6" transform="rotate(-25 6.4 16.7)" fill="${MINT}"/><circle cx="13" cy="18" r="1.9" fill="${PURPLE}"/><rect x="17.5" y="15.5" width="3.6" height="3.6" rx=".6" transform="rotate(35 19.3 17.3)" fill="${PINK}"/>`),
  // a gold star sticker
  stars: line(`<path d="M12 2.8l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17l-5.6 3.1 1.2-6.3L3 9.4l6.3-.8z" fill="${YELLOW}"/><path d="M12 6.5v7M12 13.5l-4.5 3M12 13.5l4.5 3" stroke-width="1"/>`),
  // torn flakes of metal
  leaf: line(`<path d="M4 6l4-2 2.5 1.5L14 4l2 3.5-2.5 3-3.5-.5L6.5 12 4 9.5z" fill="#e2ae3f"/><path d="M12 14l3-1.5 2.5 1.3 3-.8.5 4-3 3-3.5-.8L12 20.5l-1.5-3z" fill="#f0c65a"/><path d="M6.5 7l3 1.5M14 16.5l3 .5" stroke="${WHITE}" stroke-width="1.2"/><path d="M5 16l1.8 1.2L6 19l-2-.8z" fill="#cf9630"/>`),
  // a gummy bear
  candy: line(`<circle cx="8.5" cy="4.8" r="1.7" fill="${RED}"/><circle cx="15.5" cy="4.8" r="1.7" fill="${RED}"/><path d="M12 3.5c2.8 0 4.5 1.8 4.5 4 0 1.3-.5 2-1.2 2.7 2 .3 3.2 1.3 3.2 2.3s-1.5 1.3-2.7 1c.4 1 .5 2 .3 3 1.2.5 1.7 1.5 1.4 2.7-.4 1.5-2.8 1.8-4 .5-.9.3-2.1.3-3 0-1.2 1.3-3.6 1-4-.5-.3-1.2.2-2.2 1.4-2.7-.2-1-.1-2 .3-3-1.2.3-2.7 0-2.7-1s1.2-2 3.2-2.3c-.7-.7-1.2-1.4-1.2-2.7 0-2.2 1.7-4 4.5-4z" fill="${RED}"/><path d="M9.5 7c.4-.9 1-1.4 2-1.5" stroke="#ffc2c8"/>`),
  // two googly eyes looking about
  eyes: line(`<circle cx="7.5" cy="12" r="5" fill="${WHITE}"/><circle cx="17" cy="12" r="5" fill="${WHITE}"/><circle cx="8.8" cy="13.7" r="2.3" fill="currentColor" stroke="none"/><circle cx="16" cy="13.9" r="2.3" fill="currentColor" stroke="none"/><circle cx="8" cy="12.9" r=".7" fill="${WHITE}" stroke="none"/><circle cx="15.2" cy="13.1" r=".7" fill="${WHITE}" stroke="none"/>`),
  // a four-hole button
  buttons: line(`<circle cx="12" cy="12" r="8.7" fill="${BLUE}"/><circle cx="12" cy="12" r="6" stroke-width="1.2"/><g fill="${WHITE}" stroke-width="1.1"><circle cx="10.2" cy="10.2" r="1.1"/><circle cx="13.8" cy="10.2" r="1.1"/><circle cx="10.2" cy="13.8" r="1.1"/><circle cx="13.8" cy="13.8" r="1.1"/></g>`),
  // fluffy balls
  pompoms: line(`<circle cx="9" cy="9.5" r="5.5" fill="${PINK}" stroke-dasharray="1.5 1.7"/><circle cx="16.5" cy="15.5" r="4.7" fill="${YELLOW}" stroke-dasharray="1.5 1.7"/><circle cx="7" cy="18.5" r="2.7" fill="${MINT}" stroke-dasharray="1.3 1.5"/>`),
  // a daisy with a leaf
  flowers: line(`<g fill="${WHITE}"><ellipse cx="11" cy="5" rx="2.2" ry="3"/><ellipse cx="11" cy="14.5" rx="2.2" ry="3"/><ellipse cx="6.2" cy="9.7" rx="3" ry="2.2"/><ellipse cx="15.8" cy="9.7" rx="3" ry="2.2"/></g><circle cx="11" cy="9.7" r="2.6" fill="${YELLOW}"/><path d="M14 21c0-3 2.5-5 6.5-5 0 3.5-2.5 5.5-6.5 5z" fill="${MINT}"/>`),
  // a string of pearls
  pearls: line(`<path d="M3 7c3 9 15 9 18 0" stroke-width="1"/><g fill="#fbf4e8"><circle cx="4" cy="8.5" r="2.2"/><circle cx="7.3" cy="12.3" r="2.4"/><circle cx="12" cy="14" r="2.8"/><circle cx="16.7" cy="12.3" r="2.4"/><circle cx="20" cy="8.5" r="2.2"/></g>`),
  // a ball of yarn
  yarn: line(`<circle cx="11" cy="11" r="7.5" fill="${ORANGE}"/><path d="M5 7.5c4 0 9 3.5 11 9M4 11.5c3 .5 6.5 3 8 6.5M9 4c3.5 1 7.5 4 9 8" stroke-width="1.3"/><path d="M15.5 17c1.5 2.5 4 3.5 6 3.5" stroke="${ORANGE}" stroke-width="2"/>`),
  // a roll of patterned tape
  washi: line(`<path d="M9.5 4C5.5 4 3 7.5 3 12s2.5 8 6.5 8H21v-3.5l-1.5-1 1.5-1.5-1.5-1.2L21 11.5h-5C16 7 13.5 4 9.5 4z" fill="#ffc2d6"/><ellipse cx="9.5" cy="11.5" rx="2.6" ry="3.4" fill="${WHITE}"/><g fill="${WHITE}" stroke="none"><circle cx="13" cy="16.5" r="1"/><circle cx="16.5" cy="14" r="1"/><circle cx="17" cy="18" r="1"/><circle cx="5.8" cy="16" r=".9"/></g>`),
};

/** A little picture (sky, sun and hill) that a modifier changes. */
const SCENE_TOP = `<rect x="3" y="3" width="18" height="18" rx="2.5" fill="${SKY}"/>`;
/** The brushes that change what is under them (model/looks.ts). */
const LOOK_ICONS = {
  // scissors opening a window
  'look-reveal': line(`<rect x="3" y="3" width="18" height="18" rx="2.5" fill="${WHITE}"/><path d="M7 8.5c2-2.5 8-2.8 10 0s1 7-2 8-7 0-8-2.5-1.2-4 0-5.5z" fill="#3a3f7a" stroke-dasharray="2.2 2"/><g fill="${YELLOW}" stroke="none"><circle cx="10.5" cy="10" r=".9"/><circle cx="14.3" cy="12" r="1.1"/><circle cx="11" cy="14.3" r=".8"/></g>`),
  // a piece cut out and moved, with its white rim
  'look-lift': line(`<rect x="3" y="3" width="12" height="12" rx="2" fill="${SKY}" stroke-dasharray="2.5 2.3"/><path d="M10 11.5l5-2.5 5.5 2.5 1 5-3.5 5h-6l-3-4.5z" fill="${WHITE}"/><path d="M12.3 13l3-1.5 3.2 1.5.6 2.8-2 2.7h-3.4l-1.8-2.6z" fill="${ORANGE}" stroke="none"/>`),
  // the hill in dots
  'look-halftone': line(`${SCENE_TOP}<g fill="currentColor" stroke="none"><circle cx="7" cy="7.5" r=".7"/><circle cx="12" cy="7.5" r=".9"/><circle cx="17" cy="7.5" r=".7"/><circle cx="7" cy="12.3" r="1.4"/><circle cx="12" cy="12.3" r="1.7"/><circle cx="17" cy="12.3" r="1.4"/><circle cx="7" cy="17" r="2"/><circle cx="12" cy="17" r="2.2"/><circle cx="17" cy="17" r="2"/></g>`),
  // half in color, half gray
  'look-bw': line(`<path d="M12 3h6.5A2.5 2.5 0 0 1 21 5.5v13a2.5 2.5 0 0 1-2.5 2.5H12z" fill="${ORANGE}"/><path d="M12 3H5.5A2.5 2.5 0 0 0 3 5.5v13A2.5 2.5 0 0 0 5.5 21H12z" fill="#8d909c"/><circle cx="12" cy="12" r="4.2" fill="${YELLOW}"/><path d="M12 7.8a4.2 4.2 0 0 0 0 8.4z" fill="${WHITE}"/>`),
  // a creased sheet
  'look-paper': line(`<path d="M4 3.5h16v13l-4 4H4z" fill="#f3e3cc"/><path d="M20 16.5h-4v4z" fill="${WHITE}"/><path d="M4 9.5l16-1.5M11 3.5l1 17" stroke-width="1" stroke-dasharray="3 1.5"/>`),
  // two inks overprinted on a picture
  'look-riso': line(`<rect x="3" y="3" width="18" height="18" rx="2.5" fill="${WHITE}"/><path d="M3.9 17l4.6-6 4 4.5 3-3.5 4.6 5v1.5a1.8 1.8 0 0 1-1.8 1.8H5.7A1.8 1.8 0 0 1 3.9 18.5z" fill="${BLUE}" fill-opacity=".8" stroke="none"/><circle cx="14.5" cy="9.5" r="4" fill="#ff4fa3" fill-opacity=".75" stroke="none"/>`),
  // a dark, blotchy copy
  'look-photocopy': line(`<rect x="3.5" y="3" width="17" height="18" rx="2" fill="${WHITE}"/><path d="M6.5 17.5l3.5-6 3 4 2-2.5 2.8 4.5z" fill="currentColor"/><circle cx="15" cy="8" r="2" fill="currentColor"/><g fill="currentColor" stroke="none"><circle cx="7" cy="6.5" r=".6"/><circle cx="9.5" cy="8" r=".4"/><circle cx="18" cy="11" r=".5"/></g>`),
  // stacked paper hills
  'look-cutpaper': line(`<rect x="3" y="3" width="18" height="18" rx="2.5" fill="#ffe9c2"/><path d="M3 11c3-3 6 1 9-1s6-2.5 9 0v5H3z" fill="${ORANGE}"/><path d="M3 15c3-2 5 1 9-.5s6-1 9 1v3a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5z" fill="${RED}"/>`),
  // a strip of film
  'look-negative': line(`<rect x="3" y="4" width="18" height="16" rx="1.5" fill="#4a3322"/><rect x="6.5" y="7.5" width="11" height="9" rx="1" fill="#ff9f40"/><path d="M7.5 15.5l3-4 2.5 2.5 1.5-1.5 2.5 3z" fill="#4a3322" stroke="none"/><g stroke="${WHITE}" stroke-width="1.3"><path d="M6 5.9h.1M10 5.9h.1M14 5.9h.1M18 5.9h.1M6 18.2h.1M10 18.2h.1M14 18.2h.1M18 18.2h.1"/></g>`),
  // a cloudy sheet over the picture
  'look-tracing': line(`<circle cx="9.5" cy="10" r="6" fill="${BLUE}"/><path d="M9 6.5l11-3 1.5 13-11 3.5z" fill="${WHITE}" fill-opacity=".72"/><path d="M12.5 12.5c1.5-1.5 3.5-2 5.5-1.5" stroke-width="1.2" stroke-opacity=".6"/>`),
  // small tiles
  'look-mosaic': line(`<g stroke-width="1.2"><rect x="3" y="3" width="5.5" height="5.5" rx="1" fill="${BLUE}"/><rect x="9.3" y="3" width="5.5" height="5.5" rx="1" fill="${SKY}"/><rect x="15.5" y="3" width="5.5" height="5.5" rx="1" fill="${YELLOW}"/><rect x="3" y="9.3" width="5.5" height="5.5" rx="1" fill="${SKY}"/><rect x="9.3" y="9.3" width="5.5" height="5.5" rx="1" fill="${MINT}"/><rect x="15.5" y="9.3" width="5.5" height="5.5" rx="1" fill="${SKY}"/><rect x="3" y="15.5" width="5.5" height="5.5" rx="1" fill="${MINT}"/><rect x="9.3" y="15.5" width="5.5" height="5.5" rx="1" fill="${MINT}"/><rect x="15.5" y="15.5" width="5.5" height="5.5" rx="1" fill="${ORANGE}"/></g>`),
  // three plates out of line
  'look-misprint': line(`<g stroke="none"><circle cx="10" cy="10" r="6" fill="#28c0ea" fill-opacity=".8"/><circle cx="14" cy="10.8" r="6" fill="#ff3d8f" fill-opacity=".7"/><circle cx="12" cy="14.2" r="6" fill="${YELLOW}" fill-opacity=".75"/></g>`),
  // two colored gels crossing
  'look-gel': line(`<path d="M4 4.5l11-1.5 1.5 12-11 1.5z" fill="${PINK}" fill-opacity=".75"/><path d="M9 8.5l11.5 1-1 11.5L8 20z" fill="${BLUE}" fill-opacity=".6"/>`),
  // engraved lines
  'look-engrave': line(`<rect x="3" y="3" width="18" height="18" rx="2.5" fill="${WHITE}"/><g stroke-width="1.3"><path d="M5.5 9L9 5.5M5.5 13L13 5.5M5.5 17l11.5-11.5M7 19.5L19 7.5M11 19.5l8-8M15 19.5l4-4"/></g>`),
  // a sketched hill and sun
  'look-pencil': line(`<rect x="3" y="3" width="18" height="18" rx="2.5" fill="${WHITE}"/><path d="M4.5 17.5l5-7 3.5 4.5 2-2.5 4.5 5" stroke-width="1.3"/><circle cx="15.5" cy="7.8" r="2" stroke-width="1.3"/><path d="M7 17l3-4M10 17.5l2.3-3M14 17.5l1.7-2.2" stroke-width=".9"/>`),
  // short thick dabs
  'look-paint': line(`<g stroke-width="4"><path d="M5.5 7.5c2-1 4-1 5.5 0" stroke="${BLUE}"/><path d="M14 6c1.5-.8 3-.7 4.5.3" stroke="${SKY}"/><path d="M5 13c1.7-1 3.5-1 5 .2" stroke="${MINT}"/><path d="M14 12.2c1.7-.9 3.5-.7 5 .3" stroke="${YELLOW}"/><path d="M6 18.7c1.7-.9 3.3-.8 4.8.1" stroke="${ORANGE}"/><path d="M14.5 18.2c1.5-.8 3-.7 4.5.2" stroke="${RED}"/></g>`),
  // waxy hatching over the picture
  'look-crayon': line(`<rect x="3" y="3" width="18" height="18" rx="2.5" fill="${WHITE}"/><g stroke-width="2.6"><path d="M5.5 10.5l4-5" stroke="${BLUE}"/><path d="M6 16l7.5-10" stroke="${BLUE}"/><path d="M8.5 18.5l9-12" stroke="${MINT}"/><path d="M13 18.5l5.5-7.3" stroke="${ORANGE}"/></g>`),
  // strips laid back crooked
  'look-strips': line(`<g stroke-width="1.3"><path d="M4.5 3.5h13.5v4H4.5z" fill="${SKY}"/><path d="M6.5 8h13.5v4H6.5z" fill="${YELLOW}"/><path d="M3.5 12.5H17v4H3.5z" fill="${MINT}"/><path d="M7 17h13.5v4H7z" fill="${ORANGE}"/></g>`),
  // smeared while it was scanned
  'look-drag': line(`<rect x="3" y="3" width="18" height="18" rx="2.5" fill="${WHITE}"/><path d="M5.5 7h9M5.5 9.8c3 0 3.5 1.2 6.5 1.2s4-1.6 7-1.6M5.5 13c2.5 0 4 2 7 2s4-2.6 6.5-2.6M5.5 17.5h13" stroke="${PURPLE}" stroke-width="2"/>`),
  // a magnifying glass over the picture
  'look-zoom': line(`<circle cx="10" cy="10" r="6.7" fill="${SKY}"/><path d="M15 15l5.5 5.5" stroke-width="2.8"/><path d="M4.2 12.5c2-2.5 3.8-2.5 5.8-.5s3.8 1.5 6 .3" stroke="${MINT}" stroke-width="2"/><circle cx="12.3" cy="7.5" r="1.4" fill="${YELLOW}" stroke="none"/>`),
  // a crushed sheet
  'look-crumple': line(`<path d="M5 4.5L10 3l5 1.5 5-1 .5 6-1 5 1.2 5L15 21l-5-1-5.5 1L3.5 15l1-5z" fill="${WHITE}"/><path d="M10 3l-1.5 6L4.5 10M8.5 9l6 2.5 6-2M14.5 11.5L13 16.5l2 4.5M13 16.5l-9.5-1.5M8.5 9l4.5 7.5M15 4.5l-.5 7" stroke-width="1"/>`),
  // the picture in flakes of glitter
  'look-glitter': line(`<rect x="3" y="3" width="18" height="18" rx="2.5" fill="${PURPLE}"/><g fill="${WHITE}" stroke="none"><path d="M9 5.5l.9 2.6 2.6.9-2.6.9L9 12.5l-.9-2.6L5.5 9l2.6-.9z"/><path d="M16 12l.8 2.2 2.2.8-2.2.8L16 18l-.8-2.2-2.2-.8 2.2-.8z"/><circle cx="16.5" cy="7" r="1"/><circle cx="8" cy="17" r="1.1"/><circle cx="12" cy="14" r=".7"/></g>`),
  // shiny metal foil
  'look-foil': line(`<path d="M4 5l8-1.5L20.5 5v14l-8.5 1.5L4 19z" fill="#e9b733"/><path d="M4 12l5-7.7M4 18l10-14M9 20L19.5 5M15 20l5.5-8" stroke="#fff3c9" stroke-width="1.5"/><path d="M4 5l8-1.5L20.5 5v14l-8.5 1.5L4 19z"/>`),
};

type IconKey = keyof typeof PIXEL_ICONS | keyof typeof MIXED_MEDIA_ICONS | keyof typeof MATERIAL_ICONS | keyof typeof LOOK_ICONS;
export const ICONS: Record<IconKey, string> = { ...PIXEL_ICONS, ...TOOL_ICONS, ...MIXED_MEDIA_ICONS, ...MATERIAL_ICONS, ...LOOK_ICONS } as Record<IconKey, string>;

export type IconName = keyof typeof ICONS;
