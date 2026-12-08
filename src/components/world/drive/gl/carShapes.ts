// The diecast shapes (W16-07, D-122, pure data): every car on the drive map is lofted from one
// of these — a deck line (the top of the lower body, bonnet → belt → boot), a plan line (half
// width along the length), a greenhouse (windscreen base / top, rear glass top / base, roof
// height, tumblehome) and a lamp / wing / extras vocabulary. Six generic bodies carry any
// catalogue name; a dozen signature models are proportioned after the real car (an R34's long
// bonnet and quad round tails, a 911's fastback and ducktail, a Defender's slab sides and the
// spare on the door, a Kombi's flat face) so the garage's star reads as itself at a glance. Metres,
// real-car scale; the collision footprint (CAR.halfL / halfW) stays what it is. Bus and auto are
// traffic-only shapes.
import type { BodyStyle } from '../carSpec';

export type LampStyle = 'slim' | 'round' | 'quad' | 'vertical';
export type TailStyle = 'slim' | 'round' | 'quad' | 'tribar' | 'vertical' | 'bar';
export type WingStyle = 'lip' | 'gt' | 'ducktail';

export type ShapeKey =
  | BodyStyle
  | 'r34'
  | 'p911'
  | 'supra'
  | 'mustang'
  | 'mini'
  | 'beetle'
  | 'defender'
  | 'gwagen'
  | 'jimny'
  | 'kombi'
  | 'wedge'
  | 'f40'
  | 'bus'
  | 'auto';

export interface CarShape {
  halfL: number;
  halfW: number;
  /** Underbody height. */
  floor: number;
  wheelR: number;
  wheelW: number;
  wheelbase: number;
  /** Where the wheelbase is centred (u). */
  axleMid: number;
  /** Half track: the wheel centres' v. */
  track: number;
  /** Top of the lower body, front → back: [u, y]. */
  deck: Array<[number, number]>;
  /** Half width in plan, front → back: [u, w]. */
  plan: Array<[number, number]>;
  cabin: {
    /** Windscreen base u. */
    a: number;
    /** Windscreen top u. */
    b: number;
    /** Rear glass top u. */
    c: number;
    /** Rear glass base u. */
    d: number;
    roof: number;
    /** How far the glass sits inside the plan width (the sill). */
    inset: number;
    /** Roof half width ÷ base half width. */
    tumble: number;
    /** Pillars between the doors / windows (u). */
    pillars: number[];
  };
  lamps: LampStyle;
  tails: TailStyle;
  wing?: WingStyle;
  rails?: boolean;
  spare?: boolean;
  bed?: boolean;
  /** Contrast roof + pillars (Mini, Kombi). */
  twoTone?: boolean;
  /** Dark lower body + arch lips (SUVs, pickups). */
  cladding?: boolean;
  splitter?: boolean;
  exhaust: 0 | 1 | 2 | 4;
  /** Door seams per side (u). */
  doors: number[];
  /** A three-wheeler (the auto): one wheel up front. */
  trike?: boolean;
}

const COUPE: CarShape = {
  halfL: 2.15,
  halfW: 0.92,
  floor: 0.22,
  wheelR: 0.33,
  wheelW: 0.24,
  wheelbase: 2.55,
  axleMid: 0.05,
  track: 0.76,
  deck: [
    [2.15, 0.52],
    [1.9, 0.68],
    [0.9, 0.76],
    [0.45, 0.8],
    [-1.3, 0.82],
    [-1.9, 0.86],
    [-2.15, 0.7],
  ],
  plan: [
    [2.15, 0.78],
    [1.6, 0.9],
    [0.6, 0.92],
    [-1.2, 0.92],
    [-1.9, 0.88],
    [-2.15, 0.8],
  ],
  cabin: { a: 0.75, b: 0.1, c: -0.8, d: -1.45, roof: 1.26, inset: 0.1, tumble: 0.78, pillars: [] },
  lamps: 'slim',
  tails: 'slim',
  wing: 'lip',
  exhaust: 2,
  doors: [0.55],
};

