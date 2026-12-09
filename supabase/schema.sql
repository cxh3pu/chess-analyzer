-- Atlas Chess Analyzer: accounts and sync (stage 1).
-- Run once in the Supabase SQL editor. Every row belongs to one signed-in
-- user, and row-level security lets each user see and change only their own.

create table public.synced_items (
user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
item_key text not null,
value jsonb not null,
changed_at timestamptz not null,
created_at timestamptz not null default now(),
updated_at timestamptz not null default now(),
constraint synced_items_pkey primary key (user_id, item_key),
constraint synced_items_item_key_check check (item_key in ('progress', 'mistakeBank', 'activity', 'bestStreak')),
constraint synced_items_value_size_check check (pg_column_size(value) < 2000000)
);
comment on table public.synced_items is 'One saved app item (progress, mistake bank, activity, best streak) per user. The newest changed_at wins across devices.';
comment on column public.synced_items.item_key is 'The app storage key this row holds.';
comment on column public.synced_items.value is 'The item exactly as the app stores it (schemaless app state).';
comment on column public.synced_items.changed_at is 'When the item last changed on the device that sent it.';

create table public.games (
user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
id text not null,
game jsonb,
is_deleted boolean not null default false,
changed_at timestamptz not null,
created_at timestamptz not null default now(),
updated_at timestamptz not null default now(),
constraint games_pkey primary key (user_id, id),
constraint games_id_check check (length(id) between 1 and 64),
constraint games_game_check check (is_deleted or game is not null),
constraint games_game_size_check check (pg_column_size(game) < 500000)
);
comment on table public.games is 'A user''s saved games, one row per game. Deleted games stay as rows with is_deleted so other devices delete them too.';
comment on column public.games.id is 'The game id the app gave it.';
comment on column public.games.game is 'The saved game as the app stores it (PGN, review, summary). Null once deleted.';
comment on column public.games.changed_at is 'When the game last changed on the device that sent it.';

create function public.set_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
new.updated_at := now();
return new;
end;
$$;
comment on function public.set_updated_at() is 'Keeps updated_at current on every update.';

create trigger synced_items_set_updated_at before update on public.synced_items for each row execute function public.set_updated_at();
create trigger games_set_updated_at before update on public.games for each row execute function public.set_updated_at();

alter table public.synced_items enable row level security;
alter table public.games enable row level security;

revoke all on public.synced_items, public.games from anon, authenticated;
grant select, insert, update, delete on public.synced_items, public.games to authenticated;

create policy synced_items_select_own on public.synced_items for select to authenticated using ((select auth.uid()) = user_id);
create policy synced_items_insert_own on public.synced_items for insert to authenticated with check ((select auth.uid()) = user_id);
create policy synced_items_update_own on public.synced_items for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy synced_items_delete_own on public.synced_items for delete to authenticated using ((select auth.uid()) = user_id);

create policy games_select_own on public.games for select to authenticated using ((select auth.uid()) = user_id);
create policy games_insert_own on public.games for insert to authenticated with check ((select auth.uid()) = user_id);
create policy games_update_own on public.games for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy games_delete_own on public.games for delete to authenticated using ((select auth.uid()) = user_id);

-- "Delete my account": removes the user, and with them (cascade) all their rows.
create function public.delete_my_account() returns void
language sql security definer set search_path = '' as $$
delete from auth.users where id = (select auth.uid());
$$;
comment on function public.delete_my_account() is 'Deletes the signed-in user and all their data. Security definer because users cannot delete from auth.users themselves; it only ever touches the caller''s own row.';
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
