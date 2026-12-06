// The player's diecast (W16-06, D-121, pure): a low-poly car built from a side profile — bonnet,
// windscreen, roof, rear glass, boot — lofted across the body width with a narrower greenhouse,
// wheels as proper cylinders with rims, lamps, grille, bumpers, mirrors, the style's extras
// (a boot spoiler, roof rails, an open bed). Six body styles from the catalogue name
// (../carSpec.ts), glossy paint through the shader's specular term (negative emissive = gloss).
// Still no textures or asset files (D-086): everything is flat-coloured triangles like the city.
import type { BodyStyle } from '../carSpec';
import { DIECAST_MATERIALS } from '../city/palette';
import type { Car } from '../city/world';
import { faceNormal, type MeshBuffer } from './mesh';
import { hexToRgb, type Vec3 } from './mat';

export interface CarLook {
  style: BodyStyle;
  paint: Vec3;
  paintDark: Vec3;
  glass: Vec3;
  chrome: Vec3;
  tyre: Vec3;
  headlamp: Vec3;
  taillamp: Vec3;
  grille: Vec3;
}

export function carLook(style: BodyStyle, paintHex: string, night: boolean): CarLook {
  const paint = hexToRgb(paintHex);
  return {
    style,
    paint,
    paintDark: [paint[0] * 0.72, paint[1] * 0.72, paint[2] * 0.72],
    glass: hexToRgb(night ? DIECAST_MATERIALS.glassNight : DIECAST_MATERIALS.glass),
    chrome: hexToRgb(DIECAST_MATERIALS.chrome),
    tyre: hexToRgb(DIECAST_MATERIALS.tyre),
    headlamp: hexToRgb(DIECAST_MATERIALS.headlamp),
    taillamp: hexToRgb(DIECAST_MATERIALS.taillamp),
    grille: hexToRgb(DIECAST_MATERIALS.grille),
  };
}

/** Gloss, encoded as negative emissive (renderer.ts reads `max(-e, 0)` as the specular weight). */
const GLOSS_PAINT = -0.8;
const GLOSS_GLASS = -1.0;
const GLOSS_CHROME = -0.6;

type Material = 'paint' | 'glass' | 'roof';

/** A point on the side profile: metres ahead of the centre (u), height (y), and the material of
 *  the strip that follows it. Profiles run front → back. */
interface ProfilePoint {
  u: number;
  y: number;
  m: Material;
}

interface Body {
  /** Half length / half width of the lower body. */
  halfL: number;
  halfW: number;
  /** Greenhouse half width (narrower than the body: the window sill). */
  halfG: number;
  floor: number;
  belt: number;
  wheelR: number;
  wheelbase: number;
  profile: ProfilePoint[];
}

/** The six shapes. Heights are real-car metres; the game's collision footprint (CAR.halfL /
 *  halfW) stays what it is — these are within a few centimetres of it. */
