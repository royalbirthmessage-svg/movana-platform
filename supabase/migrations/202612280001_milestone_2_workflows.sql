create type public.application_kind as enum ('partner', 'restaurant');
create type public.application_status as enum ('pending', 'approved', 'rejected');

create table public.partner_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null unique references public.profiles(id) on delete cascade,
  kind public.application_kind not null,
  status public.application_status not null default 'pending',
  vehicle_type public.ride_type,
  vehicle_registration text,
  restaurant_name text,
  restaurant_address text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (kind = 'partner' and vehicle_type is not null and vehicle_registration is not null
      and restaurant_name is null and restaurant_address is null)
    or
    (kind = 'restaurant' and vehicle_type is null and vehicle_registration is null
      and restaurant_name is not null and restaurant_address is not null)
  )
);

create trigger partner_applications_updated_at before update on public.partner_applications
  for each row execute function public.set_updated_at();

create table public.ride_quotes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  service_code text not null check (service_code in ('ride_motorcycle', 'ride_car', 'delivery')),
  origin_label text not null,
  destination_label text not null,
  distance_metres integer not null check (distance_metres > 0),
  duration_seconds integer not null check (duration_seconds > 0),
  fare_minor bigint not null check (fare_minor > 0),
  pricing_snapshot jsonb not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.deliveries
  add column estimated_distance_metres integer check (estimated_distance_metres is null or estimated_distance_metres > 0),
  add column estimated_duration_seconds integer check (estimated_duration_seconds is null or estimated_duration_seconds > 0),
  add column pricing_snapshot jsonb not null default '{}'::jsonb,
  add column completed_at timestamptz;

alter table public.food_orders
  add column fulfillment_method text not null default 'pickup'
    check (fulfillment_method in ('pickup')),
  add column cancellation_reason text not null default '';

alter table public.ledger_entries
  add column direction text not null default 'credit'
    check (direction in ('credit', 'debit'));
alter table public.payout_requests
  add column provider_reference text unique;

alter table public.menu_items
  add constraint menu_item_price_reasonable check (price_minor <= 10000000000000);
alter table public.service_pricing
  add constraint service_price_reasonable check (
    base_fare_minor <= 10000000000000
    and minimum_fare_minor <= 10000000000000
    and per_kilometre_minor <= 10000000000000
    and per_minute_minor <= 10000000000000
  );

create index partner_applications_status_created_idx
  on public.partner_applications (status, created_at);
create index ride_quotes_customer_expires_idx
  on public.ride_quotes (customer_id, expires_at)
  where consumed_at is null;
create index rides_status_requested_idx on public.rides (status, requested_at)
  where status = 'requested' and partner_id is null;
create index deliveries_status_created_idx on public.deliveries (status, created_at)
  where status = 'requested' and partner_id is null;
create index food_orders_restaurant_status_idx
  on public.food_orders (restaurant_id, status, created_at desc);

create or replace function public.audit_pricing_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    coalesce((select auth.uid()), new.updated_by),
    case when tg_op = 'INSERT' then 'pricing_created' else 'pricing_updated' end,
    'service_pricing',
    new.service_code,
    jsonb_build_object(
      'base_fare_minor', new.base_fare_minor,
      'minimum_fare_minor', new.minimum_fare_minor,
      'per_kilometre_minor', new.per_kilometre_minor,
      'per_minute_minor', new.per_minute_minor,
      'active', new.active
    )
  );
  return new;
end;
$$;

create trigger service_pricing_audit
  after insert or update on public.service_pricing
  for each row execute function public.audit_pricing_change();

create or replace function public.audit_commission_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    coalesce((select auth.uid()), new.updated_by),
    case when tg_op = 'INSERT' then 'commission_created' else 'commission_updated' end,
    'commission_rule',
    new.ride_type::text,
    jsonb_build_object('rate_basis_points', new.rate_basis_points)
  );
  return new;
end;
$$;

