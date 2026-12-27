create extension if not exists pgcrypto;

create type public.account_role as enum ('customer', 'partner', 'restaurant', 'admin');
create type public.ride_type as enum ('motorcycle', 'car');
create type public.payment_method as enum ('online', 'cash');
create type public.ride_status as enum ('requested', 'matched', 'driver_arriving', 'in_progress', 'completed', 'cancelled');
create type public.ledger_kind as enum ('payment', 'commission', 'refund', 'payout', 'adjustment');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  phone text,
  role public.account_role not null default 'customer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.partner_profiles (
  id uuid primary key references public.profiles(id) on delete cascade,
  vehicle_type public.ride_type,
  vehicle_registration text,
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'in_review', 'verified', 'rejected')),
  availability boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not availability or verification_status = 'verified')
);

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles(id) on delete restrict,
  name text not null check (length(name) between 2 and 160),
  description text not null default '',
  address text not null default '',
  opening_hours jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(name) between 1 and 160),
  description text not null default '',
  price_minor bigint not null check (price_minor > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.service_pricing (
  id uuid primary key default gen_random_uuid(),
  service_code text not null unique check (service_code in ('ride_motorcycle', 'ride_car', 'delivery')),
  currency text not null default 'NGN' check (currency = 'NGN'),
  base_fare_minor bigint not null check (base_fare_minor >= 0),
  minimum_fare_minor bigint not null check (minimum_fare_minor >= 0),
  per_kilometre_minor bigint not null check (per_kilometre_minor >= 0),
  per_minute_minor bigint not null check (per_minute_minor >= 0),
  active boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (minimum_fare_minor >= base_fare_minor)
);

create table public.commission_rules (
  ride_type public.ride_type primary key,
  rate_basis_points integer not null check (rate_basis_points between 0 and 10000),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.commission_rules (ride_type, rate_basis_points)
values ('motorcycle', 800), ('car', 1000);

create table public.rides (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  partner_id uuid references public.profiles(id) on delete restrict,
  ride_type public.ride_type not null,
  status public.ride_status not null default 'requested',
  pickup_label text not null,
  pickup_latitude double precision,
  pickup_longitude double precision,
  dropoff_label text not null,
  dropoff_latitude double precision,
  dropoff_longitude double precision,
  estimated_distance_metres integer check (estimated_distance_metres is null or estimated_distance_metres > 0),
  estimated_duration_seconds integer check (estimated_duration_seconds is null or estimated_duration_seconds > 0),
  fare_minor bigint check (fare_minor is null or fare_minor >= 0),
  final_fare_minor bigint check (final_fare_minor is null or final_fare_minor >= 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  payment_method public.payment_method not null,
  pricing_snapshot jsonb not null default '{}'::jsonb,
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index rides_customer_created_idx on public.rides (customer_id, created_at desc);
create index rides_partner_status_idx on public.rides (partner_id, status);

create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  partner_id uuid references public.profiles(id) on delete restrict,
  status text not null default 'requested'
    check (status in ('requested', 'matched', 'picked_up', 'in_transit', 'delivered', 'cancelled')),
  sender_name text not null,
  sender_phone text not null,
  recipient_name text not null,
  recipient_phone text not null,
  pickup_address text not null,
  dropoff_address text not null,
  payment_method public.payment_method not null,
  fare_minor bigint check (fare_minor is null or fare_minor >= 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.food_orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  restaurant_id uuid not null references public.restaurants(id) on delete restrict,
  status text not null default 'placed'
    check (status in ('placed', 'accepted', 'preparing', 'ready', 'in_delivery', 'completed', 'cancelled')),
  items jsonb not null default '[]'::jsonb,
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  delivery_fee_minor bigint not null default 0 check (delivery_fee_minor >= 0),
  total_minor bigint not null check (total_minor >= 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  payment_method public.payment_method not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (total_minor = subtotal_minor + delivery_fee_minor)
);

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.profiles(id) on delete restrict,
  ride_id uuid references public.rides(id) on delete restrict,
  delivery_id uuid references public.deliveries(id) on delete restrict,
  food_order_id uuid references public.food_orders(id) on delete restrict,
  kind public.ledger_kind not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  provider_reference text unique,
  idempotency_key text unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (num_nonnulls(ride_id, delivery_id, food_order_id) <= 1)
);

create index ledger_account_created_idx on public.ledger_entries (account_id, created_at desc);

create table public.payout_requests (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.profiles(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'processing', 'paid', 'rejected')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.partner_documents (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.profiles(id) on delete restrict,
  storage_path text not null unique,
  document_type text not null check (document_type in ('identity', 'licence', 'vehicle', 'other')),
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role
     and auth.uid() is not null
     and not public.is_platform_admin() then
    raise exception 'Only a platform administrator can change account roles';
  end if;
  return new;
end;
$$;

create or replace function public.guard_partner_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    if tg_op = 'INSERT' and new.verification_status <> 'pending' then
      raise exception 'Partner verification can only be changed by a platform administrator';
    end if;
    if tg_op = 'UPDATE' and new.verification_status is distinct from old.verification_status then
      raise exception 'Partner verification can only be changed by a platform administrator';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.guard_restaurant_activation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null
     and not public.is_platform_admin()
     and new.is_active is distinct from false
     and (tg_op = 'INSERT' or new.is_active is distinct from old.is_active) then
    raise exception 'Only a platform administrator can activate a restaurant';
  end if;
  return new;
end;
$$;

create or replace function public.guard_partner_document_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    if tg_op = 'INSERT'
       and (new.review_status <> 'pending' or new.reviewed_by is not null) then
      raise exception 'Document review fields can only be set by a platform administrator';
    end if;
    if tg_op = 'UPDATE'
       and (new.review_status is distinct from old.review_status
         or new.reviewed_by is distinct from old.reviewed_by) then
      raise exception 'Document review fields can only be set by a platform administrator';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.create_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'customer'
  );
  return new;
end;
$$;

create or replace function public.prevent_ledger_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'Ledger entries are immutable; append a reversal or adjustment entry';
end;
$$;

create trigger auth_user_profile_created
  after insert on auth.users
  for each row execute function public.create_profile_for_auth_user();
create trigger profiles_guard_role
  before update on public.profiles
  for each row execute function public.guard_profile_role();
create trigger partner_profiles_guard_verification
  before insert or update on public.partner_profiles
  for each row execute function public.guard_partner_verification();
create trigger restaurants_guard_activation
  before insert or update on public.restaurants
  for each row execute function public.guard_restaurant_activation();
create trigger partner_documents_guard_review
  before insert or update on public.partner_documents
  for each row execute function public.guard_partner_document_review();
create trigger ledger_entries_are_immutable
  before update or delete on public.ledger_entries
  for each row execute function public.prevent_ledger_mutation();

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger partner_profiles_updated_at before update on public.partner_profiles
  for each row execute function public.set_updated_at();
create trigger restaurants_updated_at before update on public.restaurants
  for each row execute function public.set_updated_at();
create trigger menu_items_updated_at before update on public.menu_items
  for each row execute function public.set_updated_at();
create trigger service_pricing_updated_at before update on public.service_pricing
  for each row execute function public.set_updated_at();
create trigger commission_rules_updated_at before update on public.commission_rules
  for each row execute function public.set_updated_at();
create trigger rides_updated_at before update on public.rides
  for each row execute function public.set_updated_at();
create trigger deliveries_updated_at before update on public.deliveries
  for each row execute function public.set_updated_at();
create trigger food_orders_updated_at before update on public.food_orders
  for each row execute function public.set_updated_at();
create trigger payout_requests_updated_at before update on public.payout_requests
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.partner_profiles enable row level security;
alter table public.restaurants enable row level security;
alter table public.menu_items enable row level security;
alter table public.service_pricing enable row level security;
alter table public.commission_rules enable row level security;
alter table public.rides enable row level security;
alter table public.deliveries enable row level security;
alter table public.food_orders enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.payout_requests enable row level security;
alter table public.audit_logs enable row level security;
alter table public.partner_documents enable row level security;

create policy "profiles_select_self_or_admin" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or public.is_platform_admin());
create policy "profiles_update_self_or_admin" on public.profiles
  for update to authenticated using (id = (select auth.uid()) or public.is_platform_admin())
  with check (id = (select auth.uid()) or public.is_platform_admin());

create policy "partner_profiles_select_self_or_admin" on public.partner_profiles
  for select to authenticated using (id = (select auth.uid()) or public.is_platform_admin());
create policy "partner_profiles_update_self_or_admin" on public.partner_profiles
  for update to authenticated using (id = (select auth.uid()) or public.is_platform_admin())
  with check (id = (select auth.uid()) or public.is_platform_admin());

create policy "restaurants_select_owner_or_admin" on public.restaurants
  for select to authenticated using (owner_id = (select auth.uid()) or public.is_platform_admin());
create policy "restaurants_update_owner_or_admin" on public.restaurants
  for update to authenticated using (owner_id = (select auth.uid()) or public.is_platform_admin())
  with check (owner_id = (select auth.uid()) or public.is_platform_admin());
create policy "restaurants_insert_owner" on public.restaurants
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'restaurant')
  );

create policy "menu_items_select_restaurant_or_admin" on public.menu_items
  for select to authenticated using (
    public.is_platform_admin()
    or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = (select auth.uid()))
  );
create policy "menu_items_insert_restaurant_or_admin" on public.menu_items
  for insert to authenticated with check (
    public.is_platform_admin()
    or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = (select auth.uid()))
  );