function bodyFor(style: BodyStyle): Body {
  switch (style) {
    case 'coupe':
      return {
        halfL: 2.15,
        halfW: 0.95,
        halfG: 0.8,
        floor: 0.26,
        belt: 0.74,
        wheelR: 0.33,
        wheelbase: 2.55,
        profile: [
          { u: 2.15, y: 0.5, m: 'paint' },
          { u: 2.05, y: 0.66, m: 'paint' },
          { u: 0.95, y: 0.74, m: 'glass' },
          { u: 0.35, y: 1.22, m: 'roof' },
          { u: -0.75, y: 1.24, m: 'glass' },
          { u: -1.45, y: 0.8, m: 'paint' },
          { u: -2.1, y: 0.82, m: 'paint' },
          { u: -2.15, y: 0.5, m: 'paint' },
        ],
      };
    case 'sedan':
      return {
        halfL: 2.25,
        halfW: 0.92,
        halfG: 0.8,
        floor: 0.28,
        belt: 0.84,
        wheelR: 0.33,
        wheelbase: 2.7,
        profile: [
          { u: 2.25, y: 0.5, m: 'paint' },
          { u: 2.15, y: 0.78, m: 'paint' },
          { u: 0.85, y: 0.84, m: 'glass' },
          { u: 0.3, y: 1.4, m: 'roof' },
          { u: -0.95, y: 1.42, m: 'glass' },
          { u: -1.6, y: 0.92, m: 'paint' },
          { u: -2.2, y: 0.9, m: 'paint' },
          { u: -2.25, y: 0.5, m: 'paint' },
        ],
      };
    case 'hatch':
      return {
        halfL: 1.95,
        halfW: 0.88,
        halfG: 0.78,
        floor: 0.28,
        belt: 0.86,
        wheelR: 0.31,
        wheelbase: 2.45,
        profile: [
          { u: 1.95, y: 0.5, m: 'paint' },
          { u: 1.85, y: 0.8, m: 'paint' },
          { u: 0.75, y: 0.86, m: 'glass' },
          { u: 0.25, y: 1.45, m: 'roof' },
          { u: -1.35, y: 1.48, m: 'glass' },
          { u: -1.85, y: 0.95, m: 'paint' },
          { u: -1.95, y: 0.5, m: 'paint' },
        ],
      };
    case 'suv':
      return {
        halfL: 2.3,
        halfW: 0.98,
        halfG: 0.88,
        floor: 0.42,
        belt: 1.05,
        wheelR: 0.38,
        wheelbase: 2.75,
        profile: [
          { u: 2.3, y: 0.6, m: 'paint' },
          { u: 2.2, y: 1.0, m: 'paint' },
          { u: 1.0, y: 1.05, m: 'glass' },
          { u: 0.55, y: 1.82, m: 'roof' },
          { u: -2.05, y: 1.85, m: 'glass' },
          { u: -2.25, y: 1.1, m: 'paint' },
          { u: -2.3, y: 0.6, m: 'paint' },
        ],
      };
    case 'pickup':
      return {
        halfL: 2.6,
        halfW: 0.98,
        halfG: 0.88,
        floor: 0.42,
        belt: 1.05,
        wheelR: 0.38,
        wheelbase: 3.1,
        profile: [
          { u: 2.6, y: 0.6, m: 'paint' },
          { u: 2.5, y: 1.0, m: 'paint' },
          { u: 1.2, y: 1.05, m: 'glass' },
          { u: 0.75, y: 1.8, m: 'roof' },
          { u: -0.45, y: 1.8, m: 'glass' },
          { u: -0.6, y: 1.1, m: 'paint' },
          { u: -2.55, y: 1.08, m: 'paint' },
          { u: -2.6, y: 0.6, m: 'paint' },
        ],
      };
    case 'van':
      return {
        halfL: 2.3,
        halfW: 0.95,
        halfG: 0.9,
        floor: 0.34,
        belt: 1.0,
        wheelR: 0.34,
        wheelbase: 2.9,
        profile: [
          { u: 2.3, y: 0.6, m: 'paint' },
          { u: 2.2, y: 0.95, m: 'paint' },
          { u: 1.7, y: 1.0, m: 'glass' },
          { u: 1.2, y: 1.95, m: 'roof' },
          { u: -2.2, y: 1.98, m: 'glass' },
          { u: -2.28, y: 1.05, m: 'paint' },
          { u: -2.3, y: 0.6, m: 'paint' },
        ],
      };
  }
}

/** Build the model into the dynamic buffer. `shadow` is the ground colour under the car,
 *  darkened (a flat quad: no blending in the drive renderer). `odometer` turns the wheels. */
