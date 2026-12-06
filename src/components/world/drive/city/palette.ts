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
