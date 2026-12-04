// A district as scripts/osm-district.mjs writes it (MV-W14-01, D-118): real OpenStreetMap
// geometry projected to metres around an origin (x east, y SOUTH — screen-like), compact keys.
// zod at the boundary (D-013): the file is fetched at runtime, so it is parsed, never trusted.
import { z } from 'zod';

const point = z.tuple([z.number(), z.number()]);
const points = z.array(point).min(2);
const ring = z.array(point).min(3);

export const roadSchema = z.object({
  id: z.number(),
  /** OSM highway class: primary, secondary, tertiary, residential, … */
  c: z.string(),
  n: z.string().default(''),
  /** Carriageway width, metres. */
  w: z.number().positive(),
  o: z.number().int().min(0).max(1).default(0),
  b: z.number().int().min(0).max(1).default(0),
  t: z.number().int().min(0).max(1).default(0),
  p: points,
});

export const buildingSchema = z.object({
  id: z.string(),
  n: z.string().default(''),
  /** house, apartments, commercial, worship, courthouse, stadium, museum, station, generic, … */
  k: z.string().default('generic'),
  /** Height, metres. */
  h: z.number().positive(),
  lm: z.number().int().min(0).max(1).default(0),
  p: ring,
});

export const areaSchema = z.object({
  id: z.string(),
  k: z.enum(['park', 'water', 'wood', 'pitch']),
  n: z.string().default(''),
  p: ring,
});

export const railSchema = z.object({
  id: z.number(),
  k: z.string(),
  n: z.string().default(''),
  b: z.number().int().min(0).max(1).default(0),
  t: z.number().int().min(0).max(1).default(0),
  p: points,
});

export const poiSchema = z.object({
  id: z.number(),
  k: z.string(),
  n: z.string(),
  x: z.number(),
  y: z.number(),
});

export const districtSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,40}$/),
  name: z.string().min(1),
  attribution: z.string().min(1),
  generated: z.string().optional(),
  origin: z.object({ lat: z.number(), lon: z.number() }),
  /** [minX, minY, maxX, maxY] metres. */
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  roads: z.array(roadSchema),
  buildings: z.array(buildingSchema),
  areas: z.array(areaSchema).default([]),
  rails: z.array(railSchema).default([]),
  pois: z.array(poiSchema).default([]),
});

export type Point = [number, number];
export type Road = z.infer<typeof roadSchema>;
export type Building = z.infer<typeof buildingSchema>;
export type Area = z.infer<typeof areaSchema>;
export type Rail = z.infer<typeof railSchema>;
export type Poi = z.infer<typeof poiSchema>;
export type District = z.infer<typeof districtSchema>;

export function parseDistrict(raw: unknown): District {
  return districtSchema.parse(raw);
}