export function diecastMesh(
  buf: MeshBuffer,
  car: Car,
  look: CarLook,
  shadow: Vec3,
  odometer = 0
): void {
  const body = bodyFor(look.style);
  const c = Math.cos(car.heading);
  const s = Math.sin(car.heading);
  const cx = car.x;
  const cz = car.y;
  /** Car space (u ahead, v to the right, y up) → world. */
  const W = (u: number, v: number, y: number): Vec3 => [cx + c * u - s * v, y, cz + s * u + c * v];
  const centre: Vec3 = [cx, (body.floor + body.belt) / 2, cz];
  /** A flat face with its normal pointing away from the car's centre, whatever the winding. */
  const face = (pts: Vec3[], colour: Vec3, e: number) => {
    let n = faceNormal(pts[0]!, pts[1]!, pts[2]!);
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length - centre[0];
    const my = pts.reduce((a, p) => a + p[1], 0) / pts.length - centre[1];
    const mz = pts.reduce((a, p) => a + p[2], 0) / pts.length - centre[2];
    if (n[0] * mx + n[1] * my + n[2] * mz < 0) n = [-n[0], -n[1], -n[2]];
    for (let i = 1; i < pts.length - 1; i++) {
      buf.vertex(pts[0]!, n, colour, e);
      buf.vertex(pts[i]!, n, colour, e);
      buf.vertex(pts[i + 1]!, n, colour, e);
    }
  };

  const { profile, halfW, halfG, floor, belt } = body;
  const front = profile[0]!;
  const back = profile[profile.length - 1]!;

  // shadow: a dark pad on the ground
  face(
    [
      W(body.halfL + 0.1, halfW + 0.12, 0.025),
      W(body.halfL + 0.1, -halfW - 0.12, 0.025),
      W(-body.halfL - 0.1, -halfW - 0.12, 0.025),
      W(-body.halfL - 0.1, halfW + 0.12, 0.025),
    ],
    shadow,
    0
  );

  // top strips: paint at body width below the belt, glass / roof at greenhouse width above
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i]!;
    const b = profile[i + 1]!;
    const upper = a.m !== 'paint';
    const w = upper ? halfG : halfW;
    const colour = a.m === 'glass' ? look.glass : look.paint;
    const e = a.m === 'glass' ? GLOSS_GLASS : GLOSS_PAINT;
    face([W(a.u, w, a.y), W(a.u, -w, a.y), W(b.u, -w, b.y), W(b.u, w, b.y)], colour, e);
  }
  // the window sill: a shelf between body and greenhouse along the upper span
  const upperPts = profile.filter((p) => p.m !== 'paint' || p.y > belt + 0.001);
  if (upperPts.length >= 2) {
    const u0 = upperPts[0]!.u;
    const u1 = upperPts[upperPts.length - 1]!.u;
    for (const sgn of [1, -1]) {
      face(
        [
          W(u0, sgn * halfW, belt),
          W(u0, sgn * halfG, belt),
          W(u1, sgn * halfG, belt),
          W(u1, sgn * halfW, belt),
        ],
        look.paint,
        GLOSS_PAINT
      );
    }
  }
  // sides: the lower body (profile clamped to the belt) and the greenhouse (above it)
  for (const sgn of [1, -1]) {
    const lower: Vec3[] = [W(front.u, sgn * halfW, floor)];
    for (const p of profile) lower.push(W(p.u, sgn * halfW, Math.min(p.y, belt)));
    lower.push(W(back.u, sgn * halfW, floor));
    sidePolygon(buf, lower, look.paintDark, GLOSS_PAINT, centre);
    const upper: Vec3[] = [];
    for (const p of profile) if (p.y > belt + 0.001) upper.push(W(p.u, sgn * halfG, p.y));
    if (upper.length >= 2) {
      const u0 = upperPts[0]!.u;
      const u1 = upperPts[upperPts.length - 1]!.u;
      upper.unshift(W(u0, sgn * halfG, belt));
      upper.push(W(u1, sgn * halfG, belt));
      sidePolygon(buf, upper, look.glass, GLOSS_GLASS, centre);
    }
  }
  // nose and tail
  face(
    [
      W(front.u, halfW, floor),
      W(front.u, -halfW, floor),
      W(front.u, -halfW, front.y),
      W(front.u, halfW, front.y),
    ],
    look.paint,
    GLOSS_PAINT
  );
  face(
    [
      W(back.u, halfW, floor),
      W(back.u, -halfW, floor),
      W(back.u, -halfW, back.y),
      W(back.u, halfW, back.y),
    ],
    look.paint,
    GLOSS_PAINT
  );
  // floor
  face(
    [
      W(front.u, halfW, floor),
      W(front.u, -halfW, floor),
      W(back.u, -halfW, floor),
      W(back.u, halfW, floor),
    ],
    look.tyre,
    0
  );

  // bumpers: a darker band low on the nose and tail
  for (const [u, dir] of [
    [front.u, 1],
    [back.u, -1],
  ] as const) {
    const u0 = u + dir * 0.06;
    const u1 = u - dir * 0.18;
    const y0 = floor - 0.02;
    const y1 = floor + 0.16;
    boxUVY(face, W, u0, u1, -halfW - 0.02, halfW + 0.02, y0, y1, look.paintDark, GLOSS_PAINT);
  }
  // grille + lamps on the nose
  const lampY = Math.min(front.y - 0.06, belt - 0.1);
  boxUVY(
    face,
    W,
    front.u + 0.01,
    front.u - 0.02,
    -0.42,
    0.42,
    floor + 0.18,
    lampY - 0.1,
    look.grille,
    0
  );
  for (const sgn of [1, -1]) {
    boxUVY(
      face,
      W,
      front.u + 0.02,
      front.u - 0.05,
      sgn * (halfW - 0.1),
      sgn * (halfW - 0.38),
      lampY - 0.1,
      lampY + 0.05,
      look.headlamp,
      1
    );
    boxUVY(
      face,
      W,
      back.u - 0.02,
      back.u + 0.05,
      sgn * (halfW - 0.08),
      sgn * (halfW - 0.36),
      back.y - 0.22,
      back.y - 0.06,
      look.taillamp,
      1
    );
    // mirrors at the base of the windscreen
    const mu = upperPts[0]?.u ?? 0.8;
    boxUVY(
      face,
      W,
      mu + 0.05,
      mu - 0.1,
      sgn * (halfG + 0.02),
      sgn * (halfW + 0.14),
      belt + 0.08,
      belt + 0.2,
      look.paint,
      GLOSS_PAINT
    );
  }
  // style extras
  if (look.style === 'coupe')
    boxUVY(
      face,
      W,
      back.u + 0.35,
      back.u + 0.05,
      -halfW + 0.1,
      halfW - 0.1,
      back.y + 0.08,
      back.y + 0.14,
      look.paintDark,
      GLOSS_PAINT
    );
  if (look.style === 'suv' || look.style === 'van') {
    const roof = profile.find((p) => p.m === 'roof')!;
    const roofEnd = profile[profile.indexOf(roof) + 1]!;
    for (const sgn of [1, -1])
      boxUVY(
        face,
        W,
        roof.u - 0.15,
        roofEnd.u + 0.15,
        sgn * (halfG - 0.08),
        sgn * (halfG - 0.14),
        roof.y,
        roof.y + 0.07,
        look.chrome,
        GLOSS_CHROME
      );
  }
  if (look.style === 'pickup') {
    // the bed: a dark floor inside the rear box
    const cabEnd = profile.find(
      (p, i) => i > 0 && p.m === 'paint' && profile[i - 1]!.m === 'glass'
    )!;
    face(
      [
        W(cabEnd.u - 0.05, halfW - 0.08, belt - 0.4),
        W(cabEnd.u - 0.05, -halfW + 0.08, belt - 0.4),
        W(back.u + 0.1, -halfW + 0.08, belt - 0.4),
        W(back.u + 0.1, halfW - 0.08, belt - 0.4),
      ],
      look.grille,
      0
    );
  }

  // wheels: cylinders across the car, tyre + rim + hub, turning with the odometer
  const spin = odometer / body.wheelR;
  for (const [du, dv] of [
    [body.wheelbase / 2, halfW - 0.05],
    [body.wheelbase / 2, -halfW + 0.05],
    [-body.wheelbase / 2, halfW - 0.05],
    [-body.wheelbase / 2, -halfW + 0.05],
  ]) {
    wheel(buf, W, du!, dv!, body.wheelR, 0.24, look, spin, dv! > 0);
  }
}

