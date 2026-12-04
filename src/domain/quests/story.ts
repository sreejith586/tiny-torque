// F-29 story chapters — the pure half (MV-W13-02, 07 §2.8, D-116). The DATABASE completes and pays
// story steps (world_story_evaluate, through the same world_quest_complete as daily / weekly); this
// file only shapes what it stored into chapters for the panel and the drive map, and mirrors the
// evaluation arithmetic so a Vitest can prove the view is a pure function of quests + progress.
//
// PURE and dependency-free on purpose (same discipline as rules.ts): type-only imports.
import type { QuestRule } from './schema';
import type { QuestEvent, QuestProgressState } from './rules';

/** The story's one all-time period (quest_period_start('story', …) in SQL). */
export const STORY_PERIOD_START = '2026-01-05';
export const STORY_PERIOD_END = '2099-01-01';

/** A story quest row as the view needs it (a subset of Tables<'quests'>). */
export interface StoryQuestDef {
  key: string;
  chapter: number;
  step: number;
  title: string;
  description: string | null;
  rule: QuestRule;
  reward_xp: number;
  reward_credits: number;
  reward_item_id: string | null;
  active: boolean;
}

export interface StoryStep {
  key: string;
  chapter: number;
  step: number;
  title: string;
  description: string | null;
  /** The domain event the step counts — the drive map turns it into a place to drive to. */
  event: string;
  threshold: number;
  /** 0…threshold (clamped). */
  progress: number;
  /** 0–100 fill of the progress bar. */
  percent: number;
  completed: boolean;
  completedAt: string | null;
  rewardCredits: number;
  rewardXp: number;
  /** The earned-only item this step grants (the chapter finale), by id. */
  rewardItemId: string | null;
  /** True for the chapter-complete step (its rule counts the other steps' completions). */
  final: boolean;
}

export interface ChapterView {
  chapter: number;
  /** The playable steps, in order (the finale is kept apart). */
  steps: StoryStep[];
  finale: StoryStep | null;
  /** Steps done, of the playable ones. */
  done: number;
  total: number;
  /** 0–100 of the playable steps. */
  percent: number;
  /** The first step not yet done, null once the chapter is complete. */
  current: StoryStep | null;
  /** All playable steps done AND the finale paid (or there is no finale). */
  completed: boolean;
  /** Presentation only: a chapter is locked until the previous one is complete — progress still
   *  accrues underneath (the database evaluates every active step). */
  locked: boolean;
}

export interface StoryView {
  chapters: ChapterView[];
  /** The first unlocked, incomplete chapter — what the panel and the map lead with. */
  current: ChapterView | null;
}

/** The finale rule counts `quest.completed` events (never its own). */
export function isFinaleRule(rule: QuestRule): boolean {
  return rule.event === 'quest.completed';
}

function toStep(
  q: StoryQuestDef,
  progress: Pick<QuestProgressState, 'progress' | 'completed_at'> | undefined
): StoryStep {
  const threshold = q.rule.threshold;
  const done = Math.min(progress?.progress ?? 0, threshold);
  return {
    key: q.key,
    chapter: q.chapter,
    step: q.step,
    title: q.title,
    description: q.description,
    event: q.rule.event,
    threshold,
    progress: done,
    percent: Math.round((done / threshold) * 100),
    completed: progress?.completed_at != null,
    completedAt: progress?.completed_at ?? null,
    rewardCredits: q.reward_credits,
    rewardXp: q.reward_xp,
    rewardItemId: q.reward_item_id,
    final: isFinaleRule(q.rule),
  };
}

/** Chapters from the story quests + the caller's story-period progress rows. Pure. */
export function buildStory(
  quests: readonly StoryQuestDef[],
  progress: readonly Pick<
    QuestProgressState,
    'quest_key' | 'period_start' | 'progress' | 'completed_at'
  >[]
): StoryView {
  const byKey = new Map(
    progress.filter((p) => p.period_start === STORY_PERIOD_START).map((p) => [p.quest_key, p])
  );
  const chapterNos = [...new Set(quests.filter((q) => q.active).map((q) => q.chapter))].sort(
    (a, b) => a - b
  );
  const chapters: ChapterView[] = [];
  let previousComplete = true;
  for (const chapter of chapterNos) {
    const all = quests
      .filter((q) => q.active && q.chapter === chapter)
      .sort((a, b) => a.step - b.step)
      .map((q) => toStep(q, byKey.get(q.key)));
    const steps = all.filter((s) => !s.final);
    const finale = all.find((s) => s.final) ?? null;
    const done = steps.filter((s) => s.completed).length;
    const total = steps.length;
    const completed = total > 0 && done === total && (finale === null || finale.completed);
    chapters.push({
      chapter,
      steps,
      finale,
      done,
      total,
      percent: total === 0 ? 0 : Math.round((done / total) * 100),
      current: steps.find((s) => !s.completed) ?? null,
      completed,
      locked: !previousComplete,
    });
    previousComplete = completed;
  }
  return {
    chapters,
    current: chapters.find((c) => !c.locked && !c.completed) ?? null,
  };
}

/** jsonb `@>` for plain JSON: every key of `filter` is present in `value` and contained
 *  recursively; arrays contain when each filter element is contained in some value element. */
export function jsonContains(value: unknown, filter: unknown): boolean {
  if (filter === null || typeof filter !== 'object') return value === filter;
  if (Array.isArray(filter)) {
    if (!Array.isArray(value)) return false;
    return filter.every((f) => value.some((v) => jsonContains(v, f)));
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.entries(filter as Record<string, unknown>).every(
    ([k, f]) => k in v && jsonContains(v[k], f)
  );
}

/** Does this event count for the rule? (type match + optional payload filter) */
export function eventMatchesRule(
  e: Pick<QuestEvent, 'type' | 'payload'>,
  rule: QuestRule
): boolean {
  return (
    e.type === rule.event &&
    (rule.filter === undefined || jsonContains(e.payload ?? {}, rule.filter))
  );
}

/** The TS twin of world_story_evaluate's counting: every active story step's progress from the
 *  user's events over the all-time window, completed when the threshold is crossed. Finale rules
 *  count `quest.completed` events with their filter, so pass the events the completions emitted
 *  (or none — then the finale is simply not yet complete). */
export function computeStoryProgress(
  userId: string,
  quests: readonly StoryQuestDef[],
  events: readonly QuestEvent[]
): QuestProgressState[] {
  const startIso = `${STORY_PERIOD_START}T00:00:00.000Z`;
  const endIso = `${STORY_PERIOD_END}T00:00:00.000Z`;
  const out: QuestProgressState[] = [];
  for (const q of quests.filter((q) => q.active)) {
    const hits = events
      .filter(
        (e) =>
          e.actor_id === userId &&
          e.occurred_at >= startIso &&
          e.occurred_at < endIso &&
          eventMatchesRule(e, q.rule)
      )
      .sort((a, b) => (a.occurred_at < b.occurred_at ? -1 : a.occurred_at > b.occurred_at ? 1 : 0));
    let count: number;
    if (q.rule.kind === 'event_days') {
      count = new Set(hits.map((e) => e.occurred_at.slice(0, 10))).size;
    } else {
      count = hits.length;
    }
    if (count === 0) continue;
    const { threshold } = q.rule;
    out.push({
      quest_key: q.key,
      period_start: STORY_PERIOD_START,
      progress: Math.min(count, threshold),
      completed_at: count >= threshold ? (hits[threshold - 1]?.occurred_at ?? null) : null,
    });
  }
  return out;
}