create trigger commission_rules_audit
  after insert or update on public.commission_rules
  for each row execute function public.audit_commission_change();

create or replace function public.prevent_pricing_rule_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'Pricing history is retained; deactivate the rule instead';
end;
$$;

create trigger service_pricing_no_delete
  before delete on public.service_pricing
  for each row execute function public.prevent_pricing_rule_delete();
create trigger commission_rules_no_delete
  before delete on public.commission_rules
  for each row execute function public.prevent_pricing_rule_delete();

create or replace function public.audit_role_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
    values (
      (select auth.uid()), 'account_role_changed', 'profile', new.id::text,
      jsonb_build_object('previous_role', old.role, 'new_role', new.role)
    );
  end if;
  return new;
end;
$$;

create trigger profiles_role_audit
  after update of role on public.profiles
  for each row execute function public.audit_role_change();

create or replace function public.audit_restaurant_activation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_active is distinct from old.is_active then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
    values (
      (select auth.uid()),
      case when new.is_active then 'restaurant_activated' else 'restaurant_deactivated' end,
      'restaurant', new.id::text, '{}'::jsonb
    );
  end if;
  return new;
end;
$$;

create trigger restaurants_activation_audit
  after update of is_active on public.restaurants
  for each row execute function public.audit_restaurant_activation();

alter table public.partner_applications enable row level security;
alter table public.ride_quotes enable row level security;

create policy "applications_select_applicant_or_admin" on public.partner_applications
  for select to authenticated
  using (applicant_id = (select auth.uid()) or public.is_platform_admin());
create policy "applications_insert_customer" on public.partner_applications
  for insert to authenticated
  with check (
    applicant_id = (select auth.uid())
    and status = 'pending'
    and reviewed_by is null
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'customer'
    )
  );
create policy "applications_admin_read" on public.partner_applications
  for select to authenticated using (public.is_platform_admin());
drop policy if exists "applications_admin_update" on public.partner_applications;

drop policy if exists "admin_manage_service_pricing" on public.service_pricing;
create policy "admin_insert_service_pricing" on public.service_pricing
  for insert to authenticated with check (public.is_platform_admin());
create policy "admin_update_service_pricing" on public.service_pricing
  for update to authenticated using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists "admin_manage_commission_rules" on public.commission_rules;
create policy "admin_insert_commission_rules" on public.commission_rules
  for insert to authenticated with check (public.is_platform_admin());
create policy "admin_update_commission_rules" on public.commission_rules
  for update to authenticated using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists "payouts_admin_update" on public.payout_requests;
revoke insert, update on public.payout_requests from authenticated;

create policy "active_restaurants_discoverable" on public.restaurants
  for select to authenticated using (is_active or owner_id = (select auth.uid()) or public.is_platform_admin());
create policy "available_menu_items_discoverable" on public.menu_items
  for select to authenticated using (
    public.is_platform_admin()
    or exists (
      select 1 from public.restaurants r
      where r.id = restaurant_id
        and (r.owner_id = (select auth.uid()) or (r.is_active and available))
    )
  );

create policy "partners_view_open_jobs" on public.rides
  for select to authenticated using (
    status = 'requested' and partner_id is null
    and exists (
      select 1 from public.partner_profiles pp
      join public.profiles p on p.id = pp.id
      where pp.id = (select auth.uid())
        and pp.verification_status = 'verified'
        and pp.availability
        and p.role = 'partner'
    )
  );
create policy "partners_view_open_deliveries" on public.deliveries
  for select to authenticated using (
    status = 'requested' and partner_id is null
    and exists (
      select 1 from public.partner_profiles pp
      join public.profiles p on p.id = pp.id
      where pp.id = (select auth.uid())
        and pp.verification_status = 'verified'
        and pp.availability
        and p.role = 'partner'
    )
  );