const SEDAN: CarShape = {
  halfL: 2.3,
  halfW: 0.9,
  floor: 0.24,
  wheelR: 0.32,
  wheelW: 0.22,
  wheelbase: 2.7,
  axleMid: 0.05,
  track: 0.74,
  deck: [
    [2.3, 0.52],
    [2.05, 0.72],
    [0.9, 0.82],
    [0.4, 0.86],
    [-1.1, 0.9],
    [-1.75, 0.94],
    [-2.3, 0.74],
  ],
  plan: [
    [2.3, 0.76],
    [1.7, 0.88],
    [0.5, 0.9],
    [-1.3, 0.9],
    [-2.0, 0.86],
    [-2.3, 0.78],
  ],
  cabin: {
    a: 0.7,
    b: 0.1,
    c: -0.85,
    d: -1.55,
    roof: 1.42,
    inset: 0.09,
    tumble: 0.8,
    pillars: [-0.35],
  },
  lamps: 'slim',
  tails: 'slim',
  exhaust: 1,
  doors: [0.5, -0.35],
};

const HATCH: CarShape = {
  halfL: 1.95,
  halfW: 0.87,
  floor: 0.24,
  wheelR: 0.3,
  wheelW: 0.2,
  wheelbase: 2.45,
  axleMid: 0.0,
  track: 0.72,
  deck: [
    [1.95, 0.55],
    [1.75, 0.78],
    [0.75, 0.86],
    [0.3, 0.9],
    [-1.6, 0.95],
    [-1.95, 0.9],
  ],
  plan: [
    [1.95, 0.74],
    [1.3, 0.85],
    [0.4, 0.87],
    [-1.3, 0.87],
    [-1.95, 0.8],
  ],
  cabin: {
    a: 0.65,
    b: 0.05,
    c: -1.55,
    d: -1.9,
    roof: 1.46,
    inset: 0.08,
    tumble: 0.82,
    pillars: [-0.4],
  },
  lamps: 'slim',
  tails: 'vertical',
  exhaust: 1,
  doors: [0.45, -0.4],
};

const SUV: CarShape = {
  halfL: 2.35,
  halfW: 0.98,
  floor: 0.38,
  wheelR: 0.38,
  wheelW: 0.26,
  wheelbase: 2.8,
  axleMid: 0.05,
  track: 0.8,
  deck: [
    [2.35, 0.7],
    [2.2, 1.0],
    [1.0, 1.06],
    [0.6, 1.08],
    [-2.1, 1.1],
    [-2.35, 1.02],
  ],
  plan: [
    [2.35, 0.84],
    [1.6, 0.95],
    [0.5, 0.98],
    [-1.6, 0.98],
    [-2.35, 0.9],
  ],
  cabin: {
    a: 0.95,
    b: 0.45,
    c: -2.05,
    d: -2.3,
    roof: 1.86,
    inset: 0.09,
    tumble: 0.86,
    pillars: [-0.3, -1.3],
  },
  lamps: 'slim',
  tails: 'vertical',
  rails: true,
  cladding: true,
  exhaust: 1,
  doors: [0.75, -0.3],
};

const PICKUP: CarShape = {
  halfL: 2.65,
  halfW: 0.98,
  floor: 0.4,
  wheelR: 0.38,
  wheelW: 0.26,
  wheelbase: 3.15,
  axleMid: 0.05,
  track: 0.8,
  deck: [
    [2.65, 0.7],
    [2.5, 1.02],
    [1.2, 1.08],
    [0.8, 1.1],
    [-0.55, 1.1],
    [-2.65, 1.08],
  ],
  plan: [
    [2.65, 0.84],
    [1.9, 0.95],
    [0.9, 0.98],
    [-2.65, 0.98],
  ],
  cabin: { a: 1.1, b: 0.65, c: -0.4, d: -0.6, roof: 1.84, inset: 0.09, tumble: 0.86, pillars: [] },
  lamps: 'slim',
  tails: 'vertical',
  bed: true,
  cladding: true,
  exhaust: 1,
  doors: [0.9, 0.0],
};

const VAN: CarShape = {
  halfL: 2.35,
  halfW: 0.95,
  floor: 0.3,
  wheelR: 0.33,
  wheelW: 0.22,
  wheelbase: 2.9,
  axleMid: 0.1,
  track: 0.78,
  deck: [
    [2.35, 0.7],
    [2.25, 1.0],
    [1.8, 1.04],
    [-2.35, 1.06],
  ],
  plan: [
    [2.35, 0.86],
    [1.9, 0.94],
    [-2.35, 0.94],
  ],
  cabin: {
    a: 1.75,
    b: 1.2,
    c: -2.25,
    d: -2.35,
    roof: 2.0,
    inset: 0.06,
    tumble: 0.92,
    pillars: [0.2, -1.0],
  },
  lamps: 'slim',
  tails: 'vertical',
  rails: true,
  exhaust: 1,
  doors: [1.6, 0.2],
};

