// Mesh builders for the WebGL drive view (MV-W15, pure): every piece of the city becomes
// flat-coloured triangles — position (x, y-up, z), normal, colour, emissive — appended into a
// growable buffer. World space here: x east, z south (= the 2D y), y up (= height). Buildings are
// ear-clipped footprints extruded by their height; roads are ribbons; trees are low-poly cones on
// sticks. No textures, no library: lighting and fog live in the shader.
import type { Point } from '../city/types';
import type { Vec3 } from './mat';

/** Interleaved vertex: px py pz nx ny nz r g b e (10 floats). */
export const STRIDE = 10;

export class MeshBuffer {
  data: Float32Array;
  count = 0;
  constructor(capacity = 1 << 16) {
    this.data = new Float32Array(capacity * STRIDE);
  }
  private ensure(n: number) {
    const need = (this.count + n) * STRIDE;
    if (need <= this.data.length) return;
    let cap = this.data.length;
    while (cap < need) cap *= 2;
    const next = new Float32Array(cap);
    next.set(this.data);
    this.data = next;
  }
  vertex(p: Vec3, n: Vec3, c: Vec3, e = 0): void {
    this.ensure(1);
    const o = this.count * STRIDE;
    const d = this.data;
    d[o] = p[0];
    d[o + 1] = p[1];
    d[o + 2] = p[2];
    d[o + 3] = n[0];
    d[o + 4] = n[1];
    d[o + 5] = n[2];
    d[o + 6] = c[0];
    d[o + 7] = c[1];
    d[o + 8] = c[2];
    d[o + 9] = e;
    this.count++;
  }
  /** A triangle with a flat normal computed from winding (counter-clockwise = front). */
  tri(a: Vec3, b: Vec3, c: Vec3, colour: Vec3, e = 0, normal?: Vec3): void {
    const n = normal ?? faceNormal(a, b, c);
    this.vertex(a, n, colour, e);
    this.vertex(b, n, colour, e);
    this.vertex(c, n, colour, e);
  }
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, colour: Vec3, e = 0, normal?: Vec3): void {
    const n = normal ?? faceNormal(a, b, c);
    this.tri(a, b, c, colour, e, n);
    this.tri(a, c, d, colour, e, n);
  }
  /** Append a pre-built model (vertices in its own frame: x ahead, z right, y up) rotated by
   *  `heading` about y and moved to (x, z) — the traffic's cached diecasts. */
  appendRotated(src: Float32Array, x: number, z: number, heading: number): void {
    const n = Math.floor(src.length / STRIDE);
    this.ensure(n);
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    const d = this.data;
    let o = this.count * STRIDE;
    for (let i = 0; i < src.length; i += STRIDE) {
      const px = src[i]!;
      const pz = src[i + 2]!;
      const nx = src[i + 3]!;
      const nz = src[i + 5]!;
      d[o] = x + c * px - s * pz;
      d[o + 1] = src[i + 1]!;
      d[o + 2] = z + s * px + c * pz;
      d[o + 3] = c * nx - s * nz;
      d[o + 4] = src[i + 4]!;
      d[o + 5] = s * nx + c * nz;
      d[o + 6] = src[i + 6]!;
      d[o + 7] = src[i + 7]!;
      d[o + 8] = src[i + 8]!;
      d[o + 9] = src[i + 9]!;
      o += STRIDE;
    }
    this.count += n;
  }
  /** Start over (the dynamic buffer is rebuilt every frame). */
  reset(): void {
    this.count = 0;
  }
  /** The used part, for gl.bufferData. */
  slice(): Float32Array {
    return this.data.subarray(0, this.count * STRIDE);
  }
}

export function faceNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

// ---------------------------------------------------------------------------------------------
// ear clipping (simple polygons, either winding)
// ---------------------------------------------------------------------------------------------

function signedArea(p: readonly Point[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i]!;
    const [x2, y2] = p[(i + 1) % p.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

function inTriangle(px: number, py: number, a: Point, b: Point, c: Point): boolean {
  const s1 = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
  const s2 = (c[0] - b[0]) * (py - b[1]) - (c[1] - b[1]) * (px - b[0]);
  const s3 = (a[0] - c[0]) * (py - c[1]) - (a[1] - c[1]) * (px - c[0]);
  const neg = s1 < 0 || s2 < 0 || s3 < 0;
  const pos = s1 > 0 || s2 > 0 || s3 > 0;
  return !(neg && pos);
}

/** Triangle index triples for a simple polygon (counter-clockwise in the x/y plane of the data,
 *  which is x east / y south — the same orientation rule the extruder uses). */
export function triangulate(poly: readonly Point[]): number[] {
  const n = poly.length;
  if (n < 3) return [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) idx.push(i);
  if (signedArea(poly) < 0) idx.reverse();
  const out: number[] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const i0 = idx[(i + idx.length - 1) % idx.length]!;
      const i1 = idx[i]!;
      const i2 = idx[(i + 1) % idx.length]!;
      const a = poly[i0]!;
      const b = poly[i1]!;
      const c = poly[i2]!;
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cross <= 1e-9) continue; // reflex or degenerate
      let ear = true;
      for (const j of idx) {
        if (j === i0 || j === i1 || j === i2) continue;
        const p = poly[j]!;
        if (inTriangle(p[0], p[1], a, b, c)) {
          ear = false;
          break;
        }
      }
      if (!ear) continue;
      out.push(i0, i1, i2);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // degenerate input: fan the rest so nothing is lost
      for (let i = 1; i < idx.length - 1; i++) out.push(idx[0]!, idx[i]!, idx[i + 1]!);
      return out;
    }
  }
  if (idx.length === 3) out.push(idx[0]!, idx[1]!, idx[2]!);
  return out;
}

