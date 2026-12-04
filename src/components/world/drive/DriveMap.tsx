'use client';

// The drive map (MV-W14-03/04, F-29, D-115 / D-118): a real district (OpenStreetMap, metres) you
// drive your car around; every place is a real building that deep-links into a screen that
// already exists, and the story's current step points at one of them. Everything around the
// canvas is the prototype's pieces (`panel`, `btn-*`, `level-pill`, `muted`, the F-13 progress
// bar — D-027 rule 12 / D-086). The city engine (city/*) is pure; this file owns loading, input,
// the frame loop and the HUD.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { districtMeta } from './city/districts';
import { rng } from './city/geom';
import { loadWorld } from './city/load';
import { cityPalette, type CityPalette } from './city/palette';
import {
  arrivedAt,
  placeForStep,
  placeTown,
  type MeetupInput,
  type NeighbourInput,
  type Place,
} from './city/places';
import { CityRenderer, Minimap } from './city/render';
import { spawnVehicles, stepVehicles, type Vehicle } from './city/traffic';
import type { Point } from './city/types';
import {
  CAR,
  autopilot,
  buildingAt,
  insideBounds,
  nearestRoad,
  onRoad,
  routeBetween,
  stepCar,
  type Car,
  type Controls,
  type World,
} from './city/world';
import { DRIVE_COPY, chapterTitle, stepHint } from '../story/copy';

/** What the server page hands the map (PII-free: names, handles, levels, titles). */
export interface DriveWorldData {
  districtId: string;
  viewerId: string;
  home: { name: string; level: number };
  car: { label: string };
  neighbours: NeighbourInput[];
  meetups: MeetupInput[];
  flags: { shop: boolean; meetups: boolean; market: boolean };
  story: DriveStory | null;
  hrefSuffix: string;
}

/** The current chapter, flattened for the HUD. */
export interface DriveStory {
  chapter: number;
  done: number;
  total: number;
  percent: number;
  completed: boolean;
  step: {
    key: string;
    title: string;
    description: string | null;
    event: string;
    progress: number;
    threshold: number;
  } | null;
}

const IDLE: Controls = { up: false, down: false, left: false, right: false };
const ZOOMS = [1.4, 2.0, 2.8] as const;

function posKey(district: string) {
  return `dc.drive.pos.${district}`;
}

function loadPosition(district: string): Pick<Car, 'x' | 'y' | 'heading'> | null {
  try {
    const raw = localStorage.getItem(posKey(district));
    if (!raw) return null;
    const v = JSON.parse(raw) as { x?: unknown; y?: unknown; heading?: unknown };
    if (typeof v.x !== 'number' || typeof v.y !== 'number' || typeof v.heading !== 'number')
      return null;
    return { x: v.x, y: v.y, heading: v.heading };
  } catch {
    return null;
  }
}

function savePosition(district: string, car: Car) {
  try {
    localStorage.setItem(
      posKey(district),
      JSON.stringify({ x: car.x, y: car.y, heading: car.heading })
    );
  } catch {
    /* private mode, quota: the next visit starts at home */
  }
}

function readThemeBg(el: Element): string {
  // an unset token reads as light (cityPalette treats a non-hex value as day)
  return getComputedStyle(el).getPropertyValue('--bg').trim() || 'light';
}

function headingAlong(world: World, at: Point, fallback: number): number {
  const fix = nearestRoad(world, at[0], at[1], 80);
  return fix ? Math.atan2(fix.seg.by - fix.seg.ay, fix.seg.bx - fix.seg.ax) : fallback;
}

