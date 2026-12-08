// What the player's car looks like (W16-06 → W16-07, pure): a body style, a model shape and a
// paint read from the featured diecast's catalogue name — "Hot Wheels Nissan Skyline GT-R (R34)"
// → a Bayside-blue R34 (a signature shape in gl/carShapes.ts; anything without one gets its
// style's generic body). Shared by the server page (which decides the spec) and the 3D model
// (which draws it). Items carry brand / model / scale only (no colour, no body type), so this is
// a name heuristic with a hashed diecast paint as the fallback.
import { hash32 } from './city/geom';
import { DIECAST_PAINTS, LIVERIES } from './city/palette';
import { styleOfShape, type ShapeKey } from './gl/carShapes';

export type BodyStyle = 'coupe' | 'sedan' | 'hatch' | 'suv' | 'pickup' | 'van';

export const BODY_STYLES: readonly BodyStyle[] = [
  'coupe',
  'sedan',
  'hatch',
  'suv',
  'pickup',
  'van',
];

export interface CarSpec {
  style: BodyStyle;
  /** The model to draw: a signature shape when the name is a famous car, else the style. */
  shape: ShapeKey;
  /** Body paint, hex. */
  paint: string;
}

/** Catalogue-name substrings → signature shape. A signature only applies when it agrees with the
 *  body style the name gave ("Porsche Cayenne" is an SUV, not a 911). */
const SIGNATURE_WORDS: Array<[ShapeKey, string[]]> = [
  ['r34', ['skyline', 'gt-r', 'gtr']],
  ['p911', ['911', 'gt3', 'gt2', 'carrera', 'targa', 'cayman', 'porsche']],
  ['supra', ['supra']],
  ['mustang', ['mustang']],
  ['mini', ['mini cooper', 'mini']],
  ['beetle', ['beetle', 'käfer', 'kafer']],
  ['defender', ['defender']],
  ['gwagen', ['g-class', 'g 63', 'g63', 'g-wagen', 'g wagon', 'g-wagon', 'amg g']],
  ['jimny', ['jimny']],
  ['kombi', ['kombi', 'type 2', 'microbus', 'samba', 'vw bus', 'volkswagen bus', 't1', 't2']],
  ['f40', ['f40', 'f50', 'ferrari']],
  [
    'wedge',
    [
      'lamborghini',
      'huracan',
      'huracán',
      'aventador',
      'countach',
      'diablo',
      'murcielago',
      'mclaren',
      'bugatti',
      'koenigsegg',
      'pagani',
      'nsx',
    ],
  ],
];

/** Catalogue-name substrings → body style. Order matters: the first hit wins, so the specific
 *  (a "Hilux" pickup) sits above the generic (a "Toyota" sedan would never be listed). */
const STYLE_WORDS: Array<[BodyStyle, string[]]> = [
  [
    'pickup',
    [
      'pickup',
      'pick-up',
      'hilux',
      'f-150',
      'f150',
      'raptor',
      'silverado',
      'ram 1500',
      'tacoma',
      'ute',
      'd-max',
    ],
  ],
  [
    'van',
    [
      'van',
      'kombi',
      'transporter',
      'hiace',
      'bus',
      'sprinter',
      'ambulance',
      'camper',
      'delivery',
      'type 2',
      'microbus',
      'samba',
    ],
  ],
  [
    'suv',
    [
      'defender',
      'land cruiser',
      'landcruiser',
      'range rover',
      'g-class',
      'g 63',
      'g63',
      'g-wagen',
      'jeep',
      'wrangler',
      'bronco',
      'suv',
      '4x4',
      'fortuner',
      'thar',
      'scorpio',
      'xuv',
      'cayenne',
      'urus',
      'x5',
      'q7',
      'pajero',
      'jimny',
      'patrol',
      'hummer',
    ],
  ],
  [
    'hatch',
    [
      'mini',
      'golf',
      'civic type r',
      'swift',
      'polo',
      'fiesta',
      'hatch',
      'beetle',
      'fiat 500',
      'abarth',
      'i20',
      'yaris',
      'clio',
      'gti',
    ],
  ],
  [
    'coupe',
    [
      'skyline',
      'gt-r',
      'gtr',
      'supra',
      '911',
      'porsche',
      'ferrari',
      'lamborghini',
      'mclaren',
      'mustang',
      'camaro',
      'corvette',
      'coupe',
      'coupé',
      'gt3',
      'gt2',
      'rx-7',
      'rx7',
      'nsx',
      'miata',
      'mx-5',
      'brz',
      '86',
      'z4',
      'amg gt',
      'r8',
      'huracan',
      'aventador',
      'f40',
      'f50',
      'laferrari',
      'bugatti',
      'koenigsegg',
      'pagani',
      'lancer evo',
      'wrx',
      'roadster',
      'spider',
      'spyder',
      'stingray',
      'charger',
      'challenger',
      'countach',
      'diablo',
      'murcielago',
      'carrera',
      'targa',
      'cayman',
    ],
  ],
];

/** Decide the body style and paint for a catalogue name. Empty input → a coupe in the hash's
 *  paint for the brand alone (the garage with no car yet gets the accent instead, in the HUD). */
export function carSpecFor(brand: string, model: string | null | undefined): CarSpec {
  // the model name decides; the brand only speaks when the model says nothing ("Mini GT" is a
  // maker of Porsches, not a hatchback)
  const names = [(model ?? '').toLowerCase().trim(), `${brand} ${model ?? ''}`.toLowerCase()];
  let style: BodyStyle | null = null;
  let shape: ShapeKey | null = null;
  let paint: string | null = null;
  for (const name of names) {
    if (!name) continue;
    if (!style)
      outer: for (const [s, words] of STYLE_WORDS) {
        for (const w of words) {
          if (matches(name, w)) {
            style = s;
            break outer;
          }
        }
      }
    if (!shape)
      outer: for (const [k, words] of SIGNATURE_WORDS) {
        for (const w of words) {
          if (matches(name, w)) {
            shape = k;
            break outer;
          }
        }
      }
    if (!paint)
      for (const [w, hex] of LIVERIES) {
        if (matches(name, w)) {
          paint = hex;
          break;
        }
      }
  }
  const finalStyle = style ?? 'sedan';
  return {
    style: finalStyle,
    shape: shape && styleOfShape(shape) === finalStyle ? shape : finalStyle,
    paint: paint ?? DIECAST_PAINTS[hash32(names[1]!) % DIECAST_PAINTS.length]!,
  };
}

/** Whole-word-ish match: "86" must not hit "1986", "mini" must not hit "minivan"'s "mini"… it
 *  does, and that is fine (a minivan is a van; the van words run first). Short tokens need a
 *  boundary, longer ones can be substrings ("gt-r" in "gt-r34"). */
function matches(name: string, word: string): boolean {
  const i = name.indexOf(word);
  if (i < 0) return false;
  if (word.length >= 5) return true;
  const before = i === 0 ? ' ' : name[i - 1]!;
  const after = i + word.length >= name.length ? ' ' : name[i + word.length]!;
  return !/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after);
}

export function isBodyStyle(v: unknown): v is BodyStyle {
  return typeof v === 'string' && (BODY_STYLES as readonly string[]).includes(v);
}
