-- SSPACE RENCONTRE — isolated additive migration
-- Does not alter existing profiles, Messenger, friendships, payments, or production data.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.encounter_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 60),
  age smallint not null check (age between 18 and 99),
  bio text not null default '' check (char_length(bio) <= 1200),
  intent text[] not null default array['dating']::text[]
    check (intent <@ array['friendship','dating','activities','networking']::text[] and cardinality(intent) > 0),
  interests text[] not null default '{}'::text[],
  city text not null default '' check (char_length(city) <= 100),
  region text not null default '' check (char_length(region) <= 100),
  country text not null default 'Canada' check (char_length(country) <= 80),
  avatar_url text check (avatar_url is null or avatar_url ~ '^https://'),
  visible boolean not null default false,
  show_region boolean not null default true,
  adult_confirmed_at timestamptz,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','pending','verified','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.encounter_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  age_min smallint not null default 25 check (age_min between 18 and 99),
  age_max smallint not null default 45 check (age_max between 18 and 99),
  max_distance_km integer not null default 50 check (max_distance_km between 1 and 500),
  intents text[] not null default array['dating']::text[]
    check (intents <@ array['friendship','dating','activities','networking']::text[] and cardinality(intents) > 0),
  online_only boolean not null default false,
  verified_only boolean not null default false,
  show_region boolean not null default true,
  updated_at timestamptz not null default now(),
  check (age_min <= age_max)
);

create table if not exists public.encounter_likes (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references auth.users(id) on delete cascade,
  to_user_id uuid not null references auth.users(id) on delete cascade,
  like_type text not null default 'like' check (like_type in ('like','super_like')),
  created_at timestamptz not null default now(),
  unique(from_user_id,to_user_id),
  check (from_user_id <> to_user_id)
);

create table if not exists public.encounter_matches (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(user_a,user_b),
  check (user_a < user_b)
);

create table if not exists public.encounter_messages (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.encounter_matches(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create table if not exists public.encounter_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(blocker_id,blocked_id),
  check(blocker_id <> blocked_id)
);

create table if not exists public.encounter_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reported_user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('fake_profile','harassment','spam','underage','inappropriate_content','other')),
  details text not null default '' check (char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  created_at timestamptz not null default now(),
  check(reporter_id <> reported_user_id)
);

create table if not exists public.encounter_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 100),
  description text not null default '' check (char_length(description) <= 2000),
  city text not null default '' check (char_length(city) <= 100),
  region text not null default '' check (char_length(region) <= 100),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer check (capacity is null or capacity between 2 and 500),
  status text not null default 'published' check (status in ('draft','published','cancelled')),
  created_at timestamptz not null default now(),
  check(ends_at > starts_at)
);

create table if not exists public.encounter_event_members (
  event_id uuid not null references public.encounter_events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'going' check (status in ('going','cancelled')),
  created_at timestamptz not null default now(),
  primary key(event_id,user_id)
);

-- Subscription rows are written only by a trusted payment webhook/service role.
create table if not exists public.encounter_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free','premium')),
  status text not null default 'inactive' check (status in ('inactive','trialing','active','past_due','cancelled')),
  stripe_customer_id text,
  stripe_subscription_id text unique,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists encounter_profiles_visible_idx on public.encounter_profiles(visible, age);
create index if not exists encounter_profiles_region_idx on public.encounter_profiles(region, city);
create index if not exists encounter_likes_target_idx on public.encounter_likes(to_user_id, created_at desc);
create index if not exists encounter_matches_user_a_idx on public.encounter_matches(user_a, created_at desc);
create index if not exists encounter_matches_user_b_idx on public.encounter_matches(user_b, created_at desc);
create index if not exists encounter_messages_match_idx on public.encounter_messages(match_id, created_at);
create index if not exists encounter_events_start_idx on public.encounter_events(status, starts_at);

-- Enable Realtime delivery for private match messages; row access remains controlled by RLS.
do $$ begin
  alter publication supabase_realtime add table public.encounter_messages;
exception when duplicate_object then null;
end $$;

