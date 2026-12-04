// District registry (MV-W14-01/02): which districts exist, where their civic places are and
// which buildings get bespoke landmark treatment. Ids match public/world/districts/<id>.json
// (scripts/osm-district.mjs); OSM ids are stable across regenerations, names are the fallback.
import type { DistrictConfig } from './places';

/** Bespoke shapes the renderer knows how to draw (landmarks.ts). */
export type LandmarkShape =
  | 'soudha' // granite block + central dome + corner domes (Vidhana Soudha, the GPO)
  | 'heritage-red' // Attara Kacheri, the State Central Library
  | 'heritage-cream' // Mayo Hall, Samsung Opera House
  | 'church' // nave + square tower
  | 'glass' // curtain-wall tower
  | 'stadium' // ring + green infield
  | 'slab'; // plain concrete tower with window bands (Public Utility Building)

export interface LandmarkOverride {
  /** Height in metres (replaces the file's). */
  h?: number;
  shape?: LandmarkShape;
  /** Label override. */
  n?: string;
}

export interface DistrictMeta {
  id: string;
  name: string;
  city: string;
  /** Where a brand-new car starts if nothing is saved: a world point (metres). */
  spawn: [number, number];
  places: DistrictConfig;
  landmarks: Record<string, LandmarkOverride>;
  /** Streets worth a sign at this zoom. */
  signedStreets: string[];
}

export const DISTRICTS: Record<string, DistrictMeta> = {
  'blr-mgroad': {
    id: 'blr-mgroad',
    name: 'Bengaluru · MG Road',
    city: 'Bengaluru',
    spawn: [512.9, -62.2], // on Mahatma Gandhi Road (the longest way's midpoint)
    places: {
      id: 'blr-mgroad',
      clubhouse: { id: 'w208693355', name: 'Mayo Hall', kind: 'courthouse' },
      shop: { id: 'w111997549', name: 'Garuda Mall', kind: 'retail' },
      workshop: { id: 'w52060138', name: 'Sundaram Motors', kind: 'commercial' },
      market: { id: 'w36913441', name: 'Russel Market', kind: 'retail' },
    },
    landmarks: {
      r5284317: { h: 24, shape: 'soudha' },
      r446900: { h: 12, shape: 'heritage-red', n: 'Attara Kacheri · High Court' },
      w208686727: { h: 12, shape: 'heritage-red' },
      w52032473: { h: 10, shape: 'heritage-red' },
      w52058543: { h: 20, shape: 'soudha', n: 'General Post Office' },
      w208693355: { h: 14, shape: 'heritage-cream' },
      w325781837: { h: 12, shape: 'heritage-cream' },
      w38773816: { h: 16, shape: 'church', n: "St. Mark's Cathedral" },
      w403474594: { h: 18, shape: 'church' },
      w133881869: { h: 18, shape: 'church', n: 'Holy Trinity Church' },
      w169827689: { h: 106, shape: 'slab' },
      w1125334910: { h: 105, shape: 'glass' },
      w373431282: { h: 115, shape: 'glass' },
      w364528078: { h: 45, shape: 'glass' },
      w1125334909: { h: 123, shape: 'glass', n: 'UB Tower' },
      w327534043: { h: 46, shape: 'glass' },
      r446504: { h: 18, shape: 'stadium' },
      w38757928: { h: 26, shape: 'stadium' },
      w28448286: { h: 14, shape: 'stadium' },
      r447617: { h: 25, shape: 'stadium', n: 'M. Chinnaswamy Stadium' },
    },
    signedStreets: [
      'Mahatma Gandhi Road',
      'Brigade Road',
      'Church Street',
      'Residency Road',
      'Cubbon Road',
      'Kasturba Road',
      "Saint Mark's Road",
      'Richmond Road',
      'Commercial Street',
      'Vittal Mallya Road',
      'Lavelle Road',
      'Dr B R Ambedkar Veedhi',
      'Infantry Road',
      'Queen’s Road',
      "Queen's Road",
      'Palace Road',
      'Cunningham Road',
      'Kamaraj Road',
      'Commissariat Road',
      'Museum Road',
    ],
  },
};

export const DEFAULT_DISTRICT = 'blr-mgroad';

export function districtMeta(id: string): DistrictMeta {
  return DISTRICTS[id] ?? DISTRICTS[DEFAULT_DISTRICT]!;
}
