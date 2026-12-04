import { describe, it, expect } from 'vitest';
import {
  STORY_PERIOD_START,
  buildStory,
  computeStoryProgress,
  eventMatchesRule,
  jsonContains,
  type StoryQuestDef,
} from './story';
import { periodEnd, periodStart, questsOnOffer, type QuestDef, type QuestEvent } from './rules';

const ME = '00000000-0000-4000-8000-00000000000a';

const step = (
  key: string,
  chapter: number,
  stepNo: number,
  event: string,
  threshold = 1,
  extra: Partial<StoryQuestDef> = {}
): StoryQuestDef => ({
  key,
  chapter,
  step: stepNo,
  title: key,
  description: null,
  rule: { kind: 'event_count', event, threshold },
  reward_xp: 10,
  reward_credits: 2,
  reward_item_id: null,
  active: true,
  ...extra,
});

/** Chapter 1 as 0019b seeds it (keys + rules), two chapters for the lock test. */
const CH1: StoryQuestDef[] = [
  step('ch1_first_car', 1, 1, 'item.created'),
  step('ch1_claim_shed', 1, 2, 'world.garage_created'),
  step('ch1_neighbours', 1, 3, 'world.visited', 3),
  step('ch1_clubhouse', 1, 4, 'meetup.rsvp', 1, {
    rule: { kind: 'event_count', event: 'meetup.rsvp', threshold: 1, filter: { status: 'going' } },
  }),
  step('ch1_complete', 1, 5, 'quest.completed', 4, {
    rule: {
      kind: 'event_count',
      event: 'quest.completed',
      threshold: 4,
      filter: { chapter: 1, final: false },
    },
    reward_item_id: 'item-plate',
  }),
];
const CH2: StoryQuestDef[] = [step('ch2_theme', 2, 1, 'world.item_bought')];

let seq = 0;
const ev = (type: string, at: string, payload: unknown = {}, actor = ME): QuestEvent => ({
  id: ++seq,
  actor_id: actor,
  type,
  occurred_at: at,
  payload,
});

describe('story period (the SQL twin: quest_period_start / _end for story)', () => {
  it('is one all-time window from the quest epoch', () => {
    expect(periodStart('story', '2026-12-04T10:00:00.000Z')).toBe(STORY_PERIOD_START);
    expect(periodStart('story', '2031-01-01T00:00:00.000Z')).toBe(STORY_PERIOD_START);
    expect(periodEnd('story', STORY_PERIOD_START)).toBe('2099-01-01');
  });

  it('story rows are never on the 3 + 3 offer', () => {
    const defs: QuestDef[] = [
      {
        key: 'd1',
        cadence: 'daily',
        active: true,
        sort_order: 1,
        rule: { kind: 'event_count', event: 'x', threshold: 1 },
        reward_xp: 0,
        reward_credits: 0,
      },
      {
        key: 'd4',
        cadence: 'daily',
        active: true,
        sort_order: 4,
        rule: { kind: 'event_count', event: 'x', threshold: 1 },
        reward_xp: 0,
        reward_credits: 0,
      },
      {
        key: 's1',
        cadence: 'story',
        active: true,
        sort_order: 1,
        rule: { kind: 'event_count', event: 'x', threshold: 1 },
        reward_xp: 0,
        reward_credits: 0,
      },
      {
        key: 's4',
        cadence: 'story',
        active: true,
        sort_order: 4,
        rule: { kind: 'event_count', event: 'x', threshold: 1 },
        reward_xp: 0,
        reward_credits: 0,
      },
    ];
    // one daily row is on offer whichever parity the day has; no story row ever is
    const offered = questsOnOffer(defs, '2026-11-06T10:00:00.000Z');
    expect(offered).toHaveLength(1);
    expect(offered[0]!.cadence).toBe('daily');
  });
});

describe('jsonContains (jsonb @>)', () => {
  it('matches scalars, nested objects and array containment', () => {
    expect(jsonContains({ status: 'going', host_id: null }, { status: 'going' })).toBe(true);
    expect(jsonContains({ status: 'declined' }, { status: 'going' })).toBe(false);
    expect(jsonContains({ a: { b: 1, c: 2 } }, { a: { b: 1 } })).toBe(true);
    expect(jsonContains({ a: [1, 2, 3] }, { a: [3, 1] })).toBe(true);
    expect(jsonContains({ a: [1, 2] }, { a: [3] })).toBe(false);
    expect(jsonContains({}, { chapter: 1 })).toBe(false);
    expect(jsonContains({ chapter: 1, final: false }, { chapter: 1, final: false })).toBe(true);
    expect(jsonContains({ chapter: 1, final: true }, { chapter: 1, final: false })).toBe(false);
  });

  it('eventMatchesRule = type + optional filter', () => {
    const rule = {
      kind: 'event_count' as const,
      event: 'meetup.rsvp',
      threshold: 1,
      filter: { status: 'going' },
    };
    expect(eventMatchesRule({ type: 'meetup.rsvp', payload: { status: 'going' } }, rule)).toBe(
      true
    );
    expect(eventMatchesRule({ type: 'meetup.rsvp', payload: { status: 'waitlist' } }, rule)).toBe(
      false
    );
    expect(eventMatchesRule({ type: 'meetup.rsvp' }, rule)).toBe(false);
    expect(
      eventMatchesRule(
        { type: 'world.visited' },
        { kind: 'event_count', event: 'world.visited', threshold: 1 }
      )
    ).toBe(true);
  });
});

