// The district as 3D geometry (MV-W15, pure): tiles of flat-coloured triangles built from the
// same OpenStreetMap data the 2.5D map paints — ground, areas, roads with markings, buildings
// (extruded, landmark shapes), the metro viaduct and stations, trees, and at night lit windows.
// Colours come from the city palette (D-118); the theme decides day or night.
import { districtMeta } from '../city/districts';
import { centroid, hash32, polygonBounds } from '../city/geom';
import type { CityPalette } from '../city/palette';
import { treesIn } from '../city/scenery';
import type { Building, Point } from '../city/types';
import type { World } from '../city/world';
import { hexToRgb, mixRgb, type Vec3 } from './mat';
import {
  MeshBuffer,
  box,
  cylinder,
  dashes,
  disc,
  dome,
  extrude,
  flatPolygon,
  ribbon,
  tree,
} from './mesh';
import type { StaticTile } from './renderer';

const TILE = 160;
const DECK = 12;

export interface Palette3D {
  ground: Vec3;
  asphalt: Vec3;
  asphaltLane: Vec3;
  laneLine: Vec3;
  kerb: Vec3;
  kerbYellow: Vec3;
  park: Vec3;
  pitch: Vec3;
  wood: Vec3;
  water: Vec3;
  canopy: Vec3[];
  trunk: Vec3;
  wallCream: Vec3;
  wallOchre: Vec3;
  wallGrey: Vec3;
  roofSlab: Vec3;
  roofTile: Vec3;
  granite: Vec3;
  heritageRed: Vec3;
  heritageTrim: Vec3;
  glass: Vec3;
  metroDeck: Vec3;
  metroPurple: Vec3;
  metroPier: Vec3;
  stadiumSeat: Vec3;
  bmtcBlue: Vec3;
  busWhite: Vec3;
  autoYellow: Vec3;
  autoBlack: Vec3;
  autoGreen: Vec3;
  carColours: Vec3[];
  playerCar: Vec3;
  playerCabin: Vec3;
  window: Vec3;
  windowDark: Vec3;
  navRoute: Vec3;
  night: boolean;
}

export function palette3D(pal: CityPalette): Palette3D {
  return {
    ground: hexToRgb(pal.ground),
    asphalt: hexToRgb(pal.asphalt),
    asphaltLane: hexToRgb(pal.asphaltLane),
    laneLine: hexToRgb(pal.laneLine),
    kerb: hexToRgb(pal.kerb),
    kerbYellow: hexToRgb(pal.kerbYellow),
    park: hexToRgb(pal.park),
    pitch: hexToRgb(pal.pitch),
    wood: hexToRgb(pal.wood),
    water: hexToRgb(pal.water),
    canopy: pal.canopy.map(hexToRgb),
    trunk: hexToRgb(pal.trunk),
    wallCream: hexToRgb(pal.wallCream),
    wallOchre: hexToRgb(pal.wallOchre),
    wallGrey: hexToRgb(pal.wallGrey),
    roofSlab: hexToRgb(pal.roofSlab),
    roofTile: hexToRgb(pal.roofTile),
    granite: hexToRgb(pal.granite),
    heritageRed: hexToRgb(pal.heritageRed),
    heritageTrim: hexToRgb(pal.heritageTrim),
    glass: hexToRgb(pal.glass),
    metroDeck: hexToRgb(pal.metroDeck),
    metroPurple: hexToRgb(pal.metroPurple),
    metroPier: hexToRgb(pal.metroPier),
    stadiumSeat: hexToRgb(pal.stadiumSeat),
    bmtcBlue: hexToRgb(pal.bmtcBlue),
    busWhite: hexToRgb(pal.busWhite),
    autoYellow: hexToRgb(pal.autoYellow),
    autoBlack: hexToRgb(pal.autoBlack),
    autoGreen: hexToRgb(pal.autoGreen),
    carColours: pal.carColours.map(hexToRgb),
    playerCar: hexToRgb(pal.playerCar),
    playerCabin: hexToRgb(pal.playerCabin),
    window: hexToRgb(pal.window),
    windowDark: mixRgb(hexToRgb(pal.glass), [0, 0, 0], 0.5),
    navRoute: hexToRgb(pal.navRoute),
    night: pal.night,
  };
}