// --- signature models -------------------------------------------------------------------------

const R34: CarShape = {
  ...COUPE,
  halfL: 2.3,
  halfW: 0.9,
  wheelbase: 2.67,
  track: 0.77,
  deck: [
    [2.3, 0.5],
    [2.1, 0.7],
    [0.95, 0.78],
    [0.5, 0.8],
    [-1.15, 0.82],
    [-1.85, 0.86],
    [-2.3, 0.72],
  ],
  plan: [
    [2.3, 0.8],
    [1.6, 0.9],
    [0.5, 0.9],
    [-1.4, 0.9],
    [-2.3, 0.84],
  ],
  cabin: { a: 0.8, b: 0.15, c: -0.95, d: -1.6, roof: 1.3, inset: 0.09, tumble: 0.8, pillars: [] },
  lamps: 'slim',
  tails: 'quad',
  wing: 'gt',
  splitter: true,
  exhaust: 1,
  doors: [0.6],
};

const P911: CarShape = {
  ...COUPE,
  halfL: 2.2,
  halfW: 0.92,
  wheelR: 0.34,
  wheelbase: 2.45,
  track: 0.78,
  deck: [
    [2.2, 0.5],
    [2.0, 0.66],
    [1.2, 0.72],
    [0.8, 0.74],
    [-1.6, 0.8],
    [-2.2, 0.74],
  ],
  plan: [
    [2.2, 0.78],
    [1.5, 0.88],
    [0.4, 0.9],
    [-1.0, 0.92],
    [-1.8, 0.9],
    [-2.2, 0.82],
  ],
  cabin: { a: 0.85, b: 0.15, c: -0.5, d: -1.7, roof: 1.24, inset: 0.1, tumble: 0.78, pillars: [] },
  lamps: 'round',
  tails: 'bar',
  wing: 'ducktail',
  exhaust: 2,
  doors: [0.6],
};

const SUPRA: CarShape = {
  ...COUPE,
  halfL: 2.25,
  wheelbase: 2.55,
  deck: [
    [2.25, 0.48],
    [2.0, 0.66],
    [0.9, 0.76],
    [0.4, 0.8],
    [-1.1, 0.8],
    [-1.8, 0.84],
    [-2.25, 0.7],
  ],
  cabin: { a: 0.75, b: 0.05, c: -0.7, d: -1.5, roof: 1.22, inset: 0.1, tumble: 0.76, pillars: [] },
  lamps: 'round',
  tails: 'round',
  wing: 'gt',
  exhaust: 1,
  doors: [0.55],
};

const MUSTANG: CarShape = {
  ...COUPE,
  halfL: 2.35,
  halfW: 0.92,
  wheelbase: 2.72,
  deck: [
    [2.35, 0.5],
    [2.15, 0.74],
    [0.8, 0.82],
    [0.45, 0.84],
    [-1.4, 0.86],
    [-1.9, 0.9],
    [-2.35, 0.74],
  ],
  plan: [
    [2.35, 0.8],
    [1.6, 0.9],
    [0.4, 0.92],
    [-1.2, 0.92],
    [-2.35, 0.84],
  ],
  cabin: { a: 0.7, b: 0.05, c: -0.75, d: -1.75, roof: 1.3, inset: 0.1, tumble: 0.78, pillars: [] },
  lamps: 'round',
  tails: 'tribar',
  wing: 'lip',
  exhaust: 2,
  doors: [0.5],
};

const MINI: CarShape = {
  ...HATCH,
  halfL: 1.85,
  halfW: 0.85,
  wheelR: 0.29,
  wheelbase: 2.45,
  axleMid: 0.0,
  track: 0.71,
  deck: [
    [1.85, 0.5],
    [1.7, 0.78],
    [0.8, 0.86],
    [0.45, 0.88],
    [-1.6, 0.9],
    [-1.85, 0.85],
  ],
  plan: [
    [1.85, 0.74],
    [1.2, 0.84],
    [0.3, 0.85],
    [-1.3, 0.85],
    [-1.85, 0.78],
  ],
  cabin: { a: 0.75, b: 0.35, c: -1.6, d: -1.8, roof: 1.42, inset: 0.07, tumble: 0.9, pillars: [] },
  lamps: 'round',
  tails: 'vertical',
  twoTone: true,
  exhaust: 2,
  doors: [0.5],
};

