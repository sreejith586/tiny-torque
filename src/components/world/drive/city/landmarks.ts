// Bespoke landmark shapes (MV-W14-05) — the reference pack's "top 10" reduced to primitives:
// extruded footprints plus domes, drums, pediments, towers, glass bands, stadium bowls and
// floodlight masts. Every drawer takes the same projector so it composes with render.ts.
import type { LandmarkShape } from './districts';
import { centroid, polygonBounds } from './geom';
import type { CityPalette } from './palette';
import type { Building, Point } from './types';

/** World (x, y, h) → screen; the renderer supplies it with the camera already applied. */
export type Projector = (x: number, y: number, h?: number) => [number, number];

export interface BuildingStyle {
  wall: string;
  wallShade: string;
  roof: string;
  edge: string;
}

/** Walls back-to-front then the roof: the generic extruded footprint every building uses. */
export function drawPrism(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  poly: readonly Point[],
  h: number,
  style: BuildingStyle,
  edgeWidth = 0.5
): void {
  const n = poly.length;
  if (n < 3 || h <= 0) return;
  // every wall as a quad, drawn in order of its screen depth (midpoint y ascending)
  const walls: Array<{ y: number; a: Point; b: Point; shade: boolean }> = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    const sa = P(a[0], a[1]);
    const sb = P(b[0], b[1]);
    walls.push({ y: (sa[1] + sb[1]) / 2, a, b, shade: sb[0] > sa[0] });
  }
  walls.sort((p, q) => p.y - q.y);
  ctx.lineWidth = edgeWidth;
  ctx.strokeStyle = style.edge;
  for (const w of walls) {
    const [ax, ay] = P(w.a[0], w.a[1]);
    const [bx, by] = P(w.b[0], w.b[1]);
    const [tax, tay] = P(w.a[0], w.a[1], h);
    const [tbx, tby] = P(w.b[0], w.b[1], h);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineTo(tbx, tby);
    ctx.lineTo(tax, tay);
    ctx.closePath();
    ctx.fillStyle = w.shade ? style.wallShade : style.wall;
    ctx.fill();
    if (edgeWidth > 0) ctx.stroke();
  }
  ctx.beginPath();
  poly.forEach((p, i) => {
    const [x, y] = P(p[0], p[1], h);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = style.roof;
  ctx.fill();
  if (edgeWidth > 0) ctx.stroke();
}

function dome(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  x: number,
  y: number,
  base: number,
  radius: number,
  drum: number,
  pal: CityPalette
) {
  // drum: a short cylinder (ellipse at base and top joined by two verticals)
  const rpx = Math.abs(P(x + radius, y)[0] - P(x, y)[0]);
  const ry = rpx * 0.5;
  const [cx, cy0] = P(x, y, base);
  const [, cy1] = P(x, y, base + drum);
  ctx.fillStyle = pal.graniteShade;
  ctx.beginPath();
  ctx.ellipse(cx, cy0, rpx, ry, 0, 0, Math.PI);
  ctx.lineTo(cx - rpx, cy1);
  ctx.ellipse(cx, cy1, rpx, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = pal.granite;
  ctx.beginPath();
  ctx.ellipse(cx, cy1, rpx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  // the dome itself
  ctx.fillStyle = pal.granite;
  ctx.strokeStyle = pal.edge;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.ellipse(cx, cy1, rpx, rpx * 0.95, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // kalasha
  ctx.fillStyle = pal.window;
  ctx.beginPath();
  ctx.arc(cx, cy1 - rpx * 0.95 - 2, 1.6, 0, Math.PI * 2);
  ctx.fill();
}

function pediment(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  a: Point,
  b: Point,
  h: number,
  colour: string
) {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const [ax, ay] = P(a[0], a[1], h);
  const [bx, by] = P(b[0], b[1], h);
  const [tx, ty] = P(mx, my, h + 4);
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineTo(tx, ty);
  ctx.closePath();
  ctx.fillStyle = colour;
  ctx.fill();
}

/** Vertical column lines along a wall between heights 0 and h. */
function colonnade(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  a: Point,
  b: Point,
  h: number,
  every: number,
  colour: string
) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.floor(len / every);
  if (n < 2) return;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = a[0] + (b[0] - a[0]) * t;
    const y = a[1] + (b[1] - a[1]) * t;
    const [x0, y0] = P(x, y, 0.5);
    const [x1, y1] = P(x, y, h - 1);
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();
}

/** Which edge of the footprint faces the road / the viewer: the longest edge whose midpoint
 *  projects lowest on screen (south-east facing). */
function frontEdge(P: Projector, poly: readonly Point[]): [Point, Point] {
  let best: [Point, Point] = [poly[0]!, poly[1]!];
  let bestScore = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const sy = (P(a[0], a[1])[1] + P(b[0], b[1])[1]) / 2;
    const score = len * 0.5 + sy * 0.02;
    if (score > bestScore) {
      bestScore = score;
      best = [a, b];
    }
  }
  return best;
}

export function drawLandmark(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  b: Building,
  h: number,
  shape: LandmarkShape,
  pal: CityPalette
): void {
  const poly = b.p;
  const [cx, cy] = centroid(poly);
  const [x0, y0, x1, y1] = polygonBounds(poly);
  switch (shape) {
    case 'soudha': {
      drawPrism(ctx, P, poly, h, {
        wall: pal.granite,
        wallShade: pal.graniteShade,
        roof: pal.granite,
        edge: pal.edge,
      });
      const [fa, fb] = frontEdge(P, poly);
      colonnade(ctx, P, fa, fb, h, 6, pal.graniteShade);
      const span = Math.min(x1 - x0, y1 - y0);
      const big = Math.max(6, Math.min(12, span * 0.12));
      const inset = Math.max(8, span * 0.12);
      for (const [px, py] of [
        [x0 + inset, y0 + inset],
        [x1 - inset, y0 + inset],
        [x0 + inset, y1 - inset],
        [x1 - inset, y1 - inset],
      ] as Point[]) {
        dome(ctx, P, px, py, h, big * 0.45, 2.5, pal);
      }
      dome(ctx, P, cx, cy, h, big, 5, pal);
      return;
    }
    case 'heritage-red': {
      drawPrism(ctx, P, poly, h, {
        wall: pal.heritageRed,
        wallShade: pal.heritageRed,
        roof: pal.roofSlab,
        edge: pal.edge,
      });
      const [fa, fb] = frontEdge(P, poly);
      colonnade(ctx, P, fa, fb, h, 5, pal.heritageTrim);
      pediment(ctx, P, fa, fb, h, pal.heritageTrim);
      return;
    }
    case 'heritage-cream': {
      drawPrism(ctx, P, poly, h, {
        wall: pal.wallCream,
        wallShade: pal.wallShade,
        roof: pal.roofTile,
        edge: pal.edge,
      });
      const [fa, fb] = frontEdge(P, poly);
      colonnade(ctx, P, fa, fb, h, 4.5, pal.wallShade);
      return;
    }
    case 'church': {
      drawPrism(ctx, P, poly, h * 0.6, {
        wall: pal.wallCream,
        wallShade: pal.wallShade,
        roof: pal.roofSlab,
        edge: pal.edge,
      });
      // a square tower at the footprint corner nearest the front, a spire on top
      const [fa] = frontEdge(P, poly);
      const t = 6;
      const tx = Math.max(x0, Math.min(x1 - t, fa[0] - t / 2));
      const ty = Math.max(y0, Math.min(y1 - t, fa[1] - t / 2));
      const tower: Point[] = [
        [tx, ty],
        [tx + t, ty],
        [tx + t, ty + t],
        [tx, ty + t],
      ];
      drawPrism(ctx, P, tower, h * 1.5, {
        wall: pal.wallCream,
        wallShade: pal.wallShade,
        roof: pal.roofSlab,
        edge: pal.edge,
      });
      const [sx, sy] = P(tx + t / 2, ty + t / 2, h * 1.5);
      const [, topY] = P(tx + t / 2, ty + t / 2, h * 2.1);
      ctx.beginPath();
      ctx.moveTo(sx - 4, sy);
      ctx.lineTo(sx + 4, sy);
      ctx.lineTo(sx, topY);
      ctx.closePath();
      ctx.fillStyle = pal.roofSlab;
      ctx.fill();
      return;
    }
    case 'glass': {
      drawPrism(
        ctx,
        P,
        poly,
        h,
        { wall: pal.glass, wallShade: pal.glassShade, roof: pal.glassShade, edge: pal.edge },
        0.4
      );
      // floor bands on the two front-most walls
      const walls = poly.map((a, i) => [a, poly[(i + 1) % poly.length]!] as [Point, Point]);
      walls.sort(
        (p, q) =>
          P(q[0][0], q[0][1])[1] +
          P(q[1][0], q[1][1])[1] -
          (P(p[0][0], p[0][1])[1] + P(p[1][0], p[1][1])[1])
      );
      ctx.strokeStyle = pal.night ? pal.glass : pal.glassShade;
      ctx.lineWidth = 0.6;
      ctx.globalAlpha = 0.7;
      for (const [a, bb] of walls.slice(0, 2)) {
        for (let z = 3.5; z < h - 1; z += 3.5) {
          const [ax, ay] = P(a[0], a[1], z);
          const [bx, by] = P(bb[0], bb[1], z);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      if (h > 110) {
        // the UB Tower's stepped top and helipad
        const inset = Math.min(x1 - x0, y1 - y0) * 0.2;
        const top: Point[] = [
          [x0 + inset, y0 + inset],
          [x1 - inset, y0 + inset],
          [x1 - inset, y1 - inset],
          [x0 + inset, y1 - inset],
        ];
        drawPrism(
          ctx,
          P,
          top,
          h + 8,
          { wall: pal.glass, wallShade: pal.glassShade, roof: pal.glassShade, edge: pal.edge },
          0.4
        );
        const [hx, hy] = P(cx, cy, h + 8.5);
        ctx.beginPath();
        ctx.ellipse(hx, hy, 5, 2.5, 0, 0, Math.PI * 2);
        ctx.fillStyle = pal.roofSlab;
        ctx.fill();
      }
      return;
    }
    case 'stadium': {
      // bowl: outer walls + a ring roof (outer minus inner, even-odd) + green infield + masts
      drawPrism(ctx, P, poly, h, {
        wall: pal.stadiumSeat,
        wallShade: pal.wallShade,
        roof: pal.stadiumSeat,
        edge: pal.edge,
      });
      const inner = poly.map(([x, y]) => [cx + (x - cx) * 0.68, cy + (y - cy) * 0.68] as Point);
      ctx.beginPath();
      inner.forEach((p, i) => {
        const [x, y] = P(p[0], p[1], h);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = pal.wallShade;
      ctx.fill();
      ctx.beginPath();
      inner.forEach((p, i) => {
        const [x, y] = P(p[0], p[1], h * 0.35);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = pal.pitch;
      ctx.fill();
      for (const [mx, my] of [
        [x0 + (x1 - x0) * 0.2, y0 + (y1 - y0) * 0.2],
        [x0 + (x1 - x0) * 0.8, y0 + (y1 - y0) * 0.2],
        [x0 + (x1 - x0) * 0.2, y0 + (y1 - y0) * 0.8],
        [x0 + (x1 - x0) * 0.8, y0 + (y1 - y0) * 0.8],
      ] as Point[]) {
        const [bx, by] = P(mx, my, h);
        const [tx, ty] = P(mx, my, h + 30);
        ctx.strokeStyle = pal.metroPier;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.fillStyle = pal.night ? pal.window : pal.wallCream;
        ctx.fillRect(tx - 4, ty - 2, 8, 3);
      }
      return;
    }
    case 'slab': {
      drawPrism(
        ctx,
        P,
        poly,
        h,
        { wall: pal.wallGrey, wallShade: pal.wallShade, roof: pal.roofSlab, edge: pal.edge },
        0.4
      );
      const [fa, fb] = frontEdge(P, poly);
      ctx.strokeStyle = pal.night ? pal.window : pal.edge;
      ctx.lineWidth = 0.7;
      ctx.globalAlpha = pal.night ? 0.8 : 0.5;
      for (let z = 3.2; z < h - 2; z += 3.2) {
        const [ax, ay] = P(fa[0], fa[1], z);
        const [bx, by] = P(fb[0], fb[1], z);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      return;
    }
  }
}