alter table public.encounter_profiles enable row level security;
alter table public.encounter_preferences enable row level security;
alter table public.encounter_likes enable row level security;
alter table public.encounter_matches enable row level security;
alter table public.encounter_messages enable row level security;
alter table public.encounter_blocks enable row level security;
alter table public.encounter_reports enable row level security;
alter table public.encounter_events enable row level security;
alter table public.encounter_event_members enable row level security;
alter table public.encounter_subscriptions enable row level security;

revoke all on public.encounter_profiles, public.encounter_preferences, public.encounter_likes, public.encounter_matches, public.encounter_messages, public.encounter_blocks, public.encounter_reports, public.encounter_events, public.encounter_event_members, public.encounter_subscriptions from anon, authenticated, public;
grant select,insert,update on public.encounter_subscriptions to service_role;
grant select on public.encounter_profiles to authenticated;
grant insert (user_id,display_name,age,bio,intent,interests,city,region,country,avatar_url,visible,show_region,adult_confirmed_at,updated_at) on public.encounter_profiles to authenticated;
grant update (display_name,age,bio,intent,interests,city,region,country,avatar_url,visible,show_region,adult_confirmed_at,updated_at) on public.encounter_profiles to authenticated;
grant select, insert, update on public.encounter_preferences to authenticated;
grant select on public.encounter_likes to authenticated;
grant select on public.encounter_matches to authenticated;
grant select, insert on public.encounter_messages to authenticated;
grant select, insert, delete on public.encounter_blocks to authenticated;
grant select, insert on public.encounter_reports to authenticated;
grant select, insert, update on public.encounter_events to authenticated;
grant select, insert, update, delete on public.encounter_event_members to authenticated;
grant select on public.encounter_subscriptions to authenticated;

drop policy if exists encounter_profile_read_visible on public.encounter_profiles;
create policy encounter_profile_read_visible on public.encounter_profiles for select to authenticated
using (
  (user_id = (select auth.uid()))
  or (
    visible = true
    and adult_confirmed_at is not null
    and not exists (select 1 from public.encounter_blocks b where
      (b.blocker_id = (select auth.uid()) and b.blocked_id = user_id)
      or (b.blocker_id = user_id and b.blocked_id = (select auth.uid())))
  )
);
drop policy if exists encounter_profile_insert_self on public.encounter_profiles;
create policy encounter_profile_insert_self on public.encounter_profiles for insert to authenticated
with check (user_id = (select auth.uid()) and age >= 18);
drop policy if exists encounter_profile_update_self on public.encounter_profiles;
create policy encounter_profile_update_self on public.encounter_profiles for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and age >= 18);

create policy encounter_preferences_self on public.encounter_preferences for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy encounter_likes_read_sent on public.encounter_likes for select to authenticated
using (from_user_id = (select auth.uid()));
create policy encounter_matches_read_participant on public.encounter_matches for select to authenticated
using ((user_a = (select auth.uid()) or user_b = (select auth.uid()))
  and not exists (select 1 from public.encounter_blocks b where
    (b.blocker_id = (select auth.uid()) and b.blocked_id = case when user_a = (select auth.uid()) then user_b else user_a end)
    or (b.blocker_id = case when user_a = (select auth.uid()) then user_b else user_a end and b.blocked_id = (select auth.uid()))
  ));

create policy encounter_messages_read_match on public.encounter_messages for select to authenticated
using (exists(select 1 from public.encounter_matches m where m.id = match_id
  and ((m.user_a = (select auth.uid()) and m.user_b <> (select auth.uid()))
    or (m.user_b = (select auth.uid()) and m.user_a <> (select auth.uid())))
  and not exists(select 1 from public.encounter_blocks b where
    (b.blocker_id = (select auth.uid()) and b.blocked_id = case when m.user_a = (select auth.uid()) then m.user_b else m.user_a end)
    or (b.blocker_id = case when m.user_a = (select auth.uid()) then m.user_b else m.user_a end and b.blocked_id = (select auth.uid())))));
