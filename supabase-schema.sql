-- ============================================================================
-- gans-gejagt.fun – Supabase SQL Schema, Trigger, View & RLS Policies
-- ============================================================================
-- Im Supabase Dashboard unter "SQL Editor" komplett ausfuehren.
-- ============================================================================

-- 1. Extensions
create extension if not exists pgcrypto;

-- 2. Tabellen
-- ----------------------------------------------------------------------------
-- Profiles (verknuepft mit auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique
    constraint username_length check (char_length(trim(username)) between 2 and 32),
  created_at timestamptz not null default now()
);

-- Geese (entdeckte Gaense-Graffitis)
create table if not exists public.geese (
  id uuid primary key default gen_random_uuid(),
  discovered_by uuid not null references public.profiles (id) on delete cascade,
  lat double precision not null
    constraint lat_range check (lat between -90 and 90),
  lng double precision not null
    constraint lng_range check (lng between -180 and 180),
  has_quote boolean not null default false,
  quote_text text,
  title text,
  description text,
  photo_url text not null
    constraint goose_photo_required check (char_length(trim(photo_url)) > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_geese_discovered_by on public.geese (discovered_by);
create index if not exists idx_geese_has_quote on public.geese (has_quote);
create index if not exists idx_geese_created_at on public.geese (created_at desc);

-- Sightings (Check-ins / Sammlung anderer Nutzer fuer bestehende Gaense)
create table if not exists public.sightings (
  id uuid primary key default gen_random_uuid(),
  goose_id uuid not null references public.geese (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  photo_url text,
  created_at timestamptz not null default now(),
  constraint sightings_goose_user_unique unique (goose_id, user_id)
);

create index if not exists idx_sightings_goose_id on public.sightings (goose_id);
create index if not exists idx_sightings_user_id on public.sightings (user_id);

-- 3. Automatische Profil-Erstellung bei Registrierung (auth.users Trigger)
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text;
begin
  v_username := nullif(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), '');
  if v_username is null then
    v_username := split_part(coalesce(new.email, 'jaeger'), '@', 1) || '_' || left(new.id::text, 4);
  end if;

  insert into public.profiles (id, username)
  values (new.id, left(v_username, 32))
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4. Leaderboard-View (oeffentlich lesbar)
-- Punkte:
--   Ohne Spruch: Entdecker 2 Pkt. / Check-in 1 Pkt.
--   Mit Spruch:  Entdecker 4 Pkt. / Check-in 2 Pkt.
-- ----------------------------------------------------------------------------
create or replace view public.leaderboard
with (security_invoker = true) as
with discovery_stats as (
  select
    g.discovered_by as user_id,
    count(*)::int as discovered_count,
    count(*) filter (where g.has_quote)::int as discovered_quote_count,
    coalesce(sum(case when g.has_quote then 4 else 2 end), 0)::int as discovery_points
  from public.geese g
  group by g.discovered_by
),
checkin_stats as (
  select
    s.user_id,
    count(*)::int as checkin_count,
    count(*) filter (where g.has_quote)::int as checkin_quote_count,
    coalesce(sum(case when g.has_quote then 2 else 1 end), 0)::int as checkin_points
  from public.sightings s
  join public.geese g on g.id = s.goose_id
  where g.discovered_by <> s.user_id
  group by s.user_id
)
select
  p.id as user_id,
  p.username,
  (coalesce(d.discovery_points, 0) + coalesce(c.checkin_points, 0))::int as total_points,
  coalesce(d.discovered_count, 0)::int as discovered_count,
  coalesce(c.checkin_count, 0)::int as checkin_count,
  (coalesce(d.discovered_quote_count, 0) + coalesce(c.checkin_quote_count, 0))::int as quote_geese_count,
  (coalesce(d.discovered_count, 0) + coalesce(c.checkin_count, 0))::int as total_geese_count
from public.profiles p
left join discovery_stats d on d.user_id = p.id
left join checkin_stats c on c.user_id = p.id
order by total_points desc, discovered_count desc, quote_geese_count desc, p.username asc;

grant select on public.leaderboard to anon, authenticated;

-- 5. Row Level Security (RLS) aktivieren & Policies setzen
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.geese enable row level security;
alter table public.sightings enable row level security;

-- PROFILES Policies
drop policy if exists "Profiles sind oeffentlich lesbar" on public.profiles;
create policy "Profiles sind oeffentlich lesbar"
  on public.profiles
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Eigene Profile erstellen" on public.profiles;
create policy "Eigene Profile erstellen"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "Eigenes Profil bearbeiten" on public.profiles;
create policy "Eigenes Profil bearbeiten"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- GEESE Policies (Karte oeffentlich lesbar, Uploads nur eingeloggt)
drop policy if exists "Geese sind oeffentlich lesbar" on public.geese;
create policy "Geese sind oeffentlich lesbar"
  on public.geese
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Eingeloggte Nutzer duerfen Gaense melden" on public.geese;
create policy "Eingeloggte Nutzer duerfen Gaense melden"
  on public.geese
  for insert
  to authenticated
  with check (auth.uid() = discovered_by);

drop policy if exists "Entdecker duerfen eigene Gaense bearbeiten" on public.geese;
create policy "Entdecker duerfen eigene Gaense bearbeiten"
  on public.geese
  for update
  to authenticated
  using (auth.uid() = discovered_by)
  with check (auth.uid() = discovered_by);

drop policy if exists "Entdecker duerfen eigene Gaense loeschen" on public.geese;
create policy "Entdecker duerfen eigene Gaense loeschen"
  on public.geese
  for delete
  to authenticated
  using (auth.uid() = discovered_by);

-- SIGHTINGS Policies (oeffentlich lesbar, Check-ins nur eingeloggt & nicht fuer eigene Entdeckungen)
drop policy if exists "Sightings sind oeffentlich lesbar" on public.sightings;
create policy "Sightings sind oeffentlich lesbar"
  on public.sightings
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Eingeloggte Nutzer duerfen Check-ins erstellen" on public.sightings;
create policy "Eingeloggte Nutzer duerfen Check-ins erstellen"
  on public.sightings
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and not exists (
      select 1
      from public.geese g
      where g.id = goose_id
        and g.discovered_by = auth.uid()
    )
  );

drop policy if exists "Nutzer duerfen eigene Check-ins loeschen" on public.sightings;
create policy "Nutzer duerfen eigene Check-ins loeschen"
  on public.sightings
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- 6. Storage Bucket "goose-photos" + Storage RLS Policies
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'goose-photos',
  'goose-photos',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Gaense-Fotos oeffentlich lesbar" on storage.objects;
create policy "Gaense-Fotos oeffentlich lesbar"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'goose-photos');

drop policy if exists "Eingeloggte Nutzer duerfen Gaense-Fotos hochladen" on storage.objects;
create policy "Eingeloggte Nutzer duerfen Gaense-Fotos hochladen"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'goose-photos'
    and auth.uid() is not null
  );

drop policy if exists "Nutzer duerfen eigene Gaense-Fotos loeschen" on storage.objects;
create policy "Nutzer duerfen eigene Gaense-Fotos loeschen"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'goose-photos'
    and auth.uid() = owner
  );
