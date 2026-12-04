-- pgTAP for 0019a/0019b world_story (MV-W13-01/02, F-29, D-070 / D-071 / D-077 / D-116, D-013).
-- The `story` cadence has one all-time period; story rows never appear in current_quests(); rule.filter
-- narrows a counter to events whose payload contains it; the chapter is dark until `world_story` AND
-- `world_earn` are on for the user; world_story_sync() completes steps a collector already did (once —
-- idempotent on credits, season points and the chapter item); the trigger path completes steps live;
-- the chapter-complete step counts the other steps' quest.completed events (never its own) and grants
-- the earned-only plate exactly once; a nested trigger fire leaves the caller's earn authority
-- (`mv.earn_rpc`) as it found it; replay_quest_progress leaves story rows alone and still counts their
-- XP; RLS keeps progress rows to their owner. Run via CI's pgTAP job.

begin;
select plan(48);

insert into auth.users (id) values
  ('75000000-0000-0000-0000-00000000000a'),
  ('75000000-0000-0000-0000-00000000000b');
insert into public.profiles (id, display_name, account_type, handle, plan, role, tokens, country_code) values
  ('75000000-0000-0000-0000-00000000000a', 'Newcomer', 'individual', 's_newcomer', 'free', 'user', 0, 'AE'),
  ('75000000-0000-0000-0000-00000000000b', 'Bystander', 'individual', 's_bystander', 'free', 'user', 0, 'IN');

