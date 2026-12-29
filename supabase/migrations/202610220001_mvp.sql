-- Run once in the Supabase SQL editor. No existing receipts are deleted.
begin;
create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  store_name text not null,
  purchase_date date not null,
  purchase_time text,
  location text,
  total_amount numeric(12,2) not null,
  discount_total numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);
alter table public.receipts add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.receipts add column if not exists created_at timestamptz not null default now();
alter table public.receipts add column if not exists client_request_id text;
alter table public.receipts add column if not exists currency text not null default 'USD';
alter table public.receipts add column if not exists tax_total numeric(12,2);
create unique index if not exists receipts_user_request on public.receipts(user_id, client_request_id);
create index if not exists receipts_user_created on public.receipts(user_id, created_at desc);

create table if not exists public.receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.receipts(id) on delete cascade,
  raw_item_name text not null,
  standard_name text not null,
  category text not null,
  quantity integer not null,
  package_size integer not null default 1,
  weight numeric,
  discount numeric(12,2) not null default 0,
  price numeric(12,2) not null
);
alter table public.receipt_items add column if not exists discount numeric(12,2) not null default 0;
create index if not exists receipt_items_receipt on public.receipt_items(receipt_id);

-- NOT VALID preserves old rows, but validates every new/changed row.
alter table public.receipts add constraint receipts_mvp_valid check (
  user_id is not null and length(trim(store_name)) > 0 and purchase_date is not null
  and total_amount >= 0 and total_amount < 1000000000
  and discount_total >= 0 and discount_total < 1000000000
  and currency = 'USD' and (tax_total is null or (tax_total >= 0 and tax_total < 1000000000))
) not valid;
alter table public.receipt_items add constraint receipt_items_mvp_valid check (
  length(trim(standard_name)) > 0 and quantity > 0 and package_size > 0
  and price >= 0 and price < 1000000000 and discount >= 0 and discount < 1000000000
  and (weight is null or (weight >= 0 and weight < 1000000000))
) not valid;

alter table public.receipts enable row level security;
alter table public.receipt_items enable row level security;
-- Restrictive policies also prevent old permissive policies from bypassing ownership.
create policy receipts_owner_guard on public.receipts as restrictive for all to public
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy receipts_owner on public.receipts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy items_owner_guard on public.receipt_items as restrictive for all to public
  using (exists (select 1 from public.receipts r where r.id = receipt_id and r.user_id = (select auth.uid())))
  with check (exists (select 1 from public.receipts r where r.id = receipt_id and r.user_id = (select auth.uid())));
create policy items_owner on public.receipt_items for all to authenticated
  using (exists (select 1 from public.receipts r where r.id = receipt_id and r.user_id = (select auth.uid())))
  with check (exists (select 1 from public.receipts r where r.id = receipt_id and r.user_id = (select auth.uid())));
revoke all on public.receipts, public.receipt_items from anon;
grant select, insert, update, delete on public.receipts, public.receipt_items to authenticated;

create or replace function public.save_receipt(payload jsonb, request_id text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare saved_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in before saving'; end if;
  if request_id is null or length(request_id) not between 1 and 200 then
    raise exception 'Invalid request ID';
  end if;
  if jsonb_typeof(payload->'items') is distinct from 'array' then raise exception 'Items must be an array'; end if;
  if jsonb_array_length(payload->'items') = 0 then raise exception 'At least one item is required'; end if;
  insert into public.receipts(user_id, client_request_id, store_name, purchase_date,
    purchase_time, location, total_amount, discount_total, currency, tax_total)
  values(auth.uid(), request_id, trim(payload->>'store_name'), (payload->>'purchase_date')::date,
    nullif(payload->>'purchase_time',''), nullif(payload->>'location',''),
    (payload->>'total_amount')::numeric, coalesce((payload->>'discount_total')::numeric,0),
    coalesce(payload->>'currency','USD'), (payload->>'tax_total')::numeric)
  on conflict (user_id, client_request_id) do nothing returning id into saved_id;
  if saved_id is null then
    select id into saved_id from public.receipts where user_id = auth.uid() and client_request_id = request_id;
    return saved_id;
  end if;
  insert into public.receipt_items(receipt_id, raw_item_name, standard_name, category,
    quantity, package_size, weight, discount, price)
  select saved_id, x.raw_item_name, x.standard_name, x.category, x.quantity,
    coalesce(x.package_size,1), x.weight, coalesce(x.discount,0), x.price
  from jsonb_to_recordset(payload->'items') as x(raw_item_name text, standard_name text,
    category text, quantity integer, package_size integer, weight numeric, discount numeric, price numeric);
  return saved_id;
end;
$$;
revoke all on function public.save_receipt(jsonb,text) from public, anon;
grant execute on function public.save_receipt(jsonb,text) to authenticated;

create or replace function public.receipt_totals()
returns table(total_amount numeric, discount_total numeric, receipt_count bigint)
language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(total_amount),0), coalesce(sum(discount_total),0), count(*)
  from public.receipts where user_id = (select auth.uid());
$$;
revoke all on function public.receipt_totals() from public, anon;
grant execute on function public.receipt_totals() to authenticated;
commit;
