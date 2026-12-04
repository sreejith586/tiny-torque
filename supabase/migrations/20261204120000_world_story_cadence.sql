-- 0019a_world_story_cadence — MV-W13-01 (F-29 story chapters), 07 §2.8, D-116.
-- Additive enum value only (D-006). Postgres refuses to USE a value added in the same transaction
-- that added it, and every migration file is one transaction, so the Chapter 1 seed that needs
-- `'story'::quest_cadence` lives in the next file (20261204120100_world_story_chapter1.sql).
alter type public.quest_cadence add value if not exists 'story';
