// The city painter (MV-W14-03/04/05, D-118): a 2.5D oblique projection of real geometry. The
// static city (ground, roads, parks, buildings, landmarks, trees, the metro, labels) is BAKED
// into an offscreen bitmap three viewports wide and redrawn only when the car nears its edge;
// a frame then blits it and paints what moves — traffic, the car (with the few buildings in
// front of it redrawn over it), markers. Colours come from palette.ts (the city's own) and the
// theme decides day or night.
import { districtMeta, type DistrictMeta } from './districts';
import { dist, hash32, polygonBounds } from './geom';
import { drawLandmark, drawPrism, type Projector } from './landmarks';
import type { CityPalette } from './palette';
import type { Place } from './places';
import { treesIn, type Tree } from './scenery';
import type { Vehicle } from './traffic';
import type { Building, Point } from './types';
import { CAR, type Car, type World } from './world';

const ISO_X = Math.SQRT1_2; // cos 45°
const ISO_Y = Math.SQRT1_2 * 0.5; // sin 45° × 0.5 (the 2:1 squash)
const H = 0.8; // vertical exaggeration per metre of height
const DECK = 12; // metro viaduct deck height, metres
const BAKE_X = 2.2; // the static bitmap is this many viewports wide / tall
const BAKE_DPR = 1.5; // device pixels per CSS pixel the bitmap is painted at (blit cost)

export interface Viewport {
  width: number;
  height: number;
}

/** World → "screen before camera": pixels per metre `S`. */
export function iso(S: number, x: number, y: number, h = 0): [number, number] {
  return [(x - y) * ISO_X * S, (x + y) * ISO_Y * S - h * H * S];
}

export function unIso(S: number, sx: number, sy: number): Point {
  const u = sx / (ISO_X * S);
  const v = sy / (ISO_Y * S);
  return [(u + v) / 2, (v - u) / 2];
}

export interface FrameState {
  car: Car;
  vehicles: readonly Vehicle[];
  places: readonly Place[];
  nearby: Place | null;
  target: Place | null;
  route: readonly Point[] | null;
  t: number;
  reducedMotion: boolean;
  /** Name of the road under the car (HUD), computed by the caller. */
  roadName: string | null;
}

interface Bake {
  canvas: HTMLCanvasElement;
  /** World point at the bake's centre. */
  cx: number;
  cy: number;
  /** Bake size in CSS px. */
  w: number;
  h: number;
  dpr: number;
  S: number;
}

export class CityRenderer {
  private bake: Bake | null = null;
  private maxBuildingH = 30;
  readonly meta: DistrictMeta;

  constructor(
    readonly world: World,
    public pal: CityPalette,
    public S: number
  ) {
    this.meta = districtMeta(world.district.id);
    for (const b of world.district.buildings)
      if (b.h > this.maxBuildingH) this.maxBuildingH = Math.min(140, b.h);
  }

  invalidate(): void {
    this.bake = null;
  }

  /** Camera offset so that the car sits at the viewport centre. */
  private camera(car: Car, view: Viewport): [number, number] {
    const [sx, sy] = iso(this.S, car.x, car.y);
    return [view.width / 2 - sx, view.height / 2 - sy];
  }

  /** The world point under a CSS-pixel position on the canvas (ground plane). */
  worldAt(car: Car, view: Viewport, px: number, py: number): Point {
    const [ox, oy] = this.camera(car, view);
    return unIso(this.S, px - ox, py - oy);
  }

  private needsBake(car: Car, view: Viewport, dpr: number): boolean {
    const b = this.bake;
    if (!b || b.dpr !== Math.min(dpr, BAKE_DPR) || b.S !== this.S) return true;
    if (b.w < view.width * BAKE_X || b.h < view.height * BAKE_X) return true;
    const [cx, cy] = iso(this.S, car.x, car.y);
    const [bx, by] = iso(this.S, b.cx, b.cy);
    return (
      Math.abs(cx - bx) > view.width * (BAKE_X - 1) * 0.45 ||
      Math.abs(cy - by) > view.height * (BAKE_X - 1) * 0.45
    );
  }

