#!/usr/bin/env node
// Build a drive-map district from OpenStreetMap (MV-W14-01, F-29, D-118): one bounding box →
// one compact JSON file the canvas city renders (roads, buildings with heights, parks / water,
// the metro, stations and points of interest), projected to metres around an origin.
//
//   node scripts/osm-district.mjs --id blr-mgroad --name "Bengaluru · MG Road" \
//     --bbox 12.9660,77.5830,12.9860,77.6120 --origin 12.976,77.5975
//   node scripts/osm-district.mjs --id blr-mgroad … --raw .cache/osm/blr-mgroad.raw.json   # offline
//
// Output: public/world/districts/<id>.json (+ the raw Overpass response cached in .cache/osm/).
// Data © OpenStreetMap contributors, ODbL — the drive page shows the attribution line.
// No dependencies on purpose: Node 20+ (fetch), plain JSON.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

// ---------------------------------------------------------------------------------------------
// args
// ---------------------------------------------------------------------------------------------
const args = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const id = arg('id');
const name = arg('name', id);
const bboxArg = arg('bbox');
const originArg = arg('origin');
const rawPath = arg('raw');
const outDir = arg('out', 'public/world/districts');
if (!id || !bboxArg) {
  console.error('usage: osm-district.mjs --id <id> --bbox S,W,N,E [--name …] [--origin lat,lon] [--raw file]');
  process.exit(2);
}
const [S, W, N, E] = bboxArg.split(',').map(Number);
const [lat0, lon0] = originArg ? originArg.split(',').map(Number) : [(S + N) / 2, (W + E) / 2];

// ---------------------------------------------------------------------------------------------
// Overpass
// ---------------------------------------------------------------------------------------------
const ROAD_CLASSES = [
  'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary',
  'tertiary_link', 'residential', 'unclassified', 'living_street', 'pedestrian',
];
const bb = `(${S},${W},${N},${E})`;
const QUERY = `[out:json][timeout:120];
(
  way["highway"~"^(${ROAD_CLASSES.join('|')})$"]${bb};
  way["building"]${bb};
  relation["building"]${bb};
  way["amenity"~"^(courthouse|place_of_worship|townhall|library|hospital|community_centre)$"]${bb};
  relation["amenity"~"^(courthouse|place_of_worship|townhall|library)$"]${bb};
  way["leisure"~"^(park|garden|pitch|stadium|sports_centre|golf_course)$"]${bb};
  relation["leisure"~"^(park|garden|stadium)$"]${bb};
  way["landuse"~"^(grass|cemetery|forest|recreation_ground)$"]${bb};
  way["natural"~"^(water|wood)$"]${bb};
  relation["natural"="water"]${bb};
  way["railway"~"^(light_rail|subway|rail)$"]${bb};
  node["railway"="station"]${bb};
  node["tourism"~"^(attraction|museum|artwork|viewpoint)$"]${bb};
  node["historic"]${bb};
  way["tourism"~"^(attraction|museum)$"]${bb};
  way["historic"]${bb};
  way["man_made"~"^(tower|bridge)$"]${bb};
);
out body;
>;
out skel qt;`;

const MIRRORS = [
  'https://lz4.overpass-api.de/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

async function fetchOverpass() {
  let lastErr = '';
  for (let round = 1; round <= 10; round++) {
    for (const url of MIRRORS) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
            'User-Agent': 'osm-district-build/1.0',
          },
          body: `data=${encodeURIComponent(QUERY)}`,
          signal: AbortSignal.timeout(180_000),
        });
        const text = await res.text();
        if (res.ok && text.trimStart().startsWith('{')) return JSON.parse(text);
        lastErr = `${url}: ${res.status} ${text.slice(0, 80).replace(/\s+/g, ' ')}`;
      } catch (e) {
        lastErr = `${url}: ${e?.message ?? e}`;
      }
      console.error(`  retry — ${lastErr}`);
      await new Promise((r) => setTimeout(r, 15_000));
    }
    await new Promise((r) => setTimeout(r, round * 20_000));
  }
  throw new Error(`Overpass unavailable: ${lastErr}`);
}

