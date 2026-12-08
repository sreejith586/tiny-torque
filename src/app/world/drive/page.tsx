import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isFlagEnabled } from '@/domain/flags';
import { getProfile } from '@/domain/identity';
import { listMeetups, type MeetupListItem } from '@/domain/meetups';
import { getStory, type StoryView } from '@/domain/quests';
import { listOpenGarages, type WorldOpenGarageRow } from '@/domain/world';
import DriveMapLoader from '@/components/world/drive/DriveMapLoader';
import type { DriveStory, DriveWorldData } from '@/components/world/drive/DriveMap';
import { DEFAULT_DISTRICT, DISTRICTS } from '@/components/world/drive/city/districts';
import { carSpecFor } from '@/components/world/drive/carSpec';
import { isShapeKey } from '@/components/world/drive/gl/carShapes';
import { DRIVE_COPY } from '@/components/world/story/copy';
import {
  FIXTURE_GHOST_COLLECTOR,
  FIXTURE_MEETUPS,
  FIXTURE_PROFILE,
  FIXTURE_STORY,
  FIXTURE_WORLD_OPEN,
  isVisualHarness,
} from '@/lib/visual-fixtures';
import { loadWorldPage } from '../_data';

export const metadata: Metadata = {
  title: 'Drive',
};

type SearchParams = Record<string, string | string[] | undefined>;

/** The current chapter flattened for the HUD (null = no story for this viewer). */
function toDriveStory(story: StoryView | null): DriveStory | null {
  if (!story) return null;
  const chapter = story.current ?? story.chapters[story.chapters.length - 1] ?? null;
  if (!chapter) return null;
  const step = chapter.current;
  return {
    chapter: chapter.chapter,
    done: chapter.done,
    total: chapter.total,
    percent: chapter.percent,
    completed: chapter.completed,
    step: step
      ? {
          key: step.key,
          title: step.title,
          description: step.description,
          event: step.event,
          progress: step.progress,
          threshold: step.threshold,
        }
      : null,
  };
}

// /world/drive (MV-W13-03 → MV-W14-03, F-29, D-115 / D-118): a real district you drive around.
// Gate = session → `world` (loadWorldPage) → `world_story` (404 while dark, D-028); the fixture
// harness renders it without either. The district file itself is a static asset the client
// fetches; the page only decides WHO is on the map (neighbours = open garages near you first,
// then everywhere) and which civic places the viewer's flags open.
export default async function WorldDrivePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const harness = isVisualHarness(sp);
  const { own, items } = await loadWorldPage(sp, { next: '/world/drive' });
  const userId = own.garage.user_id;
  const sfx = harness ? '?__visual=1' : '';
  const districtId =
    typeof sp.district === 'string' && sp.district in DISTRICTS ? sp.district : DEFAULT_DISTRICT;

  let flags = { shop: true, meetups: true, market: true };
  let story: StoryView | null = FIXTURE_STORY;
  let open: WorldOpenGarageRow[] = FIXTURE_WORLD_OPEN;
  let meetups: MeetupListItem[] = FIXTURE_MEETUPS;
  let viewerId = FIXTURE_PROFILE.id;
  // W16-08: other collectors on the streets — the harness simulates one (`?ghost=1`), the real
  // thing is a Realtime presence channel behind `world_presence`
  let presence: DriveWorldData['presence'] = {
    enabled: false,
    ghost: harness && sp.ghost === '1' ? FIXTURE_GHOST_COLLECTOR : null,
    me: { handle: FIXTURE_PROFILE.handle, name: FIXTURE_PROFILE.display_name },
  };
  if (!harness) {
    viewerId = userId;
    const supabase = await createClient();
    const ctx = { userId };
    const [storyOn, shopOn, meetupsOn, presenceOn] = await Promise.all([
      isFlagEnabled(supabase, 'world_story', ctx),
      isFlagEnabled(supabase, 'world_shop', ctx),
      isFlagEnabled(supabase, 'world_meetups', ctx),
      isFlagEnabled(supabase, 'world_presence', ctx),
    ]);
    if (!storyOn) notFound();
    flags = { shop: shopOn, meetups: meetupsOn, market: true };
    const profile = await getProfile(supabase, userId).catch(() => null);
    presence = {
      enabled: presenceOn,
      ghost: null,
      me: {
        handle: profile?.handle ?? '',
        name: profile?.display_name ?? own.garage.name,
      },
    };
    const country = profile?.country_code ?? null;
    const [near, all, upcoming, st] = await Promise.all([
      country
        ? listOpenGarages(supabase, { limit: 12 }, country).catch((): WorldOpenGarageRow[] => [])
        : Promise.resolve([] as WorldOpenGarageRow[]),
      listOpenGarages(supabase, { country: 'all', limit: 12 }, country).catch(
        (): WorldOpenGarageRow[] => []
      ),
      meetupsOn
        ? listMeetups(supabase, userId, 'upcoming').catch((): MeetupListItem[] => [])
        : Promise.resolve([] as MeetupListItem[]),
      getStory(supabase, userId).catch((): StoryView | null => null),
    ]);
    const seen = new Set<string>();
    open = [...near, ...all].filter((g) => {
      const id = g.user_id ?? '';
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    meetups = upcoming;
    story = st;
  }

  const featured =
    (own.garage.featured_item_id
      ? items.find((i) => i.id === own.garage.featured_item_id)
      : null) ??
    items[0] ??
    null;
  const spec = featured ? carSpecFor(featured.brand, featured.model) : null;
  const data: DriveWorldData = {
    districtId,
    viewerId,
    home: { name: own.garage.name, level: own.level.level },
    car: featured
      ? {
          label: `${featured.brand} ${featured.model ?? ''}`.trim(),
          shape: spec!.shape,
          paint: spec!.paint,
          // the fixture harness can preview any shape (`?car=suv`, `?car=p911`), never production
          ...(harness && isShapeKey(sp.car) ? { shape: sp.car } : {}),
        }
      : { label: 'No car yet', shape: 'coupe', paint: null },
    showcase: harness ? (sp.cam === 'close' ? 'rear' : sp.cam === 'front' ? 'front' : null) : null,
    presence,
    neighbours: open
      .filter((g) => g.user_id !== userId && g.handle && g.name)
      .map((g) => ({
        userId: g.user_id!,
        handle: g.handle!,
        name: g.name!,
        level: g.level ?? 1,
        city: g.city ?? null,
      })),
    meetups: meetups.map(({ meetup, host }) => ({
      id: meetup.id,
      title: meetup.title,
      status: meetup.status,
      startsAt: meetup.starts_at,
      hostHandle: host.handle,
    })),
    flags,
    story: toDriveStory(story),
    hrefSuffix: sfx,
  };

  return (
    <main style={{ padding: '20px 16px', flex: 1 }}>
      <h1 className="page-heading">{DRIVE_COPY.heading}</h1>
      <p className="page-sub">{DRIVE_COPY.sub}</p>

      <DriveMapLoader data={data} />

      <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
        <Link href={`/world${sfx}`}>Back to Collectors World</Link>
      </p>
    </main>
  );
}