create policy encounter_messages_send_match on public.encounter_messages for insert to authenticated
with check (sender_id = (select auth.uid()) and exists(select 1 from public.encounter_matches m where m.id = match_id
  and (m.user_a = (select auth.uid()) or m.user_b = (select auth.uid()))
  and not exists(select 1 from public.encounter_blocks b where
    (b.blocker_id = (select auth.uid()) and b.blocked_id = case when m.user_a = (select auth.uid()) then m.user_b else m.user_a end)
    or (b.blocker_id = case when m.user_a = (select auth.uid()) then m.user_b else m.user_a end and b.blocked_id = (select auth.uid())))));

create policy encounter_blocks_read_own on public.encounter_blocks for select to authenticated using (blocker_id = (select auth.uid()));
create policy encounter_blocks_insert_own on public.encounter_blocks for insert to authenticated with check (blocker_id = (select auth.uid()));
create policy encounter_blocks_delete_own on public.encounter_blocks for delete to authenticated using (blocker_id = (select auth.uid()));

create policy encounter_reports_insert_own on public.encounter_reports for insert to authenticated with check (reporter_id = (select auth.uid()));
create policy encounter_reports_read_own on public.encounter_reports for select to authenticated using (reporter_id = (select auth.uid()));

create policy encounter_events_read_published on public.encounter_events for select to authenticated
using (status = 'published' or owner_id = (select auth.uid()));
create policy encounter_events_insert_own on public.encounter_events for insert to authenticated
with check (owner_id = (select auth.uid()));
create policy encounter_events_update_own on public.encounter_events for update to authenticated
using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy encounter_event_members_read on public.encounter_event_members for select to authenticated
using (user_id = (select auth.uid()) or exists(select 1 from public.encounter_events e where e.id = event_id and e.owner_id = (select auth.uid())));
create policy encounter_event_members_join_self on public.encounter_event_members for insert to authenticated
with check (user_id = (select auth.uid()) and exists(select 1 from public.encounter_events e where e.id = event_id and e.status = 'published' and e.starts_at > now()));
create policy encounter_event_members_update_self on public.encounter_event_members for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy encounter_event_members_delete_self on public.encounter_event_members for delete to authenticated
using (user_id = (select auth.uid()));

create policy encounter_subscriptions_read_self on public.encounter_subscriptions for select to authenticated
using (user_id = (select auth.uid()));

-- The privileged implementation is isolated in the non-exposed private schema.
create or replace function private.encounter_send_like(p_target_user_id uuid, p_like_type text default 'like')
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private
as $$
declare
  v_me uuid := auth.uid();
  v_match_id uuid;
  v_low uuid;
  v_high uuid;
begin
  if v_me is null then raise exception 'Authentication required'; end if;
  if p_target_user_id is null or p_target_user_id = v_me then raise exception 'Invalid target'; end if;
  if p_like_type not in ('like','super_like') then raise exception 'Invalid like type'; end if;
  if p_like_type = 'super_like' and not exists (
    select 1 from public.encounter_subscriptions s
    where s.user_id = v_me and s.plan = 'premium' and s.status in ('active','trialing')
      and (s.current_period_end is null or s.current_period_end > now())
  ) then raise exception 'Super Like requires SSPACE RENCONTRE Premium'; end if;
  if not exists (
    select 1 from public.encounter_subscriptions s
    where s.user_id = v_me and s.plan = 'premium' and s.status in ('active','trialing')
      and (s.current_period_end is null or s.current_period_end > now())
  ) and (select count(*) from public.encounter_likes l
         where l.from_user_id = v_me and l.created_at > now() - interval '24 hours') >= 15
  then raise exception 'Daily free Like limit reached'; end if;
  if not exists(select 1 from public.encounter_profiles p where p.user_id = v_me and p.visible and p.adult_confirmed_at is not null and p.age >= 18) then
    raise exception 'Complete and activate your adult profile first';
  end if;
  if not exists(select 1 from public.encounter_profiles p where p.user_id = p_target_user_id and p.visible and p.adult_confirmed_at is not null and p.age >= 18) then
    raise exception 'Profile unavailable';
  end if;
  if exists(select 1 from public.encounter_blocks b where
    (b.blocker_id = v_me and b.blocked_id = p_target_user_id)
    or (b.blocker_id = p_target_user_id and b.blocked_id = v_me)) then
    raise exception 'Interaction unavailable';
  end if;

  insert into public.encounter_likes(from_user_id,to_user_id,like_type)
  values(v_me,p_target_user_id,p_like_type)
  on conflict(from_user_id,to_user_id) do update set like_type = excluded.like_type;

  if exists(select 1 from public.encounter_likes l where l.from_user_id = p_target_user_id and l.to_user_id = v_me) then
    v_low := least(v_me,p_target_user_id);
    v_high := greatest(v_me,p_target_user_id);
    insert into public.encounter_matches(user_a,user_b)
    values(v_low,v_high)
    on conflict(user_a,user_b) do update set user_a = excluded.user_a
    returning id into v_match_id;
  end if;
  return v_match_id;
