// Other collectors on the same streets (W16-08, D-122, behind `world_presence`): a Supabase
// Realtime Presence channel per district. Every driver on the map tracks a small, PII-free
// payload (handle, display name, car label, shape + paint, pose) at most once a second while
// moving, and reads everyone else's from the presence state; the map draws them as diecasts
// with a name over the roof, lists them with distance and bearing, and calls one out when it
// passes close by. Nothing is stored: a position is gone the moment the tab closes (D-115's
// "nothing server-side is a game state" still holds). The channel work is thin; the parsing and
// the send throttle are pure so they can be tested.
import { z } from 'zod';
import type { createClient } from '@/lib/supabase/client';
import { isShapeKey, type ShapeKey } from './gl/carShapes';

type Supabase = ReturnType<typeof createClient>;

/** What a driver tracks (short keys: it travels on every move). */
export const PresencePayload = z.object({
  h: z.string().min(1).max(40),
  n: z.string().min(1).max(60),
  c: z.string().max(80),
  s: z.string().refine(isShapeKey, 'shape'),
  p: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .nullable(),
  x: z.number().finite(),
  y: z.number().finite(),
  hd: z.number().finite(),
  v: z.number().finite(),
  t: z.number().finite(),
});
export type PresencePayload = z.infer<typeof PresencePayload>;

export interface Collector {
  id: string;
  handle: string;
  name: string;
  car: string;
  shape: ShapeKey;
  paint: string | null;
  x: number;
  y: number;
  heading: number;
  speed: number;
  /** When this pose was sent (sender's clock, ms). */
  at: number;
}

export interface Me {
  handle: string;
  name: string;
  car: string;
  shape: ShapeKey;
  paint: string | null;
}

export interface Pose {
  x: number;
  y: number;
  heading: number;
  speed: number;
}

/** Presence state → the other drivers (the viewer's own key skipped, bad payloads dropped). */
export function parsePresence(state: Record<string, unknown[]>, viewerId: string): Collector[] {
  const out: Collector[] = [];
  for (const [key, metas] of Object.entries(state)) {
    if (key === viewerId || !Array.isArray(metas) || metas.length === 0) continue;
    const r = PresencePayload.safeParse(metas[metas.length - 1]);
    if (!r.success) continue;
    const p = r.data;
    out.push({
      id: key,
      handle: p.h,
      name: p.n,
      car: p.c,
      shape: p.s as ShapeKey,
      paint: p.p,
      x: p.x,
      y: p.y,
      heading: p.hd,
      speed: p.v,
      at: p.t,
    });
  }
  return out;
}

export const SEND_EVERY_MS = 1000;
export const HEARTBEAT_MS = 10_000;

/** Whether a new pose is worth a track(): at most one a second while moving (a move is half a
 *  metre or a few degrees), one every ten seconds regardless. */
export function shouldSend(last: { pose: Pose; at: number } | null, pose: Pose, now: number) {
  if (!last) return true;
  if (now - last.at >= HEARTBEAT_MS) return true;
  if (now - last.at < SEND_EVERY_MS) return false;
  const moved =
    Math.hypot(pose.x - last.pose.x, pose.y - last.pose.y) > 0.5 ||
    Math.abs(pose.heading - last.pose.heading) > 0.05 ||
    Math.abs(pose.speed - last.pose.speed) > 1;
  return moved;
}

export interface DrivePresence {
  update(pose: Pose): void;
  leave(): void;
}

/** Join the district's channel. `onOthers` fires with the full list on every sync. */
export function joinDrivePresence(
  supabase: Supabase,
  districtId: string,
  viewerId: string,
  me: Me,
  onOthers: (others: Collector[]) => void
): DrivePresence {
  const channel = supabase.channel(`world-drive-${districtId}`, {
    config: { presence: { key: viewerId } },
  });
  let subscribed = false;
  let last: { pose: Pose; at: number } | null = null;
  let pending: Pose | null = null;
  const send = (pose: Pose) => {
    last = { pose, at: Date.now() };
    const payload: PresencePayload = {
      h: me.handle,
      n: me.name,
      c: me.car,
      s: me.shape,
      p: me.paint,
      x: Math.round(pose.x * 10) / 10,
      y: Math.round(pose.y * 10) / 10,
      hd: Math.round(pose.heading * 100) / 100,
      v: Math.round(pose.speed * 10) / 10,
      t: Date.now(),
    };
    void channel.track(payload);
  };
  channel
    .on('presence', { event: 'sync' }, () => {
      onOthers(parsePresence(channel.presenceState() as Record<string, unknown[]>, viewerId));
    })
    .subscribe((status) => {
      subscribed = status === 'SUBSCRIBED';
      if (subscribed && pending) send(pending);
    });
  return {
    update(pose) {
      pending = pose;
      if (!subscribed || document.visibilityState === 'hidden') return;
      if (shouldSend(last, pose, Date.now())) send(pose);
    },
    leave() {
      void channel.untrack();
      void supabase.removeChannel(channel);
    },
  };
}