create policy "restaurants_view_own_orders" on public.food_orders
  for select to authenticated using (
    exists (
      select 1 from public.restaurants r
      where r.id = restaurant_id and r.owner_id = (select auth.uid())
    )
  );

create policy "partner_documents_submit_after_application" on public.partner_documents
  for insert to authenticated with check (
    partner_id = (select auth.uid())
    and review_status = 'pending'
    and reviewed_by is null
    and exists (
      select 1 from public.partner_applications a
      where a.applicant_id = (select auth.uid())
        and a.kind = 'partner' and a.status = 'pending'
    )
  );

drop policy if exists "partner_upload_own_verification_documents" on storage.objects;
create policy "partner_upload_own_verification_documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'verification-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.partner_applications a
      where a.applicant_id = (select auth.uid())
        and a.kind = 'partner' and a.status = 'pending'
    )
  );

create policy "partners_read_own_verification_objects"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'verification-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create or replace function public.submit_partner_application(
  p_kind public.application_kind,
  p_vehicle_type public.ride_type default null,
  p_vehicle_registration text default null,
  p_restaurant_name text default null,
  p_restaurant_address text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_application_id uuid;
begin
  if auth.uid() is null
     or not exists (
       select 1 from public.profiles
       where id = (select auth.uid()) and role = 'customer'
     ) then
    raise exception 'Only customer accounts can apply';
  end if;
  if p_kind = 'partner' and (
    p_vehicle_type is null
    or length(trim(coalesce(p_vehicle_registration, ''))) not between 3 and 24
    or p_restaurant_name is not null or p_restaurant_address is not null
  ) then
    raise exception 'Partner vehicle details are invalid';
  end if;
  if p_kind = 'restaurant' and (
    p_vehicle_type is not null or p_vehicle_registration is not null
    or length(trim(coalesce(p_restaurant_name, ''))) not between 2 and 160
    or length(trim(coalesce(p_restaurant_address, ''))) not between 5 and 240
  ) then
    raise exception 'Restaurant details are invalid';
  end if;

  select id into v_application_id
  from public.partner_applications
  where applicant_id = (select auth.uid())
  for update;

  if found then
    if exists (
      select 1 from public.partner_applications
      where id = v_application_id and status <> 'rejected'
    ) then
      raise exception 'An application is already pending or approved';
    end if;
    update public.partner_applications
    set kind = p_kind,
        status = 'pending',
        vehicle_type = p_vehicle_type,
        vehicle_registration = nullif(trim(p_vehicle_registration), ''),
        restaurant_name = nullif(trim(p_restaurant_name), ''),
        restaurant_address = nullif(trim(p_restaurant_address), ''),
        reviewed_by = null,
        review_note = ''
    where id = v_application_id;
  else
    insert into public.partner_applications (
      applicant_id, kind, vehicle_type, vehicle_registration,
      restaurant_name, restaurant_address
    ) values (
      (select auth.uid()), p_kind, p_vehicle_type,
      nullif(trim(p_vehicle_registration), ''),
      nullif(trim(p_restaurant_name), ''),
      nullif(trim(p_restaurant_address), '')
    ) returning id into v_application_id;
  end if;
  return v_application_id;
end;
$$;

create table public.rate_limit_windows (
  user_id uuid not null references public.profiles(id) on delete cascade,
  bucket text not null,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0),
  primary key (user_id, bucket)
);
alter table public.rate_limit_windows enable row level security;

create function public.consume_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window timestamptz;
  v_count integer;
begin
  if auth.uid() is null or p_bucket <> 'route_quote'
     or length(p_bucket) not between 1 and 64
     or p_limit not between 1 and 1000 or p_window_seconds not between 1 and 86400 then
    return false;
  end if;

  insert into public.rate_limit_windows (user_id, bucket, window_started_at, request_count)
  values ((select auth.uid()), p_bucket, v_now, 1)
  on conflict (user_id, bucket) do update
    set window_started_at = case
          when rate_limit_windows.window_started_at <= v_now - make_interval(secs => p_window_seconds)
          then v_now else rate_limit_windows.window_started_at end,
        request_count = case
          when rate_limit_windows.window_started_at <= v_now - make_interval(secs => p_window_seconds)
          then 1 else rate_limit_windows.request_count + 1 end
  returning window_started_at, request_count into v_window, v_count;

  return v_count <= p_limit;
