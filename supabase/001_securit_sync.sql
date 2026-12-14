create extension if not exists pgcrypto;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null,
  role text not null default 'metre'
    check (role in ('metre', 'devis', 'atelier', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.dossiers (
  id text primary key,
  constraint dossiers_id_organization_unique unique (id, organization_id),
  organization_id uuid not null,
  owner_id uuid not null references auth.users(id),
  payload_json jsonb not null default '{}'::jsonb,
  status text not null default 'Brouillon',
  updated_at timestamptz not null default now()
);

create table if not exists public.dossier_quotes (
  id text primary key,
  organization_id uuid not null,
  dossier_id text,
  payload_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint dossier_quotes_same_organization
    foreign key (dossier_id, organization_id)
    references public.dossiers(id, organization_id) on delete cascade
);

create or replace function public.securit_my_organization_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.organization_id
  from public.profiles p
  where p.user_id = (select auth.uid())
  limit 1
$$;

create or replace function public.securit_my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.user_id = (select auth.uid())
  limit 1
$$;

revoke all on function public.securit_my_organization_id() from public;
revoke all on function public.securit_my_role() from public;

create or replace function public.securit_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists dossiers_touch_updated_at on public.dossiers;
create trigger dossiers_touch_updated_at
before update on public.dossiers
for each row execute function public.securit_touch_updated_at();

drop trigger if exists dossier_quotes_touch_updated_at on public.dossier_quotes;
create trigger dossier_quotes_touch_updated_at
before update on public.dossier_quotes
for each row execute function public.securit_touch_updated_at();

alter table public.profiles enable row level security;
alter table public.dossiers enable row level security;
alter table public.dossier_quotes enable row level security;

revoke all on public.profiles, public.dossiers, public.dossier_quotes from anon;
grant select on public.profiles to authenticated;
grant select, insert, delete on public.dossiers to authenticated;
grant update (payload_json, status) on public.dossiers to authenticated;
grant select, insert, delete on public.dossier_quotes to authenticated;
grant update (payload_json) on public.dossier_quotes to authenticated;
grant execute on function public.securit_my_organization_id() to authenticated;
grant execute on function public.securit_my_role() to authenticated;

drop policy if exists "Profiles read self or organization" on public.profiles;
create policy "Profiles read self or organization"
on public.profiles for select to authenticated
using (
  user_id = (select auth.uid())
  or organization_id = (select public.securit_my_organization_id())
);

drop policy if exists "Organization members read dossiers" on public.dossiers;
create policy "Organization members read dossiers"
on public.dossiers for select to authenticated
using (organization_id = (select public.securit_my_organization_id()));

drop policy if exists "Field and office roles create dossiers" on public.dossiers;
create policy "Field and office roles create dossiers"
on public.dossiers for insert to authenticated
with check (
  owner_id = (select auth.uid())
  and organization_id = (select public.securit_my_organization_id())
  and (select public.securit_my_role()) in ('metre', 'devis', 'admin')
);

drop policy if exists "Field and office roles update dossiers" on public.dossiers;
create policy "Field and office roles update dossiers"
on public.dossiers for update to authenticated
using (
  organization_id = (select public.securit_my_organization_id())
  and (select public.securit_my_role()) in ('metre', 'devis', 'admin')
)
with check (
  organization_id = (select public.securit_my_organization_id())
  and (select public.securit_my_role()) in ('metre', 'devis', 'admin')
);

drop policy if exists "Field and office roles delete dossiers" on public.dossiers;
create policy "Field and office roles delete dossiers"
on public.dossiers for delete to authenticated
using (
  organization_id = (select public.securit_my_organization_id())
  and (select public.securit_my_role()) in ('metre', 'devis', 'admin')
);

drop policy if exists "Office roles read quote data" on public.dossier_quotes;
create policy "Office roles read quote data"
on public.dossier_quotes for select to authenticated
using (
  organization_id = (select public.securit_my_organization_id())
  and (select public.securit_my_role()) in ('devis', 'admin')
);

drop policy if exists "Office roles create quote data" on public.dossier_quotes;
create policy "Office roles create quote data"
on public.dossier_quotes for insert to authenticated
with check (
  organization_id = (select public.securit_my_organization_id())
  and (select public.securit_my_role()) in ('devis', 'admin')
);

drop policy if exists "Office roles update quote data" on public.dossier_quotes;
create policy "Office roles update quote data"
on public.dossier_quotes for update to authenticated
using (
  organization_id = (select public.securit_my_organization_id())
  and (select public.securit_my_role()) in ('devis', 'admin')
)
with check (
  organization_id = (select public.securit_my_organization_id())
  and (select public.securit_my_role()) in ('devis', 'admin')
);

drop policy if exists "Office roles delete quote data" on public.dossier_quotes;
create policy "Office roles delete quote data"
on public.dossier_quotes for delete to authenticated
using (
  organization_id = (select public.securit_my_organization_id())
  and (select public.securit_my_role()) in ('devis', 'admin')
);