// ---------------------------------------------------------------------------------------------
// builders (2D world x/y → GL x/z, height → y)
// ---------------------------------------------------------------------------------------------

const UP: Vec3 = [0, 1, 0];

export interface ExtrudeStyle {
  wall: Vec3;
  roof: Vec3;
  /** Darken the wall base by this factor (a cheap ambient occlusion). */
  baseShade?: number;
  emissive?: number;
}

/** Extrude a footprint (x east, y south) from `base` up to `base + h`. Walls face outward. */
export function extrude(
  buf: MeshBuffer,
  poly: readonly Point[],
  h: number,
  style: ExtrudeStyle,
  base = 0
): void {
  if (poly.length < 3 || h <= 0) return;
  const ccw = signedArea(poly) > 0; // in x/south space "positive" area is clockwise on screen
  const pts = ccw ? poly : [...poly].reverse();
  const shade = style.baseShade ?? 0.75;
  const dark: Vec3 = [style.wall[0] * shade, style.wall[1] * shade, style.wall[2] * shade];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const p0: Vec3 = [a[0], base, a[1]];
    const p1: Vec3 = [b[0], base, b[1]];
    const p2: Vec3 = [b[0], base + h, b[1]];
    const p3: Vec3 = [a[0], base + h, a[1]];
    // outward normal for a clockwise-on-screen (x east, z south) ring: right-hand of the edge
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const l = Math.hypot(ex, ez) || 1;
    const n: Vec3 = [ez / l, 0, -ex / l];
    // wall with a darker base: two triangles, colours per vertex
    buf.vertex(p0, n, dark, style.emissive ?? 0);
    buf.vertex(p1, n, dark, style.emissive ?? 0);
    buf.vertex(p2, n, style.wall, style.emissive ?? 0);
    buf.vertex(p0, n, dark, style.emissive ?? 0);
    buf.vertex(p2, n, style.wall, style.emissive ?? 0);
    buf.vertex(p3, n, style.wall, style.emissive ?? 0);
  }
  const tris = triangulate(pts);
  for (let i = 0; i < tris.length; i += 3) {
    const a = pts[tris[i]!]!;
    const b = pts[tris[i + 1]!]!;
    const c = pts[tris[i + 2]!]!;
    // roof faces up: order so the normal is +y
    buf.tri(
      [a[0], base + h, a[1]],
      [c[0], base + h, c[1]],
      [b[0], base + h, b[1]],
      style.roof,
      style.emissive ?? 0,
      UP
    );
  }
}

/** A flat polygon on the ground (parks, water) at height y. */
export function flatPolygon(buf: MeshBuffer, poly: readonly Point[], colour: Vec3, y = 0.02): void {
  const ccw = signedArea(poly) > 0;
  const pts = ccw ? poly : [...poly].reverse();
  const tris = triangulate(pts);
  for (let i = 0; i < tris.length; i += 3) {
    const a = pts[tris[i]!]!;
    const b = pts[tris[i + 1]!]!;
    const c = pts[tris[i + 2]!]!;
    buf.tri([a[0], y, a[1]], [c[0], y, c[1]], [b[0], y, b[1]], colour, 0, UP);
  }
}

/** A road / rail ribbon: one quad per segment plus a disc at each joint so bends do not gap. */
export function ribbon(
  buf: MeshBuffer,
  line: readonly Point[],
  width: number,
  colour: Vec3,
  y = 0.05,
  joints = true,
  emissive = 0
): void {
  const half = width / 2;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    if (l < 0.01) continue;
    const nx = (-dz / l) * half;
    const nz = (dx / l) * half;
    buf.quad(
      [a[0] + nx, y, a[1] + nz],
      [a[0] - nx, y, a[1] - nz],
      [b[0] - nx, y, b[1] - nz],
      [b[0] + nx, y, b[1] + nz],
      colour,
      emissive,
      UP
    );
    if (joints && i > 0) disc(buf, a[0], a[1], half, colour, y, 8, emissive);
  }
}

