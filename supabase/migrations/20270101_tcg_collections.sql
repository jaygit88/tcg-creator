-- Collections: named groups of cards. Deleting one keeps its cards.
create table public.tcg_collections (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 40),
  created_at bigint not null
);
comment on table public.tcg_collections is 'TCG Creator collections, shared by everyone in tcg.members.';
alter table public.tcg_collections enable row level security;
revoke all on public.tcg_collections from anon, authenticated;
grant select, insert, update, delete on public.tcg_collections to authenticated;
create policy tcg_members on public.tcg_collections for all to authenticated
  using ((select public.tcg_is_member())) with check ((select public.tcg_is_member()));
alter publication supabase_realtime add table public.tcg_collections;

alter table public.tcg_cards add column collection uuid references public.tcg_collections on delete set null;
create index tcg_cards_collection on public.tcg_cards (collection);
