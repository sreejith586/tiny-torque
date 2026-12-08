// The diecast model (W16-05 → W16-07, D-121 / D-122, pure): a car lofted from a shape in
// carShapes.ts. The lower body is a grid of stations along the length, each a seven-point half
// ring (underbody edge, sill, the widest point at hub height, the belt, the shoulder, the deck,
// the centreline) with smooth normals, so panels curve instead of reading as a box; the wheel
// arches are cut into that grid, with a dark well behind each wheel. The greenhouse is a second
// loft (A-pillars, side glass, door pillars, roof, rear glass). Then the furniture: shaped lamps
// (slim, round, quad, tri-bar…), grille, bumpers, splitter, plates, mirrors, door seams and
// handles, exhausts, a wing or rails or a spare, an open bed — and 16-segment wheels with
// two-tone tyres and spokes that turn with the odometer. Gloss rides on the shader's negative
// emissive. Two detail levels: `full` for the player and whoever is close, `traffic` for the
// fleet (fewer stations, fewer wheel segments, no jewellery), built once per look into a cache
// and stamped out rotated (MeshBuffer.appendRotated). Still no textures or asset files (D-086).
import { DIECAST_MATERIALS } from '../city/palette';
import { SHAPES, type CarShape, type ShapeKey } from './carShapes';
import { hexToRgb, type Vec3 } from './mat';
import { faceNormal, MeshBuffer } from './mesh';

export interface CarLook {
  shape: ShapeKey;
  /** Cache key: shape, paint, day/night. */
  key: string;
  night: boolean;
  paint: Vec3;
  paintDark: Vec3;
  roof: Vec3;
  cladding: Vec3;
  glass: Vec3;
  chrome: Vec3;
  tyre: Vec3;
  tyreWall: Vec3;
  headlamp: Vec3;
  taillamp: Vec3;
  grille: Vec3;
  plate: Vec3;
  well: Vec3;
}

export function carLook(shape: ShapeKey, paintHex: string, night: boolean): CarLook {
  const sh = SHAPES[shape];
  const paint = hexToRgb(paintHex);
  const M = DIECAST_MATERIALS;
  return {
    shape,
    key: `${shape}|${paintHex.toLowerCase()}|${night ? 'n' : 'd'}`,
    night,
    paint,
    paintDark: [paint[0] * 0.7, paint[1] * 0.7, paint[2] * 0.7],
    roof: sh.twoTone ? hexToRgb(shape === 'auto' ? M.autoHood : M.contrastRoof) : paint,
    cladding: hexToRgb(M.cladding),
    glass: hexToRgb(night ? M.glassNight : M.glass),
    chrome: hexToRgb(M.chrome),
    tyre: hexToRgb(M.tyre),
    tyreWall: hexToRgb(M.tyreWall),
    headlamp: hexToRgb(M.headlamp),
    taillamp: hexToRgb(M.taillamp),
    grille: hexToRgb(M.grille),
    plate: hexToRgb(M.plate),
    well: hexToRgb(M.well),
  };
}

export type Detail = 'full' | 'traffic';

export interface Pose {
  x: number;
  y: number;
  heading: number;
}

/** Gloss, encoded as negative emissive (renderer.ts reads `max(-e, 0)` as the specular weight). */
const GLOSS_PAINT = -0.8;
const GLOSS_GLASS = -1.0;
const GLOSS_CHROME = -0.6;
const GLOSS_LENS = -0.5;

/** The spoke pattern repeats every fifth of a turn: a cached wheel only needs phases within it. */
const SPOKE_PERIOD = (Math.PI * 2) / 5;

/** Build the model into the dynamic buffer at the car's pose. `shadow` is the ground colour
 *  under the car, darkened (a flat quad: no blending in the drive renderer). `odometer` turns
 *  the wheels. */
export function diecastMesh(
  buf: MeshBuffer,
  car: Pose,
  look: CarLook,
  shadow: Vec3,
  odometer = 0,
  detail: Detail = 'full'
): void {
  const c = Math.cos(car.heading);
  const s = Math.sin(car.heading);
  const W: Xf = ([u, y, v]) => [car.x + c * u - s * v, y, car.y + s * u + c * v];
  const N: Xf = ([u, y, v]) => [c * u - s * v, y, s * u + c * v];
  const sh = SHAPES[look.shape];
  buildCar(buf, W, N, sh, look, shadow, odometer / sh.wheelR, detail);
}

