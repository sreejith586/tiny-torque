-- 0019b_world_story_chapter1 — MV-W13-01…02 (F-29 story chapters & the drive map), 07 §2.8,
-- D-116 (story quests ride the earn engine), D-115 (drive map), D-070 / D-071 (ceiling, server
-- authority), D-077 (new flag `world_story`, seeded OFF — ships dark), D-009 (events).
-- Builds on 0014 quests_seasons + 0014b earn_engine + 20261111 replay fix; the enum value
-- `'story'` was added by the previous file (one transaction per file).
--
-- What lands here:
--   quests.chapter / quests.step        story quests are ordered steps of a chapter; one all-time
--                                       period (period_start = the quest epoch, 2026-01-05)
--   rule.filter (optional)              `{"filter": {...}}` narrows a rule to events whose payload
--                                       CONTAINS it (jsonb @>) — "RSVP going", "chapter 1 steps"
--   current_quests()                    excludes story rows (the 3 + 3 rotation is unchanged)
--   world_story_evaluate(user, at)      recounts every story step from domain_events, completes and
--                                       pays through world_quest_complete (same arithmetic as the
--                                       daily/weekly consumer, no second path for credits)
--   world_earn_consumer()               + story events (data-driven from quests.rule.event),
--                                       and the `mv.earn_rpc` GUC is SAVED/RESTORED instead of
--                                       set 'off' — a nested fire (quest.completed → consumer) no
--                                       longer switches the outer run's earn authority off
--   world_story_sync()                  authenticated self-only RPC: evaluate now — the chapter
--                                       panel / drive page call it so steps a collector already
--                                       did before the story existed complete on first open
--   replay_quest_progress()             leaves story rows alone (they are not period-rotated)
--   world_job_quest_reset()             skips the story cadence (no window to announce)
--   Chapter 1 "New in town"             8 steps + a chapter-complete step that grants the
--                                       earned-only signage `plate_newcomer`
--   feature flag `world_story`          OFF
--
-- PLACEHOLDER rewards (07 §3.2, same status as D-064): steps 10–40 XP (season points) and 2–3
-- credits each, chapter complete 50 XP + 5 credits + the plate; credits still clip at the daily
-- ceiling inside earn_tokens (D-070).

-- ---------- quests: chapter / step, optional rule.filter ----------
alter table public.quests
  add column if not exists chapter integer check (chapter is null or chapter > 0),
  add column if not exists step    integer check (step is null or step > 0);
alter table public.quests add constraint quests_story_chapter_chk
  check ((cadence = 'story') = (chapter is not null and step is not null));
alter table public.quests add constraint quests_rule_filter_chk
  check (not (rule ? 'filter') or jsonb_typeof(rule -> 'filter') = 'object');
create unique index if not exists quests_story_step_uidx
  on public.quests (chapter, step) where cadence = 'story';

-- ---------- periods: story = one all-time window from the quest epoch ----------
create or replace function public.quest_period_start(p_cadence public.quest_cadence, p_at timestamptz)
returns date language sql immutable as $$
  select case p_cadence
    when 'daily'  then public.mv_utc_day(p_at)
    when 'weekly' then date_trunc('week', p_at at time zone 'utc')::date   -- Monday
    else date '2026-01-05'                                                -- story: the quest epoch
  end
$$;

create or replace function public.quest_period_end(p_cadence public.quest_cadence, p_start date)
returns date language sql immutable as $$
  select case p_cadence
    when 'daily'  then p_start + 1
    when 'weekly' then p_start + 7
    else date '2099-01-01'
  end
$$;

-- ---------- the 3 + 3 rotation never offers story rows ----------
create or replace function public.current_quests(p_at timestamptz default now())
returns table (
  key text, cadence public.quest_cadence, title text, description text, rule jsonb,
  reward_xp integer, reward_credits integer, reward_item_id uuid, sort_order integer,
  period_start date, period_end date
)
language sql stable set search_path = public as $$
  select q.key, q.cadence, q.title, q.description, q.rule, q.reward_xp, q.reward_credits,
         q.reward_item_id, q.sort_order,
         public.quest_period_start(q.cadence, p_at),
         public.quest_period_end(q.cadence, public.quest_period_start(q.cadence, p_at))
  from public.quests q
  where q.active
    and q.cadence <> 'story'
    and (q.sort_order - 1) / 3 = public.quest_set_index(q.cadence, public.quest_period_start(q.cadence, p_at))
  order by q.cadence, q.sort_order
