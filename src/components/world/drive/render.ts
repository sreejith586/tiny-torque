// Canvas drawing for the drive map (MV-W13-03, D-115): a 2.5D isometric town painted from the
// theme's own tokens (read from CSS custom properties at draw time, so all six themes and dark
// mode come for free — no hex in here, rule 13). Platform art stays procedural until an artist is
// engaged (D-086); everything is diamonds, extruded boxes and a few polygons.
import type { Car, Place, TownMap } from './engine';

export interface Palette {
  bg: string;
  panel: string;
  panelAlt: string;
  cream: string;
  orange: string;
  teal: string;
  gold: string;
  muted: string;
  border: string;
  violet: string;
  danger: string;
  font: string;
}

/** The theme tokens the drawing uses, read from the element's computed style. */
export function readPalette(el: Element): Palette {
  const cs = getComputedStyle(el);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    bg: v('--bg', '#f6f1e7'),
    panel: v('--panel', '#ffffff'),
    panelAlt: v('--panel-alt', '#efe7d6'),
    cream: v('--cream', '#1c1712'),
    orange: v('--orange', '#b84509'),
    teal: v('--teal', '#146358'),
    gold: v('--gold', '#7a5f08'),
    muted: v('--muted', '#5c5445'),
    border: v('--border', '#c9bc9e'),
    violet: v('--violet', '#5b3fa0'),
    danger: v('--danger', '#9a2e1a'),
    font: cs.fontFamily || 'sans-serif',
  };
}

export const TILE_W = 64;
export const TILE_H = 32;

/** Tile space → screen space (before the camera offset). */
export function toScreen(x: number, y: number): { sx: number; sy: number } {
  return { sx: ((x - y) * TILE_W) / 2, sy: ((x + y) * TILE_H) / 2 };
}

/** Screen space (after removing the camera offset) → tile space. */
export function toTile(sx: number, sy: number): { x: number; y: number } {
  return {
    x: (sx / (TILE_W / 2) + sy / (TILE_H / 2)) / 2,
    y: (sy / (TILE_H / 2) - sx / (TILE_W / 2)) / 2,
  };
}

export interface Viewport {
  width: number;
  height: number;
}

/** Camera offset that centres the car, clamped so the town never leaves the viewport entirely. */
export function camera(map: TownMap, car: Car, view: Viewport): { ox: number; oy: number } {
  const c = toScreen(car.x, car.y);
  const corners = [
    toScreen(0, 0),
    toScreen(map.width, 0),
    toScreen(0, map.height),
    toScreen(map.width, map.height),
  ];
  const minX = Math.min(...corners.map((p) => p.sx));
  const maxX = Math.max(...corners.map((p) => p.sx));
  const minY = Math.min(...corners.map((p) => p.sy)) - 60; // room for signs
  const maxY = Math.max(...corners.map((p) => p.sy)) + 10;
  let ox = view.width / 2 - c.sx;
  let oy = view.height / 2 - c.sy;
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  if (spanX <= view.width) ox = (view.width - spanX) / 2 - minX;
  else ox = Math.min(-minX, Math.max(view.width - maxX, ox));
  if (spanY <= view.height) oy = (view.height - spanY) / 2 - minY;
  else oy = Math.min(-minY, Math.max(view.height - maxY, oy));
  return { ox, oy };
}

export interface Scene {
  map: TownMap;
  places: readonly Place[];
  car: Car;
  /** The place whose door the car is at (arrival card showing). */
  nearby: Place | null;
  /** The story step's destination (marker). */
  target: Place | null;
  /** Route preview while the autopilot drives. */
  path: ReadonlyArray<{ x: number; y: number }> | null;
  /** ms, for the few idle motions (marker bounce, live pulse); frozen under reduced motion. */
  t: number;
  reducedMotion: boolean;
}

function diamond(ctx: CanvasRenderingContext2D, sx: number, sy: number, w = TILE_W, h = TILE_H) {
  ctx.beginPath();
  ctx.moveTo(sx, sy - h / 2);
  ctx.lineTo(sx + w / 2, sy);
  ctx.lineTo(sx, sy + h / 2);
  ctx.lineTo(sx - w / 2, sy);
  ctx.closePath();
}

function roofColour(kind: Place['kind'], pal: Palette): string {
  switch (kind) {
    case 'home':
      return pal.orange;
    case 'clubhouse':
      return pal.violet;
    case 'shop':
      return pal.teal;
    case 'market':
      return pal.gold;
    case 'workshop':
      return pal.muted;
    default:
      return pal.border;
  }
}