/** Pre-built models in their own frame, by look + detail, with a few wheel phases: the traffic
 *  fleet and the other collectors stamp these out instead of rebuilding every frame. */
export class DiecastCache {
  private models = new Map<string, Float32Array[]>();
  constructor(private readonly phases = 4) {}

  /** Which cached phase a wheel at this odometer shows. */
  phase(odometer: number, shape: ShapeKey): number {
    const spin = odometer / SHAPES[shape].wheelR;
    const f = (((spin % SPOKE_PERIOD) + SPOKE_PERIOD) % SPOKE_PERIOD) / SPOKE_PERIOD;
    return Math.min(this.phases - 1, Math.floor(f * this.phases));
  }

  get(look: CarLook, shadow: Vec3, detail: Detail): Float32Array[] {
    const key = `${look.key}|${detail}|${shadow.map((v) => v.toFixed(2)).join(',')}`;
    let m = this.models.get(key);
    if (!m) {
      m = [];
      const I: Xf = (l) => [l[0], l[1], l[2]];
      for (let p = 0; p < this.phases; p++) {
        const buf = new MeshBuffer(4096);
        buildCar(
          buf,
          I,
          I,
          SHAPES[look.shape],
          look,
          shadow,
          (p / this.phases) * SPOKE_PERIOD,
          detail
        );
        m.push(buf.slice().slice());
      }
      this.models.set(key, m);
    }
    return m;
  }

  /** Stamp a cached model at a pose. */
  stamp(
    buf: MeshBuffer,
    look: CarLook,
    shadow: Vec3,
    detail: Detail,
    pose: Pose,
    odometer: number
  ): void {
    const m = this.get(look, shadow, detail);
    buf.appendRotated(m[this.phase(odometer, look.shape)]!, pose.x, pose.y, pose.heading);
  }

  clear(): void {
    this.models.clear();
  }
}

// ---------------------------------------------------------------------------------------------
// the builder (car space: u ahead, y up, v right — as a Vec3 [u, y, v], so a rotation about y
// and a translation take it straight to world x / y / z)
// ---------------------------------------------------------------------------------------------

type L = Vec3;
type Xf = (l: L) => Vec3;
type Line = ReadonlyArray<readonly [number, number]>;
type Emit = (p: L, n: L, colour: Vec3, e: number) => void;

/** Piecewise-linear lookup on a front → back line (u descending). */
function along(line: Line, u: number): number {
  if (u >= line[0]![0]) return line[0]![1];
  for (let i = 0; i < line.length - 1; i++) {
    const [u0, y0] = line[i]!;
    const [u1, y1] = line[i + 1]!;
    if (u <= u0 && u >= u1) {
      const t = u0 === u1 ? 0 : (u0 - u) / (u0 - u1);
      return y0 + (y1 - y0) * t;
    }
  }
  return line[line.length - 1]![1];
}

function norm(v: L): L {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l < 1e-9 ? [0, 0, 0] : [v[0] / l, v[1] / l, v[2] / l];
}

