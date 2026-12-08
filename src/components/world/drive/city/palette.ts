// The city's own colours (MV-W14-03, D-118): asphalt is asphalt and the Purple Line is purple in
// every theme — these are facts about Bengaluru, not UI chrome, so they are data here (the one
// documented exception to rule 13's "no hex in components"; the HUD, cards and buttons around
// the canvas stay on theme tokens). Source: docs/plan/world-art/bengaluru-references.md.
// Dark themes get a night mode (dimmed city, lit windows) derived from the theme's --bg.

export interface CityPalette {
  ground: string;
  asphalt: string;
  asphaltLane: string;
  laneLine: string;
  kerb: string;
  kerbYellow: string;
  kerbBlack: string;
  paver: string;
  park: string;
  pitch: string;
  wood: string;
  water: string;
  canopy: string[];
  trunk: string;
  wallCream: string;
  wallOchre: string;
  wallGrey: string;
  wallShade: string;
  roofSlab: string;
  roofTile: string;
  edge: string;
  granite: string;
  graniteShade: string;
  heritageRed: string;
  heritageTrim: string;
  glass: string;
  glassShade: string;
  metroDeck: string;
  metroPurple: string;
  metroPier: string;
  stadiumSeat: string;
  bmtcBlue: string;
  autoYellow: string;
  autoBlack: string;
  autoGreen: string;
  carColours: string[];
  /** The player's car (the app's accent, kept constant across themes so it reads on every map). */
  playerCar: string;
  playerCabin: string;
  busWhite: string;
  shadow: string;
  label: string;
  labelBg: string;
  night: boolean;
  window: string;
  /** The guidance line on the road and the minimap (W16). */
  navRoute: string;
}

const DAY: CityPalette = {
  ground: '#e9e3d6',
  asphalt: '#5a5a57',
  asphaltLane: '#6b6b66',
  laneLine: '#d9d4c3',
  kerb: '#9c9a94',
  kerbYellow: '#f2c230',
  kerbBlack: '#1e1e1e',
  paver: '#b9b5ab',
  park: '#9fbf86',
  pitch: '#8fb77a',
  wood: '#7ea46a',
  water: '#8fb0c3',
  canopy: ['#3f6b35', '#4a7a3c', '#56843f', '#e0442b', '#8a7bc8', '#f3b6cb'],
  trunk: '#6b5340',
  wallCream: '#ede7da',
  wallOchre: '#e9d9a0',
  wallGrey: '#cfcac0',
  wallShade: '#c2bbae',
  roofSlab: '#b5b0a6',
  roofTile: '#9c4f3a',
  edge: '#8f8878',
  granite: '#b9b5a8',
  graniteShade: '#a39f93',
  heritageRed: '#a3452e',
  heritageTrim: '#ede6d6',
  glass: '#7f9aa6',
  glassShade: '#5f7a86',
  metroDeck: '#a8a8a4',
  metroPurple: '#6a2c91',
  metroPier: '#8f8f8b',
  stadiumSeat: '#cfcbc2',
  bmtcBlue: '#1f4e9c',
  autoYellow: '#f5c518',
  autoBlack: '#1c1c1c',
  autoGreen: '#2f8f46',
  carColours: ['#d8d6cf', '#9a9a96', '#3a3a3a', '#b84509', '#2d5c8a', '#c9c3a6', '#8c2d2d'],
  playerCar: '#b84509',
  playerCabin: '#f6f1e7',
  busWhite: '#f2f2f2',
  shadow: 'rgba(30, 24, 18, 0.22)',
  label: '#2a2420',
  labelBg: 'rgba(255, 252, 245, 0.88)',
  night: false,
  window: '#f2b35c',
  navRoute: '#1f6fe0',
};

const NIGHT: CityPalette = {
  ...DAY,
  ground: '#1a1d22',
  asphalt: '#303236',
  asphaltLane: '#393c41',
  laneLine: '#7a796c',
  kerb: '#55565a',
  paver: '#3d3f42',
  park: '#2b4a2c',
  pitch: '#2f4f30',
  wood: '#25402a',
  water: '#2a3b4a',
  canopy: ['#203a20', '#264426', '#2b4b25', '#5a2a1f', '#3d3860', '#5c4650'],
  trunk: '#2e2620',
  wallCream: '#5e5c56',
  wallOchre: '#605a46',
  wallGrey: '#55585c',
  wallShade: '#42454a',
  roofSlab: '#4a4c50',
  roofTile: '#4a2a22',
  edge: '#2a2a2a',
  granite: '#5e5d58',
  graniteShade: '#46453f',
  heritageRed: '#5a2b20',
  heritageTrim: '#6b665a',
  glass: '#2f4652',
  glassShade: '#22343d',
  metroDeck: '#4a4a48',
  metroPurple: '#8a4ab8',
  metroPier: '#3f3f3d',
  stadiumSeat: '#4a4947',
  shadow: 'rgba(0, 0, 0, 0.35)',
  label: '#efe9dc',
  labelBg: 'rgba(20, 20, 24, 0.82)',
  night: true,
  window: '#f2b35c',
  navRoute: '#5aa3ff',
};