// ---------------------------------------------------------------------------------------------
// geometry
// ---------------------------------------------------------------------------------------------
const M_PER_LAT = 110_574;
const M_PER_LON = 111_320 * Math.cos((lat0 * Math.PI) / 180);
/** lat/lon → metres east / south of the origin (y grows southwards, like screen space). */
const project = (lat, lon) => [
  Math.round((lon - lon0) * M_PER_LON * 10) / 10,
  Math.round(-(lat - lat0) * M_PER_LAT * 10) / 10,
];
const BBOX_M = [project(N, W), project(S, E)]; // [top-left, bottom-right] in metres
const MARGIN = 60;
const inBox = ([x, y]) =>
  x >= BBOX_M[0][0] - MARGIN && x <= BBOX_M[1][0] + MARGIN && y >= BBOX_M[0][1] - MARGIN && y <= BBOX_M[1][1] + MARGIN;

function rdp(points, eps) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  let maxD = 0;
  let idx = 0;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1e-9;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const d = Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len;
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD <= eps) return [a, b];
  return [...rdp(points.slice(0, idx + 1), eps).slice(0, -1), ...rdp(points.slice(idx), eps)];
}

/** RDP that never drops the points at `keep` (junction nodes shared with another road): the
 *  drive map routes over a graph joined at shared coordinates, and simplifying each way on its
 *  own used to erase the very nodes two roads meet at — the graph fell apart into islands. */
function rdpKeep(points, eps, keep) {
  if (points.length < 3) return points;
  const out = [];
  let start = 0;
  for (let i = 1; i < points.length; i++) {
    if (!keep.has(i) && i !== points.length - 1) continue;
    const piece = rdp(points.slice(start, i + 1), eps);
    for (let k = out.length ? 1 : 0; k < piece.length; k++) out.push(piece[k]);
    start = i;
  }
  return out;
}

function dedupe(points, minDist) {
  const out = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= minDist) out.push(p);
  }
  return out;
}

function ringArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

/** Close a ring (drop the repeated last point OSM uses). */
function closeRing(pts) {
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1])
    return pts.slice(0, -1);
  return pts;
}

/** Stitch a relation's outer member ways into closed rings by matching endpoints. */
function stitchOuterRings(memberWays) {
  const pending = memberWays.map((w) => [...w]);
  const rings = [];
  while (pending.length) {
    let ring = pending.shift();
    let grew = true;
    while (grew && !(ring[0] === ring[ring.length - 1])) {
      grew = false;
      for (let i = 0; i < pending.length; i++) {
        const w = pending[i];
        const end = ring[ring.length - 1];
        if (w[0] === end) ring = ring.concat(w.slice(1));
        else if (w[w.length - 1] === end) ring = ring.concat(w.slice(0, -1).reverse());
        else if (w[0] === ring[0]) ring = w.slice(1).reverse().concat(ring);
        else if (w[w.length - 1] === ring[0]) ring = w.slice(0, -1).concat(ring);
        else continue;
        pending.splice(i, 1);
        grew = true;
        break;
      }
    }
    rings.push(ring);
  }
  return rings;
}

// ---------------------------------------------------------------------------------------------
// classification
// ---------------------------------------------------------------------------------------------
const ROAD_WIDTH = {
  trunk: 16, trunk_link: 9, primary: 14, primary_link: 8, secondary: 11, secondary_link: 7,
  tertiary: 9, tertiary_link: 6, residential: 6.5, unclassified: 6.5, living_street: 5, pedestrian: 5,
};

const KIND_HEIGHT = {
  house: 6.5, residential: 7, hut: 3.5, shed: 3, garage: 3.5, roof: 4, apartments: 15,
  commercial: 12, office: 14, retail: 10, hotel: 20, school: 9, university: 12, college: 12,
  hospital: 14, public: 10, government: 12, train_station: 9, church: 12, temple: 12, mosque: 12,
  cathedral: 18, stadium: 22, courthouse: 14, place_of_worship: 12, industrial: 8, warehouse: 8,
};

