-- Private daily health feed.
-- Writes: only the daily-health Edge Function. Reads: only the owner's login.

create table public.daily_health (
  date        date primary key,
  sleep_hours numeric(4,2) check (sleep_hours > 0 and sleep_hours <= 24),
  resting_hr  numeric(4,1) check (resting_hr between 20 and 150),
  hrv_ms      numeric(5,1) check (hrv_ms between 1 and 400)
);

-- The owner's user id lives in a schema the API does not expose, so a second
-- account could not read anything even if sign-ups were switched back on.
create schema if not exists private;
revoke all on schema private from public;

create table private.health_owner (
  only_row boolean primary key default true check (only_row),
  user_id  uuid not null references auth.users (id) on delete cascade
);
alter table private.health_owner enable row level security;
revoke all on private.health_owner from public, anon, authenticated;

create function private.is_health_owner()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from private.health_owner where user_id = (select auth.uid()));
$$;
revoke all on function private.is_health_owner() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_health_owner() to authenticated;

alter table public.daily_health enable row level security;

create policy "Owner can read" on public.daily_health
  for select to authenticated
  using ((select private.is_health_owner()));

-- No insert, update or delete policy: a login can only read.
revoke all on public.daily_health from public, anon, authenticated, service_role;
grant select on public.daily_health to authenticated;
grant select, insert, update on public.daily_health to service_role;