const BEETLE: CarShape = {
  ...HATCH,
  halfL: 2.0,
  halfW: 0.86,
  wheelR: 0.31,
  wheelbase: 2.4,
  axleMid: 0.0,
  deck: [
    [2.0, 0.5],
    [1.85, 0.72],
    [0.9, 0.8],
    [0.5, 0.84],
    [-1.6, 0.9],
    [-2.0, 0.5],
  ],
  plan: [
    [2.0, 0.7],
    [1.3, 0.84],
    [0.3, 0.86],
    [-1.2, 0.86],
    [-2.0, 0.72],
  ],
  cabin: { a: 0.7, b: 0.2, c: -0.4, d: -1.6, roof: 1.48, inset: 0.1, tumble: 0.72, pillars: [] },
  lamps: 'round',
  tails: 'round',
  exhaust: 2,
  doors: [0.5],
};

const DEFENDER: CarShape = {
  ...SUV,
  halfL: 2.35,
  halfW: 0.95,
  floor: 0.45,
  wheelR: 0.4,
  wheelW: 0.28,
  wheelbase: 2.8,
  track: 0.78,
  deck: [
    [2.35, 0.7],
    [2.3, 1.1],
    [1.0, 1.12],
    [-2.35, 1.12],
  ],
  plan: [
    [2.35, 0.86],
    [1.2, 0.94],
    [-2.35, 0.95],
  ],
  cabin: {
    a: 1.05,
    b: 0.95,
    c: -2.3,
    d: -2.35,
    roof: 1.95,
    inset: 0.07,
    tumble: 0.93,
    pillars: [-0.2, -1.3],
  },
  lamps: 'round',
  tails: 'round',
  rails: true,
  spare: true,
  cladding: true,
  exhaust: 1,
  doors: [0.85, -0.2],
};

const GWAGEN: CarShape = {
  ...DEFENDER,
  halfW: 0.96,
  deck: [
    [2.35, 0.7],
    [2.25, 1.05],
    [1.1, 1.08],
    [-2.35, 1.08],
  ],
  cabin: {
    a: 1.1,
    b: 0.9,
    c: -2.3,
    d: -2.35,
    roof: 1.92,
    inset: 0.07,
    tumble: 0.95,
    pillars: [-0.25, -1.35],
  },
  tails: 'vertical',
  rails: false,
  exhaust: 2,
};

const JIMNY: CarShape = {
  ...SUV,
  halfL: 1.8,
  halfW: 0.8,
  floor: 0.42,
  wheelR: 0.35,
  wheelW: 0.24,
  wheelbase: 2.25,
  axleMid: 0.0,
  track: 0.66,
  deck: [
    [1.8, 0.7],
    [1.75, 1.08],
    [-1.8, 1.08],
  ],
  plan: [
    [1.8, 0.74],
    [1.0, 0.8],
    [-1.8, 0.8],
  ],
  cabin: {
    a: 0.75,
    b: 0.6,
    c: -1.7,
    d: -1.8,
    roof: 1.8,
    inset: 0.06,
    tumble: 0.94,
    pillars: [-0.5],
  },
  lamps: 'round',
  tails: 'vertical',
  rails: false,
  spare: true,
  cladding: true,
  exhaust: 1,
  doors: [0.55],
};

const KOMBI: CarShape = {
  ...VAN,
  halfL: 2.2,
  halfW: 0.9,
  floor: 0.3,
  wheelR: 0.33,
  wheelbase: 2.4,
  axleMid: 0.0,
  track: 0.74,
  deck: [
    [2.2, 0.8],
    [2.15, 1.0],
    [-2.2, 1.0],
  ],
  plan: [
    [2.2, 0.82],
    [1.8, 0.9],
    [-2.2, 0.9],
  ],
  cabin: {
    a: 2.1,
    b: 1.85,
    c: -2.1,
    d: -2.2,
    roof: 1.95,
    inset: 0.05,
    tumble: 0.9,
    pillars: [0.9, -0.3, -1.4],
  },
  lamps: 'round',
  tails: 'round',
  rails: false,
  twoTone: true,
  exhaust: 1,
  doors: [0.9, -0.3],
};