function displayName(t) {
  const n = t.name;
  if (n && /^[\x20-\x7e -ɏ’'·.-]+$/.test(n)) return n;
  return t['name:en'] || n || '';
}

function buildingHeight(t) {
  const h = parseFloat(String(t.height ?? '').replace(/[^\d.]/g, ''));
  if (Number.isFinite(h) && h > 0) return Math.min(h, 120);
  const lv = parseFloat(t['building:levels'] ?? '');
  if (Number.isFinite(lv) && lv > 0) return Math.min(lv * 3.2 + 1, 120);
  const kind = t.building && t.building !== 'yes' ? t.building : t.amenity || t.leisure || 'yes';
  return KIND_HEIGHT[kind] ?? 8;
}

function buildingKind(t) {
  if (t.leisure === 'stadium') return 'stadium';
  if (t.amenity === 'place_of_worship') return 'worship';
  if (t.amenity === 'courthouse') return 'courthouse';
  if (t.amenity === 'community_centre') return 'club';
  if (t.tourism === 'museum') return 'museum';
  if (t.historic) return 'historic';
  if (t.building === 'train_station' || t.public_transport) return 'station';
  const b = t.building;
  if (!b || b === 'yes') return t.amenity || t.office ? 'public' : 'generic';
  return b;
}

const isLandmark = (t, area) =>
  !!(t.tourism || t.historic || t.amenity === 'courthouse' || t.leisure === 'stadium' || t.amenity === 'community_centre' ||
     (t.amenity === 'place_of_worship' && area > 300) || (t.name && area > 2500));

// ---------------------------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------------------------
async function main() {
  const cacheDir = path.join('.cache', 'osm');
  const cacheFile = rawPath ?? path.join(cacheDir, `${id}.raw.json`);
  let raw;
  if (rawPath) {
    raw = JSON.parse(await readFile(rawPath, 'utf8'));
    console.error(`raw: ${rawPath}`);
  } else {
    console.error(`fetching ${id} ${bboxArg} from Overpass…`);
    raw = await fetchOverpass();
    await mkdir(cacheDir, { recursive: true });
    await writeFile(cacheFile, JSON.stringify(raw));
    console.error(`cached raw → ${cacheFile}`);
  }

  const nodes = new Map();
  const ways = new Map();
  const relations = [];
  for (const e of raw.elements) {
    if (e.type === 'node') nodes.set(e.id, e);
    else if (e.type === 'way') ways.set(e.id, e);
    else if (e.type === 'relation') relations.push(e);
  }
  const wayPoints = (w) => w.nodes.map((n) => nodes.get(n)).filter(Boolean).map((n) => project(n.lat, n.lon));
  // how many road ways touch each node: ≥ 2 = a junction the simplifier must keep
  const roadUse = new Map();
  for (const w of ways.values()) {
    if (!w.tags?.highway || !ROAD_CLASSES.includes(w.tags.highway)) continue;
    for (const n of w.nodes) roadUse.set(n, (roadUse.get(n) ?? 0) + 1);
  }

  const roads = [];
  const buildings = [];
  const areas = [];
  const rails = [];
  const pois = [];
  const usedInRelation = new Set();

  // relations first (multipolygon buildings / parks / water): outer rings only
  for (const r of relations) {
    const t = r.tags ?? {};
    const outers = (r.members ?? []).filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === ''));
    const memberNodeLists = outers.map((m) => ways.get(m.ref)).filter(Boolean).map((w) => w.nodes);
    if (!memberNodeLists.length) continue;
    outers.forEach((m) => usedInRelation.add(m.ref));
    for (const ring of stitchOuterRings(memberNodeLists)) {
      const pts = closeRing(ring.map((n) => nodes.get(n)).filter(Boolean).map((n) => project(n.lat, n.lon)));
      if (pts.length < 3) continue;
      pushArea(t, dedupe(pts, 0.3), `r${r.id}`);
    }
  }
  for (const w of ways.values()) {
    const t = w.tags ?? {};
    const pts = wayPoints(w);
    if (pts.length < 2 || !pts.some(inBox)) continue;
    if (t.highway) {
      if (!ROAD_CLASSES.includes(t.highway)) continue;
      const present = w.nodes.filter((n) => nodes.has(n));
      const keep = new Set();
      present.forEach((n, i) => {
        if ((roadUse.get(n) ?? 0) >= 2) keep.add(i);
      });
      const p = rdpKeep(pts, 0.4, keep);
      roads.push({
        id: w.id, c: t.highway, n: displayName(t), w: ROAD_WIDTH[t.highway] ?? 6,
        o: t.oneway === 'yes' ? 1 : 0, b: t.bridge ? 1 : 0, t: t.tunnel ? 1 : 0, p,
      });
    } else if (t.railway) {
      rails.push({ id: w.id, k: t.railway, n: displayName(t), b: t.bridge ? 1 : 0, t: t.tunnel ? 1 : 0, p: rdp(pts, 0.5) });
    } else if (!usedInRelation.has(w.id)) {
      pushArea(t, dedupe(closeRing(pts), 0.3), `w${w.id}`);
    }
  }
  for (const n of nodes.values()) {
    const t = n.tags ?? {};
    if (!t.name) continue;
    const kind = t.railway === 'station' ? 'station' : t.tourism || (t.historic ? 'historic' : null);
    if (!kind) continue;
    const [x, y] = project(n.lat, n.lon);
    if (!inBox([x, y])) continue;
    pois.push({ id: n.id, k: kind, n: displayName(t), x, y });
  }

  function pushArea(t, pts, sid) {
    if (pts.length < 3) return;
    const area = ringArea(pts);
    if (t.building || t.amenity === 'courthouse' || t.amenity === 'place_of_worship' || t.leisure === 'stadium'
        || t.amenity === 'community_centre' || t.tourism === 'museum' || t.historic || t.man_made === 'tower') {
      if (area < 8) return;
      buildings.push({
        id: sid, n: displayName(t), k: buildingKind(t), h: Math.round(buildingHeight(t) * 10) / 10,
        lm: isLandmark(t, area) ? 1 : 0, p: pts,
      });
    } else if (t.leisure || t.landuse || t.natural) {
      const k = t.natural === 'water' ? 'water' : t.natural === 'wood' || t.landuse === 'forest' ? 'wood'
        : t.leisure === 'pitch' || t.leisure === 'sports_centre' ? 'pitch' : 'park';
      areas.push({ id: sid, k, n: displayName(t), p: rdp(pts, 0.5) });
    }
  }

  // stable order: big areas first (painter's order helpers), roads by class importance
  areas.sort((a, b) => ringArea(b.p) - ringArea(a.p));
  const classRank = (c) => ROAD_CLASSES.indexOf(c);
  roads.sort((a, b) => classRank(b.c) - classRank(a.c));

  const district = {
    id, name,
    attribution: '© OpenStreetMap contributors (ODbL)',
    generated: new Date().toISOString().slice(0, 10),
    origin: { lat: lat0, lon: lon0 },
    bbox: [BBOX_M[0][0], BBOX_M[0][1], BBOX_M[1][0], BBOX_M[1][1]],
    counts: { roads: roads.length, buildings: buildings.length, areas: areas.length, rails: rails.length, pois: pois.length },
    roads, buildings, areas, rails, pois,
  };
  await mkdir(outDir, { recursive: true });
  const outFile = path.join(outDir, `${id}.json`);
  const json = JSON.stringify(district);
  await writeFile(outFile, json);
  console.error(`→ ${outFile}  ${(json.length / 1024).toFixed(0)} KB  ${JSON.stringify(district.counts)}`);
  const landmarks = buildings.filter((b) => b.lm && b.n).map((b) => `${b.id} ${b.n} (${b.k}, ${b.h} m)`);
  console.error(`landmarks (${landmarks.length}):\n  ${landmarks.slice(0, 60).join('\n  ')}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