function drawGround(ctx: CanvasRenderingContext2D, scene: Scene, pal: Palette) {
  const { map } = scene;
  const onPath = new Set((scene.path ?? []).map((p) => `${p.x},${p.y}`));
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const kind = map.tiles[y]![x]!;
      const { sx, sy } = toScreen(x + 0.5, y + 0.5);
      diamond(ctx, sx, sy);
      if (kind === 'road') {
        ctx.fillStyle = pal.panelAlt;
        ctx.fill();
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1;
        ctx.stroke();
        if (onPath.has(`${x},${y}`)) {
          diamond(ctx, sx, sy, TILE_W * 0.45, TILE_H * 0.45);
          ctx.fillStyle = pal.gold;
          ctx.globalAlpha = 0.35;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      } else {
        ctx.fillStyle = pal.bg;
        ctx.fill();
        ctx.strokeStyle = pal.border;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }
  // the door tile of the place the car is at
  if (scene.nearby) {
    const { sx, sy } = toScreen(scene.nearby.plot.door.x + 0.5, scene.nearby.plot.door.y + 0.5);
    diamond(ctx, sx, sy, TILE_W - 6, TILE_H - 3);
    ctx.strokeStyle = pal.gold;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, pal: Palette) {
  const { sx, sy } = toScreen(x + 0.5, y + 0.5);
  ctx.fillStyle = pal.muted;
  ctx.fillRect(sx - 1.5, sy - 14, 3, 14);
  ctx.beginPath();
  ctx.ellipse(sx, sy - 18, 11, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = pal.teal;
  ctx.fill();
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  sx: number,
  sy: number,
  pal: Palette,
  accent?: string
) {
  ctx.font = `600 11px ${pal.font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = Math.min(150, ctx.measureText(text).width + 12);
  ctx.fillStyle = pal.panel;
  ctx.strokeStyle = accent ?? pal.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(sx - w / 2, sy - 9, w, 18, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = pal.cream;
  const clipped = text.length > 22 ? `${text.slice(0, 21)}…` : text;
  ctx.fillText(clipped, sx, sy + 0.5);
}

function drawBuilding(ctx: CanvasRenderingContext2D, place: Place, scene: Scene, pal: Palette) {
  const { x, y } = place.plot;
  const { sx, sy } = toScreen(x + 0.5, y + 0.5);
  const h = 12 + place.level * 7;
  const w = TILE_W * 0.78;
  const d = TILE_H * 0.78;
  // left wall
  ctx.beginPath();
  ctx.moveTo(sx - w / 2, sy);
  ctx.lineTo(sx, sy + d / 2);
  ctx.lineTo(sx, sy + d / 2 - h);
  ctx.lineTo(sx - w / 2, sy - h);
  ctx.closePath();
  ctx.fillStyle = pal.panel;
  ctx.fill();
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 1;
  ctx.stroke();
  // right wall (a shade darker: the panel-alt token)
  ctx.beginPath();
  ctx.moveTo(sx + w / 2, sy);
  ctx.lineTo(sx, sy + d / 2);
  ctx.lineTo(sx, sy + d / 2 - h);
  ctx.lineTo(sx + w / 2, sy - h);
  ctx.closePath();
  ctx.fillStyle = pal.panelAlt;
  ctx.fill();
  ctx.stroke();
  // door on the wall facing the road
  const front = place.plot.door.y > y ? 'south' : 'north';
  if (front === 'south') {
    ctx.fillStyle = pal.muted;
    ctx.fillRect(sx - 5, sy + d / 2 - 11, 4, 11);
    ctx.fillRect(sx + 1, sy + d / 2 - 11, 4, 11);
  }
  // roof
  diamond(ctx, sx, sy - h, w, d);
  ctx.fillStyle = roofColour(place.kind, pal);
  ctx.fill();
  ctx.stroke();
  // live pulse on the clubhouse
  if (place.live) {
    const pulse = scene.reducedMotion ? 0.5 : (Math.sin(scene.t / 350) + 1) / 2;
    ctx.beginPath();
    ctx.arc(sx, sy - h - 6, 4 + pulse * 3, 0, Math.PI * 2);
    ctx.fillStyle = pal.danger;
    ctx.globalAlpha = 0.6 + pulse * 0.4;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // parked car in front of a neighbour's garage
  if (place.kind === 'neighbour' && front === 'south') {
    drawCarBody(ctx, { x: x + 0.5, y: y + 0.85, heading: 0, speed: 0 }, pal.muted, pal, 0.7);
  }
  label(ctx, place.label, sx, sy - h - 16, pal, place.kind === 'home' ? pal.orange : undefined);
  // the story's target marker: a chevron above the sign
  if (scene.target && scene.target.id === place.id) {
    const bounce = scene.reducedMotion ? 0 : Math.sin(scene.t / 260) * 3;
    const my = sy - h - 34 + bounce;
    ctx.beginPath();
    ctx.moveTo(sx - 7, my - 6);
    ctx.lineTo(sx, my + 2);
    ctx.lineTo(sx + 7, my - 6);
    ctx.lineWidth = 3;
    ctx.strokeStyle = pal.gold;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.lineCap = 'butt';
  }
}

function drawEmptyPlot(ctx: CanvasRenderingContext2D, x: number, y: number, pal: Palette) {
  const { sx, sy } = toScreen(x + 0.5, y + 0.5);
  diamond(ctx, sx, sy, TILE_W * 0.7, TILE_H * 0.7);
  ctx.strokeStyle = pal.border;
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = pal.muted;
  ctx.fillRect(sx - 1, sy - 16, 2, 16);
  ctx.font = `600 9px ${pal.font}`;
  ctx.fillStyle = pal.muted;
  ctx.textAlign = 'center';
  ctx.fillText('for sale', sx, sy - 20);
}

/** A car body as two stacked polygons rotated by heading, projected to the iso plane. */
function drawCarBody(
  ctx: CanvasRenderingContext2D,
  car: Car,
  colour: string,
  pal: Palette,
  scale = 1
) {
  const L = 0.44 * scale;
  const W = 0.24 * scale;
  const cos = Math.cos(car.heading);
  const sin = Math.sin(car.heading);
  const corner = (dx: number, dy: number) =>
    toScreen(car.x + dx * cos - dy * sin, car.y + dx * sin + dy * cos);
  const poly = (l: number, w: number, lift: number) => {
    const pts = [corner(l, -w), corner(l, w), corner(-l, w), corner(-l, -w)];
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.sx, p.sy - lift) : ctx.moveTo(p.sx, p.sy - lift)));
    ctx.closePath();
  };
  // shadow
  const c = toScreen(car.x, car.y);
  ctx.beginPath();
  ctx.ellipse(c.sx, c.sy + 2, 16 * scale, 7 * scale, 0, 0, Math.PI * 2);
  ctx.fillStyle = pal.cream;
  ctx.globalAlpha = 0.18;
  ctx.fill();
  ctx.globalAlpha = 1;
  // body
  poly(L, W, 0);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.strokeStyle = pal.cream;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.5;
  ctx.stroke();
  ctx.globalAlpha = 1;
  // cabin
  poly(L * 0.45, W * 0.8, 5 * scale);
  ctx.fillStyle = pal.panel;
  ctx.fill();
  ctx.globalAlpha = 0.5;
  ctx.stroke();
  ctx.globalAlpha = 1;
  // headlights
  const hl = corner(L, 0);
  ctx.beginPath();
  ctx.arc(hl.sx, hl.sy - 1, 1.6 * scale, 0, Math.PI * 2);
  ctx.fillStyle = pal.gold;
  ctx.fill();
}

/** Paint one frame. `ctx` is already scaled for device pixels; `view` is in CSS pixels. */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  view: Viewport,
  scene: Scene,
  pal: Palette
): void {
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, view.width, view.height);
  const { ox, oy } = camera(scene.map, scene.car, view);
  ctx.save();
  ctx.translate(ox, oy);
  drawGround(ctx, scene, pal);

  // objects back to front (depth = x + y)
  type Obj = { depth: number; draw: () => void };
  const objs: Obj[] = [];
  const { map } = scene;
  const placed = new Set(scene.places.map((p) => p.plot.cell));
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const kind = map.tiles[y]![x]!;
      if (kind === 'tree') objs.push({ depth: x + y, draw: () => drawTree(ctx, x, y, pal) });
      else if (kind === 'plot' && !placed.has(`${x},${y}`)) {
        const plot = map.plots.find((p) => p.x === x && p.y === y);
        // a home / clubhouse / shop plot that is dark draws as grass, an empty neighbour plot as a
        // "for sale" sign
        if (plot?.slot === 'neighbour')
          objs.push({ depth: x + y, draw: () => drawEmptyPlot(ctx, x, y, pal) });
      }
    }
  }
  for (const place of scene.places) {
    objs.push({
      depth: place.plot.x + place.plot.y,
      draw: () => drawBuilding(ctx, place, scene, pal),
    });
  }
  objs.sort((a, b) => a.depth - b.depth).forEach((o) => o.draw());
  // the car last: every plot faces south (engine.ts TOWN_ROWS), so a car on a road is never
  // behind a building — and it must never hide under a sign at the moment it arrives
  drawCarBody(ctx, scene.car, pal.orange, pal);
  ctx.restore();
}

/** The tile under a CSS-pixel point on the canvas, for taps. */
export function tileAt(
  map: TownMap,
  car: Car,
  view: Viewport,
  px: number,
  py: number
): { x: number; y: number } {
  const { ox, oy } = camera(map, car, view);
  const t = toTile(px - ox, py - oy);
  return { x: Math.floor(t.x), y: Math.floor(t.y) };
}