$$;

-- ---------- progress counters honour rule.filter (payload @> filter) ----------
create or replace function public.quest_progress_value(p_user uuid, p_rule jsonb, p_start date, p_end date)
returns integer
language sql stable security definer set search_path = public as $$
  select coalesce((
    case when p_rule->>'kind' = 'event_days'
      then (select count(distinct public.mv_utc_day(e.occurred_at)) from public.domain_events e
            where e.actor_id = p_user and e.type = p_rule->>'event'
              and e.occurred_at >= public.mv_utc_day_start(p_start)
              and e.occurred_at <  public.mv_utc_day_start(p_end)
              and (p_rule->'filter' is null or e.payload @> (p_rule->'filter')))
      else (select count(*) from public.domain_events e
            where e.actor_id = p_user and e.type = p_rule->>'event'
              and e.occurred_at >= public.mv_utc_day_start(p_start)
              and e.occurred_at <  public.mv_utc_day_start(p_end)
              and (p_rule->'filter' is null or e.payload @> (p_rule->'filter')))
    end), 0)::integer
$$;

create or replace function public.quest_completed_at(p_user uuid, p_rule jsonb, p_start date, p_end date)
returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when p_rule->>'kind' = 'event_days'
    then (select d.first_at from (
            select min(e.occurred_at) as first_at
            from public.domain_events e
            where e.actor_id = p_user and e.type = p_rule->>'event'
              and e.occurred_at >= public.mv_utc_day_start(p_start)
              and e.occurred_at <  public.mv_utc_day_start(p_end)
              and (p_rule->'filter' is null or e.payload @> (p_rule->'filter'))
            group by public.mv_utc_day(e.occurred_at)
            order by 1
            offset (p_rule->>'threshold')::integer - 1 limit 1) d)
    else (select e.occurred_at from public.domain_events e
          where e.actor_id = p_user and e.type = p_rule->>'event'
            and e.occurred_at >= public.mv_utc_day_start(p_start)
            and e.occurred_at <  public.mv_utc_day_start(p_end)
            and (p_rule->'filter' is null or e.payload @> (p_rule->'filter'))
          order by e.occurred_at, e.id
          offset (p_rule->>'threshold')::integer - 1 limit 1)
  end
$$;