create policy "menu_items_update_restaurant_or_admin" on public.menu_items
  for update to authenticated using (
    public.is_platform_admin()
    or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = (select auth.uid()))
  ) with check (
    public.is_platform_admin()
    or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = (select auth.uid()))
  );
create policy "menu_items_delete_restaurant_or_admin" on public.menu_items
  for delete to authenticated using (
    public.is_platform_admin()
    or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = (select auth.uid()))
  );

create policy "active_service_pricing_read" on public.service_pricing
  for select to authenticated using (active or public.is_platform_admin());
create policy "admin_manage_service_pricing" on public.service_pricing
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy "commission_rules_authenticated_read" on public.commission_rules
  for select to authenticated using (true);
create policy "admin_manage_commission_rules" on public.commission_rules
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "rides_select_customer_partner_admin" on public.rides
  for select to authenticated using (
    customer_id = (select auth.uid())
    or partner_id = (select auth.uid())
    or public.is_platform_admin()
  );
create policy "deliveries_select_customer_partner_admin" on public.deliveries
  for select to authenticated using (
    customer_id = (select auth.uid())
    or partner_id = (select auth.uid())
    or public.is_platform_admin()
  );
create policy "food_orders_select_customer_restaurant_admin" on public.food_orders
  for select to authenticated using (
    customer_id = (select auth.uid())
    or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = (select auth.uid()))
    or public.is_platform_admin()
  );

