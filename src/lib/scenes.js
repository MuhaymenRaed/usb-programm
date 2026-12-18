/**
 * The colours of every section's background.
 *
 * All of them are picked out of the brand photograph: the champagne of the ring
 * and the lamp light everywhere, then one companion per section — the burgundy
 * of the shirt, the sand of the jacket, the green of the plant, the blue glow of
 * the laptops. A software category borrows a little of its own colour instead,
 * so Drivers and Gaming do not feel like the same page.
 *
 *   colours: ground, tone, second tone, beam, lamp, shade
 *            the wall, a haze over it, a pool of a second colour, the broad
 *            beam of light across it, the lamp in the visitor's hand, and the
 *            side the light does not reach
 *   turn:    which way the beam falls (radians)
 *   weave:   how large the haze, the pool and the beam are
 */

// Light: the same room at golden hour. A honey wall deepening to bronze-gold,
// a bright cream beam across it and a lamp brighter than the wall — the dark
// theme's light, seen by day.
const LIGHT = {
  explore: { colours: ['#efd9aa', '#e6c283', '#eabda3', '#fff6e0', '#fff1cc', '#dcb571'], turn: 0, weave: 1 },
  library: { colours: ['#eedcab', '#e2c680', '#cbd9a5', '#fffbe6', '#fff3cc', '#d2b46f'], turn: 0.22, weave: 0.92 },
  sysinfo: { colours: ['#e9e2d2', '#bccfe0', '#e9c88b', '#fbfdff', '#fff4d8', '#c9b48c'], turn: -0.2, weave: 1.12 },
  settings: { colours: ['#ecd6bb', '#e0b98e', '#d9c0e0', '#fff8f0', '#fff0d6', '#d2aa7e'], turn: 0.14, weave: 0.86 },
  about: { colours: ['#f0d39b', '#e8ba66', '#eab59c', '#fff3d6', '#fff0c4', '#dcae62'], turn: -0.12, weave: 1.06 },
};

const DARK = {
  explore: { colours: ['#141116', '#2c1f15', '#28161c', '#4a3018', '#e9c57c', '#08070a'], turn: 0, weave: 1 },
  library: { colours: ['#121312', '#1f2417', '#2b1f14', '#39391b', '#dfcd86', '#070807'], turn: 0.22, weave: 0.92 },
  sysinfo: { colours: ['#111318', '#17222e', '#291d15', '#25405a', '#d9d3c0', '#06080b'], turn: -0.2, weave: 1.12 },
  settings: { colours: ['#131116', '#281e1c', '#211930', '#42302f', '#e6c99a', '#08070a'], turn: 0.14, weave: 0.86 },
  about: { colours: ['#151013', '#37230f', '#371520', '#654117', '#f2cc80', '#080607'], turn: -0.12, weave: 1.06 },
};

// How bright the lamp is and how deep the shaded side — and the
// range of brightness (relative luminance, as WCAG defines it) the result is kept
// in. The limits are where the quietest text colours that lie directly on the
// background (--text-2, --accent-text and their kind in global.css) still have a
// contrast of 4.5 : 1. They hold for any category colour, and under any light.
const FINISH = {
  light: { sheen: 0.95, shade: 0.8, range: [0.52, 0.57, 1.5, 2] },
  dark: { sheen: 0.3, shade: 0.6, range: [-1, -0.5, 0.038, 0.08] },
};

const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function blend(from, to, amount) {
  const a = parse(from);
  const b = parse(to);
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * amount).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A category's page: the brand's champagne, and beside it a veil of the
 * category's own colour. The two are kept as separate tones rather than mixed
 * into one — blue stirred into gold is only grey.
 */
const beamOf = (base) => base.colours[3];

function tinted(base, colour, theme) {
  const [ground, tone, , , light, shadow] = base.colours;
  if (theme === 'dark') {
    const black = '#0e0d11';
    return [ground, tone, blend(black, colour, 0.17), blend(black, colour, 0.3), blend(light, colour, 0.12), shadow];
  }
  return [
    ground,
    tone,
    blend('#ffffff', colour, 0.36),
    beamOf(base),
    light,
    blend('#dcb571', blend('#ffffff', colour, 0.45), 0.5),
  ];
}

/**
 * @param {string} section   'explore' | 'library' | … | a category id
 * @param {'light'|'dark'} theme
 * @param {object} [category] { color, index } when the section is a category
 */
export function sceneFor(section, theme, category) {
  const set = theme === 'dark' ? DARK : LIGHT;
  const finish = FINISH[theme === 'dark' ? 'dark' : 'light'];

  if (category && /^#[0-9a-f]{6}$/i.test(category.color || '')) {
    // Neighbouring categories hang a little differently, so moving between
    // them turns the light instead of only changing its colour.
    const turn = [0.1, -0.14, 0.2, -0.06, 0.16][(category.index || 0) % 5];
    return { colours: tinted(set.explore, category.color, theme), turn, weave: 1.02, ...finish };
  }
  return { ...(set[section] || set.explore), ...finish };
}
