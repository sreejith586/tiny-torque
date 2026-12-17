-- pgTAP — MV-S11-06 (F-03b, D-124): ai_render_jobs RLS, render events from the job row, a
-- public item's render is readable, the kill switch is seeded OFF.

begin;
select plan(13);

create schema if not exists tests;
create or replace function tests.authenticate_as(p_user_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;
create or replace function tests.clear_authentication() returns void language plpgsql as $$
begin
  perform set_config('role', 'supabase_admin', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end; $$;
create or replace function tests.authenticate_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'anon', true);
end; $$;
grant usage on schema tests to anon, authenticated;
grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id) values ('d6000000-0000-0000-0000-00000000000a'), ('d6000000-0000-0000-0000-00000000000b');
insert into public.profiles (id, display_name, account_type, handle) values
  ('d6000000-0000-0000-0000-00000000000a', 'Renderer', 'individual', 'ae_renderer'),
  ('d6000000-0000-0000-0000-00000000000b', 'Other', 'individual', 'ae_other');
insert into public.collection_items (id, owner_id, brand, model, is_public) values
  ('d6000000-0000-0000-0000-0000000000c1', 'd6000000-0000-0000-0000-00000000000a', 'Majorette', 'Ford Mustang GT', true),
  ('d6000000-0000-0000-0000-0000000000c2', 'd6000000-0000-0000-0000-00000000000a', 'Majorette', 'Nissan Cefiro A31', false);
-- the collector's photos + the renders the Edge Function wrote (service role)
insert into public.media (id, owner_id, kind, entity_id, bucket, path, status) values
  ('d6000000-0000-0000-0000-0000000000d1', 'd6000000-0000-0000-0000-00000000000a', 'item',        'd6000000-0000-0000-0000-0000000000c1', 'item-media', 'd6000000-0000-0000-0000-00000000000a/c1/photo.jpg',          'ready'),
  ('d6000000-0000-0000-0000-0000000000d2', 'd6000000-0000-0000-0000-00000000000a', 'item_render', 'd6000000-0000-0000-0000-0000000000c1', 'item-media', 'd6000000-0000-0000-0000-00000000000a/c1/renders/r1.png',     'ready'),
  ('d6000000-0000-0000-0000-0000000000d3', 'd6000000-0000-0000-0000-00000000000a', 'item_render', 'd6000000-0000-0000-0000-0000000000c2', 'item-media', 'd6000000-0000-0000-0000-00000000000a/c2/renders/r2.png',     'ready');

-- the Edge Function's two inserts: a finished render and a failed attempt
insert into public.ai_render_jobs (id, user_id, item_id, source_media_id, output_media_id, status, model, cost_usd) values
  ('d6000000-0000-0000-0000-0000000000e1', 'd6000000-0000-0000-0000-00000000000a', 'd6000000-0000-0000-0000-0000000000c1',
   'd6000000-0000-0000-0000-0000000000d1', 'd6000000-0000-0000-0000-0000000000d2', 'done', 'gemini-2.5-flash-image', 0.039),
  ('d6000000-0000-0000-0000-0000000000e2', 'd6000000-0000-0000-0000-00000000000a', 'd6000000-0000-0000-0000-0000000000c1',
   'd6000000-0000-0000-0000-0000000000d1', null, 'failed', 'gemini-2.5-flash-image', 0);
update public.ai_render_jobs set error = 'image request failed (503): overloaded' where id = 'd6000000-0000-0000-0000-0000000000e2';

-- events
select is(
  (select payload ->> 'media_id' from public.domain_events
    where type = 'render.completed' and entity = 'item' and entity_id = 'd6000000-0000-0000-0000-0000000000c1'
      and actor_id = 'd6000000-0000-0000-0000-00000000000a'),
  'd6000000-0000-0000-0000-0000000000d2', 'a finished render job logs render.completed with the render media id');
select is(
  (select count(*)::int from public.domain_events
    where type = 'render.failed' and entity_id = 'd6000000-0000-0000-0000-0000000000c1'),
  1, 'a failed attempt logs render.failed');
select is(
  (select count(*)::int from public.domain_events
    where type = 'item.photo_added' and entity_id = 'd6000000-0000-0000-0000-0000000000c1'),
  1, 'a render is not a photo: item.photo_added fired once, for the real photo only');

-- RLS on the job table
select tests.authenticate_as('d6000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.ai_render_jobs), 2, 'the owner reads their own render jobs');
select throws_ok(
  $$insert into public.ai_render_jobs (user_id, item_id, status) values ('d6000000-0000-0000-0000-00000000000a', 'd6000000-0000-0000-0000-0000000000c1', 'done')$$,
  '42501', null, 'a collector cannot insert a render job (function-only writes)');
select tests.authenticate_as('d6000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.ai_render_jobs), 0, 'another collector sees none of them');

-- a public item's render is public, a private item's is not
select is((select count(*)::int from public.media where id = 'd6000000-0000-0000-0000-0000000000d2'), 1,
  'another collector reads the public item''s render row');
select is((select count(*)::int from public.media where id = 'd6000000-0000-0000-0000-0000000000d3'), 0,
  'but not the private item''s render');
select tests.authenticate_anon();
select ok(public.media_is_public('d6000000-0000-0000-0000-0000000000d2'), 'anon: media_is_public is true for the public render');
select ok(not public.media_is_public('d6000000-0000-0000-0000-0000000000d3'), 'anon: and false for the private one');
select tests.clear_authentication();

-- the collector's own garage still sees everything of theirs
select tests.authenticate_as('d6000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.media where kind = 'item_render'), 2, 'the owner reads all their render rows');
select tests.clear_authentication();

-- kill switch
select is((select enabled from public.feature_flags where key = 'ai_enhance'), false, 'ai_enhance is seeded OFF');
select ok((select description like '%F-03b%' from public.feature_flags where key = 'ai_enhance'), 'with its description');

select * from finish();
rollback;