/** A planar side polygon (fan from the first point) facing away from the car. */
function sidePolygon(buf: MeshBuffer, pts: Vec3[], colour: Vec3, e: number, centre: Vec3): void {
  let n = faceNormal(pts[0]!, pts[1]!, pts[2]!);
  const mx = pts[0]![0] - centre[0];
  const mz = pts[0]![2] - centre[2];
  if (n[0] * mx + n[2] * mz < 0) n = [-n[0], -n[1], -n[2]];
  for (let i = 1; i < pts.length - 1; i++) {
    buf.vertex(pts[0]!, n, colour, e);
    buf.vertex(pts[i]!, n, colour, e);
    buf.vertex(pts[i + 1]!, n, colour, e);
  }
}

type Face = (pts: Vec3[], colour: Vec3, e: number) => void;
type ToWorld = (u: number, v: number, y: number) => Vec3;

/** A box in car space from (u0, v0, y0) to (u1, v1, y1): six faces. */
function boxUVY(
  face: Face,
  W: ToWorld,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  y0: number,
  y1: number,
  colour: Vec3,
  e: number
): void {
  const p = (u: number, v: number, y: number) => W(u, v, y);
  face([p(u0, v0, y0), p(u1, v0, y0), p(u1, v1, y0), p(u0, v1, y0)], colour, e);
  face([p(u0, v0, y1), p(u1, v0, y1), p(u1, v1, y1), p(u0, v1, y1)], colour, e);
  face([p(u0, v0, y0), p(u1, v0, y0), p(u1, v0, y1), p(u0, v0, y1)], colour, e);
  face([p(u0, v1, y0), p(u1, v1, y0), p(u1, v1, y1), p(u0, v1, y1)], colour, e);
  face([p(u0, v0, y0), p(u0, v1, y0), p(u0, v1, y1), p(u0, v0, y1)], colour, e);
  face([p(u1, v0, y0), p(u1, v1, y0), p(u1, v1, y1), p(u1, v0, y1)], colour, e);
}