end;
$$;
revoke all on function private.encounter_send_like(uuid,text) from public, anon, authenticated;
grant execute on function private.encounter_send_like(uuid,text) to authenticated;

create or replace function public.encounter_send_like(p_target_user_id uuid, p_like_type text default 'like')
returns uuid
language sql
security invoker
set search_path = pg_catalog, public, private
as $$ select private.encounter_send_like(p_target_user_id,p_like_type); $$;
revoke all on function public.encounter_send_like(uuid,text) from public, anon;
grant execute on function public.encounter_send_like(uuid,text) to authenticated;

-- Premium-only inbound likes: expose identifiers only after checking the server-managed entitlement.
create or replace function private.encounter_get_incoming_likes()
returns table(from_user_id uuid, like_type text, created_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.encounter_subscriptions s where s.user_id = v_me
    and s.plan = 'premium' and s.status in ('active','trialing')
    and (s.current_period_end is null or s.current_period_end > now())) then
    raise exception 'Cette fonction nécessite RENCONTRE Premium';
  end if;
  return query select l.from_user_id,l.like_type,l.created_at
    from public.encounter_likes l where l.to_user_id = v_me
    and not exists(select 1 from public.encounter_blocks b where
      (b.blocker_id=v_me and b.blocked_id=l.from_user_id) or (b.blocker_id=l.from_user_id and b.blocked_id=v_me))
    order by l.created_at desc limit 100;
end;
$$;
revoke all on function private.encounter_get_incoming_likes() from public, anon, authenticated;
grant execute on function private.encounter_get_incoming_likes() to authenticated;

create or replace function public.encounter_get_incoming_likes()
returns table(from_user_id uuid, like_type text, created_at timestamptz)
language sql
security invoker
set search_path = pg_catalog, public, private
as $$ select * from private.encounter_get_incoming_likes(); $$;
revoke all on function public.encounter_get_incoming_likes() from public, anon;
grant execute on function public.encounter_get_incoming_likes() to authenticated;

-- Capacity is enforced inside the database, not by the client interface.
create or replace function private.encounter_check_event_capacity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_capacity integer; v_count integer;
begin
  if new.status <> 'going' then return new; end if;
  select capacity into v_capacity from public.encounter_events where id = new.event_id and status = 'published' for update;
  if not found then raise exception 'Event unavailable'; end if;
  if v_capacity is not null then
    select count(*) into v_count from public.encounter_event_members
      where event_id = new.event_id and status = 'going' and user_id <> new.user_id;
    if v_count >= v_capacity then raise exception 'Event is full'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists encounter_event_capacity_guard on public.encounter_event_members;
create trigger encounter_event_capacity_guard before insert or update of status
on public.encounter_event_members for each row execute function private.encounter_check_event_capacity();
revoke all on function private.encounter_check_event_capacity() from public, anon, authenticated;

comment on table public.encounter_profiles is 'SSPACE RENCONTRE profile data. Age is self-declared until verification_status=verified.';
comment on table public.encounter_subscriptions is 'Server-managed Stripe entitlement; clients have read-only access.';

notify pgrst, 'reload schema';
