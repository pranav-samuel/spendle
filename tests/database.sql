-- DESTRUCTIVE TEST FIXTURE: only run against an empty disposable database.
-- psql -v ON_ERROR_STOP=1 -d <disposable-db> -f tests/database.sql
-- Supplies minimal Supabase auth roles/functions locally, then applies the migration.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
insert into auth.users values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
\ir ../supabase/migrations/202610220001_mvp.sql
-- Simulate an old overly-permissive policy; restrictive ownership must still win.
create policy legacy_allow_everything on public.receipts for all to authenticated using(true) with check(true);
create policy legacy_allow_items on public.receipt_items for all to authenticated using(true) with check(true);
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select public.save_receipt('{"store_name":"Shop","purchase_date":"2026-10-22","total_amount":3,"discount_total":1,"items":[{"raw_item_name":"APPLE","standard_name":"Apple","category":"Produce","quantity":1,"price":3}]}'::jsonb,'retry-id');
select public.save_receipt('{"store_name":"Shop","purchase_date":"2026-10-22","total_amount":3,"discount_total":1,"items":[{"raw_item_name":"APPLE","standard_name":"Apple","category":"Produce","quantity":1,"price":3}]}'::jsonb,'retry-id');
do $$ begin
 if (select count(*) from public.receipts) <> 1 or (select count(*) from public.receipt_items) <> 1 then
   raise exception 'Retry created duplicate data'; end if;
 if (select total_amount from public.receipt_totals()) <> 3 then raise exception 'Incorrect total'; end if;
 begin
   perform public.save_receipt('{"store_name":"Bad","purchase_date":"2026-10-22","total_amount":3,"items":[{"raw_item_name":"APPLE","standard_name":"Apple","category":"Produce","quantity":0,"price":3}]}'::jsonb,'bad-item');
   raise exception 'Invalid item was accepted';
 exception when check_violation then null;
 end;
 if (select count(*) from public.receipts) <> 1 then raise exception 'Failed save did not roll back'; end if;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
do $$ begin
 if exists(select 1 from public.receipts) or exists(select 1 from public.receipt_items) then
   raise exception 'Another user can read private rows'; end if;
 if (select receipt_count from public.receipt_totals()) <> 0 then raise exception 'Totals leaked'; end if;
 begin
   insert into public.receipts(user_id,store_name,purchase_date,total_amount) values
     ('11111111-1111-1111-1111-111111111111','Spoof','2026-10-22',1);
   raise exception 'User can impersonate receipt owner';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
set role anon;
do $$ begin
 begin
   perform * from public.receipts;
   raise exception 'Anonymous read allowed';
 exception when insufficient_privilege then null;
 end;
 begin
   perform public.save_receipt('{}'::jsonb,'anonymous');
   raise exception 'Anonymous save allowed';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
select 'Database transaction, idempotency, totals, and ownership tests passed' as result;