end;
$$;

create or replace function public.create_ride_from_quote(
  p_quote_id uuid,
  p_ride_type public.ride_type,
  p_payment_method public.payment_method
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quote public.ride_quotes%rowtype;
  v_ride_id uuid;
begin
  if auth.uid() is null or p_payment_method <> 'cash'
     or not exists (
       select 1 from public.profiles
       where id = (select auth.uid()) and role = 'customer'
     ) then
    raise exception 'Ride booking is not available for this account or payment method';
  end if;

  select * into v_quote
  from public.ride_quotes
  where id = p_quote_id
    and customer_id = (select auth.uid())
    and service_code = case p_ride_type
      when 'motorcycle' then 'ride_motorcycle'
      when 'car' then 'ride_car'
    end
    and consumed_at is null
    and expires_at > now()
  for update;

  if not found then raise exception 'Quote expired or already used; request a new quote'; end if;

  insert into public.rides (
    customer_id, ride_type, pickup_label, dropoff_label,
    estimated_distance_metres, estimated_duration_seconds,
    fare_minor, payment_method, pricing_snapshot
  ) values (
    (select auth.uid()), p_ride_type, v_quote.origin_label, v_quote.destination_label,
    v_quote.distance_metres, v_quote.duration_seconds,
    v_quote.fare_minor, 'cash', v_quote.pricing_snapshot
  ) returning id into v_ride_id;

  update public.ride_quotes set consumed_at = now() where id = v_quote.id;
  return v_ride_id;
end;
$$;

create or replace function public.create_delivery_from_quote(
  p_quote_id uuid,
  p_sender_name text,
  p_sender_phone text,
  p_recipient_name text,
  p_recipient_phone text,
  p_payment_method public.payment_method
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quote public.ride_quotes%rowtype;
  v_delivery_id uuid;
begin
  if auth.uid() is null or p_payment_method <> 'cash'
     or not exists (
       select 1 from public.profiles
       where id = (select auth.uid()) and role = 'customer'
     )
     or length(trim(p_sender_name)) not between 2 and 100
     or length(trim(p_recipient_name)) not between 2 and 100
     or length(trim(p_sender_phone)) not between 7 and 24
     or length(trim(p_recipient_phone)) not between 7 and 24 then
    raise exception 'Delivery request details are invalid or unavailable';
  end if;

  select * into v_quote
  from public.ride_quotes
  where id = p_quote_id and customer_id = (select auth.uid())
    and service_code = 'delivery'
    and consumed_at is null and expires_at > now()
  for update;

  if not found then raise exception 'Quote expired or already used; request a new quote'; end if;

  insert into public.deliveries (
    customer_id, status, sender_name, sender_phone,
    recipient_name, recipient_phone, pickup_address, dropoff_address,
    estimated_distance_metres, estimated_duration_seconds,
    fare_minor, payment_method, pricing_snapshot
  ) values (
    (select auth.uid()), 'requested', trim(p_sender_name), trim(p_sender_phone),
    trim(p_recipient_name), trim(p_recipient_phone),
    v_quote.origin_label, v_quote.destination_label,
    v_quote.distance_metres, v_quote.duration_seconds,
    v_quote.fare_minor, 'cash', v_quote.pricing_snapshot
  ) returning id into v_delivery_id;

  update public.ride_quotes set consumed_at = now() where id = v_quote.id;
  return v_delivery_id;
end;
$$;

create or replace function public.accept_ride_request(p_ride_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_partner public.partner_profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_partner from public.partner_profiles
  where id = (select auth.uid()) for update;
  if not found or not v_partner.availability or v_partner.verification_status <> 'verified'
     or not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'partner') then
    raise exception 'Verified partner availability is required';
  end if;

  update public.rides set partner_id = (select auth.uid()), status = 'matched'
  where id = p_ride_id and partner_id is null and status = 'requested'
    and ride_type = v_partner.vehicle_type;
  if not found then raise exception 'Ride is no longer available or does not match your vehicle'; end if;
  update public.partner_profiles set availability = false where id = (select auth.uid());
end;
$$;

create or replace function public.accept_delivery_request(p_delivery_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_partner public.partner_profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_partner from public.partner_profiles
  where id = (select auth.uid()) for update;
  if not found or not v_partner.availability or v_partner.verification_status <> 'verified'
     or not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'partner') then
    raise exception 'Verified partner availability is required';
  end if;

  update public.deliveries set partner_id = (select auth.uid()), status = 'matched'
  where id = p_delivery_id and partner_id is null and status = 'requested';
  if not found then raise exception 'Delivery is no longer available'; end if;
  update public.partner_profiles set availability = false where id = (select auth.uid());
end;
$$;

create or replace function public.advance_partner_ride(p_ride_id uuid, p_next_status public.ride_status)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ride public.rides%rowtype;
  v_rate integer;
  v_commission bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_ride from public.rides
  where id = p_ride_id and partner_id = (select auth.uid()) for update;
  if not found then raise exception 'Ride not found'; end if;

  if (v_ride.status = 'matched' and p_next_status = 'driver_arriving')
     or (v_ride.status = 'driver_arriving' and p_next_status = 'in_progress') then
    update public.rides set status = p_next_status where id = p_ride_id;
    return;
  end if;

  if v_ride.status <> 'in_progress' or p_next_status <> 'completed' then
    raise exception 'Invalid ride status transition';
  end if;
  if v_ride.fare_minor is null or v_ride.fare_minor <= 0 then
    raise exception 'Ride fare is missing; completion is blocked';
  end if;

  v_rate := nullif(v_ride.pricing_snapshot ->> 'commission_basis_points', '')::integer;
  if v_rate is null then
    select rate_basis_points into v_rate
    from public.commission_rules where ride_type = v_ride.ride_type;
  end if;
  if v_rate is null or v_rate not between 0 and 10000 then
    raise exception 'Commission rule is not configured';
  end if;

  v_commission := (v_ride.fare_minor * v_rate + 5000) / 10000;
  update public.rides set status = 'completed', final_fare_minor = fare_minor,
    completed_at = now() where id = p_ride_id;

  insert into public.ledger_entries (
    account_id, ride_id, kind, amount_minor, currency, direction, idempotency_key, metadata
  ) values
    (v_ride.customer_id, p_ride_id, 'payment', v_ride.fare_minor, 'NGN', 'debit',
     'ride:' || p_ride_id::text || ':cash-customer', jsonb_build_object('method', 'cash')),
    (auth.uid(), p_ride_id, 'payment', v_ride.fare_minor, 'NGN', 'credit',
     'ride:' || p_ride_id::text || ':cash-partner', jsonb_build_object('method', 'cash'));
  if v_commission > 0 then
    insert into public.ledger_entries (
      account_id, ride_id, kind, amount_minor, currency, direction, idempotency_key, metadata
    ) values (
      auth.uid(), p_ride_id, 'commission', v_commission, 'NGN', 'debit',
      'ride:' || p_ride_id::text || ':commission',
      jsonb_build_object('rate_basis_points', v_rate)
    );
  end if;
end;
$$;

create or replace function public.advance_partner_delivery(p_delivery_id uuid, p_next_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_delivery public.deliveries%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_delivery from public.deliveries
  where id = p_delivery_id and partner_id = (select auth.uid()) for update;
  if not found then raise exception 'Delivery not found'; end if;

  if not (
    (v_delivery.status = 'matched' and p_next_status = 'picked_up')
    or (v_delivery.status = 'picked_up' and p_next_status = 'in_transit')
    or (v_delivery.status = 'in_transit' and p_next_status = 'delivered')
  ) then
    raise exception 'Invalid delivery status transition';
  end if;
  if p_next_status = 'delivered' then
    if v_delivery.fare_minor is null or v_delivery.fare_minor <= 0 then
      raise exception 'Delivery fare is missing; completion is blocked';
    end if;
    update public.deliveries set status = p_next_status, completed_at = now()
    where id = p_delivery_id;
    insert into public.ledger_entries (
      account_id, delivery_id, kind, amount_minor, currency, direction, idempotency_key, metadata
    ) values
      (v_delivery.customer_id, p_delivery_id, 'payment', v_delivery.fare_minor, 'NGN', 'debit',
       'delivery:' || p_delivery_id::text || ':cash-customer', jsonb_build_object('method', 'cash')),
      (auth.uid(), p_delivery_id, 'payment', v_delivery.fare_minor, 'NGN', 'credit',
       'delivery:' || p_delivery_id::text || ':cash-partner', jsonb_build_object('method', 'cash'));
  else
    update public.deliveries set status = p_next_status where id = p_delivery_id;
  end if;
end;
$$;

create or replace function public.create_food_order(
  p_restaurant_id uuid,
  p_cart jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_id uuid;
  v_items jsonb;
  v_subtotal bigint;
  v_item_count integer;
begin
  if auth.uid() is null
     or not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'customer')
     or not exists (select 1 from public.restaurants where id = p_restaurant_id and is_active) then
    raise exception 'Order details are invalid or the restaurant is unavailable';
  end if;
  if p_cart is null or jsonb_typeof(p_cart) <> 'array' then
    raise exception 'Order basket must be a list of menu items';
  end if;
  if jsonb_array_length(p_cart) not between 1 and 30 then
    raise exception 'Order basket must contain between one and thirty items';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_cart) as x(menu_item_id uuid, quantity integer)
    where x.menu_item_id is null or x.quantity is null or x.quantity not between 1 and 20
  ) then
    raise exception 'Menu item identifiers and quantities are required';
  end if;

  select count(*), coalesce(sum(mi.price_minor * x.quantity), 0),
    jsonb_agg(jsonb_build_object(
      'menu_item_id', mi.id,
      'name', mi.name,
      'quantity', x.quantity,
      'unit_price_minor', mi.price_minor,
      'line_total_minor', mi.price_minor * x.quantity
    ))
  into v_item_count, v_subtotal, v_items
  from jsonb_to_recordset(p_cart) as x(menu_item_id uuid, quantity integer)
  join public.menu_items mi
    on mi.id = x.menu_item_id
   and mi.restaurant_id = p_restaurant_id
   and mi.available;

  if v_item_count <> jsonb_array_length(p_cart)
     or exists (
       select 1 from jsonb_to_recordset(p_cart) as x(menu_item_id uuid, quantity integer)
       where x.quantity not between 1 and 20
     ) then
    raise exception 'One or more menu items are unavailable or quantities are invalid';
  end if;

  insert into public.food_orders (
    customer_id, restaurant_id, status, items, subtotal_minor, delivery_fee_minor,
    total_minor, currency, payment_method, fulfillment_method
  ) values (
    (select auth.uid()), p_restaurant_id, 'placed', v_items, v_subtotal, 0,
    v_subtotal, 'NGN', 'cash', 'pickup'
  ) returning id into v_order_id;
  return v_order_id;
end;
$$;

create or replace function public.advance_food_order(p_order_id uuid, p_next_status text, p_cancel_reason text default '')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.food_orders%rowtype;
  v_owner uuid;
  v_allowed boolean := false;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_order from public.food_orders
  where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  select owner_id into v_owner from public.restaurants where id = v_order.restaurant_id;

  if v_order.customer_id = (select auth.uid()) then
    v_allowed := v_order.status = 'placed' and p_next_status = 'cancelled'
      and length(trim(p_cancel_reason)) between 5 and 240;
  elsif v_owner = (select auth.uid()) or public.is_platform_admin() then
    v_allowed := (v_order.status = 'placed' and p_next_status in ('accepted', 'cancelled'))
      or (v_order.status = 'accepted' and p_next_status in ('preparing', 'cancelled'))
      or (v_order.status = 'preparing' and p_next_status = 'ready')
      or (v_order.status = 'ready' and p_next_status = 'completed');
  end if;
  if p_next_status = 'cancelled' and length(trim(p_cancel_reason)) not between 5 and 240 then
    raise exception 'A cancellation reason is required';
  end if;
  if not v_allowed then raise exception 'Order status transition is not allowed'; end if;

  if p_next_status = 'cancelled' then
    update public.food_orders set status = p_next_status,
      cancellation_reason = trim(p_cancel_reason) where id = p_order_id;
    return;
  end if;

  update public.food_orders set status = p_next_status where id = p_order_id;
  if p_next_status = 'completed' then
    insert into public.ledger_entries (
      account_id, food_order_id, kind, amount_minor, currency, direction, idempotency_key, metadata
    ) values
      (v_order.customer_id, p_order_id, 'payment', v_order.total_minor, 'NGN', 'debit',
       'food:' || p_order_id::text || ':cash-customer', jsonb_build_object('method', 'cash')),
      (v_owner, p_order_id, 'payment', v_order.total_minor, 'NGN', 'credit',
       'food:' || p_order_id::text || ':cash-restaurant', jsonb_build_object('method', 'cash'));
  end if;
end;
$$;

create or replace function public.review_partner_application(
  p_application_id uuid,
  p_approved boolean,
  p_review_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_application public.partner_applications%rowtype;
  v_document_count integer;
begin
  if auth.uid() is null or not public.is_platform_admin() then
    raise exception 'Administrator access required';
  end if;
  select * into v_application from public.partner_applications
  where id = p_application_id and status = 'pending' for update;
  if not found then raise exception 'Application not found or already reviewed'; end if;

  if p_approved and v_application.kind = 'partner' then
    select count(distinct document_type) into v_document_count
    from public.partner_documents
    where partner_id = v_application.applicant_id
      and document_type in ('identity', 'licence')
      and review_status = 'pending';
    if v_document_count < 2 then
      raise exception 'Identity and licence documents are required before approval';
    end if;
    insert into public.partner_profiles (id, vehicle_type, vehicle_registration)
    values (v_application.applicant_id, v_application.vehicle_type, v_application.vehicle_registration);
    update public.profiles set role = 'partner' where id = v_application.applicant_id;
  elsif p_approved then
    insert into public.restaurants (owner_id, name, address, is_active)
    values (
      v_application.applicant_id, v_application.restaurant_name, v_application.restaurant_address, false
    );
    update public.profiles set role = 'restaurant' where id = v_application.applicant_id;
  end if;

  update public.partner_applications
  set status = case when p_approved then 'approved'::public.application_status else 'rejected'::public.application_status end,
      reviewed_by = (select auth.uid()),
      review_note = left(trim(p_review_note), 500)
  where id = p_application_id;
  update public.partner_documents
  set review_status = case when p_approved then 'approved' else 'rejected' end,
      reviewed_by = (select auth.uid())
  where partner_id = v_application.applicant_id and review_status = 'pending'
    and v_application.kind = 'partner';
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()),
    case when p_approved then 'application_approved' else 'application_rejected' end,
    'partner_application', p_application_id::text,
    jsonb_build_object('applicant_id', v_application.applicant_id, 'kind', v_application.kind)
  );
