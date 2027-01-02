-- ============================================================================
-- gans-gejagt.fun – Komplettes Supabase Setup- & Migrations-Skript
-- ============================================================================
-- Im Supabase Dashboard unter "SQL Editor" komplett einfuegen und ausfuehren.
-- Idempotent: sicher bei Neuinstallation UND als Update bestehender Tabellen.
-- ============================================================================

-- 1. Extensions
create extension if not exists pgcrypto;

-- 2. Tabellen
-- ----------------------------------------------------------------------------

-- Profiles (1:1 verknuepft mit auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique
    constraint username_length check (char_length(trim(username)) between 2 and 32),
  full_name text
    constraint full_name_length check (full_name is null or char_length(trim(full_name)) between 3 and 80),
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists full_name text;

-- Geese (entdeckte Gaense-Graffitis – Pionier)
create table if not exists public.geese (
  id uuid primary key default gen_random_uuid(),
  discovered_by uuid not null references public.profiles (id) on delete cascade,
  lat double precision not null
    constraint lat_range check (lat between -90 and 90),
  lng double precision not null
    constraint lng_range check (lng between -180 and 180),
  has_quote boolean not null default false,
  quote_text text,
  goose_count integer not null default 1
    constraint goose_count_range check (goose_count between 1 and 50),
  graffiti_year integer
    constraint graffiti_year_range check (graffiti_year is null or graffiti_year between 1980 and 2100),
  transport_mode text not null default 'foot'
    constraint geese_transport_mode_check check (transport_mode in ('foot', 'bike', 'car')),
  title text,
  description text,
  photo_url text not null
    constraint goose_photo_required check (char_length(trim(photo_url)) > 0),
  created_at timestamptz not null default now()
);

-- Idempotente Spalten-Absicherung fuer bestehende Tabellen
alter table public.geese
  add column if not exists goose_count integer not null default 1,
  add column if not exists graffiti_year integer,
  add column if not exists transport_mode text not null default 'foot';

create index if not exists idx_geese_discovered_by on public.geese (discovered_by);
create index if not exists idx_geese_has_quote on public.geese (has_quote);
create index if not exists idx_geese_created_at on public.geese (created_at desc);

-- Checkins (Sammler-Funde auf bestehende Gaense, pro User & Gans max. 1x)
create table if not exists public.checkins (
  id uuid primary key default gen_random_uuid(),
  goose_id uuid not null references public.geese (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  transport_mode text not null default 'foot'
    constraint checkins_transport_mode_check check (transport_mode in ('foot', 'bike', 'car')),
  photo_url text,
  created_at timestamptz not null default now(),
  constraint checkins_goose_user_unique unique (goose_id, user_id)
);

alter table public.checkins
  add column if not exists transport_mode text not null default 'foot';

create index if not exists idx_checkins_goose_id on public.checkins (goose_id);
create index if not exists idx_checkins_user_id on public.checkins (user_id);

-- Photo Votes (Qualitaets-Bewertung in der Galerie: +1 = Daumen hoch, -1 = Daumen runter)
create table if not exists public.photo_votes (
  id uuid primary key default gen_random_uuid(),
  goose_id uuid not null references public.geese (id) on delete cascade,
  photo_key text not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  vote smallint not null
    constraint photo_votes_value_check check (vote in (-1, 1)),
  created_at timestamptz not null default now(),
  constraint photo_votes_key_user_unique unique (photo_key, user_id)
);

create index if not exists idx_photo_votes_goose_id on public.photo_votes (goose_id);
create index if not exists idx_photo_votes_photo_key on public.photo_votes (photo_key);
create index if not exists idx_photo_votes_user_id on public.photo_votes (user_id);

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
  v_full_name text;
begin
  v_username := nullif(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), '');
  if v_username is null then
    v_username := split_part(coalesce(new.email, 'jaeger'), '@', 1) || '_' || left(new.id::text, 4);
  end if;

  v_full_name := nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');

  insert into public.profiles (id, username, full_name)
  values (new.id, left(v_username, 32), left(v_full_name, 80))
  on conflict (id) do update
  set full_name = coalesce(excluded.full_name, public.profiles.full_name);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4. Leaderboard-View (oeffentlich lesbar)
-- Punkteformel:
--   Basis: 10 Pkt.
--   >1 Gans: +Anzahl Pkt. (z. B. 3 Gaense => +3 => 13)
--   Spruch: +5 Pkt.
--   Fortbewegung: Auto +0 / Fahrrad +1 / Zu Fuss +2
--   Pionier: Gesamtpunktzahl x2
--   Sammler-Standardbild (ab 5 Daumen hoch, danach meiste Daumen hoch): +5 Pkt. pro gehaltenem Standardbild
-- ----------------------------------------------------------------------------
create or replace view public.leaderboard
with (security_invoker = true) as
with vote_counts as (
  select
    pv.goose_id,
    pv.photo_key,
    count(*) filter (where pv.vote = 1)::int as upvotes,
    count(*) filter (where pv.vote = -1)::int as downvotes
  from public.photo_votes pv
  group by pv.goose_id, pv.photo_key
),
photo_candidates as (
  -- Pionier-Foto
  select
    g.id as goose_id,
    ('pioneer:' || g.id::text) as photo_key,
    g.discovered_by as author_id,
    true as is_pioneer,
    coalesce(vc.upvotes, 0) as upvotes,
    coalesce(vc.downvotes, 0) as downvotes,
    g.created_at
  from public.geese g
  left join vote_counts vc
    on vc.goose_id = g.id and vc.photo_key = ('pioneer:' || g.id::text)
  union all
  -- Qualifizierte Sammler-Fotos (>= 5 Daumen hoch)
  select
    c.goose_id,
    ('checkin:' || c.id::text) as photo_key,
    c.user_id as author_id,
    false as is_pioneer,
    coalesce(vc.upvotes, 0) as upvotes,
    coalesce(vc.downvotes, 0) as downvotes,
    c.created_at
  from public.checkins c
  join vote_counts vc
    on vc.goose_id = c.goose_id and vc.photo_key = ('checkin:' || c.id::text)
  where c.photo_url is not null
    and vc.upvotes >= 5
),
standard_photo_winners as (
  select distinct on (pc.goose_id)
    pc.goose_id,
    pc.author_id,
    pc.is_pioneer
  from photo_candidates pc
  order by pc.goose_id, pc.upvotes desc, pc.downvotes asc, pc.is_pioneer desc, pc.created_at asc
),
standard_photo_bonus as (
  select
    w.author_id as user_id,
    count(*)::int as standard_photo_count,
    (count(*) * 5)::int as standard_photo_points
  from standard_photo_winners w
  where w.is_pioneer = false
  group by w.author_id
),
pioneer_stats as (
  select
    g.discovered_by as user_id,
    count(*)::int as pioneer_count,
    count(*) filter (where g.has_quote)::int as pioneer_quote_count,
    coalesce(
      sum(
        2 * (
          10
          + (case when greatest(coalesce(g.goose_count, 1), 1) > 1 then greatest(coalesce(g.goose_count, 1), 1) else 0 end)
          + (case when g.has_quote then 5 else 0 end)
          + (case g.transport_mode when 'foot' then 2 when 'bike' then 1 else 0 end)
        )
      ),
      0
    )::int as pioneer_points
  from public.geese g
  group by g.discovered_by
),
collector_stats as (
  select
    c.user_id,
    count(*)::int as checkin_count,
    count(*) filter (where g.has_quote)::int as checkin_quote_count,
    coalesce(
      sum(
        10
        + (case when greatest(coalesce(g.goose_count, 1), 1) > 1 then greatest(coalesce(g.goose_count, 1), 1) else 0 end)
        + (case when g.has_quote then 5 else 0 end)
        + (case c.transport_mode when 'foot' then 2 when 'bike' then 1 else 0 end)
      ),
      0
    )::int as collector_points
  from public.checkins c
  join public.geese g on g.id = c.goose_id
  where g.discovered_by <> c.user_id
  group by c.user_id
)
select
  p.id as user_id,
  p.username,
  p.full_name,
  (
    coalesce(ps.pioneer_points, 0)
    + coalesce(cs.collector_points, 0)
    + coalesce(spb.standard_photo_points, 0)
  )::int as total_points,
  coalesce(ps.pioneer_count, 0)::int as pioneer_count,
  coalesce(cs.checkin_count, 0)::int as checkin_count,
  (coalesce(ps.pioneer_quote_count, 0) + coalesce(cs.checkin_quote_count, 0))::int as quote_geese_count,
  coalesce(spb.standard_photo_count, 0)::int as standard_photo_count,
  (coalesce(ps.pioneer_count, 0) + coalesce(cs.checkin_count, 0))::int as total_geese_count
from public.profiles p
left join pioneer_stats ps on ps.user_id = p.id
left join collector_stats cs on cs.user_id = p.id
left join standard_photo_bonus spb on spb.user_id = p.id
order by total_points desc, pioneer_count desc, quote_geese_count desc, p.username asc;

-- 5. Tabellen-Berechtigungen (GRANTs)
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.geese, public.checkins, public.photo_votes, public.leaderboard to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant insert, update, delete on public.geese to authenticated;
grant insert, delete on public.checkins to authenticated;
grant insert, update, delete on public.photo_votes to authenticated;

-- 6. Row Level Security (RLS) aktivieren & Policies setzen
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.geese enable row level security;
alter table public.checkins enable row level security;
alter table public.photo_votes enable row level security;

-- PROFILES
drop policy if exists "Profiles sind oeffentlich lesbar" on public.profiles;
create policy "Profiles sind oeffentlich lesbar"
  on public.profiles for select to anon, authenticated using (true);

drop policy if exists "Eigene Profile erstellen" on public.profiles;
create policy "Eigene Profile erstellen"
  on public.profiles for insert to authenticated with check (auth.uid() = id);

drop policy if exists "Eigenes Profil bearbeiten" on public.profiles;
create policy "Eigenes Profil bearbeiten"
  on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- GEESE
drop policy if exists "Geese sind oeffentlich lesbar" on public.geese;
create policy "Geese sind oeffentlich lesbar"
  on public.geese for select to anon, authenticated using (true);

drop policy if exists "Eingeloggte Nutzer duerfen Gaense melden" on public.geese;
create policy "Eingeloggte Nutzer duerfen Gaense melden"
  on public.geese for insert to authenticated with check (auth.uid() = discovered_by);

drop policy if exists "Pioniere duerfen eigene Gaense bearbeiten" on public.geese;
create policy "Pioniere duerfen eigene Gaense bearbeiten"
  on public.geese for update to authenticated using (auth.uid() = discovered_by) with check (auth.uid() = discovered_by);

drop policy if exists "Pioniere duerfen eigene Gaense loeschen" on public.geese;
create policy "Pioniere duerfen eigene Gaense loeschen"
  on public.geese for delete to authenticated using (auth.uid() = discovered_by);

-- CHECKINS
drop policy if exists "Checkins sind oeffentlich lesbar" on public.checkins;
create policy "Checkins sind oeffentlich lesbar"
  on public.checkins for select to anon, authenticated using (true);

drop policy if exists "Eingeloggte Nutzer duerfen Check-ins erstellen" on public.checkins;
create policy "Eingeloggte Nutzer duerfen Check-ins erstellen"
  on public.checkins for insert to authenticated
  with check (
    auth.uid() = user_id
    and not exists (
      select 1 from public.geese g
      where g.id = goose_id and g.discovered_by = auth.uid()
    )
  );

drop policy if exists "Nutzer duerfen eigene Check-ins loeschen" on public.checkins;
create policy "Nutzer duerfen eigene Check-ins loeschen"
  on public.checkins for delete to authenticated using (auth.uid() = user_id);

-- PHOTO_VOTES
drop policy if exists "Photo-Votes sind oeffentlich lesbar" on public.photo_votes;
create policy "Photo-Votes sind oeffentlich lesbar"
  on public.photo_votes for select to anon, authenticated using (true);

drop policy if exists "Eingeloggte Nutzer duerfen eigene Votes abgeben" on public.photo_votes;
create policy "Eingeloggte Nutzer duerfen eigene Votes abgeben"
  on public.photo_votes for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "Nutzer duerfen eigene Votes aendern" on public.photo_votes;
create policy "Nutzer duerfen eigene Votes aendern"
  on public.photo_votes for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Nutzer duerfen eigene Votes loeschen" on public.photo_votes;
create policy "Nutzer duerfen eigene Votes loeschen"
  on public.photo_votes for delete to authenticated using (auth.uid() = user_id);

-- 7. Storage Bucket "goose-photos" + Storage-RLS-Policies
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('goose-photos', 'goose-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Gaense-Fotos oeffentlich lesbar" on storage.objects;
create policy "Gaense-Fotos oeffentlich lesbar"
  on storage.objects for select to anon, authenticated using (bucket_id = 'goose-photos');

drop policy if exists "Eingeloggte Nutzer duerfen eigene Gaense-Fotos hochladen" on storage.objects;
create policy "Eingeloggte Nutzer duerfen eigene Gaense-Fotos hochladen"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'goose-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Nutzer duerfen eigene Gaense-Fotos aktualisieren" on storage.objects;
create policy "Nutzer duerfen eigene Gaense-Fotos aktualisieren"
  on storage.objects for update to authenticated
  using (bucket_id = 'goose-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'goose-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Nutzer duerfen eigene Gaense-Fotos loeschen" on storage.objects;
create policy "Nutzer duerfen eigene Gaense-Fotos loeschen"
  on storage.objects for delete to authenticated
  using (bucket_id = 'goose-photos' and (storage.foldername(name))[1] = auth.uid()::text);