function buildCar(
  buf: MeshBuffer,
  W: Xf,
  N: Xf,
  sh: CarShape,
  look: CarLook,
  shadow: Vec3,
  spin: number,
  detail: Detail
): void {
  const full = detail === 'full';
  const { floor, wheelR, halfL } = sh;
  const emit: Emit = (p, n, colour, e) => buf.vertex(W(p), N(n), colour, e);
  const tri = (a: L, b: L, c: L, n: L, colour: Vec3, e: number) => {
    emit(a, n, colour, e);
    emit(b, n, colour, e);
    emit(c, n, colour, e);
  };
  /** A flat polygon (fan) with its normal flipped towards `out`. */
  const flat = (pts: L[], out: L, colour: Vec3, e: number) => {
    let n = faceNormal(pts[0]!, pts[1]!, pts[2]!);
    if (Math.hypot(n[0], n[1], n[2]) < 0.5) n = out;
    else if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = [-n[0], -n[1], -n[2]];
    for (let i = 1; i < pts.length - 1; i++) tri(pts[0]!, pts[i]!, pts[i + 1]!, n, colour, e);
  };
  const box = (
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    y0: number,
    y1: number,
    colour: Vec3,
    e: number
  ) => {
    const ul = Math.min(u0, u1);
    const uh = Math.max(u0, u1);
    const vl = Math.min(v0, v1);
    const vh = Math.max(v0, v1);
    const yl = Math.min(y0, y1);
    const yh = Math.max(y0, y1);
    const q = (a: L, b: L, c: L, d: L, n: L) => {
      tri(a, b, c, n, colour, e);
      tri(a, c, d, n, colour, e);
    };
    q([uh, yl, vl], [uh, yl, vh], [uh, yh, vh], [uh, yh, vl], [1, 0, 0]);
    q([ul, yl, vl], [ul, yl, vh], [ul, yh, vh], [ul, yh, vl], [-1, 0, 0]);
    q([ul, yl, vh], [uh, yl, vh], [uh, yh, vh], [ul, yh, vh], [0, 0, 1]);
    q([ul, yl, vl], [uh, yl, vl], [uh, yh, vl], [ul, yh, vl], [0, 0, -1]);
    q([ul, yh, vl], [uh, yh, vl], [uh, yh, vh], [ul, yh, vh], [0, 1, 0]);
    q([ul, yl, vl], [uh, yl, vl], [uh, yl, vh], [ul, yl, vh], [0, -1, 0]);
  };
  /** A disc in the y/v plane facing ±u (lamps, lenses). */
  const discU = (
    u: number,
    y: number,
    v: number,
    r: number,
    dir: 1 | -1,
    colour: Vec3,
    e: number,
    segs = 10
  ) => {
    const n: L = [dir, 0, 0];
    const centre: L = [u, y, v];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      tri(
        centre,
        [u, y + Math.sin(a0) * r, v + Math.cos(a0) * r],
        [u, y + Math.sin(a1) * r, v + Math.cos(a1) * r],
        n,
        colour,
        e
      );
    }
  };
  /** A disc in the u/y plane facing ±v (wheel wells), clipped at the ground. */
  const discV = (
    u: number,
    y: number,
    v: number,
    r: number,
    dir: 1 | -1,
    colour: Vec3,
    e: number,
    segs = 12
  ) => {
    const n: L = [0, 0, dir];
    const centre: L = [u, y, v];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      tri(
        centre,
        [u + Math.cos(a0) * r, Math.max(0.01, y + Math.sin(a0) * r), v],
        [u + Math.cos(a1) * r, Math.max(0.01, y + Math.sin(a1) * r), v],
        n,
        colour,
        e
      );
    }
  };
  /** A short tube along u (exhaust tips), open end facing back. */
  const tube = (
    u0: number,
    u1: number,
    y: number,
    v: number,
    r: number,
    colour: Vec3,
    e: number
  ) => {
    const segs = 6;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const n: L = [0, Math.sin((a0 + a1) / 2), Math.cos((a0 + a1) / 2)];
      const p0: L = [u0, y + Math.sin(a0) * r, v + Math.cos(a0) * r];
      const p1: L = [u0, y + Math.sin(a1) * r, v + Math.cos(a1) * r];
      const p2: L = [u1, y + Math.sin(a1) * r, v + Math.cos(a1) * r];
      const p3: L = [u1, y + Math.sin(a0) * r, v + Math.cos(a0) * r];
      tri(p0, p1, p2, n, colour, e);
      tri(p0, p2, p3, n, colour, e);
    }
    discU(Math.min(u0, u1), y, v, r * 0.8, -1, look.grille, 0, segs);
  };

  // --- wheels: where they are --------------------------------------------------------------------
  const frontU = sh.axleMid + sh.wheelbase / 2;
  const rearU = sh.axleMid - sh.wheelbase / 2;
  const wheels: Array<[number, number]> = sh.trike
    ? [
        [frontU, 0],
        [rearU, sh.track],
        [rearU, -sh.track],
      ]
    : [
        [frontU, sh.track],
        [frontU, -sh.track],
        [rearU, sh.track],
        [rearU, -sh.track],
      ];
  const archR = wheelR + 0.12;
  const archUs = [...new Set(wheels.filter(([, v]) => v !== 0).map(([u]) => u))];
  /** The bottom edge of the side panel: the floor, lifted into an arch around each wheel. */
  const archBottom = (u: number): number => {
    let y = floor;
    for (const au of archUs) {
      const du = u - au;
      if (Math.abs(du) < archR)
        y = Math.max(y, wheelR - 0.12 + Math.sqrt(Math.max(0, archR * archR - du * du)));
    }
    return y;
  };

  // --- the lower body loft -----------------------------------------------------------------------
  const us = new Set<number>();
  const add = (u: number) => us.add(Math.round(Math.max(-halfL, Math.min(halfL, u)) * 1000) / 1000);
  for (const [u] of sh.deck) add(u);
  for (const [u] of sh.plan) add(u);
  add(sh.cabin.a);
  add(sh.cabin.b);
  add(sh.cabin.c);
  add(sh.cabin.d);
  const archSteps = full ? [-1, -0.75, -0.4, 0, 0.4, 0.75, 1] : [-1, 0, 1];
  for (const au of archUs) for (const k of archSteps) add(au + k * archR);
  if (sh.bed) {
    add(sh.cabin.d - 0.05);
    add(sh.cabin.d - 0.1);
  }
  const stations = [...us].sort((a, b) => b - a);
  const bedFrom = sh.bed ? sh.cabin.d - 0.08 : -Infinity;
  const ringAt = (u: number, side: 1 | -1, lowered = true): L[] => {
    const w = along(sh.plan, u);
    const dk = along(sh.deck, u);
    const bot = archBottom(u);
    const k1 = Math.max(bot + 0.02, floor + 0.1);
    const k2 = Math.max(k1 + 0.02, floor + (dk - floor) * 0.5);
    const k3 = Math.min(Math.max(k2 + 0.01, dk - 0.07), dk);
    const top = lowered && u < bedFrom ? dk - 0.42 : dk;
    return [
      [u, bot, side * w * 0.88],
      [u, k1, side * w],
      [u, k2, side * w * 1.02],
      [u, k3, side * w * 0.985],
      [u, dk, side * w * 0.93],
      [u, top + 0.025, side * w * 0.55],
      [u, top + 0.035, 0],
    ];
  };
  const lowerColour = sh.cladding ? look.cladding : look.paintDark;
  const lowerE = sh.cladding ? 0 : GLOSS_PAINT;
  for (const side of [1, -1] as const) {
    const grid = stations.map((u) => ringAt(u, side));
    loft(
      grid,
      (k) => (k < 4 ? 0 : 1),
      (k) => (k < 4 ? [0, 0, side] : [0, 1, 0]),
      (i, k) => {
        const u = stations[i]!;
        if (k === 0) return [lowerColour, lowerE];
        if (k >= 4 && u < bedFrom) return [look.well, 0];
        return [look.paint, GLOSS_PAINT];
      },
      emit
    );
  }
  // nose, tail, floor
  const capAt = (u: number, lowered: boolean): L[] => {
    const r = ringAt(u, 1, lowered);
    const l = ringAt(u, -1, lowered);
    return [...r, ...l.slice(0, 6).reverse()];
  };
  flat(capAt(stations[0]!, true), [1, 0, 0], look.paint, GLOSS_PAINT);
  flat(capAt(stations[stations.length - 1]!, false), [-1, 0, 0], look.paint, GLOSS_PAINT);
  {
    const u0 = stations[0]!;
    const u1 = stations[stations.length - 1]!;
    const w0 = along(sh.plan, u0) * 0.88;
    const w1 = along(sh.plan, u1) * 0.88;
    flat(
      [
        [u0, floor, w0],
        [u0, floor, -w0],
        [u1, floor, -w1],
        [u1, floor, w1],
      ],
      [0, -1, 0],
      look.well,
      0
    );
  }

  // --- the greenhouse ----------------------------------------------------------------------------
  const cab = sh.cabin;
  const base = (u: number) => along(sh.deck, u) + 0.012;
  const roofLine: Line = [
    [cab.a, base(cab.a)],
    [cab.b, cab.roof],
    [cab.c, cab.roof],
    [cab.d, base(cab.d) + 0.04],
  ];
  const gus = new Set<number>([cab.a, cab.b, cab.c, cab.d]);
  for (const p of cab.pillars) {
    if (p - 0.05 > cab.c && p + 0.05 < cab.b) {
      gus.add(p + 0.05);
      gus.add(p - 0.05);
    }
  }
  const gStations = [...gus].sort((a, b) => b - a);
  const pillarColour = sh.twoTone ? look.roof : look.paint;
  for (const side of [1, -1] as const) {
    const grid = gStations.map((u): L[] => {
      const gw = along(sh.plan, u) - cab.inset;
      const r = along(roofLine, u);
      return [
        [u, base(u), side * gw],
        [u, r, side * gw * cab.tumble],
        [u, r + 0.03, 0],
      ];
    });
    loft(
      grid,
      () => 0,
      (k) => (k === 0 ? [0, 0.3, side] : [0, 1, 0]),
      (i, k) => {
        const mid = (gStations[i]! + gStations[i + 1]!) / 2;
        const end = mid > cab.b || mid < cab.c;
        if (k === 1) return end ? [look.glass, GLOSS_GLASS] : [look.roof, GLOSS_PAINT];
        const pillar = end || cab.pillars.some((p) => Math.abs(mid - p) < 0.06);
        return pillar ? [pillarColour, GLOSS_PAINT] : [look.glass, GLOSS_GLASS];
      },
      emit
    );
  }

  // --- furniture ---------------------------------------------------------------------------------
  const uN = stations[0]!;
  const uT = stations[stations.length - 1]!;
  const yN = along(sh.deck, uN);
  const yT = along(sh.deck, uT);
  const wN = along(sh.plan, uN);
  const wT = along(sh.plan, uT);
  const lampE = look.night ? 1 : GLOSS_LENS;
  const tailE = look.night ? 0.8 : GLOSS_LENS;
  // bumpers
  box(
    uN + 0.05,
    uN - 0.2,
    -wN - 0.015,
    wN + 0.015,
    floor - 0.01,
    floor + 0.15,
    lowerColour,
    lowerE
  );
  box(
    uT - 0.05,
    uT + 0.2,
    -wT - 0.015,
    wT + 0.015,
    floor - 0.01,
    floor + 0.15,
    lowerColour,
    lowerE
  );
  if (sh.splitter && full)
    box(uN + 0.1, uN - 0.1, -wN + 0.05, wN - 0.05, floor - 0.04, floor, look.grille, 0);
  // grille + plates
  const lampY = Math.max(floor + 0.3, yN - 0.16);
  const grilleTop = Math.min(lampY - 0.04, yN - 0.06);
  if (grilleTop > floor + 0.18) {
    const gw = Math.min(0.42, wN * 0.6);
    box(uN + 0.012, uN - 0.03, -gw, gw, floor + 0.17, grilleTop, look.grille, 0);
  }
  if (full && !sh.trike) {
    box(uN + 0.025, uN, -0.2, 0.2, floor + 0.19, floor + 0.29, look.plate, 0);
    box(uT - 0.025, uT, -0.2, 0.2, floor + 0.19, floor + 0.29, look.plate, 0);
  }
  // headlamps
  const lampV = wN - 0.26;
  const lampSides = lampV < 0.18 ? [0] : [lampV, -lampV];
  for (const v of lampSides) {
    const sgn = v === 0 ? 1 : Math.sign(v);
    const inner = v === 0 ? 0 : sgn * Math.max(0.05, Math.abs(v) - 0.2);
    switch (sh.lamps) {
      case 'slim':
        box(
          uN + 0.015,
          uN - 0.28,
          inner,
          v + sgn * 0.2,
          lampY - 0.055,
          lampY + 0.045,
          look.headlamp,
          lampE
        );
        break;
      case 'vertical':
        box(
          uN + 0.015,
          uN - 0.12,
          v - 0.07,
          v + 0.07,
          lampY - 0.14,
          lampY + 0.14,
          look.headlamp,
          lampE
        );
        break;
      case 'round':
        discU(uN + 0.012, lampY, v, 0.17, 1, look.chrome, GLOSS_CHROME);
        discU(uN + 0.022, lampY, v, 0.135, 1, look.headlamp, lampE);
        break;
      case 'quad':
        discU(uN + 0.02, lampY, v, 0.1, 1, look.headlamp, lampE);
        discU(uN + 0.02, lampY, inner, 0.1, 1, look.headlamp, lampE);
        break;
    }
  }
  // tail lamps
  const tailY = Math.max(floor + 0.3, yT - 0.16);
  const tailV = wT - 0.24;
  if (sh.tails === 'bar') {
    box(
      uT - 0.015,
      uT + 0.03,
      -wT + 0.1,
      wT - 0.1,
      tailY - 0.03,
      tailY + 0.03,
      look.taillamp,
      tailE
    );
  } else
    for (const v of [tailV, -tailV]) {
      const sgn = Math.sign(v);
      switch (sh.tails) {
        case 'slim':
          box(
            uT - 0.015,
            uT + 0.22,
            v - sgn * 0.1,
            v + sgn * 0.2,
            tailY - 0.05,
            tailY + 0.05,
            look.taillamp,
            tailE
          );
          break;
        case 'vertical':
          box(
            uT - 0.015,
            uT + 0.1,
            v - 0.07,
            v + 0.07,
            tailY - 0.16,
            tailY + 0.14,
            look.taillamp,
            tailE
          );
          break;
        case 'round':
          discU(uT - 0.015, tailY, v, 0.12, -1, look.taillamp, tailE);
          break;
        case 'quad':
          discU(uT - 0.015, tailY, v, 0.11, -1, look.taillamp, tailE);
          discU(uT - 0.015, tailY, v - sgn * 0.26, 0.11, -1, look.taillamp, tailE);
          break;
        case 'tribar':
          for (const k of [0, 1, 2])
            box(
              uT - 0.015,
              uT + 0.03,
              v - sgn * (0.05 + k * 0.13),
              v - sgn * (0.13 + k * 0.13),
              tailY - 0.12,
              tailY + 0.12,
              look.taillamp,
              tailE
            );
          break;
      }
    }
  // wing
  if (sh.wing === 'lip')
    box(
      uT + 0.3,
      uT + 0.05,
      -wT + 0.12,
      wT - 0.12,
      yT + 0.015,
      yT + 0.055,
      look.paintDark,
      GLOSS_PAINT
    );
  if (sh.wing === 'ducktail')
    box(uT + 0.45, uT + 0.02, -wT + 0.08, wT - 0.08, yT - 0.02, yT + 0.09, look.paint, GLOSS_PAINT);
  if (sh.wing === 'gt') {
    box(uT + 0.38, uT + 0.06, -wT + 0.04, wT - 0.04, yT + 0.3, yT + 0.345, look.paint, GLOSS_PAINT);
    for (const sgn of [1, -1])
      box(
        uT + 0.3,
        uT + 0.14,
        sgn * (wT - 0.32),
        sgn * (wT - 0.42),
        yT,
        yT + 0.3,
        look.paintDark,
        GLOSS_PAINT
      );
  }
  // roof rails
  if (sh.rails) {
    const gw = (along(sh.plan, cab.b) - cab.inset) * cab.tumble;
    for (const sgn of [1, -1])
      box(
        cab.b - 0.1,
        cab.c + 0.1,
        sgn * (gw - 0.1),
        sgn * (gw - 0.16),
        cab.roof + 0.02,
        cab.roof + 0.08,
        look.chrome,
        GLOSS_CHROME
      );
  }
  // the spare on the back door: a wheel built in a frame with u and v swapped
  if (sh.spare) {
    const S: Xf = (l) => [l[2], l[1], l[0]];
    const W2: Xf = (l) => W(S(l));
    const N2: Xf = (l) => N(S(l));
    wheel(
      buf,
      W2,
      N2,
      0.32,
      uT - 0.14,
      wheelR * 0.88,
      0.22,
      look,
      0,
      true,
      full ? 14 : 10,
      (yT + floor) / 2 + 0.2
    );
  }
  // mirrors, door seams + handles, exhausts: the close-up jewellery
  if (full) {
    const gwA = along(sh.plan, cab.a) - cab.inset;
    const yA = base(cab.a);
    for (const sgn of [1, -1])
      box(
        cab.a + 0.12,
        cab.a - 0.02,
        sgn * (gwA + 0.02),
        sgn * (gwA + 0.18),
        yA + 0.1,
        yA + 0.22,
        look.paint,
        GLOSS_PAINT
      );
    for (const du of sh.doors) {
      const w = along(sh.plan, du) * 1.03;
      const dk = along(sh.deck, du);
      for (const sgn of [1, -1]) {
        box(
          du + 0.008,
          du - 0.008,
          sgn * w,
          sgn * (w + 0.004),
          floor + 0.14,
          dk - 0.06,
          look.grille,
          0
        );
        box(
          du - 0.1,
          du - 0.24,
          sgn * w,
          sgn * (w + 0.03),
          dk - 0.2,
          dk - 0.17,
          look.chrome,
          GLOSS_CHROME
        );
      }
    }
    const pipes =
      sh.exhaust === 4
        ? [0.26, 0.42, -0.26, -0.42]
        : sh.exhaust === 2
          ? [0.42, -0.42]
          : sh.exhaust === 1
            ? [0.42]
            : [];
    for (const v of pipes)
      tube(uT + 0.12, uT - 0.06, floor + 0.06, v, 0.045, look.chrome, GLOSS_CHROME);
  }

  // --- wheels and wells ----------------------------------------------------------------------------
  const segs = full ? 16 : 10;
  for (const [u, v] of wheels) {
    if (v !== 0) {
      const side = v > 0 ? 1 : -1;
      discV(u, wheelR, v - side * (sh.wheelW / 2 + 0.03), archR + 0.02, side, look.well, 0);
    }
    wheel(buf, W, N, u, v, wheelR, sh.wheelW, look, spin, v >= 0, segs);
  }

  // --- shadow pad -----------------------------------------------------------------------------------
  flat(
    [
      [halfL + 0.1, 0.025, sh.halfW + 0.12],
      [halfL + 0.1, 0.025, -sh.halfW - 0.12],
      [-halfL - 0.1, 0.025, -sh.halfW - 0.12],
      [-halfL - 0.1, 0.025, sh.halfW + 0.12],
    ],
    [0, 1, 0],
    shadow,
    0
  );
}