/** A wheel: tyre ring, outer side with rim + hub + five spokes, inner side plain. */
function wheel(
  buf: MeshBuffer,
  W: ToWorld,
  u: number,
  v: number,
  r: number,
  width: number,
  look: CarLook,
  spin: number,
  rightSide: boolean
): void {
  const segs = 12;
  const vo = v + (rightSide ? width / 2 : -width / 2); // outer face
  const vi = v - (rightSide ? width / 2 : -width / 2); // inner face
  const ring = (a: number) => [Math.cos(a) * r, Math.sin(a) * r] as const;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const [du0, dy0] = ring(a0);
    const [du1, dy1] = ring(a1);
    const p0 = W(u + du0, vo, r + dy0);
    const p1 = W(u + du1, vo, r + dy1);
    const p2 = W(u + du1, vi, r + dy1);
    const p3 = W(u + du0, vi, r + dy0);
    // tread: normal radial (outward from the axle)
    const nu = (du0 + du1) / 2 / r;
    const ny = (dy0 + dy1) / 2 / r;
    const n = radial(W, nu, ny);
    buf.vertex(p0, n, look.tyre, 0);
    buf.vertex(p1, n, look.tyre, 0);
    buf.vertex(p2, n, look.tyre, 0);
    buf.vertex(p0, n, look.tyre, 0);
    buf.vertex(p2, n, look.tyre, 0);
    buf.vertex(p3, n, look.tyre, 0);
  }
  const side = (vv: number, out: number) => {
    const nrm = axial(W, out);
    const hub = W(u, vv, r);
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const [du0, dy0] = ring(a0);
      const [du1, dy1] = ring(a1);
      buf.tri(hub, W(u + du0, vv, r + dy0), W(u + du1, vv, r + dy1), look.tyre, 0, nrm);
    }
    return nrm;
  };
  side(vi, rightSide ? -1 : 1);
  const nrm = side(vo, rightSide ? 1 : -1);
  // rim + spokes on the outer face, a hair proud of the tyre wall
  const vr = vo + (rightSide ? 0.012 : -0.012);
  const rr = r * 0.62;
  const hub = W(u, vr, r);
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2 + spin;
    const a1 = ((i + 1) / segs) * Math.PI * 2 + spin;
    const dark = i % 2 === 0;
    buf.tri(
      hub,
      W(u + Math.cos(a0) * rr, vr, r + Math.sin(a0) * rr),
      W(u + Math.cos(a1) * rr, vr, r + Math.sin(a1) * rr),
      dark ? look.grille : look.chrome,
      dark ? 0 : GLOSS_CHROME,
      nrm
    );
  }
}

function radial(W: ToWorld, nu: number, ny: number): Vec3 {
  const o = W(0, 0, 0);
  const p = W(nu, 0, ny);
  const l = Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]) || 1;
  return [(p[0] - o[0]) / l, (p[1] - o[1]) / l, (p[2] - o[2]) / l];
}

function axial(W: ToWorld, out: number): Vec3 {
  const o = W(0, 0, 0);
  const p = W(0, out, 0);
  return [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
}