-- ---------- completion: the event now says which chapter / step it was (chapter-complete rule) ----------
create or replace function public.world_quest_complete(
  p_user uuid, p_key text, p_cadence public.quest_cadence, p_period_start date,
  p_reward_xp integer, p_reward_credits integer, p_reward_item_id uuid, p_at timestamptz
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_season  uuid;
  v_ledger  public.token_ledger;
  v_inv     public.world_inventory;
  v_quest   public.quests;
begin
  select * into v_quest from public.quests where key = p_key;
  if p_reward_credits > 0 then
    v_ledger := public.earn_tokens(p_user, 'earn_quest', p_reward_credits,
      'quest:' || p_key || ':' || p_user::text || ':' || p_period_start::text);
  end if;
  select id into v_season from public.seasons
    where p_at >= starts_at and p_at < ends_at order by starts_at desc limit 1;
  if v_season is not null and p_reward_xp > 0 then
    insert into public.season_points (season_id, user_id, points) values (v_season, p_user, p_reward_xp)
      on conflict (season_id, user_id) do update
        set points = public.season_points.points + excluded.points, updated_at = now();
  end if;
  if p_reward_item_id is not null and not exists (
    select 1 from public.world_inventory where user_id = p_user and item_id = p_reward_item_id and durable
  ) then
    insert into public.world_inventory (user_id, item_id, acquired_via, ledger_id, durable)
      values (p_user, p_reward_item_id, 'earn', v_ledger.id, true)
      returning * into v_inv;
    perform public.emit_event(p_user, 'world.item_granted', 'world_item', p_reward_item_id,
      jsonb_build_object('inventory_id', v_inv.id, 'quest_key', p_key));
  end if;
  perform public.emit_event(p_user, 'quest.completed', 'quest', null, jsonb_build_object(
    'quest_key', p_key, 'cadence', p_cadence, 'period_start', p_period_start,
    'reward_credits', p_reward_credits, 'reward_xp', p_reward_xp,
    'credited', coalesce(v_ledger.delta, 0), 'season_id', v_season,
    'chapter', v_quest.chapter, 'step', v_quest.step,
    'final', coalesce(v_quest.rule->>'event', '') = 'quest.completed'
  ));
end; $$;

-- ---------- story evaluation: every active step, all-time window, same completion path ----------
create or replace function public.world_story_evaluate(p_user uuid, p_at timestamptz default now())
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_start  date := public.quest_period_start('story', p_at);
  v_end    date := public.quest_period_end('story', public.quest_period_start('story', p_at));
  v_target integer;
  v_value  integer;
  v_row    public.quest_progress;
  v_new    integer := 0;
  q record;
begin
  -- story needs its own switch AND the earn engine (world_earn is half of the economy freeze,
  -- D-077): a frozen economy pauses the story rather than paying it
  if p_user is null or not public.mv_flag_active('world_story', p_user)
     or not public.mv_flag_active('world_earn', p_user) then
    return 0;
  end if;
  for q in select * from public.quests where active and cadence = 'story' order by chapter, step loop
    v_target := (q.rule->>'threshold')::integer;
    v_value  := least(public.quest_progress_value(p_user, q.rule, v_start, v_end), v_target);
    if v_value = 0 then continue; end if;
    select * into v_row from public.quest_progress
      where user_id = p_user and quest_key = q.key and period_start = v_start for update;
    if not found then
      insert into public.quest_progress (user_id, quest_key, period_start, progress)
        values (p_user, q.key, v_start, v_value) returning * into v_row;
    elsif v_row.progress <> v_value then
      update public.quest_progress set progress = v_value, updated_at = now()
        where user_id = p_user and quest_key = q.key and period_start = v_start
        returning * into v_row;
    elsif v_row.completed_at is not null or v_value < v_target then
      continue; -- nothing changed: no event, no earn
    end if;
    if v_value >= v_target and v_row.completed_at is null then
      -- stamped at evaluation time (the story recognises the step now; season points follow)
      update public.quest_progress set completed_at = p_at, updated_at = now()
        where user_id = p_user and quest_key = q.key and period_start = v_start;
      perform public.world_quest_complete(p_user, q.key, q.cadence, v_start,
        q.reward_xp, q.reward_credits, q.reward_item_id, p_at);
      v_new := v_new + 1;
    elsif v_value < v_target then
      perform public.emit_event(p_user, 'quest.progressed', 'quest', null, jsonb_build_object(
        'quest_key', q.key, 'period_start', v_start, 'progress', v_value, 'threshold', v_target,
        'chapter', q.chapter, 'step', q.step));
    end if;
  end loop;
  return v_new;
end; $$;
revoke execute on function public.world_story_evaluate(uuid, timestamptz) from public, anon, authenticated;

-- ---------- the consumer: + story events, GUC saved / restored ----------
create or replace function public.world_earn_consumer()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_user   uuid := new.actor_id;
  v_prev   text;
  v_earn   boolean;
  v_story  boolean;
  v_day    date;
  v_streak integer;
  v_target integer;
  v_value  integer;
  v_row    public.quest_progress;
  q record;
begin
  if v_user is null then return new; end if;
  v_earn := new.type in (
    'user.opened', 'world.visited', 'world.kudos_given', 'world.guestbook_posted',
    'world.layout_saved', 'world.garage_updated', 'item.created'
  );
  v_story := exists (
    select 1 from public.quests where active and cadence = 'story' and rule->>'event' = new.type
  );
  if not v_earn and not v_story then return new; end if;
  -- save the earn authority so a nested fire (quest.completed → this trigger) restores it
  v_prev := coalesce(current_setting('mv.earn_rpc', true), 'off');
  begin
    perform set_config('mv.earn_rpc', 'on', true);
    if v_earn and public.mv_flag_active('world_earn', v_user) then
      if new.type = 'user.opened' then
        v_day := public.mv_utc_day(new.occurred_at);
        perform public.earn_tokens(v_user, 'earn_daily', 1, 'daily:' || v_user::text || ':' || v_day::text);
        v_streak := public.world_login_streak(v_user, v_day);
        if v_streak > 0 and v_streak % 7 = 0 then
          perform public.earn_tokens(v_user, 'earn_daily', 5, 'streak7:' || v_user::text || ':' || v_day::text);
        end if;
      end if;
      for q in select * from public.current_quests(new.occurred_at) where rule->>'event' = new.type loop
        v_target := (q.rule->>'threshold')::integer;
        v_value  := least(public.quest_progress_value(v_user, q.rule, q.period_start, q.period_end), v_target);
        select * into v_row from public.quest_progress
          where user_id = v_user and quest_key = q.key and period_start = q.period_start for update;
        if not found then
          insert into public.quest_progress (user_id, quest_key, period_start, progress)
            values (v_user, q.key, q.period_start, v_value) returning * into v_row;
        elsif v_row.progress <> v_value then
          update public.quest_progress set progress = v_value, updated_at = now()
            where user_id = v_user and quest_key = q.key and period_start = q.period_start
            returning * into v_row;
        else
          continue; -- nothing changed (e.g. a replayed event): no event, no earn
        end if;
        if v_value >= v_target and v_row.completed_at is null then
          update public.quest_progress set completed_at = new.occurred_at, updated_at = now()
            where user_id = v_user and quest_key = q.key and period_start = q.period_start;
          perform public.world_quest_complete(v_user, q.key, q.cadence, q.period_start,
            q.reward_xp, q.reward_credits, q.reward_item_id, new.occurred_at);
        elsif v_value < v_target then
          perform public.emit_event(v_user, 'quest.progressed', 'quest', null, jsonb_build_object(
            'quest_key', q.key, 'period_start', q.period_start, 'progress', v_value, 'threshold', v_target));
        end if;
      end loop;
    end if;
    if v_story then
      perform public.world_story_evaluate(v_user, new.occurred_at);
    end if;
    perform set_config('mv.earn_rpc', v_prev, true);
  exception when others then
    perform set_config('mv.earn_rpc', v_prev, true);
    raise warning 'world_earn_consumer(% %): % %', new.type, new.id, sqlstate, sqlerrm;
  end;
  return new;
end; $$;

-- ---------- self-service sync: "I already did that" completes on first open ----------
create or replace function public.world_story_sync()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  v_prev text;
  v_new  integer;
begin
  if v_uid is null then raise exception 'not_authorized' using errcode = '42501'; end if;
  v_prev := coalesce(current_setting('mv.earn_rpc', true), 'off');
  perform set_config('mv.earn_rpc', 'on', true);
  v_new := public.world_story_evaluate(v_uid, now());
  perform set_config('mv.earn_rpc', v_prev, true);
  return v_new;
end; $$;
revoke execute on function public.world_story_sync() from public, anon;
grant execute on function public.world_story_sync() to authenticated, service_role;

-- ---------- replay leaves story rows alone (they are evaluated, not period-rotated) ----------
create or replace function public.replay_quest_progress(p_user uuid, p_from date default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_from   date := p_from;
  v_today  date := public.mv_utc_day(now());
  v_period date;
  v_value  integer;
  v_target integer;
  v_done   timestamptz;
  v_count  integer := 0;
  q record;
begin
  if not public.is_admin() and not public.mv_is_backend_caller() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if v_from is null then
    select public.mv_utc_day(min(occurred_at)) into v_from from public.domain_events where actor_id = p_user;
  end if;
  if v_from is null then return 0; end if;
  v_from := public.quest_period_start('weekly', public.mv_utc_day_start(least(v_from, v_today)));
  delete from public.quest_progress qp where qp.user_id = p_user and qp.period_start >= v_from
    and qp.quest_key not in (select key from public.quests where cadence = 'story');
  for v_period in select d::date from generate_series(v_from, v_today, interval '1 day') d loop
    for q in select * from public.current_quests(public.mv_utc_day_start(v_period)) where cadence = 'daily' loop
      v_target := (q.rule->>'threshold')::integer;
      v_value  := least(public.quest_progress_value(p_user, q.rule, q.period_start, q.period_end), v_target);
      if v_value > 0 then
        v_done := case when v_value >= v_target
          then public.quest_completed_at(p_user, q.rule, q.period_start, q.period_end) end;
        insert into public.quest_progress (user_id, quest_key, period_start, progress, completed_at)
          values (p_user, q.key, q.period_start, v_value, v_done);
        v_count := v_count + 1;
      end if;
    end loop;
  end loop;
  for v_period in select d::date from generate_series(v_from, v_today, interval '7 days') d loop
    for q in select * from public.current_quests(public.mv_utc_day_start(v_period)) where cadence = 'weekly' loop
      v_target := (q.rule->>'threshold')::integer;
      v_value  := least(public.quest_progress_value(p_user, q.rule, q.period_start, q.period_end), v_target);
      if v_value > 0 then
        v_done := case when v_value >= v_target
          then public.quest_completed_at(p_user, q.rule, q.period_start, q.period_end) end;
        insert into public.quest_progress (user_id, quest_key, period_start, progress, completed_at)
          values (p_user, q.key, q.period_start, v_value, v_done);
        v_count := v_count + 1;
      end if;
    end loop;
  end loop;
  delete from public.season_points where user_id = p_user;
  insert into public.season_points (season_id, user_id, points)
    select s.id, p_user, sum(qu.reward_xp)
    from public.quest_progress qp
    join public.quests qu on qu.key = qp.quest_key
    cross join lateral (
      select se.id from public.seasons se
      where qp.completed_at >= se.starts_at and qp.completed_at < se.ends_at
      order by se.starts_at desc limit 1
    ) s
    where qp.user_id = p_user and qp.completed_at is not null
    group by s.id
    having sum(qu.reward_xp) > 0;
  return v_count;
end; $$;
revoke execute on function public.replay_quest_progress(uuid, date) from public, anon, authenticated;
grant execute on function public.replay_quest_progress(uuid, date) to authenticated, service_role; -- admin check inside

-- ---------- the quest_reset job never announces the story window (it has none) ----------
create or replace function public.world_job_quest_reset(p_at timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cadence  public.quest_cadence;
  v_period   date;
  v_prev     date;
  v_keys     text[];
  v_rows     integer;
  v_done     integer;
  v_emitted  integer := 0;
  v_skipped  integer := 0;
begin
  if not public.mv_is_backend_caller() then raise exception 'not_authorized' using errcode = '42501'; end if;
  foreach v_cadence in array enum_range(null::public.quest_cadence) loop
    if v_cadence = 'story' then continue; end if; -- one all-time period: nothing to announce
    v_period := public.quest_period_start(v_cadence, p_at);
    if exists (
      select 1 from public.domain_events
      where type = 'quest.reset' and entity = 'quest'
        and payload ->> 'cadence' = v_cadence::text
        and payload ->> 'period_start' = v_period::text
    ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    select coalesce(array_agg(q.key order by q.sort_order), '{}'::text[]) into v_keys
      from public.current_quests(p_at) q where q.cadence = v_cadence;
    v_prev := case v_cadence when 'daily' then v_period - 1 else v_period - 7 end;
    select count(*), count(qp.completed_at) into v_rows, v_done
      from public.quest_progress qp join public.quests q on q.key = qp.quest_key
      where q.cadence = v_cadence and qp.period_start = v_prev;
    perform public.emit_event(null, 'quest.reset', 'quest', null, jsonb_build_object(
      'cadence', v_cadence, 'period_start', v_period,
      'period_end', public.quest_period_end(v_cadence, v_period),
      'quests', to_jsonb(v_keys),
      'previous_period_start', v_prev, 'previous_rows', v_rows, 'previous_completed', v_done));
    v_emitted := v_emitted + 1;
  end loop;
  return jsonb_build_object('emitted', v_emitted, 'skipped', v_skipped, 'day', public.mv_utc_day(p_at));
end; $$;
revoke execute on function public.world_job_quest_reset(timestamptz) from public, anon, authenticated;
grant execute on function public.world_job_quest_reset(timestamptz) to service_role;

-- ---------- the chapter reward: earned-only signage (price null = not purchasable) ----------
insert into public.world_items (sku, kind, name, description, price, min_level, active, effect, sort_order) values
  ('plate_newcomer', 'signage', 'Newcomer plate', 'Chapter 1 complete. You live here now.', null, 1, true,
   '{"story_chapter": 1}', 900)
on conflict (sku) do nothing;

-- ---------- Chapter 1 — "New in town" ----------
insert into public.quests (key, cadence, chapter, step, title, description, rule, reward_xp, reward_credits, reward_item_id, sort_order) values
  ('ch1_first_car',     'story', 1, 1, 'Roll into town',
     'Log the car you''ll drive — scan it or add it by hand.',
     '{"kind":"event_count","event":"item.created","threshold":1}',                 20, 2, null, 1),
  ('ch1_claim_shed',    'story', 1, 2, 'Claim your Shed',
     'Drive to your plot. Every collector starts in a shed.',
     '{"kind":"event_count","event":"world.garage_created","threshold":1}',         15, 2, null, 2),
  ('ch1_park_featured', 'story', 1, 3, 'Park your featured car',
     'Put a car on the stand in your garage editor.',
     '{"kind":"event_count","event":"world.layout_saved","threshold":1}',           15, 2, null, 3),
  ('ch1_neighbours',    'story', 1, 4, 'Meet the neighbours',
     'Drive to three open garages and look around.',
     '{"kind":"event_count","event":"world.visited","threshold":3}',                25, 3, null, 4),
  ('ch1_kudos',         'story', 1, 5, 'Rev an engine',
     'Give kudos to a garage you like.',
     '{"kind":"event_count","event":"world.kudos_given","threshold":1}',            10, 2, null, 5),
  ('ch1_guestbook',     'story', 1, 6, 'Leave a note',
     'Sign someone''s guestbook.',
     '{"kind":"event_count","event":"world.guestbook_posted","threshold":1}',       10, 2, null, 6),
  ('ch1_clubhouse',     'story', 1, 7, 'Clubhouse night',
     'Drive to the clubhouse and say you''re going to a meetup.',
     '{"kind":"event_count","event":"meetup.rsvp","threshold":1,"filter":{"status":"going"}}', 25, 3, null, 7),
  ('ch1_upgrade',       'story', 1, 8, 'Make it a Garage',
     'Spend what you''ve earned on level 2.',
     '{"kind":"event_count","event":"world.level_up","threshold":1}',               40, 3, null, 8),
  ('ch1_complete',      'story', 1, 9, 'Chapter 1 complete',
     'You live here now. The Newcomer plate is yours.',
     '{"kind":"event_count","event":"quest.completed","threshold":8,"filter":{"chapter":1,"final":false}}',
     50, 5, (select id from public.world_items where sku = 'plate_newcomer'), 9)
on conflict (key) do nothing;

-- ---------- flag (D-077 list + `world_story`), OFF ----------
insert into public.feature_flags (key, enabled, audience, description) values
  ('world_story', false, '{}', 'Story chapters + the drive map (F-29). Needs `world`; step credits still pay through the earn ceiling.')
on conflict (key) do nothing;

notify pgrst, 'reload schema';
