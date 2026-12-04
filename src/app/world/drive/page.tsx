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
import { parseTown, placeTown } from '@/components/world/drive/engine';
import { DRIVE_COPY } from '@/components/world/story/copy';
import {
  FIXTURE_MEETUPS,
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

// /world/drive (MV-W13-03/04, F-29, D-115 / D-117 proposed): the town you drive around. Gate =
// session → `world` (loadWorldPage) → `world_story` (404 while dark, D-028); the fixture harness
// renders it without either. Neighbours = open garages near you first, then everywhere, up to the
// plots the town has; the clubhouse / shop only appear while their flags are on for the viewer.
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

  let flags = { shop: true, meetups: true, market: true };
  let story: StoryView | null = FIXTURE_STORY;
  let open: WorldOpenGarageRow[] = FIXTURE_WORLD_OPEN;
  let meetups: MeetupListItem[] = FIXTURE_MEETUPS;
  if (!harness) {
    const supabase = await createClient();
    const ctx = { userId };
    const [storyOn, shopOn, meetupsOn] = await Promise.all([
      isFlagEnabled(supabase, 'world_story', ctx),
      isFlagEnabled(supabase, 'world_shop', ctx),
      isFlagEnabled(supabase, 'world_meetups', ctx),
    ]);
    if (!storyOn) notFound();
    flags = { shop: shopOn, meetups: meetupsOn, market: true };
    const profile = await getProfile(supabase, userId).catch(() => null);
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
  const data: DriveWorldData = {
    home: { name: own.garage.name, level: own.level.level },
    car: { label: featured ? `${featured.brand} ${featured.model ?? ''}`.trim() : 'No car yet' },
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
  // the same places the map draws, as plain links: the non-canvas path (screen readers, keyboard
  // users who would rather not drive, Playwright)
  const places = placeTown(parseTown(), {
    home: data.home,
    neighbours: data.neighbours,
    meetups: data.meetups,
    flags: data.flags,
    hrefSuffix: sfx,
  });

  return (
    <main style={{ padding: '20px 16px', flex: 1 }}>
      <h1 className="page-heading">{DRIVE_COPY.heading}</h1>
      <p className="page-sub">{DRIVE_COPY.sub}</p>

      <DriveMapLoader data={data} />

      <div className="section-title">{DRIVE_COPY.places}</div>
      <div className="panel">
        {places.map((p) => (
          <Link key={p.id} href={p.href} className="toggle-row" style={{ textDecoration: 'none' }}>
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
      <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
        <Link href={`/world${sfx}`}>Back to Collectors World</Link>
      </p>
    </main>
  );
}
