import Link from 'next/link';
import type { ChapterView, StoryView } from '@/domain/quests';
import { CHAPTER_COPY, DRIVE_COPY, chapterTitle, stepHint } from '@/components/world/story/copy';

// /world "Your story" (MV-W13-04, F-29, D-117 proposed). Composed from the prototype's pieces
// only (D-027 rule 12 / D-086): `panel`, `level-pill`, `status-pill`, `muted`, `btn-primary`
// and the F-13 `xp-bar-track` / `xp-bar-fill` progress bar (D-045 fill transition) — the same
// row shape as the quests panel underneath it. Server-rendered; the page decides whether to show
// it (`world_story` flag) and hands it the caller's story.

function StepRow({
  s,
  last,
  current,
}: {
  s: ChapterView['steps'][number];
  last: boolean;
  current: boolean;
}) {
  return (
    <div style={{ padding: '10px 0', borderBottom: last ? 'none' : '1px solid var(--border)' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 10,
        }}
      >
        <span style={{ fontWeight: 600 }}>
          <span className="muted" style={{ fontWeight: 500, marginRight: 6 }}>
            {s.step}.
          </span>
          {s.title}
        </span>
        <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
          {s.completed ? (
            <span className="status-pill status-completed">Done</span>
          ) : (
            `${s.progress}/${s.threshold}`
          )}
          {` · +${s.rewardCredits} token${s.rewardCredits === 1 ? '' : 's'}`}
        </span>
      </div>
      {current && s.description && (
        <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
          {s.description} · {stepHint(s.event)}.
        </p>
      )}
    </div>
  );
}

export default function WorldStoryPanel({
  story,
  driveHref,
}: {
  story: StoryView;
  driveHref: string;
}) {
  const chapter = story.current ?? story.chapters[story.chapters.length - 1] ?? null;
  if (!chapter) {
    return (
      <div className="empty-state">
        <p>{DRIVE_COPY.storyDark}</p>
      </div>
    );
  }
  const copy = CHAPTER_COPY[chapter.chapter];
  const earlier = story.chapters.filter((c) => c.completed && c.chapter !== chapter.chapter);
  return (
    <div className="panel">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 10,
        }}
      >
        <h2 style={{ fontSize: 18 }}>{chapterTitle(chapter.chapter)}</h2>
        <span className="level-pill">
          Chapter {chapter.chapter} · {chapter.done}/{chapter.total}
        </span>
      </div>
      <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
        {chapter.completed ? (copy?.outro ?? '') : (copy?.intro ?? '')}
      </p>
      <div
        className="xp-bar-track"
        role="progressbar"
        aria-label={chapterTitle(chapter.chapter)}
        aria-valuemin={0}
        aria-valuemax={chapter.total}
        aria-valuenow={chapter.done}
        style={{ marginTop: 8 }}
      >
        <div className="xp-bar-fill" style={{ width: `${chapter.percent}%` }} />
      </div>
      <div style={{ marginTop: 6 }}>
        {chapter.steps.map((s, i) => (
          <StepRow
            key={s.key}
            s={s}
            last={i === chapter.steps.length - 1 && !chapter.finale}
            current={chapter.current?.key === s.key}
          />
        ))}
        {chapter.finale && (
          <div style={{ padding: '10px 0' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                gap: 10,
              }}
            >
              <span style={{ fontWeight: 600 }}>{chapter.finale.title}</span>
              <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                {chapter.finale.completed ? (
                  <span className="status-pill status-completed">Done</span>
                ) : (
                  `+${chapter.finale.rewardXp} XP · +${chapter.finale.rewardCredits} tokens · a plate`
                )}
              </span>
            </div>
          </div>
        )}
      </div>
      <Link
        href={driveHref}
        className="btn-primary"
        style={{ display: 'block', textAlign: 'center', marginTop: 8 }}
      >
        {chapter.current ? `${DRIVE_COPY.heading} · ${chapter.current.title}` : DRIVE_COPY.heading}
      </Link>
      {earlier.length > 0 && (
        <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
          Done: {earlier.map((c) => chapterTitle(c.chapter)).join(' · ')}
        </p>
      )}
    </div>
  );
}