function wallColour(b: Building, p: Palette3D): { wall: Vec3; roof: Vec3 } {
  const h = hash32(b.id);
  switch (b.k) {
    case 'house':
    case 'residential':
      return { wall: h % 3 === 0 ? p.wallOchre : p.wallCream, roof: p.roofTile };
    case 'worship':
      return { wall: p.wallCream, roof: p.roofTile };
    case 'commercial':
    case 'office':
    case 'retail':
    case 'hotel':
      return { wall: h % 4 === 0 ? p.wallGrey : p.wallCream, roof: p.roofSlab };
    default:
      return {
        wall: h % 5 === 0 ? p.wallOchre : h % 5 === 1 ? p.wallGrey : p.wallCream,
        roof: p.roofSlab,
      };
  }
}

/** Daytime floor bands: one darker glass strip per floor on every wall ≥ 6 m — reads as storeys
 *  from street level without the per-window cost. */
function floorBands(buf: MeshBuffer, poly: readonly Point[], h: number, p: Palette3D): void {
  const floors = Math.min(10, Math.floor((h - 1) / 3.2));
  if (floors < 1) return;
  const n = poly.length;
  const area = poly.reduce((s, q, k) => {
    const r = poly[(k + 1) % n]!;
    return s + (q[0] * r[1] - r[0] * q[1]);
  }, 0);
  const sign = area > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 6) continue;
    const ux = dx / len;
    const uz = dz / len;
    const nx = uz * sign * 0.06;
    const nz = -ux * sign * 0.06;
    const nrm: Vec3 = [uz * sign, 0, -ux * sign];
    const x0 = a[0] + ux * 0.6 + nx;
    const z0 = a[1] + uz * 0.6 + nz;
    const x1 = b[0] - ux * 0.6 + nx;
    const z1 = b[1] - uz * 0.6 + nz;
    for (let f = 0; f < floors; f++) {
      const y0 = 1.3 + f * 3.2;
      const y1 = y0 + 1.4;
      if (sign > 0)
        buf.quad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], p.windowDark, 0, nrm);
      else buf.quad([x1, y0, z1], [x0, y0, z0], [x0, y1, z0], [x1, y1, z1], p.windowDark, 0, nrm);
    }
  }
}

/** Lit windows at night: per floor, per wall, little emissive quads a hair outside the wall. */
function windows(
  buf: MeshBuffer,
  poly: readonly Point[],
  h: number,
  p: Palette3D,
  seed: number
): void {
  const floors = Math.min(14, Math.floor((h - 1) / 3.2));
  if (floors < 1) return;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 4 || len > 70) continue;
    const ux = dx / len;
    const uz = dz / len;
    // outward normal of a clockwise-on-screen ring (same rule as extrude)
    const area = poly.reduce((s, q, k) => {
      const r = poly[(k + 1) % n]!;
      return s + (q[0] * r[1] - r[0] * q[1]);
    }, 0);
    const sign = area > 0 ? 1 : -1;
    const nx = uz * sign * 0.08;
    const nz = -ux * sign * 0.08;
    const cols = Math.min(12, Math.floor(len / 3.4));
    for (let f = 0; f < floors; f++) {
      const y0 = 1.3 + f * 3.2;
      const y1 = y0 + 1.5;
      for (let c = 0; c < cols; c++) {
        const lit = ((seed >> ((f * 5 + c * 3 + i) % 31)) & 1) === 1;
        if (!lit && !p.night) continue;
        const t0 = (c + 0.25) / cols;
        const t1 = (c + 0.8) / cols;
        const x0 = a[0] + ux * len * t0 + nx;
        const z0 = a[1] + uz * len * t0 + nz;
        const x1 = a[0] + ux * len * t1 + nx;
        const z1 = a[1] + uz * len * t1 + nz;
        const colour = lit ? p.window : p.windowDark;
        const e = lit ? 1 : 0;
        const nrm: Vec3 = [uz * sign, 0, -ux * sign];
        if (sign > 0)
          buf.quad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], colour, e, nrm);
        else buf.quad([x1, y0, z1], [x0, y0, z0], [x0, y1, z0], [x1, y1, z1], colour, e, nrm);
      }
    }
  }
}