create schema if not exists tests;
create or replace function tests.authenticate_as(p_user_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;
create or replace function tests.authenticate_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end; $$;
-- The jobs runner / webhook: service-role JWT claims + the service_role database role.
create or replace function tests.authenticate_backend() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end; $$;
create or replace function tests.clear_authentication() returns void language plpgsql as $$
begin
  perform set_config('role', 'supabase_admin', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end; $$;
grant usage on schema tests to anon, authenticated, service_role;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- a season that surely contains now(), so season points are observable whatever the calendar says
-- (the latest-starting season containing the instant wins, 20261111 replay fix)
insert into public.seasons (id, name, theme, starts_at, ends_at) values
  ('75000000-0000-4000-8000-00000000f0e0', 'Story test season', 'test', now() - interval '1 day', now() + interval '30 days');

-- ---------- schema ----------
select ok(exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                  where t.typname = 'quest_cadence' and e.enumlabel = 'story'),
  'quest_cadence has the story value');
select is((select count(*)::integer from public.quests where cadence = 'story' and chapter = 1), 9,
  'Chapter 1 seeds 8 steps + the chapter-complete step');
select is((select count(*)::integer from public.quests where cadence = 'story' and active), 9,
  'every story row is active');
select throws_ok(
  $$insert into public.quests (key, cadence, title, rule) values ('bad_story', 'story', 'x', '{"event":"x","threshold":1}')$$,
  '23514', null, 'a story quest needs chapter + step');
select throws_ok(
  $$insert into public.quests (key, cadence, chapter, step, title, rule) values ('bad_daily', 'daily', 1, 1, 'x', '{"event":"x","threshold":1}')$$,
  '23514', null, 'a daily quest carries no chapter');
select throws_ok(
  $$insert into public.quests (key, cadence, chapter, step, title, rule) values ('bad_filter', 'story', 9, 1, 'x', '{"event":"x","threshold":1,"filter":"going"}')$$,
  '23514', null, 'rule.filter must be an object');
select is((select count(*)::integer from public.current_quests(now()) where cadence = 'story'), 0,
  'current_quests() never offers story rows');
select is((select count(*)::integer from public.current_quests(now())), 6,
  'the 3 + 3 rotation is unchanged');
select is(public.quest_period_start('story', now()), date '2026-01-05', 'story period starts at the quest epoch');
select is(public.quest_period_end('story', date '2026-01-05'), date '2099-01-01', 'story period never ends');
select is((select enabled from public.feature_flags where key = 'world_story'), false, 'world_story is seeded OFF');
select is((select price from public.world_items where sku = 'plate_newcomer'), null, 'the Newcomer plate is earned-only');

-- ---------- dark while the flag is off ----------
insert into public.domain_events (actor_id, type, entity, entity_id, payload) values
  ('75000000-0000-0000-0000-00000000000a', 'item.created', 'item', gen_random_uuid(), '{}');
select is((select count(*)::integer from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a'), 0,
  'with world_story OFF an item.created touches no story progress');

-- world_story for the newcomer only (user_ids is an allow-list ON TOP of the other dimensions —
-- percent 0 shuts everyone else out); world_earn on (half of the freeze, D-077)
update public.feature_flags set enabled = true,
  audience = '{"user_ids":["75000000-0000-0000-0000-00000000000a"],"percent":0}'::jsonb where key = 'world_story';
update public.feature_flags set enabled = true, audience = '{}'::jsonb where key = 'world_earn';

-- ---------- sync: a step done before the story existed completes on first open, once ----------
select tests.authenticate_anon();
select throws_ok($$select public.world_story_sync()$$, '42501', null, 'anon cannot sync a story');
select tests.authenticate_as('75000000-0000-0000-0000-00000000000b');
select is(public.world_story_sync(), 0, 'a user outside the flag audience syncs nothing');
select tests.authenticate_as('75000000-0000-0000-0000-00000000000a');
select is(public.world_story_sync(), 1, 'the newcomer completes Roll into town from the earlier item.created');
select is(public.world_story_sync(), 0, 'a second sync completes nothing new');
select tests.clear_authentication();
select is((select completed_at is not null from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a' and quest_key = 'ch1_first_car'
             and period_start = date '2026-01-05'), true,
  'the step row is stored on the story period');
select is((select tokens from public.profiles where id = '75000000-0000-0000-0000-00000000000a'), 2,
  'step 1 paid its 2 credits exactly once');
select is((select count(*)::integer from public.domain_events
           where actor_id = '75000000-0000-0000-0000-00000000000a' and type = 'quest.completed'
             and payload @> '{"quest_key":"ch1_first_car","chapter":1,"step":1,"final":false}'), 1,
  'quest.completed carries chapter / step / final');
select is((select points from public.season_points
           where user_id = '75000000-0000-0000-0000-00000000000a'
             and season_id = '75000000-0000-4000-8000-00000000f0e0'), 20,
  'step XP lands as season points in the running season');

-- ---------- live path: the trigger completes a step as the event lands ----------
insert into public.domain_events (actor_id, type, entity, entity_id, payload) values
  ('75000000-0000-0000-0000-00000000000a', 'world.garage_created', 'garage', '75000000-0000-0000-0000-00000000000a', '{}');
select is((select completed_at is not null from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a' and quest_key = 'ch1_claim_shed'), true,
  'Claim your Shed completes from the trigger');
select is((select tokens from public.profiles where id = '75000000-0000-0000-0000-00000000000a'), 4,
  'step 2 paid');

-- ---------- rule.filter: only RSVPs with status going count ----------
insert into public.domain_events (actor_id, type, entity, entity_id, payload) values
  ('75000000-0000-0000-0000-00000000000a', 'meetup.rsvp', 'meetup', gen_random_uuid(), '{"status":"declined"}');
select is((select count(*)::integer from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a' and quest_key = 'ch1_clubhouse'), 0,
  'a declined RSVP does not count (payload filter)');
insert into public.domain_events (actor_id, type, entity, entity_id, payload) values
  ('75000000-0000-0000-0000-00000000000a', 'meetup.rsvp', 'meetup', gen_random_uuid(), '{"status":"going","host_id":null}');
select is((select completed_at is not null from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a' and quest_key = 'ch1_clubhouse'), true,
  'an RSVP going completes Clubhouse night');

-- ---------- threshold 3: progress rows + quest.progressed, then completion ----------
insert into public.domain_events (actor_id, type, entity, entity_id, payload) values
  ('75000000-0000-0000-0000-00000000000a', 'world.visited', 'garage', '75000000-0000-0000-0000-00000000000b', '{}'),
  ('75000000-0000-0000-0000-00000000000a', 'world.visited', 'garage', '75000000-0000-0000-0000-00000000000b', '{}');
select is((select progress from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a' and quest_key = 'ch1_neighbours'), 2,
  'two visits = 2/3 on Meet the neighbours');
select is((select completed_at from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a' and quest_key = 'ch1_neighbours'), null,
  'not complete yet');
select ok(exists (select 1 from public.domain_events
           where actor_id = '75000000-0000-0000-0000-00000000000a' and type = 'quest.progressed'
             and payload @> '{"quest_key":"ch1_neighbours","progress":2,"chapter":1,"step":4}'),
  'quest.progressed carries chapter / step');
insert into public.domain_events (actor_id, type, entity, entity_id, payload) values
  ('75000000-0000-0000-0000-00000000000a', 'world.visited', 'garage', '75000000-0000-0000-0000-00000000000b', '{}');
select is((select completed_at is not null from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a' and quest_key = 'ch1_neighbours'), true,
  'the third visit completes it');
-- the bystander's events never touch the newcomer's story
insert into public.domain_events (actor_id, type, entity, entity_id, payload) values
  ('75000000-0000-0000-0000-00000000000b', 'world.kudos_given', 'garage', '75000000-0000-0000-0000-00000000000a', '{}');
select is((select count(*)::integer from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a' and quest_key = 'ch1_kudos'), 0,
  'another collector''s kudos is not the newcomer''s');

-- ---------- the rest of the chapter, the finale and the plate ----------
-- the GUC check: with earn authority on for this session, a nested fire (step → quest.completed →
-- consumer → chapter-complete) must leave it on — the old consumer switched it off on its way out
select set_config('mv.earn_rpc', 'on', true);
insert into public.domain_events (actor_id, type, entity, entity_id, payload) values
  ('75000000-0000-0000-0000-00000000000a', 'world.layout_saved', 'garage', '75000000-0000-0000-0000-00000000000a', '{}'),
  ('75000000-0000-0000-0000-00000000000a', 'world.kudos_given', 'garage', '75000000-0000-0000-0000-00000000000b', '{}'),
  ('75000000-0000-0000-0000-00000000000a', 'world.guestbook_posted', 'garage', '75000000-0000-0000-0000-00000000000b', '{}'),
  ('75000000-0000-0000-0000-00000000000a', 'world.level_up', 'garage', '75000000-0000-0000-0000-00000000000a', '{"level":2}');
select is(current_setting('mv.earn_rpc', true), 'on', 'a nested consumer fire restores the earn authority it found');
select set_config('mv.earn_rpc', 'off', true);
select is((select count(*)::integer from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a' and quest_key like 'ch1_%' and completed_at is not null), 9,
  'all 8 steps and the chapter-complete step are done');
select is((select count(*)::integer from public.domain_events
           where actor_id = '75000000-0000-0000-0000-00000000000a' and type = 'quest.completed'
             and payload @> '{"quest_key":"ch1_complete","final":true}'), 1,
  'the finale completed exactly once (its own event does not count towards itself)');
select is((select count(*)::integer from public.world_inventory i join public.world_items w on w.id = i.item_id
           where i.user_id = '75000000-0000-0000-0000-00000000000a' and w.sku = 'plate_newcomer'
             and i.acquired_via = 'earn' and i.durable), 1,
  'the Newcomer plate is in the inventory, earned');
select ok(exists (select 1 from public.domain_events
           where actor_id = '75000000-0000-0000-0000-00000000000a' and type = 'world.item_granted'
             and payload @> '{"quest_key":"ch1_complete"}'),
  'world.item_granted names the finale');
select is((select tokens from public.profiles where id = '75000000-0000-0000-0000-00000000000a'), 15,
  'chapter credits (24) clip at the daily ceiling (D-070) — no second path around earn_tokens');
select is((select sum(q.reward_xp)::integer from public.quest_progress qp join public.quests q on q.key = qp.quest_key
           where qp.user_id = '75000000-0000-0000-0000-00000000000a' and q.cadence = 'story' and qp.completed_at is not null), 210,
  'story XP = Σ step XP (20+15+15+25+10+10+25+40+50)');
select is((select points from public.season_points
           where user_id = '75000000-0000-0000-0000-00000000000a'
             and season_id = '75000000-0000-4000-8000-00000000f0e0'),
          (select sum(q.reward_xp)::integer from public.quest_progress qp join public.quests q on q.key = qp.quest_key
           where qp.user_id = '75000000-0000-0000-0000-00000000000a' and qp.completed_at is not null),
  'season points = story XP + the daily / weekly quests the same events completed (world_earn is on)');

-- ---------- idempotent again after everything ----------
select tests.authenticate_as('75000000-0000-0000-0000-00000000000a');
select is(public.world_story_sync(), 0, 'nothing more to complete');
select tests.clear_authentication();
select is((select count(*)::integer from public.world_inventory i join public.world_items w on w.id = i.item_id
           where i.user_id = '75000000-0000-0000-0000-00000000000a' and w.sku = 'plate_newcomer'), 1,
  'still one plate');
select is((select count(*)::integer from public.domain_events
           where actor_id = '75000000-0000-0000-0000-00000000000a' and type = 'quest.completed'
             and payload @> '{"cadence":"story"}'), 9,
  'nine story completions in total, none repeated');

-- ---------- replay leaves story rows alone, still counts their XP ----------
select tests.authenticate_backend();
select is(public.replay_quest_progress('75000000-0000-0000-0000-00000000000a') >= 0, true, 'replay runs (backend caller)');
select tests.clear_authentication();
select is((select count(*)::integer from public.quest_progress
           where user_id = '75000000-0000-0000-0000-00000000000a' and quest_key like 'ch1_%' and completed_at is not null), 9,
  'replay kept the 9 story rows');
select is((select points from public.season_points
           where user_id = '75000000-0000-0000-0000-00000000000a'
             and season_id = '75000000-0000-4000-8000-00000000f0e0'),
          (select sum(q.reward_xp)::integer from public.quest_progress qp join public.quests q on q.key = qp.quest_key
           where qp.user_id = '75000000-0000-0000-0000-00000000000a' and qp.completed_at is not null),
  'replay recomputed the same season points, story rows included');
select is((select tokens from public.profiles where id = '75000000-0000-0000-0000-00000000000a'), 15,
  'replay credited nothing');

-- ---------- RLS: progress rows stay with their owner ----------
select tests.authenticate_as('75000000-0000-0000-0000-00000000000a');
select is((select count(*)::integer from public.quest_progress where quest_key like 'ch1_%'), 9,
  'the newcomer reads their own 9 story rows');
select is((select count(*)::integer from public.quests where cadence = 'story'), 9,
  'story quests are readable (active rows, like daily / weekly)');
select tests.authenticate_as('75000000-0000-0000-0000-00000000000b');
select is((select count(*)::integer from public.quest_progress where quest_key like 'ch1_%'), 0,
  'the bystander sees none of them');
select tests.clear_authentication();

select * from finish();
rollback;
