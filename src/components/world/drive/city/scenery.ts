// Scenery that the map data does not carry but the city has (MV-W14-04, pure, deterministic):
// avenue trees along the main streets, canopy inside parks, lit windows at night. Everything is
// a hash of position, so the same tree stands in the same place every visit.
import { hash32, pointInPolygon, polygonBounds } from './geom';
import type { Area, Point } from './types';
import type { World } from './world';

export interface Tree {
  x: number;
  y: number;
  /** Canopy radius, metres. */
  r: number;
  /** Index into the palette's canopy colours. */
  c: number;
}

const AVENUE = new Set(['trunk', 'primary', 'secondary', 'tertiary']);

/** Trees inside a world-space box: along avenues (both verges, every ~16 m) and scattered in
 *  parks / woods (one per ~22 m cell, jittered). */
export function treesIn(
  world: World,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): Tree[] {
  const out: Tree[] = [];
  const inBox = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;
  // avenues
  for (const seg of world.segmentHash.query(minX, minY, maxX, maxY)) {
    if (!AVENUE.has(seg.road.c) || seg.road.t) continue;
    const step = 16;
    const n = Math.floor(seg.len / step);
    if (n === 0) continue;
    const dx = (seg.bx - seg.ax) / seg.len;
    const dy = (seg.by - seg.ay) / seg.len;
    const off = seg.road.w / 2 + 3.5;
    const h = hash32(`${seg.road.id}:${Math.round(seg.ax)},${Math.round(seg.ay)}`);
    for (let i = 1; i <= n; i++) {
      const d = i * step + ((h >> (i % 8)) & 3);
      if (d > seg.len) break;
      const cx = seg.ax + dx * d;
      const cy = seg.ay + dy * d;
      for (const side of [-1, 1]) {
        if (((h >> ((i + side + 5) % 13)) & 7) === 0) continue; // a gap now and then
        const x = cx - dy * off * side;
        const y = cy + dx * off * side;
        if (!inBox(x, y)) continue;
        if (world.buildingHash.query(x, y, x, y).some((b) => pointInPolygon(x, y, b.p))) continue;
        const hh = hash32(`${Math.round(x)},${Math.round(y)}`);
        out.push({ x, y, r: 5 + (hh % 5), c: hh % 11 < 8 ? hh % 3 : 3 + (hh % 3) });
      }
    }
  }
  // parks and woods
  for (const area of world.district.areas) {
    if (area.k !== 'park' && area.k !== 'wood') continue;
    const [ax0, ay0, ax1, ay1] = polygonBounds(area.p);
    if (ax1 < minX || ax0 > maxX || ay1 < minY || ay0 > maxY) continue;
    const cell = area.k === 'wood' ? 16 : 24;
    const x0 = Math.max(minX, ax0);
    const y0 = Math.max(minY, ay0);
    const x1 = Math.min(maxX, ax1);
    const y1 = Math.min(maxY, ay1);
    for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
      for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
        const hh = hash32(`${area.id}:${gx},${gy}`);
        if (hh % 5 === 0) continue;
        const x = gx * cell + ((hh % 1000) / 1000) * cell;
        const y = gy * cell + (((hh >> 10) % 1000) / 1000) * cell;
        if (!inBox(x, y) || !pointInPolygon(x, y, area.p)) continue;
        out.push({ x, y, r: 6 + (hh % 7), c: (hh >> 4) % 3 });
      }
    }
  }
  return out;
}

export function areaContains(area: Area, p: Point): boolean {
  return pointInPolygon(p[0], p[1], area.p);
}