end;
$$;

create or replace function public.create_payout_request(p_amount_minor bigint)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_available bigint;
  v_reserved bigint;
  v_payout_id uuid;
begin
  if auth.uid() is null or p_amount_minor <= 0
     or not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'partner') then
    raise exception 'Payout request is not valid for this account';
  end if;
  perform 1 from public.partner_profiles where id = (select auth.uid()) for update;
  select coalesce(sum(case direction when 'credit' then amount_minor else -amount_minor end), 0)
  into v_available from public.ledger_entries where account_id = (select auth.uid());
  select coalesce(sum(amount_minor), 0) into v_reserved
  from public.payout_requests
  where partner_id = (select auth.uid()) and status in ('requested', 'approved', 'processing');
  if p_amount_minor > v_available - v_reserved then
    raise exception 'Requested amount exceeds available earnings';
  end if;

  insert into public.payout_requests (partner_id, amount_minor)
  values ((select auth.uid()), p_amount_minor) returning id into v_payout_id;
  return v_payout_id;
end;
$$;

create or replace function public.review_payout_request(
  p_payout_id uuid,
  p_next_status text,
  p_provider_reference text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payout public.payout_requests%rowtype;
  v_allowed boolean := false;
begin
  if auth.uid() is null or not public.is_platform_admin() then
    raise exception 'Administrator access required';
  end if;
  select * into v_payout from public.payout_requests
  where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;
  perform 1 from public.partner_profiles where id = v_payout.partner_id for update;
  if not found then raise exception 'Partner financial profile not found'; end if;

  v_allowed := (v_payout.status = 'requested' and p_next_status in ('approved', 'rejected'))
    or (v_payout.status = 'approved' and p_next_status in ('processing', 'rejected'))
    or (v_payout.status = 'processing' and p_next_status = 'paid');
  if not v_allowed then raise exception 'Payout status transition is not allowed'; end if;
  if p_next_status = 'paid'
     and length(trim(coalesce(p_provider_reference, ''))) not between 3 and 120 then
    raise exception 'A verified provider transfer reference is required';
  end if;

  update public.payout_requests set status = p_next_status,
    reviewed_by = (select auth.uid()),
    provider_reference = case when p_next_status = 'paid' then trim(p_provider_reference) else provider_reference end
  where id = p_payout_id;
  if p_next_status = 'paid' then
    insert into public.ledger_entries (
      account_id, kind, amount_minor, currency, direction, provider_reference, idempotency_key, metadata
    ) values (
      v_payout.partner_id, 'payout', v_payout.amount_minor, 'NGN', 'debit',
      trim(p_provider_reference), 'payout:' || p_payout_id::text,
      jsonb_build_object('payout_id', p_payout_id)
    );
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()), 'payout_' || p_next_status, 'payout_request', p_payout_id::text,
    jsonb_build_object('partner_id', v_payout.partner_id, 'amount_minor', v_payout.amount_minor)
  );
end;
$$;

grant execute on function public.consume_rate_limit(text, integer, integer) to authenticated;
grant execute on function public.submit_partner_application(public.application_kind, public.ride_type, text, text, text) to authenticated;
grant execute on function public.create_ride_from_quote(uuid, public.ride_type, public.payment_method) to authenticated;
grant execute on function public.create_delivery_from_quote(uuid, text, text, text, text, public.payment_method) to authenticated;
grant execute on function public.accept_ride_request(uuid) to authenticated;
grant execute on function public.accept_delivery_request(uuid) to authenticated;
grant execute on function public.advance_partner_ride(uuid, public.ride_status) to authenticated;
grant execute on function public.advance_partner_delivery(uuid, text) to authenticated;
grant execute on function public.create_food_order(uuid, jsonb) to authenticated;
grant execute on function public.advance_food_order(uuid, text, text) to authenticated;
grant execute on function public.review_partner_application(uuid, boolean, text) to authenticated;
grant execute on function public.create_payout_request(bigint) to authenticated;
grant execute on function public.review_payout_request(uuid, text, text) to authenticated;
