-- sketch: Supabase schema for cross-device sync.
-- Run once in the Supabase SQL editor, then put the project URL and anon key
-- into sketch → Settings → Sync. Sign in with the magic link.
--
-- Also: Authentication → URL Configuration → add the app URL
-- (e.g. https://cameronnayeri.github.io/sketch/) to "Redirect URLs".

create table if not exists public.pages (
  id           text primary key,
  owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  rev          integer not null,
  updated_at   bigint not null,      -- ms epoch, set by the client
  deleted_at   bigint,               -- tombstone
  title        text not null,
  width        integer not null,
  height       integer not null,
  background   text not null,
  created_at   bigint not null,
  layers       jsonb not null default '[]',
  active_index integer not null default 0,
  snap_rects   jsonb not null default '[]'
);

create index if not exists pages_owner_updated on public.pages (owner, updated_at);

alter table public.pages enable row level security;

drop policy if exists "own pages" on public.pages;
create policy "own pages" on public.pages
  for all using (owner = auth.uid()) with check (owner = auth.uid());

-- Private bucket for layer PNGs and thumbnails: <user id>/<page id>/<file>
insert into storage.buckets (id, name, public)
values ('sketch', 'sketch', false)
on conflict (id) do nothing;

drop policy if exists "own files read" on storage.objects;
drop policy if exists "own files write" on storage.objects;
drop policy if exists "own files update" on storage.objects;

create policy "own files read" on storage.objects
  for select using (bucket_id = 'sketch' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own files write" on storage.objects
  for insert with check (bucket_id = 'sketch' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own files update" on storage.objects
  for update using (bucket_id = 'sketch' and (storage.foldername(name))[1] = auth.uid()::text);