/** Emit a lofted grid (stations × ring) as quads with smooth per-vertex normals. Ring segments
 *  belong to smoothing groups (`groupOf(k)`): normals average only within a group, so a belt or
 *  shoulder stays a crisp edge while the panels between curve. `mat(i, k)` gives a quad's colour
 *  and emissive, or null to leave it out. Degenerate quads get the group's outward direction. */
function loft(
  grid: L[][],
  groupOf: (k: number) => number,
  outOf: (k: number) => L,
  mat: (i: number, k: number) => [Vec3, number] | null,
  emit: Emit
): void {
  const S = grid.length;
  if (S < 2) return;
  const K = grid[0]!.length - 1; // segments per ring
  const Q: L[][] = [];
  for (let i = 0; i < S - 1; i++) {
    const row: L[] = [];
    for (let k = 0; k < K; k++) {
      const a = grid[i]![k]!;
      const b = grid[i + 1]![k]!;
      const c = grid[i + 1]![k + 1]!;
      const d = grid[i]![k + 1]!;
      let n = faceNormal(a, b, c);
      if (Math.hypot(n[0], n[1], n[2]) < 0.5) n = faceNormal(a, c, d);
      const out = outOf(k);
      if (Math.hypot(n[0], n[1], n[2]) < 0.5) n = norm(out);
      else if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = [-n[0], -n[1], -n[2]];
      row.push(n);
    }
    Q.push(row);
  }
  const vn = (i: number, k: number, g: number): L => {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const ii of [i - 1, i]) {
      if (ii < 0 || ii >= S - 1) continue;
      for (const kk of [k - 1, k]) {
        if (kk < 0 || kk >= K || groupOf(kk) !== g) continue;
        const q = Q[ii]![kk]!;
        x += q[0];
        y += q[1];
        z += q[2];
      }
    }
    let n = norm([x, y, z]);
    if (Math.hypot(n[0], n[1], n[2]) < 0.5) n = norm(outOf(k === K ? k - 1 : k));
    // the centreline point is shared by both sides: keep its normal symmetric
    if (k === K && Math.abs(grid[i]![k]![2]) < 1e-6) n = norm([n[0], n[1], 0]);
    return n;
  };
  for (let i = 0; i < S - 1; i++)
    for (let k = 0; k < K; k++) {
      const m = mat(i, k);
      if (!m) continue;
      const g = groupOf(k);
      const a = grid[i]![k]!;
      const b = grid[i + 1]![k]!;
      const c = grid[i + 1]![k + 1]!;
      const d = grid[i]![k + 1]!;
      const na = vn(i, k, g);
      const nb = vn(i + 1, k, g);
      const nc = vn(i + 1, k + 1, g);
      const nd = vn(i, k + 1, g);
      emit(a, na, m[0], m[1]);
      emit(b, nb, m[0], m[1]);
      emit(c, nc, m[0], m[1]);
      emit(a, na, m[0], m[1]);
      emit(c, nc, m[0], m[1]);
      emit(d, nd, m[0], m[1]);
    }
}