const WEDGE: CarShape = {
  ...COUPE,
  halfL: 2.3,
  halfW: 0.98,
  floor: 0.16,
  wheelbase: 2.65,
  track: 0.82,
  deck: [
    [2.3, 0.4],
    [2.0, 0.5],
    [1.0, 0.62],
    [0.6, 0.68],
    [-1.0, 0.72],
    [-1.7, 0.8],
    [-2.3, 0.78],
  ],
  plan: [
    [2.3, 0.84],
    [1.4, 0.94],
    [0.2, 0.98],
    [-1.4, 0.98],
    [-2.3, 0.9],
  ],
  cabin: { a: 0.75, b: -0.1, c: -0.6, d: -1.0, roof: 1.12, inset: 0.12, tumble: 0.76, pillars: [] },
  lamps: 'slim',
  tails: 'slim',
  wing: 'lip',
  splitter: true,
  exhaust: 4,
  doors: [0.5],
};

const F40: CarShape = {
  ...WEDGE,
  halfL: 2.2,
  halfW: 0.98,
  deck: [
    [2.2, 0.42],
    [1.9, 0.52],
    [0.9, 0.64],
    [0.55, 0.7],
    [-0.9, 0.74],
    [-1.6, 0.82],
    [-2.2, 0.8],
  ],
  cabin: {
    a: 0.7,
    b: -0.05,
    c: -0.55,
    d: -0.95,
    roof: 1.1,
    inset: 0.12,
    tumble: 0.76,
    pillars: [],
  },
  tails: 'quad',
  wing: 'gt',
  exhaust: 2,
};

/** A BMTC-style city bus: traffic only. */
const BUS: CarShape = {
  halfL: 5.4,
  halfW: 1.22,
  floor: 0.5,
  wheelR: 0.5,
  wheelW: 0.3,
  wheelbase: 5.6,
  axleMid: 0.4,
  track: 0.98,
  deck: [
    [5.4, 0.8],
    [5.35, 1.3],
    [-5.4, 1.3],
  ],
  plan: [
    [5.4, 1.15],
    [5.0, 1.22],
    [-5.4, 1.22],
  ],
  cabin: {
    a: 5.3,
    b: 5.1,
    c: -5.3,
    d: -5.4,
    roof: 3.05,
    inset: 0.05,
    tumble: 0.96,
    pillars: [3.6, 2.2, 0.8, -0.6, -2.0, -3.4],
  },
  lamps: 'slim',
  tails: 'vertical',
  exhaust: 0,
  doors: [3.6, -2.0],
};

/** A three-wheeler auto rickshaw: traffic only. */
const AUTO: CarShape = {
  halfL: 1.3,
  halfW: 0.66,
  floor: 0.2,
  wheelR: 0.2,
  wheelW: 0.1,
  wheelbase: 1.95,
  axleMid: 0.0,
  track: 0.56,
  deck: [
    [1.3, 0.55],
    [1.1, 0.72],
    [0.6, 0.74],
    [-1.3, 0.74],
  ],
  plan: [
    [1.3, 0.3],
    [0.9, 0.6],
    [0.3, 0.66],
    [-1.3, 0.66],
  ],
  cabin: {
    a: 0.85,
    b: 0.55,
    c: -1.25,
    d: -1.3,
    roof: 1.75,
    inset: 0.04,
    tumble: 0.98,
    pillars: [],
  },
  lamps: 'round',
  tails: 'round',
  twoTone: true,
  exhaust: 0,
  doors: [],
  trike: true,
};

export const SHAPES: Record<ShapeKey, CarShape> = {
  coupe: COUPE,
  sedan: SEDAN,
  hatch: HATCH,
  suv: SUV,
  pickup: PICKUP,
  van: VAN,
  r34: R34,
  p911: P911,
  supra: SUPRA,
  mustang: MUSTANG,
  mini: MINI,
  beetle: BEETLE,
  defender: DEFENDER,
  gwagen: GWAGEN,
  jimny: JIMNY,
  kombi: KOMBI,
  wedge: WEDGE,
  f40: F40,
  bus: BUS,
  auto: AUTO,
};

export const SHAPE_KEYS = Object.keys(SHAPES) as ShapeKey[];

export function isShapeKey(v: unknown): v is ShapeKey {
  return typeof v === 'string' && v in SHAPES;
}

/** Which generic body a signature belongs to (for anything that only knows the six styles). */
export function styleOfShape(key: ShapeKey): BodyStyle {
  switch (key) {
    case 'r34':
    case 'p911':
    case 'supra':
    case 'mustang':
    case 'wedge':
    case 'f40':
      return 'coupe';
    case 'mini':
    case 'beetle':
      return 'hatch';
    case 'defender':
    case 'gwagen':
    case 'jimny':
      return 'suv';
    case 'kombi':
    case 'bus':
      return 'van';
    case 'auto':
      return 'hatch';
    default:
      return key;
  }
}