  private rebake(car: Car, view: Viewport, dpr: number): void {
    const w = Math.ceil(view.width * BAKE_X);
    const h = Math.ceil(view.height * BAKE_X);
    dpr = Math.min(dpr, BAKE_DPR);
    const canvas = this.bake?.canvas ?? document.createElement('canvas');
    canvas.width = Math.ceil(w * dpr);
    canvas.height = Math.ceil(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const [ccx, ccy] = iso(this.S, car.x, car.y);
    const ox = w / 2 - ccx;
    const oy = h / 2 - ccy;
    const P: Projector = (x, y, hh = 0) => {
      const [sx, sy] = iso(this.S, x, y, hh);
      return [sx + ox, sy + oy];
    };
    // world box covering the bake rect (ground plane corners) + room for tall buildings whose
    // footprint lies south-east of the rect (they lean up into it)
    const corners = [
      unIso(this.S, -ox, -oy),
      unIso(this.S, w - ox, -oy),
      unIso(this.S, -ox, h - oy),
      unIso(this.S, w - ox, h - oy),
    ];
    const lift = (this.maxBuildingH * H) / ISO_Y / 2; // metres of x+y a tall building can reach up
    const minX = Math.min(...corners.map((c) => c[0])) - 30;
    const minY = Math.min(...corners.map((c) => c[1])) - 30;
    const maxX = Math.max(...corners.map((c) => c[0])) + 30 + lift;
    const maxY = Math.max(...corners.map((c) => c[1])) + 30 + lift;
    this.paintStatic(ctx, P, minX, minY, maxX, maxY);
    this.bake = { canvas, cx: car.x, cy: car.y, w, h, dpr, S: this.S };
  }

  private paintStatic(
    ctx: CanvasRenderingContext2D,
    P: Projector,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number
  ): void {
    void maxY;
    const { world, pal, meta } = this;
    const d = world.district;
    ctx.fillStyle = pal.ground;
    ctx.fillRect(0, 0, 1e5, 1e5);
    const inBox = (bb: [number, number, number, number]) =>
      !(bb[2] < minX || bb[0] > maxX || bb[3] < minY || bb[1] > maxY);
    const poly = (pts: readonly Point[], hh = 0) => {
      ctx.beginPath();
      pts.forEach((p, i) => {
        const [x, y] = P(p[0], p[1], hh);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
    };
    const line = (pts: readonly Point[], hh = 0) => {
      ctx.beginPath();
      pts.forEach((p, i) => {
        const [x, y] = P(p[0], p[1], hh);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
    };

    // areas
    for (const a of d.areas) {
      if (!inBox(polygonBounds(a.p))) continue;
      poly(a.p);
      ctx.fillStyle =
        a.k === 'water'
          ? pal.water
          : a.k === 'wood'
            ? pal.wood
            : a.k === 'pitch'
              ? pal.pitch
              : pal.park;
      ctx.fill();
    }
    // roads: casing (kerb) then carriageway, minor classes first so majors sit on top
    const roads = d.roads.filter((r) => inBox(polygonBounds(r.p)));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const px = (m: number) => Math.max(1, m * ISO_X * this.S);
    for (const r of roads) {
      if (r.t) continue;
      line(r.p);
      ctx.strokeStyle = pal.kerb;
      ctx.lineWidth = px(r.w + 3.5);
      ctx.stroke();
    }
    for (const r of roads) {
      if (r.t) continue;
      line(r.p);
      ctx.strokeStyle =
        r.c === 'residential' ||
        r.c === 'living_street' ||
        r.c === 'unclassified' ||
        r.c === 'pedestrian'
          ? pal.asphaltLane
          : pal.asphalt;
      ctx.lineWidth = px(r.w);
      ctx.stroke();
    }
    // kerb paint on arterials (the black-and-yellow Bengaluru kerb), lane dashes on majors
    for (const r of roads) {
      if (r.t) continue;
      if (r.c === 'primary' || r.c === 'trunk' || r.c === 'secondary') {
        line(r.p);
        ctx.setLineDash([px(2), px(2)]);
        ctx.strokeStyle = pal.kerbYellow;
        ctx.lineWidth = px(0.6);
        ctx.globalAlpha = 0.85;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        line(r.p);
        ctx.setLineDash([px(3), px(4)]);
        ctx.strokeStyle = pal.laneLine;
        ctx.lineWidth = Math.max(0.8, px(0.25));
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    // tunnels: a faint dashed trace (the underground metro through Cubbon Park, underpasses)
    for (const r of [...d.rails, ...d.roads]) {
      if (!r.t || !inBox(polygonBounds(r.p))) continue;
      line(r.p);
      ctx.setLineDash([px(4), px(4)]);
      ctx.strokeStyle = 'k' in r ? pal.metroPurple : pal.asphalt;
      ctx.globalAlpha = 0.25;
      ctx.lineWidth = px(2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // objects back to front
    type Obj = { depth: number; draw: () => void };
    const objs: Obj[] = [];
    const buildings = world.buildingHash.query(minX, minY, maxX, maxY);
    for (const b of buildings) {
      const bb = world.buildingBounds.get(b)!;
      if (!inBox(bb)) continue;
      const c = world.buildingCentroid.get(b)!;
      objs.push({ depth: c[0] + c[1], draw: () => this.paintBuilding(ctx, P, b) });
    }
    for (const t of treesIn(world, minX, minY, maxX, maxY)) {
      objs.push({ depth: t.x + t.y, draw: () => this.paintTree(ctx, P, t) });
    }
    // the elevated metro: piers + deck per segment; stations as boxes at the elevated POIs
    for (const r of d.rails) {
      if (!r.b || !inBox(polygonBounds(r.p))) continue;
      for (let i = 0; i < r.p.length - 1; i++) {
        const a = r.p[i]!;
        const b = r.p[i + 1]!;
        objs.push({
          depth: (a[0] + a[1] + b[0] + b[1]) / 2 + 2,
          draw: () => this.paintViaduct(ctx, P, a, b),
        });
      }
    }
    for (const poi of d.pois) {
      if (poi.k !== 'station' || poi.x < minX || poi.x > maxX || poi.y < minY || poi.y > maxY)
        continue;
      const elevated = d.rails.some(
        (r) => r.b && r.p.some((p) => dist(p[0], p[1], poi.x, poi.y) < 60)
      );
      objs.push({
        depth: poi.x + poi.y + 3,
        draw: () => this.paintStation(ctx, P, poi.x, poi.y, elevated, poi.n),
      });
    }
    objs.sort((a, b) => a.depth - b.depth).forEach((o) => o.draw());

    // labels last: landmarks + signed streets (one sign per street per bake)
    ctx.font = `600 11px ${meta.city === 'Bengaluru' ? 'Work Sans, ' : ''}sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const b of buildings) {
      const ov = meta.landmarks[b.id];
      const name = ov?.n ?? (b.lm ? b.n : '');
      if (!name) continue;
      const c = world.buildingCentroid.get(b)!;
      if (c[0] < minX || c[0] > maxX || c[1] < minY || c[1] > maxY) continue;
      const h = ov?.h ?? b.h;
      const [x, y] = P(c[0], c[1], h + 6);
      this.label(ctx, name, x, y, true);
    }
    const signed = new Set(meta.signedStreets);
    const seen = new Set<string>();
    const named = roads
      .filter((r) => r.n && (signed.has(r.n) || r.c === 'primary' || r.c === 'secondary'))
      .sort((a, b) => b.p.length - a.p.length);
    for (const r of named) {
      if (seen.has(r.n)) continue;
      // the longest segment of this way
      let best = 0;
      let bi = 0;
      for (let i = 0; i < r.p.length - 1; i++) {
        const l = dist(r.p[i]![0], r.p[i]![1], r.p[i + 1]![0], r.p[i + 1]![1]);
        if (l > best) {
          best = l;
          bi = i;
        }
      }
      if (best < 40) continue;
      const a = r.p[bi]!;
      const b = r.p[bi + 1]!;
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      if (mx < minX || mx > maxX || my < minY || my > maxY) continue;
      seen.add(r.n);
      const [x, y] = P(mx, my);
      const [ax, ay] = P(a[0], a[1]);
      const [bx, by] = P(b[0], b[1]);
      let ang = Math.atan2(by - ay, bx - ax);
      if (ang > Math.PI / 2) ang -= Math.PI;
      if (ang < -Math.PI / 2) ang += Math.PI;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      this.label(ctx, r.n, 0, 0, false);
      ctx.restore();
    }
  }

  private label(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    pill: boolean
  ): void {
    const { pal } = this;
    const clipped = text.length > 30 ? `${text.slice(0, 29)}…` : text;
    if (pill) {
      const w = ctx.measureText(clipped).width + 12;
      ctx.fillStyle = pal.labelBg;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - 9, w, 18, 6);
      ctx.fill();
      ctx.strokeStyle = pal.edge;
      ctx.lineWidth = 0.6;
      ctx.stroke();
      ctx.fillStyle = pal.label;
      ctx.fillText(clipped, x, y + 0.5);
    } else {
      ctx.lineWidth = 3;
      ctx.strokeStyle = pal.labelBg;
      ctx.lineJoin = 'round';
      ctx.strokeText(clipped, x, y);
      ctx.fillStyle = pal.label;
      ctx.fillText(clipped, x, y);
    }
  }

  private styleFor(b: Building) {
    const { pal } = this;
    const h = hash32(b.id);
    switch (b.k) {
      case 'house':
      case 'residential':
        return {
          wall: h % 3 === 0 ? pal.wallOchre : pal.wallCream,
          wallShade: pal.wallShade,
          roof: pal.roofTile,
          edge: pal.edge,
        };
      case 'worship':
        return {
          wall: pal.wallCream,
          wallShade: pal.wallShade,
          roof: pal.roofTile,
          edge: pal.edge,
        };
      case 'commercial':
      case 'office':
      case 'retail':
      case 'hotel':
        return {
          wall: h % 4 === 0 ? pal.wallGrey : pal.wallCream,
          wallShade: pal.wallShade,
          roof: pal.roofSlab,
          edge: pal.edge,
        };
      default:
        return {
          wall: h % 5 === 0 ? pal.wallOchre : h % 5 === 1 ? pal.wallGrey : pal.wallCream,
          wallShade: pal.wallShade,
          roof: pal.roofSlab,
          edge: pal.edge,
        };
    }
  }

  paintBuilding(ctx: CanvasRenderingContext2D, P: Projector, b: Building): void {
    const ov = this.meta.landmarks[b.id];
    const h = ov?.h ?? b.h;
    if (ov?.shape) {
      drawLandmark(ctx, P, b, h, ov.shape, this.pal);
      return;
    }
    const style = this.styleFor(b);
    drawPrism(ctx, P, b.p, h, style, this.S >= 1.8 ? 0.5 : 0);
    if (this.pal.night && h > 9) this.paintWindows(ctx, P, b, h);
  }

  private paintWindows(ctx: CanvasRenderingContext2D, P: Projector, b: Building, h: number): void {
    // lit windows on the front-most wall only, deterministic per building
    const poly = b.p;
    let best = 0;
    let bi = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const c = poly[(i + 1) % poly.length]!;
      const sy =
        (P(a[0], a[1])[1] + P(c[0], c[1])[1]) / 2 + Math.hypot(c[0] - a[0], c[1] - a[1]) * 0.3;
      if (sy > best) {
        best = sy;
        bi = i;
      }
    }
    const a = poly[bi]!;
    const c = poly[(bi + 1) % poly.length]!;
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const cols = Math.min(10, Math.floor(len / 4));
    const rows = Math.min(14, Math.floor(h / 3.2));
    if (cols < 1 || rows < 1) return;
    const seed = hash32(b.id);
    ctx.fillStyle = this.pal.window;
    ctx.globalAlpha = 0.85;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        if (((seed >> ((r * 3 + k) % 29)) & 1) === 0) continue;
        const t = (k + 0.5) / cols;
        const [x, y] = P(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, r * 3.2 + 1.6);
        ctx.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  private paintTree(ctx: CanvasRenderingContext2D, P: Projector, t: Tree): void {
    const { pal } = this;
    const [bx, by] = P(t.x, t.y);
    const [cx, cy] = P(t.x, t.y, t.r * 1.1);
    const rpx = t.r * ISO_X * this.S * 0.8;
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(bx + rpx * 0.3, by + 1, rpx * 0.9, rpx * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pal.trunk;
    ctx.lineWidth = Math.max(1, this.S * 0.5);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(cx, cy);
    ctx.stroke();
    ctx.fillStyle = pal.canopy[t.c] ?? pal.canopy[0]!;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rpx, rpx * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pal.edge;
    ctx.lineWidth = 0.4;
    ctx.globalAlpha = 0.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private paintViaduct(ctx: CanvasRenderingContext2D, P: Projector, a: Point, b: Point): void {
    const { pal } = this;
    const len = dist(a[0], a[1], b[0], b[1]);
    if (len < 1) return;
    const dx = (b[0] - a[0]) / len;
    const dy = (b[1] - a[1]) / len;
    const half = 4.5;
    // piers
    for (let d = 14; d < len; d += 28) {
      const x = a[0] + dx * d;
      const y = a[1] + dy * d;
      const [px, py] = P(x, y);
      const [tx, ty] = P(x, y, DECK);
      ctx.strokeStyle = pal.metroPier;
      ctx.lineWidth = Math.max(2, 1.6 * this.S);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    // deck slab
    const quad: Point[] = [
      [a[0] - dy * half, a[1] + dx * half],
      [b[0] - dy * half, b[1] + dx * half],
      [b[0] + dy * half, b[1] - dx * half],
      [a[0] + dy * half, a[1] - dx * half],
    ];
    drawPrism(
      ctx,
      P,
      quad,
      0.1,
      { wall: pal.metroDeck, wallShade: pal.metroDeck, roof: pal.metroDeck, edge: pal.edge },
      0
    );
    // (drawPrism at h≈0 only fills the footprint; the deck sits at DECK height)
    ctx.beginPath();
    quad.forEach((p, i) => {
      const [x, y] = P(p[0], p[1], DECK);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = pal.metroDeck;
    ctx.fill();
    ctx.strokeStyle = pal.metroPurple;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  private paintStation(
    ctx: CanvasRenderingContext2D,
    P: Projector,
    x: number,
    y: number,
    elevated: boolean,
    name: string
  ): void {
    const { pal } = this;
    if (elevated) {
      const box: Point[] = [
        [x - 30, y - 7],
        [x + 30, y - 7],
        [x + 30, y + 7],
        [x - 30, y + 7],
      ];
      // a box sitting on the deck: translate by DECK through a shifted projector
      const Q: Projector = (px, py, h = 0) => P(px, py, h + DECK);
      drawPrism(
        ctx,
        Q,
        box,
        7,
        { wall: pal.wallGrey, wallShade: pal.wallShade, roof: pal.metroPurple, edge: pal.edge },
        0.5
      );
    } else {
      const box: Point[] = [
        [x - 6, y - 4],
        [x + 6, y - 4],
        [x + 6, y + 4],
        [x - 6, y + 4],
      ];
      drawPrism(
        ctx,
        P,
        box,
        4,
        { wall: pal.wallGrey, wallShade: pal.wallShade, roof: pal.metroPurple, edge: pal.edge },
        0.5
      );
    }
    const [lx, ly] = P(x, y, (elevated ? DECK + 7 : 4) + 5);
    ctx.font = '600 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.label(
      ctx,
      `Ⓜ ${name.replace(/^(Dr\. B\. R\. Ambedkar Station, |Sir M\. Visvesvaraya Stn\., )/, '')}`,
      lx,
      ly,
      true
    );
  }

  // -------------------------------------------------------------------------------------------
  // per frame
  // -------------------------------------------------------------------------------------------

  /** Last bake duration (ms) and the number of bakes — a dev-only perf readout. */
  stats = { bakes: 0, bakeMs: 0 };

  frame(ctx: CanvasRenderingContext2D, view: Viewport, dpr: number, s: FrameState): void {
    const { pal } = this;
    if (this.needsBake(s.car, view, dpr)) {
      const t0 = performance.now();
      this.rebake(s.car, view, dpr);
      this.stats.bakes++;
      this.stats.bakeMs = performance.now() - t0;
    }
    const bake = this.bake!;
    const [ox, oy] = this.camera(s.car, view);
    const [bx, by] = iso(this.S, bake.cx, bake.cy);
    // the bake's centre is at (bake.w/2, bake.h/2); place it where bake.cx/cy projects now
    const left = bx + ox - bake.w / 2;
    const top = by + oy - bake.h / 2;
    ctx.fillStyle = pal.ground;
    ctx.fillRect(0, 0, view.width, view.height);
    ctx.drawImage(
      bake.canvas,
      0,
      0,
      bake.canvas.width,
      bake.canvas.height,
      left,
      top,
      bake.w,
      bake.h
    );

    const P: Projector = (x, y, h = 0) => {
      const [sx, sy] = iso(this.S, x, y, h);
      return [sx + ox, sy + oy];
    };
    // route preview
    if (s.route && s.route.length > 1) {
      ctx.beginPath();
      s.route.forEach((p, i) => {
        const [x, y] = P(p[0], p[1], 0.3);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = pal.kerbYellow;
      ctx.lineWidth = Math.max(2, this.S * 1.2);
      ctx.globalAlpha = 0.55;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    // doors: nearby ring + every place's door dot
    for (const p of s.places) {
      const [x, y] = P(p.door[0], p.door[1]);
      ctx.beginPath();
      ctx.ellipse(x, y, 5, 2.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = p.id === s.nearby?.id ? pal.kerbYellow : pal.labelBg;
      ctx.fill();
      ctx.strokeStyle = p.kind === 'home' ? pal.bmtcBlue : pal.edge;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (s.nearby) {
      const [x, y] = P(s.nearby.door[0], s.nearby.door[1]);
      ctx.beginPath();
      ctx.ellipse(
        x,
        y,
        CAR.arrive * ISO_X * this.S,
        CAR.arrive * ISO_Y * this.S,
        0,
        0,
        Math.PI * 2
      );
      ctx.strokeStyle = pal.kerbYellow;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.8;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // moving things, back to front
    const movers: Array<{ depth: number; draw: () => void }> = [];
    for (const v of s.vehicles) {
      const [sx, sy] = P(v.x, v.y);
      if (sx < -40 || sx > view.width + 40 || sy < -40 || sy > view.height + 40) continue;
      movers.push({ depth: v.x + v.y, draw: () => this.paintVehicle(ctx, P, v) });
    }
    movers.push({ depth: s.car.x + s.car.y, draw: () => this.paintCar(ctx, P, s.car) });
    movers.sort((a, b) => a.depth - b.depth).forEach((m) => m.draw());
    // buildings in front of the car (deeper, overlapping on screen) go back on top of it
    const carDepth = s.car.x + s.car.y;
    const [csx, csy] = P(s.car.x, s.car.y);
    const near = this.world.buildingHash.query(
      s.car.x - 40,
      s.car.y - 40,
      s.car.x + 60,
      s.car.y + 60
    );
    const occluders = near
      .filter((b) => {
        const c = this.world.buildingCentroid.get(b)!;
        if (c[0] + c[1] <= carDepth) return false;
        const bb = this.world.buildingBounds.get(b)!;
        const h = this.meta.landmarks[b.id]?.h ?? b.h;
        const [x0, y0] = P(bb[0], bb[1], h);
        const [x1, y1] = P(bb[2], bb[3]);
        const [x2] = P(bb[2], bb[1]);
        const [x3] = P(bb[0], bb[3]);
        const left = Math.min(x0, x1, x2, x3);
        const right = Math.max(x0, x1, x2, x3);
        return csx + 20 > left && csx - 20 < right && csy + 14 > y0 && csy - 14 < y1;
      })
      .sort((a, b) => {
        const ca = this.world.buildingCentroid.get(a)!;
        const cb = this.world.buildingCentroid.get(b)!;
        return ca[0] + ca[1] - (cb[0] + cb[1]);
      });
    for (const b of occluders) this.paintBuilding(ctx, P, b);
    // the story target: a chevron over the place's door
    if (s.target) {
      const bounce = s.reducedMotion ? 0 : Math.sin(s.t / 260) * 3;
      const [x, y] = P(s.target.door[0], s.target.door[1], 14);
      ctx.beginPath();
      ctx.moveTo(x - 8, y - 8 + bounce);
      ctx.lineTo(x, y + 1 + bounce);
      ctx.lineTo(x + 8, y - 8 + bounce);
      ctx.strokeStyle = pal.kerbYellow;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.font = '600 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      this.label(ctx, s.target.label, x, y - 22 + bounce, true);
    }
    // live clubhouse pulse
    for (const p of s.places) {
      if (!p.live) continue;
      const c = this.world.buildingCentroid.get(p.building)!;
      const h = this.meta.landmarks[p.building.id]?.h ?? p.building.h;
      const [x, y] = P(c[0], c[1], h + 4);
      const pulse = s.reducedMotion ? 0.5 : (Math.sin(s.t / 350) + 1) / 2;
      ctx.beginPath();
      ctx.arc(x, y, 4 + pulse * 4, 0, Math.PI * 2);
      ctx.fillStyle = pal.heritageRed;
      ctx.globalAlpha = 0.5 + pulse * 0.5;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  private box(
    ctx: CanvasRenderingContext2D,
    P: Projector,
    x: number,
    y: number,
    heading: number,
    L: number,
    W: number,
    h: number,
    body: string,
    top: string
  ): void {
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    const pts: Point[] = [
      [x + c * L - s * W, y + s * L + c * W],
      [x + c * L + s * W, y + s * L - c * W],
      [x - c * L + s * W, y - s * L - c * W],
      [x - c * L - s * W, y - s * L + c * W],
    ];
    drawPrism(ctx, P, pts, h, { wall: body, wallShade: body, roof: top, edge: this.pal.edge }, 0.4);
  }

  private paintVehicle(ctx: CanvasRenderingContext2D, P: Projector, v: Vehicle): void {
    const { pal } = this;
    const [sx, sy] = P(v.x, v.y);
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(
      sx,
      sy + 1,
      (v.kind === 'bus' ? 7 : 3) * this.S * 0.9,
      (v.kind === 'bus' ? 3 : 1.4) * this.S * 0.9,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    if (v.kind === 'bus')
      this.box(ctx, P, v.x, v.y, v.heading, 6, 1.25, 3.2, pal.bmtcBlue, pal.busWhite);
    else if (v.kind === 'auto')
      this.box(
        ctx,
        P,
        v.x,
        v.y,
        v.heading,
        1.3,
        0.65,
        1.7,
        v.v % 3 === 0 ? pal.autoGreen : pal.autoBlack,
        pal.autoYellow
      );
    else
      this.box(
        ctx,
        P,
        v.x,
        v.y,
        v.heading,
        2.1,
        0.9,
        1.5,
        pal.carColours[v.v % pal.carColours.length]!,
        pal.wallCream
      );
  }

  private paintCar(ctx: CanvasRenderingContext2D, P: Projector, car: Car): void {
    const { pal } = this;
    const [sx, sy] = P(car.x, car.y);
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(sx, sy + 1, 3.2 * this.S, 1.5 * this.S, 0, 0, Math.PI * 2);
    ctx.fill();
    this.box(
      ctx,
      P,
      car.x,
      car.y,
      car.heading,
      CAR.halfL,
      CAR.halfW,
      1.3,
      pal.playerCar,
      pal.playerCabin
    );
    // cabin + headlights
    this.box(
      ctx,
      P,
      car.x - Math.cos(car.heading) * 0.2,
      car.y - Math.sin(car.heading) * 0.2,
      car.heading,
      0.9,
      0.75,
      1.0,
      pal.glassShade,
      pal.playerCabin
    );
    const [hx, hy] = P(
      car.x + Math.cos(car.heading) * CAR.halfL,
      car.y + Math.sin(car.heading) * CAR.halfL,
      0.8
    );
    ctx.fillStyle = pal.window;
    ctx.beginPath();
    ctx.arc(hx, hy, Math.max(1.2, this.S * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------------------------
// minimap
// ---------------------------------------------------------------------------------------------

export class Minimap {
  private base: HTMLCanvasElement | null = null;
  private scale = 1;
  constructor(
    readonly world: World,
    readonly size: number
  ) {}

  private ensureBase(pal: CityPalette): HTMLCanvasElement {
    if (this.base) return this.base;
    const c = document.createElement('canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = this.size * dpr;
    c.height = this.size * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const [minX, minY, maxX, maxY] = this.world.district.bbox;
    this.scale = this.size / Math.max(maxX - minX, maxY - minY);
    const m = (x: number, y: number): [number, number] => [
      (x - minX) * this.scale,
      (y - minY) * this.scale,
    ];
    ctx.fillStyle = pal.labelBg;
    ctx.fillRect(0, 0, this.size, this.size);
    for (const a of this.world.district.areas) {
      if (a.k === 'water' || a.k === 'park' || a.k === 'wood') {
        ctx.beginPath();
        a.p.forEach((p, i) => {
          const [x, y] = m(p[0], p[1]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
        ctx.fillStyle = a.k === 'water' ? pal.water : pal.park;
        ctx.globalAlpha = 0.7;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    ctx.lineCap = 'round';
    for (const r of this.world.district.roads) {
      if (r.t) continue;
      ctx.beginPath();
      r.p.forEach((p, i) => {
        const [x, y] = m(p[0], p[1]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = pal.asphalt;
      ctx.lineWidth = r.c === 'primary' || r.c === 'trunk' ? 1.6 : r.c === 'secondary' ? 1.2 : 0.6;
      ctx.globalAlpha = r.c === 'residential' || r.c === 'living_street' ? 0.5 : 0.9;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const r of this.world.district.rails) {
      if (!r.b) continue;
      ctx.beginPath();
      r.p.forEach((p, i) => {
        const [x, y] = m(p[0], p[1]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = pal.metroPurple;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    this.base = c;
    return c;
  }

  invalidate(): void {
    this.base = null;
  }

  draw(
    ctx: CanvasRenderingContext2D,
    pal: CityPalette,
    car: Car,
    places: readonly Place[],
    target: Place | null,
    route: readonly Point[] | null = null
  ): void {
    const base = this.ensureBase(pal);
    ctx.clearRect(0, 0, this.size, this.size);
    ctx.drawImage(base, 0, 0, base.width, base.height, 0, 0, this.size, this.size);
    const [minX, minY] = this.world.district.bbox;
    const m = (x: number, y: number): [number, number] => [
      (x - minX) * this.scale,
      (y - minY) * this.scale,
    ];
    // the guidance line (W16): what is still ahead of the car
    if (route && route.length > 1) {
      ctx.beginPath();
      route.forEach((p, i) => {
        const [x, y] = m(p[0], p[1]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = pal.navRoute;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      const end = route[route.length - 1]!;
      const [ex, ey] = m(end[0], end[1]);
      ctx.beginPath();
      ctx.arc(ex, ey, 3, 0, Math.PI * 2);
      ctx.fillStyle = pal.navRoute;
      ctx.fill();
    }
    for (const p of places) {
      const [x, y] = m(p.door[0], p.door[1]);
      ctx.beginPath();
      ctx.arc(x, y, p.id === target?.id ? 3.5 : 2.2, 0, Math.PI * 2);
      ctx.fillStyle =
        p.kind === 'home'
          ? pal.bmtcBlue
          : p.id === target?.id
            ? pal.kerbYellow
            : p.kind === 'neighbour'
              ? pal.autoGreen
              : pal.heritageRed;
      ctx.fill();
    }
    const [cx, cy] = m(car.x, car.y);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(car.heading) * 6, cy + Math.sin(car.heading) * 6);
    ctx.lineTo(cx + Math.cos(car.heading + 2.5) * 4, cy + Math.sin(car.heading + 2.5) * 4);
    ctx.lineTo(cx + Math.cos(car.heading - 2.5) * 4, cy + Math.sin(car.heading - 2.5) * 4);
    ctx.closePath();
    ctx.fillStyle = pal.playerCar;
    ctx.fill();
    ctx.strokeStyle = pal.label;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}
