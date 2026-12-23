-- One private row per saved item. Each person can only reach their own rows.
create table public.docs (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  path text not null check (path ~ '^(config|serato|tags|artists)/[A-Za-z0-9_-]{1,64}$'),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, path)
);
alter table public.docs enable row level security;
revoke all on public.docs from anon;
grant select, insert, update, delete on public.docs to authenticated;
create policy "own rows only" on public.docs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
