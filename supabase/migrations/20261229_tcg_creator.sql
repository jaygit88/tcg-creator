-- TCG Creator. Shares a project with another app, so everything is prefixed tcg and nothing else is touched.
create schema if not exists tcg;             -- not reachable through the API
revoke all on schema tcg from public, anon, authenticated;

-- Logins allowed to use TCG Creator. They all share one card collection.
create table tcg.members (user_id uuid primary key references auth.users on delete cascade);
create table tcg.ai_usage (day date not null, kind text not null, used int not null default 0, primary key (day, kind));
alter table tcg.members enable row level security;
alter table tcg.ai_usage enable row level security;

create function public.tcg_is_member() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from tcg.members where user_id = (select auth.uid())) $$;

-- Counts one AI request and says whether it is allowed. Limits are for everyone together, per day.
create function public.tcg_use_ai(kind text) returns text
language plpgsql security definer set search_path = '' as $$
declare allowed int := case kind when 'picture' then 20 when 'ideas' then 100 end; n int;
begin
  if not public.tcg_is_member() then return 'not_member'; end if;
  if allowed is null then return 'bad_request'; end if;
  insert into tcg.ai_usage as u (day, kind, used) values (current_date, tcg_use_ai.kind, 1)
  on conflict on constraint ai_usage_pkey do update set used = u.used + 1 where u.used < allowed
  returning u.used into n;
  return case when n is null then 'daily_limit' else 'ok' end;
end $$;

revoke all on function public.tcg_is_member(), public.tcg_use_ai(text) from public, anon;
grant execute on function public.tcg_is_member(), public.tcg_use_ai(text) to authenticated;

create table public.tcg_cards (
  id uuid primary key default gen_random_uuid(),
  name text not null default '' check (length(name) <= 60),
  type1 text not null default '' check (length(type1) <= 20),
  type2 text not null default '' check (length(type2) <= 20),
  rarity text not null default '' check (length(rarity) <= 20),
  atk text not null default '' check (length(atk) <= 3),
  def text not null default '' check (length(def) <= 3),
  move text not null default '' check (length(move) <= 60),
  ability text not null default '' check (length(ability) <= 200),
  idea text not null default '' check (length(idea) <= 400),
  pic text not null default '' check (length(pic) <= 80),
  created_at bigint not null,
  updated_at bigint not null
);
comment on table public.tcg_cards is 'TCG Creator cards, shared by everyone in tcg.members. pic is a file name in the tcg-pictures bucket.';
alter table public.tcg_cards enable row level security;
revoke all on public.tcg_cards from anon, authenticated;
grant select, insert, update, delete on public.tcg_cards to authenticated;
create policy tcg_members on public.tcg_cards for all to authenticated
  using ((select public.tcg_is_member())) with check ((select public.tcg_is_member()));
alter publication supabase_realtime add table public.tcg_cards;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tcg-pictures', 'tcg-pictures', false, 5242880, array['image/jpeg']);
create policy tcg_pictures_read on storage.objects for select to authenticated
  using (bucket_id = 'tcg-pictures' and (select public.tcg_is_member()));
create policy tcg_pictures_add on storage.objects for insert to authenticated
  with check (bucket_id = 'tcg-pictures' and (select public.tcg_is_member()));
create policy tcg_pictures_delete on storage.objects for delete to authenticated
  using (bucket_id = 'tcg-pictures' and (select public.tcg_is_member()));
