'use client';

// The drive map (MV-W14 / MV-W15, F-29, D-115 / D-118 / D-119): a real district (OpenStreetMap,
// metres) you drive your car around — by default from a chase camera in 3D (raw WebGL, gl/*),
// with the 2.5D painted map (city/render.ts) one key away (M). Every place is a real building
// that deep-links into a screen that already exists, and the story's current step points at one
// of them. Everything around the canvases is the prototype's pieces (`panel`, `btn-*`,
// `level-pill`, `muted`, the F-13 progress bar — D-027 rule 12 / D-086). The city engine (city/*)
// and the mesh builders (gl/*) are pure; this file owns loading, input, the frame loop and the HUD.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TurnIcon } from '@/components/icons';
import { track } from '@/lib/analytics';
import { districtMeta } from './city/districts';
import { dist, rng } from './city/geom';
import { loadWorld } from './city/load';
import {
  buildNotables,
  formatDistance,
  nearbyOf,
  planRoute,
  progressOn,
  remainingPath,
  replan,
  type NavRoute,
  type NearbyItem,
  type NotableIndex,
  type NotableKind,
  type TurnDir,
} from './city/nav';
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
  blocked,
  buildingAt,
  nearestRoad,
  onRoad,
  routeBetween,
  stepCar,
  type Car,
  type Controls,
  type World,
} from './city/world';
import {
  chaseGoal,
  forwardOf,
  markerMesh,
  routeMesh,
  smoothCamera,
  vehicleMesh,
  viewProjection,
  type ChaseCamera,
} from './gl/camera';
import { carLook, diecastMesh, type CarLook } from './gl/carModel';
import { buildCity, palette3D, type Palette3D } from './gl/city3d';
import { DAY_LIGHT, NIGHT_LIGHT } from './gl/lighting';
import { groundHit, mat4Invert, mat4TransformPoint } from './gl/mat';
import { MeshBuffer } from './gl/mesh';
import { GLRenderer, type StaticTile } from './gl/renderer';
import { DRIVE_COPY, NAV_COPY, chapterTitle, stepHint } from '../story/copy';
import type { BodyStyle } from './carSpec';