function landmark(buf: MeshBuffer, b: Building, h: number, shape: string, p: Palette3D): void {
  const [cx, cz] = centroid(b.p);
  const [x0, z0, x1, z1] = polygonBounds(b.p);
  switch (shape) {
    case 'soudha': {
      extrude(buf, b.p, h, { wall: p.granite, roof: p.granite });
      const span = Math.min(x1 - x0, z1 - z0);
      const big = Math.max(6, Math.min(12, span * 0.12));
      const inset = Math.max(8, span * 0.12);
      for (const [px, pz] of [
        [x0 + inset, z0 + inset],
        [x1 - inset, z0 + inset],
        [x0 + inset, z1 - inset],
        [x1 - inset, z1 - inset],
      ] as Point[]) {
        cylinder(buf, px, pz, big * 0.45, h, h + 2.5, p.granite, 8);
        dome(buf, px, h + 2.5, pz, big * 0.45, p.granite, 3, 8);
      }
      cylinder(buf, cx, cz, big, h, h + 5, p.granite, 10);
      dome(buf, cx, h + 5, cz, big, p.granite, 4, 12);
      return;
    }
    case 'heritage-red':
      extrude(buf, b.p, h, { wall: p.heritageRed, roof: p.roofSlab });
      // a cream cornice band
      extrude(buf, b.p, 0.6, { wall: p.heritageTrim, roof: p.heritageTrim, baseShade: 1 }, h - 0.6);
      return;
    case 'heritage-cream':
      extrude(buf, b.p, h, { wall: p.wallCream, roof: p.roofTile });
      return;
    case 'church': {
      extrude(buf, b.p, h * 0.6, { wall: p.wallCream, roof: p.roofSlab });
      const t = 6;
      const tx = Math.min(x1 - t, Math.max(x0, cx - t / 2));
      const tz = Math.min(z1 - t, Math.max(z0, z0 + 1));
      box(buf, tx, 0, tz, tx + t, h * 1.5, tz + t, p.wallCream, p.roofSlab);
      cylinder(buf, tx + t / 2, tz + t / 2, 1.2, h * 1.5, h * 2.2, p.roofSlab, 6);
      return;
    }
    case 'glass': {
      extrude(buf, b.p, h, {
        wall: p.glass,
        roof: mixRgb(p.glass, [0, 0, 0], 0.3),
        baseShade: 0.8,
      });
      if (h > 110) {
        const inset = Math.min(x1 - x0, z1 - z0) * 0.2;
        box(
          buf,
          x0 + inset,
          h,
          z0 + inset,
          x1 - inset,
          h + 8,
          z1 - inset,
          p.glass,
          mixRgb(p.glass, [0, 0, 0], 0.3)
        );
        disc(buf, cx, cz, 5, p.roofSlab, h + 8.1, 10);
      }
      return;
    }
    case 'stadium': {
      extrude(buf, b.p, h, { wall: p.stadiumSeat, roof: p.stadiumSeat });
      const inner = b.p.map(([x, z]) => [cx + (x - cx) * 0.68, cz + (z - cz) * 0.68] as Point);
      flatPolygon(buf, inner, p.pitch, h + 0.1);
      for (const [mx, mz] of [
        [x0 + (x1 - x0) * 0.2, z0 + (z1 - z0) * 0.2],
        [x0 + (x1 - x0) * 0.8, z0 + (z1 - z0) * 0.2],
        [x0 + (x1 - x0) * 0.2, z0 + (z1 - z0) * 0.8],
        [x0 + (x1 - x0) * 0.8, z0 + (z1 - z0) * 0.8],
      ] as Point[]) {
        cylinder(buf, mx, mz, 0.6, h, h + 30, p.metroPier, 5);
        box(
          buf,
          mx - 2.5,
          h + 30,
          mz - 1,
          mx + 2.5,
          h + 32,
          mz + 1,
          p.busWhite,
          p.busWhite,
          p.night ? 1 : 0
        );
      }
      return;
    }
    case 'slab':
    default:
      extrude(buf, b.p, h, { wall: p.wallGrey, roof: p.roofSlab });
  }
}