describe('computeStoryProgress (the TS twin of world_story_evaluate)', () => {
  it('counts over the all-time window, honours filters, clamps, dates the crossing', () => {
    const events = [
      ev('item.created', '2026-03-01T10:00:00.000Z'), // long before the story existed
      ev('world.visited', '2026-12-01T10:00:00.000Z'),
      ev('world.visited', '2026-12-02T10:00:00.000Z'),
      ev('world.visited', '2026-12-03T10:00:00.000Z'),
      ev('world.visited', '2026-12-04T10:00:00.000Z'),
      ev('meetup.rsvp', '2026-12-02T11:00:00.000Z', { status: 'declined' }),
      ev('world.visited', '2026-12-02T12:00:00.000Z', {}, 'someone-else'),
    ];
    const rows = computeStoryProgress(ME, CH1, events);
    expect(rows).toEqual([
      {
        quest_key: 'ch1_first_car',
        period_start: STORY_PERIOD_START,
        progress: 1,
        completed_at: '2026-03-01T10:00:00.000Z',
      },
      {
        quest_key: 'ch1_neighbours',
        period_start: STORY_PERIOD_START,
        progress: 3,
        completed_at: '2026-12-03T10:00:00.000Z',
      },
    ]);
  });

  it('the finale counts the other steps completions (never its own)', () => {
    const events = [
      ev('quest.completed', '2026-12-01T10:00:00.000Z', { chapter: 1, final: false }),
      ev('quest.completed', '2026-12-01T10:00:01.000Z', { chapter: 1, final: false }),
      ev('quest.completed', '2026-12-01T10:00:02.000Z', { chapter: 1, final: false }),
      ev('quest.completed', '2026-12-01T10:00:03.000Z', { chapter: null, final: false }), // a daily
      ev('quest.completed', '2026-12-01T10:00:04.000Z', { chapter: 1, final: true }), // itself
    ];
    const finale = computeStoryProgress(ME, CH1, events).find(
      (r) => r.quest_key === 'ch1_complete'
    );
    expect(finale).toEqual({
      quest_key: 'ch1_complete',
      period_start: STORY_PERIOD_START,
      progress: 3,
      completed_at: null,
    });
  });
});

describe('buildStory', () => {
  it('shapes chapters, current step, locks the next chapter, ignores other periods', () => {
    const progress = [
      {
        quest_key: 'ch1_first_car',
        period_start: STORY_PERIOD_START,
        progress: 1,
        completed_at: '2026-12-01T00:00:00.000Z',
      },
      {
        quest_key: 'ch1_neighbours',
        period_start: STORY_PERIOD_START,
        progress: 2,
        completed_at: null,
      },
      {
        quest_key: 'ch1_claim_shed',
        period_start: '2026-12-01',
        progress: 1,
        completed_at: '2026-12-01T00:00:00.000Z',
      }, // wrong period: ignored
    ];
    const view = buildStory([...CH2, ...CH1], progress);
    expect(view.chapters.map((c) => c.chapter)).toEqual([1, 2]);
    const c1 = view.chapters[0]!;
    expect(c1.total).toBe(4);
    expect(c1.done).toBe(1);
    expect(c1.percent).toBe(25);
    expect(c1.finale?.key).toBe('ch1_complete');
    expect(c1.steps.map((s) => s.key)).toEqual([
      'ch1_first_car',
      'ch1_claim_shed',
      'ch1_neighbours',
      'ch1_clubhouse',
    ]);
    expect(c1.current?.key).toBe('ch1_claim_shed');
    expect(c1.steps[2]).toMatchObject({ progress: 2, threshold: 3, percent: 67, completed: false });
    expect(c1.completed).toBe(false);
    expect(c1.locked).toBe(false);
    expect(view.chapters[1]!.locked).toBe(true);
    expect(view.current?.chapter).toBe(1);
  });

  it('a chapter completes only when every step AND the finale are done; the next unlocks', () => {
    const done = (key: string) => ({
      quest_key: key,
      period_start: STORY_PERIOD_START,
      progress: 1,
      completed_at: '2026-12-01T00:00:00.000Z',
    });
    const stepsOnly = CH1.filter((q) => q.key !== 'ch1_complete').map((q) => done(q.key));
    let view = buildStory([...CH1, ...CH2], stepsOnly);
    expect(view.chapters[0]!.current).toBeNull();
    expect(view.chapters[0]!.completed).toBe(false);
    expect(view.chapters[1]!.locked).toBe(true);
    expect(view.current?.chapter).toBe(1);

    view = buildStory([...CH1, ...CH2], [...stepsOnly, done('ch1_complete')]);
    expect(view.chapters[0]!.completed).toBe(true);
    expect(view.chapters[1]!.locked).toBe(false);
    expect(view.current?.chapter).toBe(2);
  });

  it('inactive rows and an empty story are harmless', () => {
    expect(buildStory([], [])).toEqual({ chapters: [], current: null });
    const view = buildStory([{ ...CH1[0]!, active: false }], []);
    expect(view).toEqual({ chapters: [], current: null });
  });
});
