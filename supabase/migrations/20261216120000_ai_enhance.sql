-- ai_enhance — MV-S11-06 (F-03b, D-124): the AI-enhanced hero image.
--
-- After a scan (and from the item page) the `ai-enhance` Edge Function turns the collector's own
-- photo into a studio "gallery shot" with Gemini's image model and stores it next to the original.
-- Nothing here replaces the photo: a render is a second media row of its own kind, the original
-- `item` rows stay the verified pictures (listings keep using them), and the app simply prefers the
-- render where it shows a car. This migration adds:
--   * media.kind `item_render` (entity_id = the item, bucket `item-media`, key
--     `<uid>/<item>/renders/<media>.png`, written by the function with the service role);
--   * `ai_render_jobs` — one row per attempt, metered like `ai_scan_jobs` (model, cost, latency),
--     owner-readable, admin-readable, written only by the function (no insert policy);
--   * a trigger that logs `render.completed` / `render.failed` from the job row (D-009; the
--     service role bypasses app code, so the trigger is the one place the event cannot be missed);
--   * `media_is_public()` and the public storage policy extended so a public item's render is as
--     visible as its photo (public profiles show the gallery too);
--   * the `ai_enhance` kill switch (D-018), seeded OFF.
-- Visibility follows the item exactly as a photo's does (status is not consulted, as before: the app
-- filters status in its queries and purge_media removes the objects).
-- `kind::text` comparisons: the new enum value cannot be referenced as an enum literal inside the
-- transaction that adds it (same pattern as 0015b's `meetup_photo`).

alter type public.media_kind add value if not exists 'item_render';

-- ---------- ai_render_jobs ----------
create table public.ai_render_jobs (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles(id) on delete cascade,
  item_id          uuid not null references public.collection_items(id) on delete cascade,
  source_media_id  uuid references public.media(id) on delete set null,
  output_media_id  uuid references public.media(id) on delete set null,
  -- same lifecycle as a scan (queued/running/done/failed); a separate type would only duplicate it
  status           public.scan_status not null default 'queued',
  provider         text not null default 'gemini',
  model            text,
  prompt_version   text,
  input_tokens     integer,
  output_tokens    integer,
  cost_usd         numeric(8, 5),
  latency_ms       integer,
  error            text,
  created_at       timestamptz not null default now()
);
create index ai_render_jobs_user_idx on public.ai_render_jobs (user_id, created_at desc);
create index ai_render_jobs_item_idx on public.ai_render_jobs (item_id, created_at desc);
alter table public.ai_render_jobs enable row level security;

create policy "Users read their own render jobs" on public.ai_render_jobs for select
  using (user_id = auth.uid());
create policy "Admins read all render jobs" on public.ai_render_jobs for select
  using (public.is_admin());
-- Inserts come from the ai-enhance Edge Function (service role, bypasses RLS). No write policies.
grant select on public.ai_render_jobs to authenticated;

-- ---------- events from the job row (D-009) ----------
create or replace function public.emit_render_job_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' then
    insert into public.domain_events (actor_id, type, entity, entity_id, payload)
    values (new.user_id, 'render.completed', 'item', new.item_id,
            jsonb_build_object('job_id', new.id, 'media_id', new.output_media_id,
                               'model', new.model, 'cost_usd', new.cost_usd));
  elsif new.status = 'failed' then
    insert into public.domain_events (actor_id, type, entity, entity_id, payload)
    values (new.user_id, 'render.failed', 'item', new.item_id,
            jsonb_build_object('job_id', new.id, 'model', new.model,
                               'error', left(coalesce(new.error, ''), 200)));
  end if;
  return new;
end; $$;
revoke execute on function public.emit_render_job_event() from public, anon, authenticated;
drop trigger if exists ai_render_jobs_emit_event on public.ai_render_jobs;
create trigger ai_render_jobs_emit_event
  after insert on public.ai_render_jobs
  for each row execute function public.emit_render_job_event();

-- ---------- a public item's render is public too ----------
create or replace function public.media_is_public(p_media_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.media m
    join public.collection_items ci on ci.id = m.entity_id
    where m.id = p_media_id
      and m.kind::text in ('item', 'item_render')
      and ci.is_public = true
      and ci.deleted_at is null
  ) or exists (
    select 1
    from public.media m
    join public.profiles p on p.id = m.owner_id
    where m.id = p_media_id
      and m.kind in ('avatar', 'banner')
      and m.status = 'ready'
      and p.deleted_at is null
  );
$$;

drop policy if exists "Public item media objects are readable" on storage.objects;
create policy "Public item media objects are readable"
  on storage.objects for select
  using (
    bucket_id = 'item-media'
    and exists (
      select 1
      from public.media m
      join public.collection_items ci on ci.id = m.entity_id
      where m.bucket = 'item-media'
        and m.path = storage.objects.name
        and m.kind::text in ('item', 'item_render')
        and ci.is_public = true
        and ci.deleted_at is null
    )
  );

-- ---------- kill switch (D-018) ----------
insert into public.feature_flags (key, enabled, audience, description) values
  ('ai_enhance', false, '{}',
   'AI-enhanced gallery shot after a scan and from the item page (F-03b, D-124): Gemini image model, metered in ai_render_jobs. OFF = the garage shows the collector''s own photos only.')
on conflict (key) do update set description = excluded.description;