export default function DriveMap({ data }: { data: DriveWorldData }) {
  const router = useRouter();
  const meta = districtMeta(data.districtId);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<World | null>(null);
  const rendererRef = useRef<CityRenderer | null>(null);
  const minimapRef = useRef<Minimap | null>(null);
  const carRef = useRef<Car | null>(null);
  const controlsRef = useRef<Controls>({ ...IDLE });
  const padRef = useRef<Controls>({ ...IDLE });
  const routeRef = useRef<{ path: Point[]; index: number } | null>(null);
  const vehiclesRef = useRef<Vehicle[]>([]);
  const visitedRef = useRef<Set<string>>(new Set());
  const paletteRef = useRef<CityPalette | null>(null);

  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [places, setPlaces] = useState<Place[]>([]);
  const [nearby, setNearby] = useState<Place | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [driving, setDriving] = useState(false);
  const [roadName, setRoadName] = useState<string | null>(null);
  const [target, setTarget] = useState<Place | null>(null);
  const [attribution, setAttribution] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [reducedMotion, setReducedMotion] = useState(
    () =>
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // reduced motion
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // load the district, place the places, spawn the car + traffic
  useEffect(() => {
    let cancelled = false;
    loadWorld(data.districtId)
      .then((world) => {
        if (cancelled) return;
        worldRef.current = world;
        setAttribution(world.district.attribution);
        const ps = placeTown(world, meta.places, {
          viewerId: data.viewerId,
          home: data.home,
          neighbours: data.neighbours,
          meetups: data.meetups,
          flags: data.flags,
          hrefSuffix: data.hrefSuffix,
        });
        setPlaces(ps);
        const home = ps.find((p) => p.kind === 'home');
        const saved = loadPosition(data.districtId);
        const ok =
          saved && insideBounds(world, saved.x, saved.y) && !buildingAt(world, saved.x, saved.y);
        let car: Car;
        if (ok && saved) car = { ...saved, speed: 0 };
        else {
          const at = home?.door ?? meta.spawn;
          car = { x: at[0], y: at[1], heading: headingAlong(world, at, 0), speed: 0 };
        }
        carRef.current = car;
        const phone = (wrapRef.current?.clientWidth ?? 800) < 600;
        vehiclesRef.current = spawnVehicles(world, [car.x, car.y], phone ? 22 : 40, 7);
        const canvas = canvasRef.current;
        paletteRef.current = cityPalette(canvas ? readThemeBg(canvas) : 'light');
        rendererRef.current = new CityRenderer(world, paletteRef.current, ZOOMS[1]);
        minimapRef.current = new Minimap(world, 112);
        if (data.story?.step)
          setTarget(placeForStep(ps, data.story.step.event, visitedRef.current, [car.x, car.y]));
        setPhase('ready');
      })
      .catch(() => {
        if (!cancelled) setPhase('error');
      });
    return () => {
      cancelled = true;
    };
    // the data object is stable for the page's life
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.districtId, data.viewerId]);

  /** Route the car to a place's door or a road point (teleport under reduced motion). */
  const driveTo = useCallback(
    (place: Place | null, point?: Point) => {
      const car = carRef.current;
      const world = worldRef.current;
      if (!car || !world) return;
      const dest = place ? place.door : point;
      if (!dest) return;
      if (place) visitedRef.current.add(place.id);
      if (reducedMotion) {
        carRef.current = {
          x: dest[0],
          y: dest[1],
          heading: headingAlong(world, dest, car.heading),
          speed: 0,
        };
        routeRef.current = null;
        setDismissed(null);
        return;
      }
      const path = routeBetween(world, [car.x, car.y], dest);
      if (!path) return;
      routeRef.current = { path, index: 0 };
      setDismissed(null);
      setDriving(true);
    },
    [reducedMotion]
  );

  // keyboard
  useEffect(() => {
    const keyMap: Record<string, keyof Controls> = {
      ArrowUp: 'up',
      KeyW: 'up',
      ArrowDown: 'down',
      KeyS: 'down',
      ArrowLeft: 'left',
      KeyA: 'left',
      ArrowRight: 'right',
      KeyD: 'right',
    };
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))
        return;
      const k = keyMap[e.code];
      if (k) {
        controlsRef.current[k] = true;
        routeRef.current = null; // a hand on the wheel cancels the autopilot
        e.preventDefault();
      } else if (e.code === 'Enter' && nearby) {
        router.push(nearby.href);
      }
    };
    const up = (e: KeyboardEvent) => {
      const k = keyMap[e.code];
      if (k) controlsRef.current[k] = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [nearby, router]);

  // zoom
  useEffect(() => {
    const r = rendererRef.current;
    if (r) {
      r.S = ZOOMS[zoom] ?? 2;
      r.invalidate();
    }
  }, [zoom, phase]);

  // the frame loop
  useEffect(() => {
    if (phase !== 'ready') return;
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const mini = miniRef.current;
    const world = worldRef.current;
    const renderer = rendererRef.current;
    const minimap = minimapRef.current;
    if (!canvas || !wrap || !world || !renderer || !minimap) return;
    const ctx = canvas.getContext('2d');
    const mctx = mini?.getContext('2d') ?? null;
    if (!ctx) return;
    let raf = 0;
    let last = performance.now();
    let lastSave = last;
    let lastPalette = 0;
    let lastRoad = 0;
    let lastNearbyId: string | null = null;
    let lastTargetId: string | null = null;
    let view = { width: 0, height: 0 };
    let dpr = 1;
    const traffic = rng(11);
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = wrap.getBoundingClientRect();
      view = { width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)) };
      canvas.width = view.width * dpr;
      canvas.height = view.height * dpr;
      canvas.style.width = `${view.width}px`;
      canvas.style.height = `${view.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (mini && mctx) {
        mini.width = 112 * dpr;
        mini.height = 112 * dpr;
        mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    const placesNow = places;
    const stepEvent = data.story?.step?.event ?? null;

    const stats = { frames: 0, ms: 0 };
    const debug = process.env.NODE_ENV !== 'production';
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const f0 = debug ? performance.now() : 0;
      const car = carRef.current;
      if (car) {
        let controls: Controls = {
          up: controlsRef.current.up || padRef.current.up,
          down: controlsRef.current.down || padRef.current.down,
          left: controlsRef.current.left || padRef.current.left,
          right: controlsRef.current.right || padRef.current.right,
        };
        const route = routeRef.current;
        if (route) {
          const step = autopilot(car, route.path, route.index);
          if (step) {
            route.index = step.index;
            controls = step.controls;
          } else {
            routeRef.current = null;
            setDriving(false);
          }
        }
        const next = stepCar(world, car, controls, dt);
        carRef.current = next;
        stepVehicles(world, vehiclesRef.current, dt, [next.x, next.y], traffic);
        const here = routeRef.current
          ? null
          : arrivedAt(placesNow, next.x, next.y, next.speed, CAR.arrive);
        const hereId = here?.id ?? null;
        if (hereId !== lastNearbyId) {
          lastNearbyId = hereId;
          setNearby(here);
          if (here) {
            visitedRef.current.add(here.id);
            track('world.drive_arrived', { kind: here.kind, district: data.districtId });
          }
        }
        const stepTarget = stepEvent
          ? placeForStep(placesNow, stepEvent, visitedRef.current, [next.x, next.y])
          : null;
        if ((stepTarget?.id ?? null) !== lastTargetId) {
          lastTargetId = stepTarget?.id ?? null;
          setTarget(stepTarget);
        }
        if (now - lastRoad > 300) {
          lastRoad = now;
          const fix = onRoad(world, next.x, next.y);
          setRoadName(fix ? fix.seg.road.n || 'a side street' : null);
        }
        if (now - lastSave > 1000) {
          lastSave = now;
          savePosition(data.districtId, next);
        }
        if (now - lastPalette > 1000) {
          lastPalette = now;
          const pal = cityPalette(readThemeBg(canvas));
          if (pal.night !== paletteRef.current?.night) {
            paletteRef.current = pal;
            renderer.pal = pal;
            renderer.invalidate();
            minimap.invalidate();
          }
        }
        renderer.frame(ctx, view, dpr, {
          car: next,
          vehicles: vehiclesRef.current,
          places: placesNow,
          nearby: here,
          target: stepTarget,
          route: routeRef.current?.path ?? null,
          t: now,
          reducedMotion,
          roadName: null,
        });
        if (mctx && paletteRef.current)
          minimap.draw(mctx, paletteRef.current, next, placesNow, stepTarget);
        if (debug) {
          stats.frames++;
          stats.ms += performance.now() - f0;
          (window as unknown as { __drive?: unknown }).__drive = {
            frameMs: stats.ms / stats.frames,
            frames: stats.frames,
            bakes: renderer.stats.bakes,
            bakeMs: renderer.stats.bakeMs,
            vehicles: vehiclesRef.current.length,
          };
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (carRef.current) savePosition(data.districtId, carRef.current);
    };
  }, [phase, places, reducedMotion, data.districtId, data.story]);

  // taps on the canvas: a place (its building or near its door) → drive there; a road → go there
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const car = carRef.current;
    const canvas = canvasRef.current;
    const world = worldRef.current;
    const renderer = rendererRef.current;
    if (!car || !canvas || !world || !renderer) return;
    const r = canvas.getBoundingClientRect();
    const [wx, wy] = renderer.worldAt(
      car,
      { width: r.width, height: r.height },
      e.clientX - r.left,
      e.clientY - r.top
    );
    const hitBuilding = buildingAt(world, wx, wy);
    const place =
      places.find((p) => p.building === hitBuilding) ??
      places.find((p) => Math.hypot(p.door[0] - wx, p.door[1] - wy) < 16) ??
      null;
    if (place) driveTo(place);
    else if (nearestRoad(world, wx, wy, 30)) driveTo(null, [wx, wy]);
    canvas.focus();
  };

  const pad = (key: keyof Controls) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      padRef.current[key] = true;
      routeRef.current = null;
    },
    onPointerUp: () => {
      padRef.current[key] = false;
    },
    onPointerCancel: () => {
      padRef.current[key] = false;
    },
    onPointerLeave: () => {
      padRef.current[key] = false;
    },
  });

  const story = data.story;
  const showCard = nearby && dismissed !== nearby.id;

  return (
    <div>
      {story && (
        <div
          className="panel"
          style={{ padding: '10px 12px', marginBottom: 10 }}
          aria-live="polite"
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: 8,
            }}
          >
            <span style={{ fontWeight: 600, fontSize: 13 }}>{chapterTitle(story.chapter)}</span>
            <span className="level-pill">
              Chapter {story.chapter} · {story.done}/{story.total}
            </span>
          </div>
          {story.step ? (
            <>
              <p style={{ fontSize: 13, margin: '4px 0 0' }}>
                {story.step.title}
                {story.step.threshold > 1
                  ? ` · ${story.step.progress}/${story.step.threshold}`
                  : ''}
              </p>
              <p className="muted" style={{ fontSize: 12, margin: '2px 0 6px' }}>
                {stepHint(story.step.event)}
                {target ? ` — ${target.label}` : ''}
              </p>
              <div
                className="xp-bar-track"
                role="progressbar"
                aria-label={chapterTitle(story.chapter)}
                aria-valuemin={0}
                aria-valuemax={story.total}
                aria-valuenow={story.done}
              >
                <div className="xp-bar-fill" style={{ width: `${story.percent}%` }} />
              </div>
              {target && (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ marginTop: 8, width: '100%', padding: '6px 10px', fontSize: 13 }}
                  onClick={() => driveTo(target)}
                  disabled={driving || phase !== 'ready'}
                >
                  {driving ? 'Driving…' : `${DRIVE_COPY.go}: ${target.label}`}
                </button>
              )}
            </>
          ) : (
            <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
              {story.completed ? DRIVE_COPY.storyDone : DRIVE_COPY.storyDark}
            </p>
          )}
        </div>
      )}

      <div
        ref={wrapRef}
        style={{
          position: 'relative',
          height: 'clamp(340px, 64vh, 620px)',
          borderRadius: 14,
          overflow: 'hidden',
          border: '1px solid var(--border)',
          background: 'var(--bg)',
          touchAction: 'none',
        }}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`${meta.name} map: ${places.length} places. Your car: ${data.car.label}.`}
          tabIndex={0}
          onPointerDown={onPointerDown}
          style={{ display: 'block', outline: 'none', cursor: 'pointer' }}
        />

        {phase !== 'ready' && (
          <div
            className="empty-state"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <p>{phase === 'error' ? DRIVE_COPY.loadError : DRIVE_COPY.loading}</p>
          </div>
        )}

        {phase === 'ready' && (
          <div
            style={{
              position: 'absolute',
              top: 10,
              left: 10,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 6,
            }}
          >
            <span className="level-pill">{meta.name}</span>
            {roadName && <span className="level-pill">On {roadName}</span>}
          </div>
        )}

        <canvas
          ref={miniRef}
          aria-label="Minimap"
          style={{
            position: 'absolute',
            top: 10,
            right: 10,
            width: 112,
            height: 112,
            borderRadius: 10,
            border: '1px solid var(--border)',
            display: phase === 'ready' ? 'block' : 'none',
          }}
        />

        {showCard && nearby && (
          <div
            className="panel"
            role="dialog"
            aria-label={nearby.label}
            style={{
              position: 'absolute',
              left: 10,
              right: 10,
              bottom: 10,
              maxWidth: 440,
              margin: '0 auto',
              padding: '12px 14px',
            }}
          >
            <div style={{ fontWeight: 600 }}>{nearby.label}</div>
            {nearby.subtitle && (
              <p className="muted" style={{ fontSize: 12, margin: '2px 0 10px' }}>
                {nearby.subtitle}
              </p>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <Link
                href={nearby.href}
                className="btn-primary"
                style={{ flex: 1, width: 'auto', textAlign: 'center' }}
              >
                {nearby.action}
              </Link>
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: 1, width: 'auto' }}
                onClick={() => setDismissed(nearby.id)}
              >
                {DRIVE_COPY.keepDriving}
              </button>
            </div>
          </div>
        )}

        <div
          aria-label="Driving controls"
          style={{
            position: 'absolute',
            right: 10,
            bottom: showCard ? 118 : 10,
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 40px)',
            gridTemplateRows: 'repeat(2, 40px)',
            gap: 4,
            transition: 'bottom 160ms',
          }}
        >
          <span />
          <button
            type="button"
            className="btn-secondary"
            aria-label="Forward"
            style={padStyle}
            {...pad('up')}
          >
            ▲
          </button>
          <span />
          <button
            type="button"
            className="btn-secondary"
            aria-label="Left"
            style={padStyle}
            {...pad('left')}
          >
            ◀
          </button>
          <button
            type="button"
            className="btn-secondary"
            aria-label="Reverse"
            style={padStyle}
            {...pad('down')}
          >
            ▼
          </button>
          <button
            type="button"
            className="btn-secondary"
            aria-label="Right"
            style={padStyle}
            {...pad('right')}
          >
            ▶
          </button>
        </div>

        <div
          aria-label="Zoom"
          style={{
            position: 'absolute',
            left: 10,
            bottom: showCard ? 118 : 10,
            display: 'flex',
            gap: 4,
            transition: 'bottom 160ms',
          }}
        >
          <button
            type="button"
            className="btn-secondary"
            aria-label="Zoom out"
            style={padStyle}
            onClick={() => setZoom((z) => Math.max(0, z - 1))}
            disabled={zoom === 0}
          >
            −
          </button>
          <button
            type="button"
            className="btn-secondary"
            aria-label="Zoom in"
            style={padStyle}
            onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))}
            disabled={zoom === ZOOMS.length - 1}
          >
            +
          </button>
        </div>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
        {reducedMotion ? DRIVE_COPY.reducedMotion : DRIVE_COPY.controls}
        {attribution ? ` · Map data ${attribution}` : ''}
      </p>

      <div className="section-title">{DRIVE_COPY.places}</div>
      {phase === 'ready' ? (
        <div className="panel">
          {places.map((p) => (
            <Link
              key={p.id}
              href={p.href}
              className="toggle-row"
              style={{ textDecoration: 'none' }}
            >
              <span>
                <span style={{ display: 'block', fontWeight: 600 }}>{p.label}</span>
                {p.subtitle && (
                  <span className="muted" style={{ display: 'block', fontSize: 12 }}>
                    {p.subtitle}
                  </span>
                )}
              </span>
              <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                {p.action}
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <p>{phase === 'error' ? DRIVE_COPY.loadError : DRIVE_COPY.loading}</p>
        </div>
      )}
    </div>
  );
}

const padStyle: React.CSSProperties = {
  width: 40,
  height: 40,
  padding: 0,
  fontSize: 14,
  lineHeight: 1,
  userSelect: 'none',
};
