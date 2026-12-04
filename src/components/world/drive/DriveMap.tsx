'use client';

// The drive map (MV-W13-03/04, F-29, D-115 / D-117 proposed): a canvas town you drive your car
// around; every place is a deep link into a screen that already exists, and the story's current
// step points at one of them. Composed around the prototype's pieces for everything that is not
// the canvas itself: `panel`, `btn-primary` / `btn-secondary`, `level-pill`, `muted`, the F-13
// progress bar (D-027 rule 12 / D-086). The engine (engine.ts) and the painter (render.ts) are
// pure; this file owns input, the frame loop and the HUD.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import {
  arrivedAt,
  autopilot,
  centre,
  findPath,
  parseTown,
  placeForStep,
  placeTown,
  spawn,
  stepCar,
  targetForTap,
  type Car,
  type Controls,
  type MeetupInput,
  type NeighbourInput,
  type Place,
} from './engine';
import { drawScene, readPalette, tileAt, type Palette } from './render';
import { DRIVE_COPY, chapterTitle, stepHint } from '../story/copy';

/** What the server page hands the map (PII-free: names, handles, levels, titles). */
export interface DriveWorldData {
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

const POS_KEY = 'dc.drive.pos';
const IDLE: Controls = { up: false, down: false, left: false, right: false };

function loadPosition(): Pick<Car, 'x' | 'y' | 'heading'> | null {
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { x?: unknown; y?: unknown; heading?: unknown };
    if (typeof v.x !== 'number' || typeof v.y !== 'number' || typeof v.heading !== 'number')
      return null;
    return { x: v.x, y: v.y, heading: v.heading };
  } catch {
    return null;
  }
}

function savePosition(car: Car) {
  try {
    localStorage.setItem(POS_KEY, JSON.stringify({ x: car.x, y: car.y, heading: car.heading }));
  } catch {
    /* private mode, quota: the next visit simply starts at home */
  }
}

export default function DriveMap({ data }: { data: DriveWorldData }) {
  const router = useRouter();
  const map = useMemo(() => parseTown(), []);
  const places = useMemo(
    () =>
      placeTown(map, {
        home: data.home,
        neighbours: data.neighbours,
        meetups: data.meetups,
        flags: data.flags,
        hrefSuffix: data.hrefSuffix,
      }),
    [map, data]
  );

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const carRef = useRef<Car | null>(null);
  const controlsRef = useRef<Controls>({ ...IDLE });
  const padRef = useRef<Controls>({ ...IDLE });
  const routeRef = useRef<{ path: Array<{ x: number; y: number }>; index: number } | null>(null);
  const paletteRef = useRef<Palette | null>(null);
  const visitedRef = useRef<Set<string>>(new Set());
  const [nearby, setNearby] = useState<Place | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(
    () =>
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const [driving, setDriving] = useState(false);

  const target = useMemo(
    () => (data.story?.step ? placeForStep(places, data.story.step.event) : null),
    [places, data.story]
  );

  /** Route the car to a place's door (or teleport under reduced motion). */
  const driveTo = useCallback(
    (place: Place | null, tile?: { x: number; y: number }) => {
      const car = carRef.current;
      if (!car) return;
      const dest = place ? place.plot.door : tile;
      if (!dest) return;
      if (place) visitedRef.current.add(place.id);
      if (reducedMotion) {
        carRef.current = { ...centre(dest), heading: car.heading, speed: 0 };
        routeRef.current = null;
        setDismissed(null);
        return;
      }
      const path = findPath(map, { x: Math.floor(car.x), y: Math.floor(car.y) }, dest);
      if (!path) return;
      routeRef.current = { path, index: 0 };
      setDismissed(null);
      setDriving(true);
    },
    [map, reducedMotion]
  );

  // reduced motion
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // spawn
  useEffect(() => {
    const start = spawn(places, map);
    const saved = loadPosition();
    const onRoad = saved && map.tiles[Math.floor(saved.y)]?.[Math.floor(saved.x)] === 'road';
    carRef.current = onRoad && saved ? { ...saved, speed: 0 } : start;
    // only run on mount; places are stable for the page's life
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  // the frame loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let last = performance.now();
    let lastSave = last;
    let lastPalette = 0;
    let lastNearbyId: string | null = null;
    let view = { width: 0, height: 0 };
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = wrap.getBoundingClientRect();
      view = { width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)) };
      canvas.width = view.width * dpr;
      canvas.height = view.height * dpr;
      canvas.style.width = `${view.width}px`;
      canvas.style.height = `${view.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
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
        const next = stepCar(map, car, controls, dt);
        carRef.current = next;
        const here = routeRef.current ? null : arrivedAt(places, next);
        const hereId = here?.id ?? null;
        if (hereId !== lastNearbyId) {
          lastNearbyId = hereId;
          setNearby(here);
          if (here) {
            visitedRef.current.add(here.id);
            track('world.drive_arrived', { kind: here.kind });
          }
        }
        if (now - lastSave > 1000) {
          lastSave = now;
          savePosition(next);
        }
        if (!paletteRef.current || now - lastPalette > 1000) {
          paletteRef.current = readPalette(canvas);
          lastPalette = now;
        }
        drawScene(
          ctx,
          view,
          {
            map,
            places,
            car: next,
            nearby: here,
            target,
            path: routeRef.current?.path ?? null,
            t: now,
            reducedMotion,
          },
          paletteRef.current
        );
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (carRef.current) savePosition(carRef.current);
    };
  }, [map, places, target, reducedMotion]);

  // taps on the canvas
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const car = carRef.current;
    const canvas = canvasRef.current;
    if (!car || !canvas) return;
    const r = canvas.getBoundingClientRect();
    const tile = tileAt(
      map,
      car,
      { width: r.width, height: r.height },
      e.clientX - r.left,
      e.clientY - r.top
    );
    const hit = targetForTap(map, places, tile.x, tile.y);
    if (!hit) return;
    driveTo(hit.place, hit.tile);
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
                  disabled={driving}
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
          height: 'clamp(320px, 62vh, 540px)',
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
          aria-label={`Town map: ${places.length} places. Your car: ${data.car.label}.`}
          tabIndex={0}
          onPointerDown={onPointerDown}
          style={{ display: 'block', outline: 'none', cursor: 'pointer' }}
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
              maxWidth: 420,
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
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
        {reducedMotion ? DRIVE_COPY.reducedMotion : DRIVE_COPY.controls}
      </p>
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