/** What the server page hands the map (PII-free: names, handles, levels, titles). */
export interface DriveWorldData {
  districtId: string;
  viewerId: string;
  home: { name: string; level: number };
  /** The featured diecast: its name, and how the 3D model is styled (carSpec.ts). */
  car: { label: string; style: BodyStyle; paint: string | null };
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

type ViewMode = 'drive' | 'map';

/** The turn banner (W16): what the HUD shows while a route is set. */
interface NavHud {
  dir: TurnDir | 'arrive';
  /** "80 m" to the next turn, or to the destination when the road runs straight there. */
  distance: string;
  primary: string;
  secondary: string;
  /** Off-route line, when the car has left the way. */
  status: string | null;
  status2: string | null;
}

interface AlongItem {
  id: string;
  label: string;
  inM: number;
  side: 'left' | 'right';
  kind: NotableKind;
}

/** Live guidance state (refs, not React state: it changes every frame). */
interface Guidance {
  route: NavRoute;
  /** Set by the story step rather than the driver: a new step re-targets it. */
  auto: boolean;
  offSince: number | null;
  lastPlan: number;
  /** The last re-plan failed because the car is off the road network. */
  noRoad: boolean;
  /** The route segment the car was last on (progress stays monotonic along the way). */
  segment: number;
}

/** How long off the way before re-planning, and the gap between attempts (ms). */
const REROUTE_AFTER_MS = 900;
const REROUTE_EVERY_MS = 1500;
/** Labels float over notables this close (metres). */
const LABEL_RANGE = 170;

const IDLE: Controls = { up: false, down: false, left: false, right: false };
const ZOOMS = [1.4, 2.0, 2.8] as const;
const MODE_KEY = 'dc.drive.view';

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

function loadMode(): ViewMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'map' ? 'map' : 'drive';
  } catch {
    return 'drive';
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
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<World | null>(null);
  const rendererRef = useRef<CityRenderer | null>(null);
  const glRef = useRef<GLRenderer | null>(null);
  const tilesRef = useRef<StaticTile[] | null>(null);
  const pal3dRef = useRef<Palette3D | null>(null);
  const camRef = useRef<ChaseCamera | null>(null);
  const dynRef = useRef<MeshBuffer>(new MeshBuffer(1 << 13));
  const minimapRef = useRef<Minimap | null>(null);
  const carRef = useRef<Car | null>(null);
  const controlsRef = useRef<Controls>({ ...IDLE });
  const padRef = useRef<Controls>({ ...IDLE });
  const routeRef = useRef<{ path: Point[]; index: number } | null>(null);
  const vehiclesRef = useRef<Vehicle[]>([]);
  const visitedRef = useRef<Set<string>>(new Set());
  const paletteRef = useRef<CityPalette | null>(null);
  const modeRef = useRef<ViewMode>('drive');
  const lastVpRef = useRef<Float32Array | null>(null);
  const notablesRef = useRef<NotableIndex | null>(null);
  const navRef = useRef<Guidance | null>(null);
  /** The step target the driver ended guidance for: not re-offered until the step changes. */
  const skipAutoRef = useRef<string | null>(null);
  const announcedRef = useRef<Set<string>>(new Set());
  const labelsRef = useRef<HTMLDivElement>(null);
  const labelPoolRef = useRef<HTMLSpanElement[]>([]);
  const lookRef = useRef<CarLook | null>(null);
  const odometerRef = useRef(0);

  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [mode, setModeState] = useState<ViewMode>(() =>
    typeof window !== 'undefined' ? loadMode() : 'drive'
  );
  const [glFailed, setGlFailed] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [nearby, setNearby] = useState<Place | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [driving, setDriving] = useState(false);
  const [roadName, setRoadName] = useState<string | null>(null);
  const [target, setTarget] = useState<Place | null>(null);
  const [attribution, setAttribution] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [navHud, setNavHud] = useState<NavHud | null>(null);
  const [alongWay, setAlongWay] = useState<AlongItem[]>([]);
  const [nearbyList, setNearbyList] = useState<NearbyItem[]>([]);
  const [passing, setPassing] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(
    () =>
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  const setMode = useCallback((m: ViewMode) => {
    modeRef.current = m;
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    modeRef.current = glFailed ? 'map' : mode;
  }, [mode, glFailed]);

  // reduced motion
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // load the district, place the places, spawn the car + traffic, build the 3D city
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
        notablesRef.current = buildNotables(world, ps, (id) => meta.landmarks[id]?.n);
        const home = ps.find((p) => p.kind === 'home');
        const saved = loadPosition(data.districtId);
        const ok = saved && !blocked(world, saved.x, saved.y, saved.heading);
        let car: Car;
        if (ok && saved) car = { ...saved, speed: 0 };
        else {
          const at = home?.door ?? meta.spawn;
          car = { x: at[0], y: at[1], heading: headingAlong(world, at, 0), speed: 0 };
        }
        carRef.current = car;
        camRef.current = chaseGoal(car);
        const phone = (wrapRef.current?.clientWidth ?? 800) < 600;
        vehiclesRef.current = spawnVehicles(world, [car.x, car.y], phone ? 22 : 40, 7);
        const canvas = canvasRef.current;
        const pal = cityPalette(canvas ? readThemeBg(canvas) : 'light');
        paletteRef.current = pal;
        rendererRef.current = new CityRenderer(world, pal, ZOOMS[1]);
        minimapRef.current = new Minimap(world, 112);
        pal3dRef.current = palette3D(pal);
        tilesRef.current = buildCity(world, pal3dRef.current);
        lookRef.current = carLook(data.car.style, data.car.paint ?? pal.playerCar, pal.night);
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

  /** Set the guidance line to a destination (the HUD, the ribbon, the minimap). */
  const guide = useCallback(
    (dest: Point, label: string, placeId: string | null, auto: boolean): boolean => {
      const car = carRef.current;
      const world = worldRef.current;
      if (!car || !world) return false;
      const route = planRoute(
        world,
        [car.x, car.y],
        dest,
        label,
        placeId,
        notablesRef.current?.all ?? []
      );
      if (!route) return false;
      navRef.current = {
        route,
        auto,
        offSince: null,
        lastPlan: performance.now(),
        noRoad: false,
        segment: -1,
      };
      announcedRef.current = new Set();
      skipAutoRef.current = null;
      return true;
    },
    []
  );

  const endGuidance = useCallback(() => {
    const nav = navRef.current;
    if (nav?.auto) skipAutoRef.current = nav.route.placeId;
    navRef.current = null;
    routeRef.current = null;
    setDriving(false);
    setNavHud(null);
    setAlongWay([]);
    setPassing(null);
  }, []);

  /** Route the car to a place's door or a road point (teleport under reduced motion). */
  const driveTo = useCallback(
    (place: Place | null, point?: Point) => {
      const car = carRef.current;
      const world = worldRef.current;
      if (!car || !world) return;
      const dest = place ? place.door : point;
      if (!dest) return;
      if (reducedMotion) {
        carRef.current = {
          x: dest[0],
          y: dest[1],
          heading: headingAlong(world, dest, car.heading),
          speed: 0,
        };
        camRef.current = chaseGoal(carRef.current);
        routeRef.current = null;
        navRef.current = null;
        setNavHud(null);
        setAlongWay([]);
        setDismissed(null);
        return;
      }
      const path = routeBetween(world, [car.x, car.y], dest);
      if (!path) return;
      routeRef.current = { path, index: 0 };
      guide(dest, place ? place.label : 'the spot you tapped', place?.id ?? null, false);
      setDismissed(null);
      setDriving(true);
    },
    [reducedMotion, guide]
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
      } else if (e.code === 'KeyM' && !glFailed) {
        setMode(modeRef.current === 'drive' ? 'map' : 'drive');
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
  }, [nearby, router, setMode, glFailed]);

  // zoom (map view)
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
    const glCanvas = glCanvasRef.current;
    const wrap = wrapRef.current;
    const mini = miniRef.current;
    const world = worldRef.current;
    const renderer = rendererRef.current;
    const minimap = minimapRef.current;
    if (!canvas || !glCanvas || !wrap || !world || !renderer || !minimap) return;
    const ctx = canvas.getContext('2d');
    const mctx = mini?.getContext('2d') ?? null;
    if (!ctx) return;
    // WebGL: created once; if it fails, the map view carries on
    if (!glRef.current && !glFailed) {
      try {
        const gl = new GLRenderer(glCanvas);
        gl.setStatic(tilesRef.current ?? []);
        glRef.current = gl;
      } catch {
        // WebGL unavailable (old device, blocked context): the painted map carries on
        void Promise.resolve().then(() => setGlFailed(true));
      }
    }
    let raf = 0;
    let last = performance.now();
    let lastSave = last;
    let lastPalette = 0;
    let lastRoad = 0;
    let lastNearbyId: string | null = null;
    let lastTargetId: string | null = null;
    let lastHud = 0;
    let hudKey = '';
    let lastNearbyList = 0;
    let nearbyKey = '';
    let passingUntil = 0;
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
      glRef.current?.resize(view.width, view.height, Math.min(1.5, dpr));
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
        odometerRef.current += next.speed * dt;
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
        // the story's current destination is always on the HUD unless the driver is going
        // somewhere else or ended it
        const navNow = navRef.current;
        if (
          stepTarget &&
          (!navNow || (navNow.auto && navNow.route.placeId !== stepTarget.id)) &&
          skipAutoRef.current !== stepTarget.id
        )
          guide(stepTarget.door, stepTarget.label, stepTarget.id, true);

        // guidance: progress, detours, the banner, what you pass
        let navPath: Point[] | null = null;
        const nav = navRef.current;
        const notables = notablesRef.current;
        if (nav) {
          const dest = nav.route.dest;
          const arrived = nav.route.placeId
            ? here?.id === nav.route.placeId
            : dist(next.x, next.y, dest[0], dest[1]) < 9 && Math.abs(next.speed) < 2.5;
          if (arrived) {
            navRef.current = null;
            hudKey = '';
            setNavHud(null);
            setAlongWay([]);
            setPassing(null);
          } else {
            let prog = progressOn(nav.route, next, nav.segment);
            if (prog.offRoute) {
              if (nav.offSince === null) nav.offSince = now;
              else if (
                now - nav.offSince > REROUTE_AFTER_MS &&
                now - nav.lastPlan > REROUTE_EVERY_MS
              ) {
                nav.lastPlan = now;
                const fresh = replan(world, nav.route, next, notables?.all ?? []);
                if (fresh) {
                  nav.route = fresh;
                  nav.offSince = null;
                  nav.noRoad = false;
                  nav.segment = -1;
                  prog = progressOn(fresh, next);
                  track('world.drive_rerouted', { district: data.districtId });
                } else nav.noRoad = true;
              }
            } else {
              nav.offSince = null;
              nav.noRoad = false;
            }
            nav.segment = prog.segment;
            navPath = remainingPath(nav.route, prog, next);
            if (now - lastHud > 250) {
              lastHud = now;
              const turn = prog.nextTurn;
              const hud: NavHud = {
                dir: turn ? turn.dir : 'arrive',
                distance: formatDistance(turn ? turn.inM : prog.remaining),
                primary: turn
                  ? NAV_COPY.turn(turn.dir, turn.road)
                  : NAV_COPY.arriveAhead(nav.route.destLabel),
                secondary: NAV_COPY.toDest(formatDistance(prog.remaining), nav.route.destLabel),
                status: prog.offRoute ? NAV_COPY.offRoute(formatDistance(prog.offBy)) : null,
                status2: prog.offRoute ? (nav.noRoad ? NAV_COPY.noRoad : NAV_COPY.rerouting) : null,
              };
              const along: AlongItem[] = [];
              for (const w of nav.route.waypoints) {
                if (w.at < prog.along - 5) continue;
                along.push({
                  id: w.id,
                  label: w.label,
                  inM: w.at - prog.along,
                  side: w.side,
                  kind: w.kind,
                });
                if (along.length === 4) break;
              }
              const key = `${hud.dir}|${hud.distance}|${hud.primary}|${hud.secondary}|${hud.status}|${hud.status2}|${along.map((a) => `${a.id}:${Math.round(a.inM / 10)}`).join(',')}`;
              if (key !== hudKey) {
                hudKey = key;
                setNavHud(hud);
                setAlongWay(along);
              }
            }
            if (prog.offBy < 45) {
              for (const w of nav.route.waypoints) {
                if (w.at > prog.along + 12) break;
                if (w.at < prog.along - 30 || announcedRef.current.has(w.id)) continue;
                announcedRef.current.add(w.id);
                passingUntil = now + 3500;
                setPassing(NAV_COPY.passing(w.label));
                break;
              }
            }
          }
        }
        if (passingUntil && now > passingUntil) {
          passingUntil = 0;
          setPassing(null);
        }
        // what is around: places first, then landmarks, with distance and bearing
        if (notables && now - lastNearbyList > 600) {
          lastNearbyList = now;
          const list = nearbyOf(notables, next, 450, 5, here?.id ?? null);
          const key = list
            .map((i) => `${i.notable.id}:${Math.round(i.distance / 10)}:${i.bearing}`)
            .join(',');
          if (key !== nearbyKey) {
            nearbyKey = key;
            setNearbyList(list);
          }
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
            pal3dRef.current = palette3D(pal);
            tilesRef.current = buildCity(world, pal3dRef.current);
            glRef.current?.setStatic(tilesRef.current);
            lookRef.current = carLook(data.car.style, data.car.paint ?? pal.playerCar, pal.night);
          }
        }
        const pal3d = pal3dRef.current;
        const gl = glRef.current;
        if (modeRef.current === 'drive' && gl && pal3d) {
          canvas.style.visibility = 'hidden';
          glCanvas.style.visibility = 'visible';
          const goal = chaseGoal(next);
          if (buildingAt(world, goal.eye[0], goal.eye[2])) {
            // the camera would be inside a building: come in close, then look from above
            const fx = Math.cos(next.heading);
            const fz = Math.sin(next.heading);
            let placed = false;
            for (const back of [7, 4.5, 2.5]) {
              const ex = next.x - fx * back;
              const ez = next.y - fz * back;
              if (!buildingAt(world, ex, ez)) {
                goal.eye = [ex, 3.2 + (7 - back) * 0.4, ez];
                placed = true;
                break;
              }
            }
            if (!placed) goal.eye = [next.x - fx * 1.5, 9, next.y - fz * 1.5];
          }
          const cam = smoothCamera(camRef.current ?? goal, goal, dt);
          camRef.current = cam;
          const vp = viewProjection(cam, gl.aspect);
          lastVpRef.current = vp;
          const dyn = dynRef.current;
          dyn.reset();
          const look = lookRef.current;
          const under = onRoad(world, next.x, next.y) ? pal3d.asphalt : pal3d.ground;
          if (look)
            diecastMesh(
              dyn,
              next,
              look,
              [under[0] * 0.55, under[1] * 0.55, under[2] * 0.55],
              odometerRef.current
            );
          for (const v of vehiclesRef.current) {
            if (Math.hypot(v.x - next.x, v.y - next.y) > 420) continue;
            vehicleMesh(dyn, v, pal3d);
          }
          if (stepTarget)
            markerMesh(
              dyn,
              stepTarget.door[0],
              stepTarget.door[1],
              now,
              pal3d.kerbYellow,
              reducedMotion
            );
          if (here) markerMesh(dyn, here.door[0], here.door[1], now, pal3d.playerCabin, true);
          if (navPath) routeMesh(dyn, navPath, pal3d.navRoute, now, reducedMotion);
          const light = pal3d.night ? NIGHT_LIGHT : DAY_LIGHT;
          gl.viewDistance = light.fogFar + 90;
          const drawn = gl.frame(vp, cam.eye, forwardOf(cam), light, dyn.slice(), dyn.count);
          if (notables)
            placeLabels(labelsRef.current, labelPoolRef.current, notables, next, vp, view);
          if (debug)
            (window as unknown as { __gl?: unknown }).__gl = {
              drawn,
              cam,
              car: next,
              aspect: gl.aspect,
            };
        } else {
          canvas.style.visibility = 'visible';
          glCanvas.style.visibility = 'hidden';
          for (const el of labelPoolRef.current) el.style.display = 'none';
          renderer.frame(ctx, view, dpr, {
            car: next,
            vehicles: vehiclesRef.current,
            places: placesNow,
            nearby: here,
            target: stepTarget,
            route: navPath ?? routeRef.current?.path ?? null,
            t: now,
            reducedMotion,
            roadName: null,
          });
        }
        if (mctx && paletteRef.current)
          minimap.draw(mctx, paletteRef.current, next, placesNow, stepTarget, navPath);
        if (debug) {
          stats.frames++;
          stats.ms += performance.now() - f0;
          (window as unknown as { __drive?: unknown }).__drive = {
            frameMs: stats.ms / stats.frames,
            frames: stats.frames,
            mode: modeRef.current,
            tiles: tilesRef.current?.length ?? 0,
            vehicles: vehiclesRef.current.length,
            notables: notablesRef.current?.all.length ?? null,
            stepTarget: stepTarget?.id ?? null,
            skipAuto: skipAutoRef.current,
            nav: navRef.current
              ? {
                  dest: navRef.current.route.destLabel,
                  total: navRef.current.route.total,
                  turns: navRef.current.route.turns.length,
                  waypoints: navRef.current.route.waypoints.length,
                  offSince: navRef.current.offSince,
                  noRoad: navRef.current.noRoad,
                }
              : null,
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
  }, [
    phase,
    places,
    reducedMotion,
    data.districtId,
    data.story,
    data.car.style,
    data.car.paint,
    glFailed,
    guide,
  ]);

  // dispose WebGL on unmount
  useEffect(
    () => () => {
      glRef.current?.dispose();
      glRef.current = null;
    },
    []
  );

  /** A tap: a place (its building or near its door) → drive there; a road → go there. */
  const tapWorld = (wx: number, wy: number) => {
    const world = worldRef.current;
    if (!world) return;
    const hitBuilding = buildingAt(world, wx, wy);
    const place =
      places.find((p) => p.building === hitBuilding) ??
      places.find((p) => Math.hypot(p.door[0] - wx, p.door[1] - wy) < 16) ??
      null;
    if (place) driveTo(place);
    else if (nearestRoad(world, wx, wy, 30)) driveTo(null, [wx, wy]);
  };

  const onMapPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const car = carRef.current;
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!car || !canvas || !renderer) return;
    const r = canvas.getBoundingClientRect();
    const [wx, wy] = renderer.worldAt(
      car,
      { width: r.width, height: r.height },
      e.clientX - r.left,
      e.clientY - r.top
    );
    tapWorld(wx, wy);
    canvas.focus();
  };

  const onDrivePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = glCanvasRef.current;
    const vp = lastVpRef.current;
    if (!canvas || !vp) return;
    const r = canvas.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = 1 - ((e.clientY - r.top) / r.height) * 2;
    const inv = mat4Invert(vp);
    if (!inv) return;
    const hit = groundHit(inv, nx, ny);
    if (hit) tapWorld(hit[0], hit[1]);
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
  const driveView = mode === 'drive' && !glFailed;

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
          ref={glCanvasRef}
          role="img"
          aria-label={`${meta.name}, drive view: ${places.length} places. Your car: ${data.car.label}.`}
          tabIndex={0}
          onPointerDown={onDrivePointerDown}
          style={{
            display: 'block',
            position: 'absolute',
            inset: 0,
            outline: 'none',
            cursor: 'pointer',
          }}
        />
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`${meta.name} map: ${places.length} places. Your car: ${data.car.label}.`}
          tabIndex={0}
          onPointerDown={onMapPointerDown}
          style={{
            display: 'block',
            position: 'absolute',
            inset: 0,
            outline: 'none',
            cursor: 'pointer',
          }}
        />

        <div
          ref={labelsRef}
          aria-hidden
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}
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
            {navHud && (
              <div
                className="panel"
                role="status"
                aria-label="Directions"
                style={{
                  padding: '8px 10px',
                  maxWidth: 'min(260px, calc(100vw - 170px))',
                  display: 'flex',
                  gap: 8,
                  alignItems: 'flex-start',
                }}
              >
                <TurnIcon turn={navHud.dir} size={30} style={{ flex: 'none', marginTop: 2 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 15, lineHeight: 1.1 }}>
                    {navHud.distance}
                  </div>
                  <div style={{ fontSize: 12, lineHeight: 1.25 }}>{navHud.primary}</div>
                  <div className="muted" style={{ fontSize: 11, lineHeight: 1.25 }}>
                    {navHud.secondary}
                  </div>
                  {navHud.status && (
                    <div style={{ fontSize: 11, lineHeight: 1.25, color: 'var(--orange)' }}>
                      {navHud.status}
                      {navHud.status2 ? ` · ${navHud.status2}` : ''}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={endGuidance}
                  style={{ padding: '2px 8px', fontSize: 11, width: 'auto', flex: 'none' }}
                >
                  {DRIVE_COPY.endRoute}
                </button>
              </div>
            )}
            <span className="level-pill">{meta.name}</span>
            {roadName && <span className="level-pill">On {roadName}</span>}
            {!glFailed && (
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '4px 10px', fontSize: 12, width: 'auto' }}
                onClick={() => setMode(driveView ? 'map' : 'drive')}
                aria-pressed={!driveView}
              >
                {driveView ? DRIVE_COPY.toMap : DRIVE_COPY.toDrive}
              </button>
            )}
          </div>
        )}

        {passing && (
          <span
            className="level-pill"
            aria-live="polite"
            style={{
              position: 'absolute',
              left: 10,
              bottom: showCard ? 118 : driveView ? 10 : 56,
              transition: 'bottom 160ms',
            }}
          >
            {passing}
          </span>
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

        {!driveView && (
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
        )}
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
        {reducedMotion ? DRIVE_COPY.reducedMotion : DRIVE_COPY.controls}
        {attribution ? ` · Map data ${attribution}` : ''}
      </p>

      {navHud && alongWay.length > 0 && (
        <>
          <div className="section-title">{DRIVE_COPY.alongTheWay}</div>
          <div className="panel">
            {alongWay.map((a) => (
              <div key={a.id} className="toggle-row">
                <span style={{ fontWeight: a.kind === 'place' ? 600 : 500 }}>{a.label}</span>
                <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                  {formatDistance(a.inM)} · {NAV_COPY.side(a.side)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {phase === 'ready' && (
        <>
          <div className="section-title">{DRIVE_COPY.nearby}</div>
          {nearbyList.length ? (
            <div className="panel">
              {nearbyList.map((i) =>
                i.notable.place ? (
                  <Link
                    key={i.notable.id}
                    href={i.notable.place.href}
                    className="toggle-row"
                    style={{ textDecoration: 'none' }}
                  >
                    <span style={{ fontWeight: 600 }}>{i.notable.label}</span>
                    <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                      {formatDistance(i.distance)} · {NAV_COPY.bearing(i.bearing)}
                    </span>
                  </Link>
                ) : (
                  <div key={i.notable.id} className="toggle-row">
                    <span>{i.notable.label}</span>
                    <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                      {formatDistance(i.distance)} · {NAV_COPY.bearing(i.bearing)}
                    </span>
                  </div>
                )
              )}
            </div>
          ) : (
            <p className="muted" style={{ fontSize: 12 }}>
              {DRIVE_COPY.nothingNearby}
            </p>
          )}
        </>
      )}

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

/** Float a name over each notable in view (W16): projected through the frame's view-projection,
 *  nearest first, never overlapping, dimmer with distance. A small pool of spans is reused —
 *  this runs every frame, so no React here. */
function placeLabels(
  layer: HTMLDivElement | null,
  pool: HTMLSpanElement[],
  notables: NotableIndex,
  car: Car,
  vp: Float32Array,
  view: { width: number; height: number }
): void {
  if (!layer) return;
  const cands: Array<{ n: NotableIndex['all'][number]; d: number }> = [];
  for (const n of notables.hash.query(
    car.x - LABEL_RANGE,
    car.y - LABEL_RANGE,
    car.x + LABEL_RANGE,
    car.y + LABEL_RANGE
  )) {
    const d = dist(car.x, car.y, n.x, n.y);
    if (d <= LABEL_RANGE) cands.push({ n, d });
  }
  cands.sort((a, b) => a.d - b.d);
  const placed: Array<[number, number]> = [];
  let used = 0;
  for (const { n, d } of cands) {
    if (used >= 7) break;
    // behind the camera: w ≤ 0
    const w = vp[3]! * n.x + vp[7]! * n.h + vp[11]! * n.y + vp[15]!;
    if (w <= 0.5) continue;
    const p = mat4TransformPoint(vp, [n.x, n.h, n.y]);
    if (p[0] < -1.05 || p[0] > 1.05 || p[1] < -1 || p[1] > 1.1) continue;
    const sx = ((p[0] + 1) / 2) * view.width;
    const sy = ((1 - p[1]) / 2) * view.height;
    if (placed.some(([px, py]) => Math.abs(px - sx) < 96 && Math.abs(py - sy) < 26)) continue;
    placed.push([sx, sy]);
    let el = pool[used];
    if (!el) {
      el = document.createElement('span');
      el.className = 'level-pill';
      el.style.position = 'absolute';
      el.style.left = '0';
      el.style.top = '0';
      el.style.whiteSpace = 'nowrap';
      el.style.maxWidth = '170px';
      el.style.overflow = 'hidden';
      el.style.textOverflow = 'ellipsis';
      el.style.fontSize = '11px';
      el.style.willChange = 'transform';
      layer.appendChild(el);
      pool.push(el);
    }
    if (el.textContent !== n.label) el.textContent = n.label;
    el.style.fontWeight = n.kind === 'place' ? '600' : '500';
    el.style.opacity = d > 120 ? '0.6' : '0.92';
    el.style.transform = `translate(-50%, -100%) translate(${sx.toFixed(0)}px, ${sy.toFixed(0)}px)`;
    el.style.display = 'inline-block';
    used++;
  }
  for (let i = used; i < pool.length; i++) pool[i]!.style.display = 'none';
}

const padStyle: React.CSSProperties = {
  width: 40,
  height: 40,
  padding: 0,
  fontSize: 14,
  lineHeight: 1,
  userSelect: 'none',
};
