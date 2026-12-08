// User-facing copy for the story chapters and the drive map (F-29, MV-W13-03/04). Pure — imported
// by server pages and client views. (Rule 11's t() keys: src/lib/i18n has never existed in this
// codebase; inline strings like every sprint before, see components/world/copy.ts.) Step titles
// and descriptions come from the `quests` rows; this file holds what the database does not:
// chapter names, the narrative lines, place names.

export interface ChapterCopy {
  title: string;
  /** One line under the chapter title while it is in progress. */
  intro: string;
  /** One line once it is complete. */
  outro: string;
}

export const CHAPTER_COPY: Record<number, ChapterCopy> = {
  1: {
    title: 'New in town',
    intro: 'One car, a shed with your name on it, and a whole town of collectors to meet.',
    outro: 'You live here now. The Newcomer plate is on your garage.',
  },
  2: {
    title: 'Host night',
    intro: 'Your garage, your rules — throw the first meetup.',
    outro: 'The neighbours know where the good garage is.',
  },
  3: {
    title: 'Sunday market',
    intro: 'List one, find one, shake on it in person.',
    outro: 'First deal done. The town trusts you.',
  },
};

export function chapterTitle(chapter: number): string {
  return CHAPTER_COPY[chapter]?.title ?? `Chapter ${chapter}`;
}

/** What the drive HUD says under the current step ("Drive to …"). */
export function stepHint(event: string): string {
  switch (event) {
    case 'item.created':
    case 'item.made_public':
      return 'Drive to the Workshop';
    case 'world.visited':
    case 'world.kudos_given':
    case 'world.guestbook_posted':
      return "Drive to a neighbour's garage";
    case 'meetup.rsvp':
    case 'meetup.checked_in':
      return 'Drive to the Clubhouse';
    case 'world.level_up':
    case 'world.item_bought':
      return 'Drive to the World shop';
    case 'listing.published':
    case 'offer.created':
    case 'offer.completed':
      return 'Drive to the Sunday market';
    default:
      return 'Drive home';
  }
}

export const DRIVE_COPY = {
  heading: 'Drive',
  sub: 'Your car, real streets. Drive to a place and press Enter, or tap where you want to go.',
  controls:
    'Arrow keys or WASD to drive · Enter to go in · tap a place to drive there · M for the map',
  keepDriving: 'Keep driving',
  storyDone: 'Every chapter is done — keep driving, the town keeps moving.',
  storyDark: 'The story opens soon.',
  places: 'Places',
  go: 'Go',
  reducedMotion: 'Reduced motion is on: tapping a place takes you straight there.',
  emptyPlot: 'For sale',
  loading: 'Loading the streets…',
  toMap: 'Map',
  toDrive: 'Drive',
  loadError: 'The map could not load. Check your connection and reload.',
  nearby: 'Nearby',
  alongTheWay: 'Along the way',
  nothingNearby: 'Nothing named within half a kilometre — keep driving.',
  endRoute: 'End',
  collectors: 'Collectors on the road',
  noCollectors: 'No other collector on these streets right now.',
} as const;

/** Guidance copy (W16): turn banners, detours, the nearby list. */
export const NAV_COPY = {
  turn: (dir: TurnDirCopy, road: string): string => {
    const onto = road ? ` onto ${road}` : '';
    switch (dir) {
      case 'left':
        return `Turn left${onto}`;
      case 'right':
        return `Turn right${onto}`;
      case 'slight-left':
        return `Keep left${onto}`;
      case 'slight-right':
        return `Keep right${onto}`;
      case 'uturn':
        return `Make a U-turn${onto}`;
      default:
        return road ? `Continue on ${road}` : 'Continue';
    }
  },
  arriveAhead: (label: string) => `${label} is ahead`,
  arrived: (label: string) => `You are at ${label}`,
  toDest: (distance: string, label: string) => `${distance} · ${label}`,
  offRoute: (distance: string) => `Off route · ${distance} away`,
  rerouting: 'Re-routing…',
  noRoad: 'Back onto a road for a new route',
  then: 'then',
  passing: (label: string) => `Passing ${label}`,
  /** Another collector within a few car lengths (W16-08): who, their car, which side. */
  collector: (name: string, car: string, b: 'ahead' | 'left' | 'right' | 'behind'): string =>
    b === 'ahead'
      ? `${name} is just ahead · ${car}`
      : b === 'behind'
        ? `${name} is right behind you · ${car}`
        : `${name} passing on your ${b} · ${car}`,
  bearing: (b: 'ahead' | 'left' | 'right' | 'behind'): string =>
    b === 'ahead'
      ? 'ahead'
      : b === 'behind'
        ? 'behind you'
        : b === 'left'
          ? 'on your left'
          : 'on your right',
  side: (s: 'left' | 'right') => (s === 'left' ? 'on your left' : 'on your right'),
} as const;

export type TurnDirCopy = 'left' | 'right' | 'slight-left' | 'slight-right' | 'uturn' | 'straight';