/** Relative luminance of a CSS hex colour (0–1); non-hex values count as light. */
export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 1;
  const n = parseInt(m[1]!, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Day or night city from the theme's background token. */
export function cityPalette(themeBg: string): CityPalette {
  return luminance(themeBg) < 0.4 ? NIGHT : DAY;
}

// ---------------------------------------------------------------------------------------------
// The player's diecast (W16-06, D-121): paints and liveries are facts about the toy cars, not
// UI chrome — same exception as the city colours above.
// ---------------------------------------------------------------------------------------------

/** Diecast paints a hashed fallback picks from (Spectraflame-era: candy, metallic, two bold
 *  flats) when the catalogue name says nothing about colour. */
export const DIECAST_PAINTS: string[] = [
  '#c8102e', // candy apple red
  '#1f4fa3', // spectraflame blue
  '#2e8b3d', // lime-ish racing green
  '#f28c28', // orange
  '#7b3fa0', // grape
  '#1f9e9b', // teal
  '#c9a227', // gold
  '#cfd3d6', // silver
  '#23252a', // gloss black
];

/** Well-known liveries by catalogue name (lower-case substring → paint). First match wins. */
export const LIVERIES: Array<[string, string]> = [
  ['skyline', '#2d5fb3'], // Bayside blue
  ['gt-r', '#2d5fb3'],
  ['supra', '#c21e2a'], // Renaissance red
  ['gt3', '#3f8f3e'], // Lizard green
  ['911', '#c8102e'], // Guards red
  ['porsche', '#cfd3d6'],
  ['ferrari', '#d7232c'], // Rosso corsa
  ['lamborghini', '#f0c419'], // Giallo
  ['mustang', '#1d62d1'], // Grabber blue
  ['camaro', '#f5c518'],
  ['corvette', '#c8102e'],
  ['mini', '#174d33'], // British racing green
  ['jaguar', '#174d33'],
  ['m3', '#2b6cc4'],
  ['civic', '#eeeeea'], // Championship white
  ['defender', '#6b7d5a'], // Keswick / Pangea
  ['land cruiser', '#d9cdb4'], // beige
  ['range rover', '#2b2f36'],
  ['g-class', '#1e2024'],
  ['g 63', '#1e2024'],
  ['jeep', '#b7a06a'],
  ['raptor', '#2a5fb5'],
  ['hilux', '#f0f0ee'],
  ['beetle', '#9ad0e6'],
  ['kombi', '#8fd1c8'],
  ['bus', '#8fd1c8'],
  ['ambulance', '#f0f0ee'],
  ['taxi', '#f5c518'],
  ['police', '#eeeeea'],
];

/** Shared diecast materials: window tint, chrome, tyre rubber, lamp lenses. */
export const DIECAST_MATERIALS = {
  glass: '#223042',
  glassNight: '#30425a',
  chrome: '#d9dde2',
  tyre: '#17181a',
  tyreWall: '#26272b',
  headlamp: '#fff2c8',
  taillamp: '#e5231b',
  grille: '#1c1d20',
  /** Black lower cladding, arch lips, bumpers on the off-roaders. */
  cladding: '#2a2b2e',
  /** Inside the wheel wells. */
  well: '#0b0c0e',
  plate: '#f4f1e8',
  /** The contrast roof of a Mini, a Kombi's upper half, an auto's hood. */
  contrastRoof: '#f3f1ea',
  autoHood: '#1f2124',
} as const;

/** Street-car paints for the traffic fleet: what a real Bengaluru road looks like (white and
 *  silver first), with the odd red and blue. */
export const TRAFFIC_PAINTS: string[] = [
  '#eeeeea',
  '#d9dadb',
  '#9c9ea3',
  '#4a4d53',
  '#1d1f23',
  '#b8252b',
  '#2b4f8f',
  '#e8e4d6',
  '#7a3f1f',
];
