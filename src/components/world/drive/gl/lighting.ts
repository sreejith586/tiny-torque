// Day and night for the drive view (MV-W15): sky, fog and sun. Night follows the theme's --bg
// exactly as the 2.5D map does (palette.ts), so the two views always agree.
import { vec3Normalize } from './mat';
import type { Lighting } from './renderer';

export const DAY_LIGHT: Lighting = {
  sky: [0.62, 0.78, 0.92],
  fog: [0.84, 0.88, 0.92],
  lightDir: vec3Normalize([0.35, 0.8, 0.25]),
  sun: 0.75,
  ambient: 0.55,
  fogNear: 160,
  fogFar: 520,
};

export const NIGHT_LIGHT: Lighting = {
  sky: [0.05, 0.07, 0.12],
  fog: [0.08, 0.1, 0.15],
  lightDir: vec3Normalize([0.2, 0.8, 0.3]),
  sun: 0.18,
  ambient: 0.38,
  fogNear: 110,
  fogFar: 420,
};
