-- Each login gets its own private cards, collections and pictures, and its own AI limits.
-- Until now there was one login, so everything that exists belongs to it.
alter table public.tcg_cards add column owner uuid default auth.uid() references auth.users on delete cascade;
update public.tcg_cards set owner = (select user_id from tcg.members limit 1);
alter table public.tcg_cards alter column owner set not null;
create index tcg_cards_owner on public.tcg_cards (owner);
alter table public.tcg_collections add column owner uuid default auth.uid() references auth.users on delete cascade;
update public.tcg_collections set owner = (select user_id from tcg.members limit 1);
alter table public.tcg_collections alter column owner set not null;
create index tcg_collections_owner on public.tcg_collections (owner);
comment on table public.tcg_cards is 'TCG Creator cards, private to their owner. pic is a file name in the tcg-pictures bucket.';
comment on table public.tcg_collections is 'TCG Creator collections, private to their owner.';

drop policy tcg_members on public.tcg_cards;
create policy tcg_own on public.tcg_cards for all to authenticated
  using (owner = (select auth.uid()) and (select public.tcg_is_member()))
  with check (owner = (select auth.uid()) and (select public.tcg_is_member()));
drop policy tcg_members on public.tcg_collections;
create policy tcg_own on public.tcg_collections for all to authenticated
  using (owner = (select auth.uid()) and (select public.tcg_is_member()))
  with check (owner = (select auth.uid()) and (select public.tcg_is_member()));

-- Storage records who uploaded each file in owner_id.
drop policy tcg_pictures_read on storage.objects;
create policy tcg_pictures_read on storage.objects for select to authenticated
  using (bucket_id = 'tcg-pictures' and owner_id = (select auth.uid()::text) and (select public.tcg_is_member()));
drop policy tcg_pictures_delete on storage.objects;
create policy tcg_pictures_delete on storage.objects for delete to authenticated
  using (bucket_id = 'tcg-pictures' and owner_id = (select auth.uid()::text) and (select public.tcg_is_member()));

-- Daily AI limits for each person. 0 turns it off. Existing members keep what they had.
alter table tcg.members add column picture_limit int not null default 5 check (picture_limit >= 0),
  add column idea_limit int not null default 50 check (idea_limit >= 0);
update tcg.members set picture_limit = 20, idea_limit = 100;

alter table tcg.ai_usage add column user_id uuid references auth.users on delete cascade;
update tcg.ai_usage set user_id = (select user_id from tcg.members limit 1);
alter table tcg.ai_usage drop constraint ai_usage_pkey, add constraint ai_usage_pkey primary key (user_id, day, kind);

-- Pictures the person asking can still make today, within 200 a month for everyone together.
create function public.tcg_pictures_left() returns int
language sql stable security definer set search_path = '' as $$
  select greatest(0, least(
    coalesce((select picture_limit from tcg.members where user_id = (select auth.uid())), 0)
      - coalesce((select used from tcg.ai_usage where user_id = (select auth.uid()) and day = current_date and kind = 'picture'), 0),
    200 - (select coalesce(sum(used), 0) from tcg.ai_usage where kind = 'picture' and day >= date_trunc('month', current_date))))::int
$$;
revoke all on function public.tcg_pictures_left() from public, anon;
grant execute on function public.tcg_pictures_left() to authenticated;

-- Counts one AI request and says whether it is allowed.
create or replace function public.tcg_use_ai(kind text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); allowed int; n int;
begin
  if not public.tcg_is_member() then return 'not_member'; end if;
  select case tcg_use_ai.kind when 'picture' then m.picture_limit when 'ideas' then m.idea_limit end into allowed from tcg.members m where m.user_id = me;
  if allowed is null then return 'bad_request'; end if;
  if allowed = 0 or (tcg_use_ai.kind = 'picture' and public.tcg_pictures_left() = 0) then return 'daily_limit'; end if;
  insert into tcg.ai_usage as u (user_id, day, kind, used) values (me, current_date, tcg_use_ai.kind, 1)
  on conflict on constraint ai_usage_pkey do update set used = u.used + 1 where u.used < allowed
  returning u.used into n;
  return case when n is null then 'daily_limit' else 'ok' end;
end $$;