/** Dashed centre line along a polyline. */
export function dashes(
  buf: MeshBuffer,
  line: readonly Point[],
  dash: number,
  gap: number,
  width: number,
  colour: Vec3,
  y = 0.08
): void {
  let carry = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    if (l < 0.01) continue;
    const ux = dx / l;
    const uz = dz / l;
    let d = carry;
    while (d < l) {
      const e = Math.min(l, d + dash);
      if (e > d)
        ribbon(
          buf,
          [
            [a[0] + ux * d, a[1] + uz * d],
            [a[0] + ux * e, a[1] + uz * e],
          ],
          width,
          colour,
          y,
          false
        );
      d += dash + gap;
    }
    carry = d - l;
  }
}

export function disc(
  buf: MeshBuffer,
  x: number,
  z: number,
  r: number,
  colour: Vec3,
  y = 0.05,
  segments = 8,
  emissive = 0
): void {
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    buf.tri(
      [x, y, z],
      [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r],
      [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r],
      colour,
      emissive,
      UP
    );
  }
}

/** An axis-aligned box from (x0, y0, z0) to (x1, y1, z1). */
export function box(
  buf: MeshBuffer,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  colour: Vec3,
  top?: Vec3,
  e = 0
): void {
  const t = top ?? colour;
  // walls via extrude of the rectangle
  extrude(
    buf,
    [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ],
    y1 - y0,
    { wall: colour, roof: t, baseShade: 0.9, emissive: e },
    y0
  );
}

/** A box rotated around y by `heading` (radians, 0 = +x, π/2 = +z), centred at (x, z). */
export function orientedBox(
  buf: MeshBuffer,
  x: number,
  z: number,
  heading: number,
  halfL: number,
  halfW: number,
  y0: number,
  h: number,
  colour: Vec3,
  top: Vec3,
  e = 0
): void {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const pts: Point[] = [
    [x + c * halfL - s * halfW, z + s * halfL + c * halfW],
    [x + c * halfL + s * halfW, z + s * halfL - c * halfW],
    [x - c * halfL + s * halfW, z - s * halfL - c * halfW],
    [x - c * halfL - s * halfW, z - s * halfL + c * halfW],
  ];
  extrude(buf, pts, h, { wall: colour, roof: top, baseShade: 0.85, emissive: e }, y0);
}

/** A tree: a thin trunk box and a low-poly cone canopy. */
export function tree(
  buf: MeshBuffer,
  x: number,
  z: number,
  r: number,
  trunk: Vec3,
  canopy: Vec3
): void {
  const th = r * 0.9;
  box(buf, x - 0.25, 0, z - 0.25, x + 0.25, th, z + 0.25, trunk);
  const segs = 6;
  const top: Vec3 = [x, th + r * 1.6, z];
  const dark: Vec3 = [canopy[0] * 0.8, canopy[1] * 0.8, canopy[2] * 0.8];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const p0: Vec3 = [x + Math.cos(a0) * r, th, z + Math.sin(a0) * r];
    const p1: Vec3 = [x + Math.cos(a1) * r, th, z + Math.sin(a1) * r];
    buf.tri(p0, p1, top, i % 2 ? canopy : dark);
    // underside so the canopy is not hollow from below
    buf.tri(p1, p0, [x, th - r * 0.2, z], dark);
  }
}

/** A dome (hemisphere) of radius r sitting at height y on (x, z). */
export function dome(
  buf: MeshBuffer,
  x: number,
  y: number,
  z: number,
  r: number,
  colour: Vec3,
  rings = 4,
  segs = 10
): void {
  for (let i = 0; i < rings; i++) {
    const t0 = (i / rings) * (Math.PI / 2);
    const t1 = ((i + 1) / rings) * (Math.PI / 2);
    const r0 = Math.cos(t0) * r;
    const r1 = Math.cos(t1) * r;
    const y0 = y + Math.sin(t0) * r;
    const y1 = y + Math.sin(t1) * r;
    for (let j = 0; j < segs; j++) {
      const a0 = (j / segs) * Math.PI * 2;
      const a1 = ((j + 1) / segs) * Math.PI * 2;
      const p00: Vec3 = [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0];
      const p10: Vec3 = [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0];
      const p01: Vec3 = [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1];
      const p11: Vec3 = [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1];
      buf.tri(p00, p01, p10, colour);
      buf.tri(p10, p01, p11, colour);
    }
  }
}

/** A vertical cylinder (piers, masts). */
export function cylinder(
  buf: MeshBuffer,
  x: number,
  z: number,
  r: number,
  y0: number,
  y1: number,
  colour: Vec3,
  segs = 6
): void {
  for (let j = 0; j < segs; j++) {
    const a0 = (j / segs) * Math.PI * 2;
    const a1 = ((j + 1) / segs) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    buf.quad(
      [x + c0 * r, y0, z + s0 * r],
      [x + c0 * r, y1, z + s0 * r],
      [x + c1 * r, y1, z + s1 * r],
      [x + c1 * r, y0, z + s1 * r],
      colour
    );
  }
}
