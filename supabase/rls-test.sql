-- Proves user A can't read or change user B's rows, and anon can't read anything.
-- Runs inside a DO block that always ends in an error, so every change rolls back.
-- The error message is the result: it should say "RLS test passed".
do $$
declare
a uuid := gen_random_uuid();
b uuid := gen_random_uuid();
n int;
fails text := '';
begin
insert into auth.users (id, email, aud, role) values (a, 'a@example.test', 'authenticated', 'authenticated'), (b, 'b@example.test', 'authenticated', 'authenticated');

perform set_config('role', 'authenticated', true);
perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
insert into public.synced_items (item_key, value, changed_at) values ('progress', '{"who":"b"}', now());
insert into public.games (id, game, changed_at) values ('g1', '{"who":"b"}', now());

perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
select count(*) into n from public.synced_items; if n <> 0 then fails := fails || ' A reads B items;'; end if;
select count(*) into n from public.games; if n <> 0 then fails := fails || ' A reads B games;'; end if;
update public.games set game = '{"who":"a"}' where id = 'g1'; get diagnostics n = row_count; if n <> 0 then fails := fails || ' A updates B game;'; end if;
delete from public.synced_items; get diagnostics n = row_count; if n <> 0 then fails := fails || ' A deletes B items;'; end if;
begin
insert into public.games (user_id, id, game, changed_at) values (b, 'g2', '{}', now());
fails := fails || ' A inserts as B;';
exception when insufficient_privilege then null;
end;
insert into public.games (id, game, changed_at) values ('g3', '{"who":"a"}', now());
select count(*) into n from public.games; if n <> 1 then fails := fails || ' A cannot read own game;'; end if;

perform set_config('role', 'anon', true);
perform set_config('request.jwt.claims', '{"role":"anon"}', true);
begin
select count(*) into n from public.games;
fails := fails || ' anon can query games;';
exception when insufficient_privilege then null;
end;

perform set_config('role', 'postgres', true);
raise exception '%', case when fails = '' then 'RLS test passed' else 'RLS test FAILED:' || fails end;
end;
$$;