/** A wheel: tyre tread ring with smooth radial normals, two-tone sidewalls, outer face with rim
 *  + alternating spokes, inner face plain. `cy` is the hub height (ground contact by default). */
function wheel(
  buf: MeshBuffer,
  W: Xf,
  N: Xf,
  u: number,
  v: number,
  r: number,
  width: number,
  look: CarLook,
  spin: number,
  rightSide: boolean,
  segs: number,
  cy = r
): void {
  const vo = v + (rightSide ? width / 2 : -width / 2); // outer face
  const vi = v - (rightSide ? width / 2 : -width / 2); // inner face
  const ring = (a: number) => [Math.cos(a) * r, Math.sin(a) * r] as const;
  const put = (p: L, n: L, colour: Vec3, e: number) => buf.vertex(W(p), N(n), colour, e);
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const [du0, dy0] = ring(a0);
    const [du1, dy1] = ring(a1);
    const n0 = norm([du0, dy0, 0]);
    const n1 = norm([du1, dy1, 0]);
    const p0: L = [u + du0, cy + dy0, vo];
    const p1: L = [u + du1, cy + dy1, vo];
    const p2: L = [u + du1, cy + dy1, vi];
    const p3: L = [u + du0, cy + dy0, vi];
    put(p0, n0, look.tyre, 0);
    put(p1, n1, look.tyre, 0);
    put(p2, n1, look.tyre, 0);
    put(p0, n0, look.tyre, 0);
    put(p2, n1, look.tyre, 0);
    put(p3, n0, look.tyre, 0);
  }
  const side = (vv: number, out: 1 | -1) => {
    const n: L = [0, 0, out];
    const hub: L = [u, cy, vv];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const [du0, dy0] = ring(a0);
      const [du1, dy1] = ring(a1);
      put(hub, n, look.tyreWall, 0);
      put([u + du0, cy + dy0, vv], n, look.tyreWall, 0);
      put([u + du1, cy + dy1, vv], n, look.tyreWall, 0);
    }
    return n;
  };
  side(vi, rightSide ? -1 : 1);
  const n = side(vo, rightSide ? 1 : -1);
  // rim + spokes on the outer face, a hair proud of the sidewall
  const vr = vo + (rightSide ? 0.012 : -0.012);
  const rr = r * 0.64;
  const hub: L = [u, cy, vr];
  const spokes = 10;
  for (let i = 0; i < spokes; i++) {
    const a0 = (i / spokes) * Math.PI * 2 + spin;
    const a1 = ((i + 1) / spokes) * Math.PI * 2 + spin;
    const dark = i % 2 === 0;
    const colour = dark ? look.grille : look.chrome;
    const e = dark ? 0 : GLOSS_CHROME;
    put(hub, n, colour, e);
    put([u + Math.cos(a0) * rr, cy + Math.sin(a0) * rr, vr], n, colour, e);
    put([u + Math.cos(a1) * rr, cy + Math.sin(a1) * rr, vr], n, colour, e);
  }
}