/** Build every tile of the district. Pure; the caller uploads the tiles to the GPU. */
export function buildCity(world: World, pal: Palette3D): StaticTile[] {
  const d = world.district;
  const meta = districtMeta(d.id);
  const tiles = new Map<string, MeshBuffer>();
  const at = (x: number, z: number): MeshBuffer => {
    const k = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    let b = tiles.get(k);
    if (!b) {
      b = new MeshBuffer(1 << 14);
      tiles.set(k, b);
    }
    return b;
  };
  const [minX, minZ, maxX, maxZ] = d.bbox;

  // ground: one big slab per tile (so distance culling works), 1 m beyond the bbox
  for (let x = Math.floor((minX - 300) / TILE) * TILE; x < maxX + 300; x += TILE) {
    for (let z = Math.floor((minZ - 300) / TILE) * TILE; z < maxZ + 300; z += TILE) {
      const b = at(x + 1, z + 1);
      b.quad(
        [x, 0, z],
        [x, 0, z + TILE],
        [x + TILE, 0, z + TILE],
        [x + TILE, 0, z],
        pal.ground,
        0,
        [0, 1, 0]
      );
    }
  }
  // areas
  for (const a of d.areas) {
    const c = centroid(a.p);
    const colour =
      a.k === 'water'
        ? pal.water
        : a.k === 'wood'
          ? pal.wood
          : a.k === 'pitch'
            ? pal.pitch
            : pal.park;
    flatPolygon(at(c[0], c[1]), a.p, colour, a.k === 'water' ? 0.015 : 0.02);
  }
  // roads: kerb (wider, lighter) then carriageway; each segment goes to the tile of its midpoint
  const minor = new Set([
    'residential',
    'living_street',
    'unclassified',
    'pedestrian',
    'tertiary_link',
  ]);
  for (const r of d.roads) {
    if (r.t) continue;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i]!;
      const b = r.p[i + 1]!;
      const buf = at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      ribbon(buf, [a, b], r.w + 3.5, pal.kerb, 0.03, false);
      disc(buf, b[0], b[1], (r.w + 3.5) / 2, pal.kerb, 0.03, 8);
    }
  }
  for (const r of d.roads) {
    if (r.t) continue;
    const colour = minor.has(r.c) ? pal.asphaltLane : pal.asphalt;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i]!;
      const b = r.p[i + 1]!;
      const buf = at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      ribbon(buf, [a, b], r.w, colour, 0.05, false);
      disc(buf, b[0], b[1], r.w / 2, colour, 0.05, 8);
      if (r.c === 'primary' || r.c === 'trunk' || r.c === 'secondary') {
        dashes(buf, [a, b], 3, 4, 0.25, pal.laneLine, 0.08);
        // the yellow-and-black kerb: a thin yellow edge line each side
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const l = Math.hypot(dx, dz) || 1;
        const nx = (-dz / l) * (r.w / 2 + 0.3);
        const nz = (dx / l) * (r.w / 2 + 0.3);
        ribbon(
          buf,
          [
            [a[0] + nx, a[1] + nz],
            [b[0] + nx, b[1] + nz],
          ],
          0.35,
          pal.kerbYellow,
          0.07,
          false
        );
        ribbon(
          buf,
          [
            [a[0] - nx, a[1] - nz],
            [b[0] - nx, b[1] - nz],
          ],
          0.35,
          pal.kerbYellow,
          0.07,
          false
        );
      }
    }
  }
  // buildings
  for (const b of d.buildings) {
    const c = world.buildingCentroid.get(b)!;
    const buf = at(c[0], c[1]);
    const ov = meta.landmarks[b.id];
    const h = ov?.h ?? b.h;
    if (ov?.shape) landmark(buf, b, h, ov.shape, pal);
    else {
      const { wall, roof } = wallColour(b, pal);
      extrude(buf, b.p, h, { wall, roof });
    }
    if (h > 4.5) {
      if (pal.night) windows(buf, b.p, h, pal, hash32(b.id));
      else floorBands(buf, b.p, h, pal);
    }
  }
  // the elevated metro
  for (const r of d.rails) {
    if (!r.b) continue;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i]!;
      const b = r.p[i + 1]!;
      const buf = at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const l = Math.hypot(dx, dz);
      if (l < 1) continue;
      const nx = (-dz / l) * 4.5;
      const nz = (dx / l) * 4.5;
      extrude(
        buf,
        [
          [a[0] + nx, a[1] + nz],
          [b[0] + nx, b[1] + nz],
          [b[0] - nx, b[1] - nz],
          [a[0] - nx, a[1] - nz],
        ],
        1.6,
        { wall: pal.metroDeck, roof: pal.metroDeck, baseShade: 0.85 },
        DECK - 1.6
      );
      // parapet in purple
      const px = (-dz / l) * 4.3;
      const pz = (dx / l) * 4.3;
      ribbon(
        buf,
        [
          [a[0] + px, a[1] + pz],
          [b[0] + px, b[1] + pz],
        ],
        0.4,
        pal.metroPurple,
        DECK + 0.3,
        false
      );
      ribbon(
        buf,
        [
          [a[0] - px, a[1] - pz],
          [b[0] - px, b[1] - pz],
        ],
        0.4,
        pal.metroPurple,
        DECK + 0.3,
        false
      );
      for (let t = 14; t < l; t += 28)
        cylinder(
          buf,
          a[0] + (dx / l) * t,
          a[1] + (dz / l) * t,
          1.3,
          0,
          DECK - 1.6,
          pal.metroPier,
          6
        );
    }
  }
  for (const poi of d.pois) {
    if (poi.k !== 'station') continue;
    const elevated = d.rails.some(
      (r) => r.b && r.p.some((p) => Math.hypot(p[0] - poi.x, p[1] - poi.y) < 60)
    );
    const buf = at(poi.x, poi.y);
    if (elevated)
      box(
        buf,
        poi.x - 30,
        DECK,
        poi.y - 7,
        poi.x + 30,
        DECK + 7,
        poi.y + 7,
        pal.wallGrey,
        pal.metroPurple
      );
    else box(buf, poi.x - 6, 0, poi.y - 4, poi.x + 6, 4, poi.y + 4, pal.wallGrey, pal.metroPurple);
  }
  // trees
  for (const t of treesIn(world, minX - 50, minZ - 50, maxX + 50, maxZ + 50)) {
    tree(at(t.x, t.y), t.x, t.y, t.r * 0.8, pal.trunk, pal.canopy[t.c] ?? pal.canopy[0]!);
  }

  const out: StaticTile[] = [];
  for (const [k, b] of tiles) {
    const [tx, tz] = k.split(',').map(Number) as [number, number];
    out.push({ cx: tx * TILE + TILE / 2, cz: tz * TILE + TILE / 2, data: b.slice().slice() });
  }
  return out;
}