create policy "ledger_select_account_owner_or_admin" on public.ledger_entries
  for select to authenticated using (account_id = (select auth.uid()) or public.is_platform_admin());
create policy "payouts_select_owner_or_admin" on public.payout_requests
  for select to authenticated using (partner_id = (select auth.uid()) or public.is_platform_admin());
create policy "payouts_create_own_request" on public.payout_requests
  for insert to authenticated with check (
    partner_id = (select auth.uid())
    and status = 'requested'
    and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'partner')
  );
create policy "payouts_admin_update" on public.payout_requests
  for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "audit_logs_admin_read" on public.audit_logs
  for select to authenticated using (public.is_platform_admin());
create policy "partner_documents_owner_or_admin_read" on public.partner_documents
  for select to authenticated using (partner_id = (select auth.uid()) or public.is_platform_admin());
create policy "partner_documents_owner_submit" on public.partner_documents
  for insert to authenticated with check (
    partner_id = (select auth.uid())
    and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'partner')
  );

revoke update on public.profiles from authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
revoke update on public.partner_profiles from authenticated;
grant update (vehicle_type, vehicle_registration, availability) on public.partner_profiles to authenticated;
revoke update on public.restaurants from authenticated;
grant update (name, description, address, opening_hours) on public.restaurants to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'verification-documents',
  'verification-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

create policy "partner_upload_own_verification_documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'verification-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'partner')
  );
create policy "admin_read_verification_documents"
  on storage.objects for select to authenticated
  using (bucket_id = 'verification-documents' and public.is_platform_admin());
