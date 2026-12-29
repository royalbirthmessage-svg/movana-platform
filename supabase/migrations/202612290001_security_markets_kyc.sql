create type public.staff_role as enum (
  'operations_manager',
  'finance_manager',
  'kyc_officer',
  'customer_support',
  'restaurant_manager'
);

create type public.kyc_status as enum (
  'pending',
  'in_review',
  'requires_information',
  'approved',
  'rejected'
);

create table public.platform_ownership (
  singleton boolean primary key default true check (singleton),
  owner_id uuid not null unique references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

alter table public.platform_ownership enable row level security;

create or replace function public.is_platform_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.platform_ownership o
    join public.profiles p on p.id = o.owner_id
    where o.singleton and o.owner_id = (select auth.uid()) and p.role = 'admin'
  );
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_platform_owner();
$$;

create table public.staff_accounts (
  user_id uuid primary key references public.profiles(id) on delete restrict,
  staff_role public.staff_role not null,
  restaurant_id uuid references public.restaurants(id) on delete set null,
  active boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.staff_accounts enable row level security;
create policy "staff_read_self_or_owner" on public.staff_accounts
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_platform_owner());

create or replace function public.has_platform_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_platform_owner()
    or exists (
      select 1 from public.staff_accounts s
      join public.profiles p on p.id = s.user_id
      where s.user_id = (select auth.uid())
        and s.active and p.role = 'admin'
        and case s.staff_role
          when 'operations_manager' then p_permission in (
            'dashboard.read', 'rides.read', 'deliveries.read', 'restaurants.read', 'orders.read'
          )
          when 'finance_manager' then p_permission in (
            'dashboard.read', 'finance.read', 'payouts.review', 'reports.read'
          )
          when 'kyc_officer' then p_permission in (
            'dashboard.read', 'kyc.read', 'kyc.review'
          )
          when 'customer_support' then p_permission in (
            'dashboard.read', 'customers.read', 'notifications.read'
          )
          when 'restaurant_manager' then p_permission in (
            'dashboard.read', 'restaurants.read', 'orders.read', 'restaurants.manage'
          )
          else false
        end
    );
$$;

create or replace function public.can_manage_restaurant(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_platform_owner()
    or exists (
      select 1 from public.staff_accounts s
      join public.profiles p on p.id = s.user_id
      where s.user_id = (select auth.uid())
        and s.active and s.staff_role = 'restaurant_manager'
        and p.role = 'admin' and s.restaurant_id = p_restaurant_id
    );
$$;

create or replace function public.manage_staff_account(
  p_user_id uuid,
  p_staff_role public.staff_role default null,
  p_active boolean default true,
  p_restaurant_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_previous public.staff_accounts%rowtype;
begin
  if not public.is_platform_owner() then
    raise exception 'Only the platform owner can manage staff accounts';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'The owner cannot replace or demote their own owner account';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'The staff member must register and verify an account first';
  end if;
  if p_staff_role = 'restaurant_manager'
     and (p_restaurant_id is null or not exists (select 1 from public.restaurants where id = p_restaurant_id)) then
    raise exception 'Restaurant managers must be assigned to an existing restaurant';
  end if;
  if p_staff_role is not null and p_staff_role <> 'restaurant_manager' and p_restaurant_id is not null then
    raise exception 'Only restaurant manager roles can be assigned to a restaurant';
  end if;

  select * into v_previous from public.staff_accounts where user_id = p_user_id for update;
  if p_staff_role is null then
    if not found then raise exception 'Staff account not found'; end if;
    delete from public.staff_accounts where user_id = p_user_id;
    update public.profiles set role = 'customer' where id = p_user_id and role = 'admin';
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
    values ((select auth.uid()), 'staff_access_revoked', 'staff_account', p_user_id::text,
      jsonb_build_object('previous_role', v_previous.staff_role));
    return;
  end if;

  if not exists (
    select 1 from auth.users u
    where u.id = p_user_id and u.email_confirmed_at is not null
  ) then
    raise exception 'Staff email must be verified before access is granted';
  end if;
  insert into public.staff_accounts (user_id, staff_role, restaurant_id, active, created_by)
  values (p_user_id, p_staff_role, p_restaurant_id, p_active, (select auth.uid()))
  on conflict (user_id) do update
    set staff_role = excluded.staff_role, restaurant_id = excluded.restaurant_id,
      active = excluded.active, updated_at = now();
  update public.profiles set role = 'admin' where id = p_user_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values ((select auth.uid()), 'staff_access_granted_or_updated', 'staff_account', p_user_id::text,
    jsonb_build_object('staff_role', p_staff_role, 'active', p_active));
end;
$$;

revoke all on function public.manage_staff_account(uuid, public.staff_role, boolean, uuid) from public;
grant execute on function public.manage_staff_account(uuid, public.staff_role, boolean, uuid) to authenticated;

create table public.market_configs (
  country_code text primary key check (country_code in ('NG', 'GB')),
  country_name text not null,
  currency_code text not null check (currency_code in ('NGN', 'GBP')),
  timezone_name text not null,
  locale text not null,
  phone_country_calling_code text not null,
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((country_code = 'NG' and currency_code = 'NGN')
      or (country_code = 'GB' and currency_code = 'GBP'))
);

create or replace function public.guard_market_activation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.country_code = 'GB' and new.enabled then
    raise exception 'UK activation is blocked until GBP booking, ledger, and payout workflows are implemented and validated';
  end if;
  return new;
end;
$$;

create trigger market_activation_guard
  before insert or update on public.market_configs
  for each row execute function public.guard_market_activation();

insert into public.market_configs
  (country_code, country_name, currency_code, timezone_name, locale, phone_country_calling_code, enabled)
values
  ('NG', 'Nigeria', 'NGN', 'Africa/Lagos', 'en-NG', '+234', true),
  ('GB', 'United Kingdom', 'GBP', 'Europe/London', 'en-GB', '+44', false);

create table public.market_service_areas (
  id uuid primary key default gen_random_uuid(),
  country_code text not null references public.market_configs(country_code),
  area_code text not null,
  name text not null,
  timezone_name text not null,
  boundary_geojson jsonb,
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (country_code, area_code)
);

insert into public.market_service_areas (country_code, area_code, name, timezone_name, enabled)
values ('NG', 'lagos', 'Lagos', 'Africa/Lagos', true), ('GB', 'london', 'London', 'Europe/London', false);

create table public.market_payment_providers (
  country_code text not null references public.market_configs(country_code),
  provider_code text not null check (provider_code in ('paystack', 'stripe')),
  enabled boolean not null default false,
  required_secret_names text[] not null default array[]::text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (country_code, provider_code)
);

insert into public.market_payment_providers (country_code, provider_code, required_secret_names)
values
  ('NG', 'paystack', array['PAYSTACK_SECRET_KEY', 'PAYSTACK_WEBHOOK_SECRET']),
  ('GB', 'stripe', array['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']);

alter table public.market_configs enable row level security;
alter table public.market_service_areas enable row level security;
alter table public.market_payment_providers enable row level security;
create policy "enabled_markets_read" on public.market_configs
  for select to authenticated using (enabled or public.is_platform_owner());
create policy "enabled_service_areas_read" on public.market_service_areas
  for select to authenticated using (enabled or public.is_platform_owner());
create policy "owner_manage_markets" on public.market_configs
  for all to authenticated using (public.is_platform_owner()) with check (public.is_platform_owner());
create policy "owner_manage_service_areas" on public.market_service_areas
  for all to authenticated using (public.is_platform_owner()) with check (public.is_platform_owner());
create policy "owner_manage_market_payment_providers" on public.market_payment_providers
  for all to authenticated using (public.is_platform_owner()) with check (public.is_platform_owner());
create policy "owner_read_market_payment_providers" on public.market_payment_providers
  for select to authenticated using (public.is_platform_owner());

alter table public.service_pricing add column country_code text not null default 'NG'
  references public.market_configs(country_code);
alter table public.service_pricing drop constraint if exists service_pricing_service_code_key;
alter table public.service_pricing drop constraint if exists service_pricing_currency_check;
alter table public.service_pricing add constraint service_pricing_market_currency_check
  check ((country_code = 'NG' and currency = 'NGN') or (country_code = 'GB' and currency = 'GBP'));
alter table public.service_pricing add constraint service_pricing_country_service_key
  unique (country_code, service_code);

create table public.kyc_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  country_code text not null references public.market_configs(country_code),
  legal_name text not null check (length(trim(legal_name)) between 2 and 160),
  date_of_birth date not null,
  address text not null check (length(trim(address)) between 5 and 300),
  identity_document_type text not null check (identity_document_type in ('national_id', 'passport', 'drivers_licence')),
  identity_last_four text not null check (identity_last_four ~ '^[A-Za-z0-9]{4}$'),
  status public.kyc_status not null default 'pending',
  review_note text not null default '',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  requested_information text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_of_birth <= current_date - interval '18 years')
);

create table public.kyc_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  submission_id uuid not null references public.kyc_submissions(id) on delete cascade,
  storage_path text not null unique,
  document_type text not null check (document_type in ('identity', 'profile_photo', 'vehicle', 'address')),
  content_type text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  check (document_type <> 'profile_photo' or content_type <> 'application/pdf')
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('account', 'kyc', 'ride', 'delivery', 'food', 'payment', 'system')),
  title text not null check (length(title) between 1 and 160),
  body text not null check (length(body) between 1 and 1000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  country_code text not null references public.market_configs(country_code),
  currency text not null check (currency in ('NGN', 'GBP')),
  amount_minor bigint not null check (amount_minor > 0),
  provider text not null check (provider in ('paystack', 'cash', 'manual')),
  provider_reference text unique,
  idempotency_key text not null unique,
  status text not null check (status in ('pending', 'succeeded', 'failed', 'refunded', 'reversed')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  check ((country_code = 'NG' and currency = 'NGN') or (country_code = 'GB' and currency = 'GBP'))
);

create table public.payout_provider_confirmations (
  payout_id uuid primary key references public.payout_requests(id) on delete restrict,
  provider text not null check (provider in ('paystack', 'stripe')),
  provider_reference text not null unique,
  provider_event_id text not null unique,
  status text not null check (status = 'succeeded'),
  confirmed_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.kyc_submissions enable row level security;
alter table public.kyc_documents enable row level security;
alter table public.notifications enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.payout_provider_confirmations enable row level security;
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke all on public.payout_provider_confirmations from anon, authenticated;
grant select, insert on public.payout_provider_confirmations to service_role;

create policy "kyc_owner_or_officer_read" on public.kyc_submissions
  for select to authenticated
  using (user_id = (select auth.uid()) or public.has_platform_permission('kyc.read'));
create policy "kyc_owner_insert" on public.kyc_submissions
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and status = 'pending' and reviewed_by is null and reviewed_at is null
    and review_note = '' and requested_information = ''
  );
create policy "kyc_owner_update_pending" on public.kyc_submissions
  for update to authenticated
  using (user_id = (select auth.uid()) and status in ('pending', 'requires_information'))
  with check (user_id = (select auth.uid()) and status = 'pending');
create policy "kyc_documents_owner_or_officer_read" on public.kyc_documents
  for select to authenticated
  using (user_id = (select auth.uid()) or public.has_platform_permission('kyc.read'));
create policy "kyc_documents_owner_insert" on public.kyc_documents
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and (storage.foldername(storage_path))[1] = (select auth.uid())::text
    and exists (select 1 from public.kyc_submissions s
      where s.id = submission_id and s.user_id = (select auth.uid()) and s.status = 'pending')
    and exists (select 1 from storage.objects o
      where o.bucket_id = 'kyc-private' and o.name = storage_path)
  );
create policy "notifications_owner_read" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications_owner_update" on public.notifications
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "platform_notifications_support_read" on public.notifications
  for select to authenticated using (public.has_platform_permission('notifications.read'));
create policy "payment_transactions_owner_or_finance_read" on public.payment_transactions
  for select to authenticated
  using (user_id = (select auth.uid()) or public.has_platform_permission('finance.read'));
create policy "payout_confirmations_finance_read" on public.payout_provider_confirmations
  for select to authenticated using (public.has_platform_permission('finance.read'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kyc-private', 'kyc-private', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "kyc_upload_own_documents" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'kyc-private' and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.kyc_submissions s
      where s.user_id = (select auth.uid()) and s.status in ('pending', 'requires_information'))
  );
create policy "kyc_read_own_or_authorized_documents" on storage.objects
  for select to authenticated using (
    bucket_id = 'kyc-private' and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.has_platform_permission('kyc.read')
    )
  );

create or replace function public.review_kyc_submission(
  p_submission_id uuid,
  p_decision public.kyc_status,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_submission public.kyc_submissions%rowtype;
  v_document_count integer;
  v_profile_role public.account_role;
begin
  if auth.uid() is null or not public.has_platform_permission('kyc.review') then
    raise exception 'KYC review permission required';
  end if;
  if p_decision not in ('approved', 'rejected', 'requires_information', 'in_review')
     or length(trim(coalesce(p_note, ''))) not between 3 and 1000 then
    raise exception 'A valid review decision and note are required';
  end if;
  select * into v_submission from public.kyc_submissions
  where id = p_submission_id and status in ('pending', 'in_review', 'requires_information')
  for update;
  if not found then raise exception 'KYC submission is not available for review'; end if;
  if v_submission.user_id = (select auth.uid()) then
    raise exception 'Reviewers cannot review their own identity submissions';
  end if;
  if p_decision = 'approved' then
    if not exists (select 1 from auth.users u where u.id = v_submission.user_id and u.phone_confirmed_at is not null) then
      raise exception 'A verified phone number is required before KYC approval';
    end if;
    select role into v_profile_role from public.profiles where id = v_submission.user_id;
    select count(distinct document_type) into v_document_count
    from public.kyc_documents where submission_id = p_submission_id;
    if v_document_count < 2 or not exists (
      select 1 from public.kyc_documents where submission_id = p_submission_id and document_type = 'identity'
    ) or not exists (
      select 1 from public.kyc_documents where submission_id = p_submission_id and document_type = 'profile_photo'
    ) or ((v_profile_role = 'partner' or exists (
      select 1 from public.partner_applications a
      where a.applicant_id = v_submission.user_id and a.kind = 'partner'
        and a.status = 'pending'
    )) and not exists (
      select 1 from public.kyc_documents where submission_id = p_submission_id and document_type = 'vehicle'
    )) then
      raise exception 'Required identity and profile photo documents are missing';
    end if;
  end if;

  update public.kyc_submissions set status = p_decision,
    review_note = case when p_decision in ('approved', 'rejected') then trim(p_note) else review_note end,
    requested_information = case when p_decision = 'requires_information' then trim(p_note) else '' end,
    reviewed_by = (select auth.uid()), reviewed_at = now()
  where id = p_submission_id;
  if p_decision in ('approved', 'rejected') then
    update public.kyc_documents set review_status = p_decision::text
    where submission_id = p_submission_id and review_status = 'pending';
    update public.partner_profiles
    set verification_status = case when p_decision = 'approved' then 'verified' else 'rejected' end,
        availability = false
    where id = v_submission.user_id;
  end if;
  insert into public.notifications (user_id, category, title, body)
  values (
    v_submission.user_id, 'kyc', 'Verification update',
    case p_decision
      when 'approved' then 'Your identity verification has been approved.'
      when 'rejected' then 'Your identity verification was not approved. Contact support.'
      when 'requires_information' then 'More information is needed: ' || trim(p_note)
      else 'Your identity verification is being reviewed.'
    end
  );
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values ((select auth.uid()), 'kyc_' || p_decision::text, 'kyc_submission',
    p_submission_id::text, jsonb_build_object('user_id', v_submission.user_id, 'decision', p_decision));
end;
$$;

grant execute on function public.review_kyc_submission(uuid, public.kyc_status, text) to authenticated;

create policy "admin_applications_read_for_kyc" on public.partner_applications
  for select to authenticated using (public.has_platform_permission('kyc.read'));
create policy "admin_documents_read_for_kyc" on public.partner_documents
  for select to authenticated using (public.has_platform_permission('kyc.read'));
create policy "platform_payment_records_finance_read" on public.ledger_entries
  for select to authenticated using (public.has_platform_permission('finance.read'));
create policy "platform_payout_records_finance_read" on public.payout_requests
  for select to authenticated using (public.has_platform_permission('finance.read'));
create policy "platform_rides_operations_read" on public.rides
  for select to authenticated using (public.has_platform_permission('rides.read'));
create policy "platform_deliveries_operations_read" on public.deliveries
  for select to authenticated using (public.has_platform_permission('deliveries.read'));
create policy "platform_orders_operations_read" on public.food_orders
  for select to authenticated using (
    (public.has_platform_permission('orders.read')
      and not exists (select 1 from public.staff_accounts s
        where s.user_id = (select auth.uid()) and s.staff_role = 'restaurant_manager'))
    or public.can_manage_restaurant(restaurant_id)
  );
drop policy if exists "platform_restaurants_read" on public.restaurants;
create policy "platform_restaurants_read" on public.restaurants
  for select to authenticated using (
    (public.has_platform_permission('restaurants.read')
      and not exists (select 1 from public.staff_accounts s
        where s.user_id = (select auth.uid()) and s.staff_role = 'restaurant_manager'))
    or public.can_manage_restaurant(id)
  );
create policy "restaurant_manager_read_assigned_menu" on public.menu_items
  for select to authenticated using (
    exists (select 1 from public.restaurants r
      where r.id = restaurant_id and public.can_manage_restaurant(r.id))
  );
create policy "restaurant_manager_add_assigned_menu" on public.menu_items
  for insert to authenticated with check (
    exists (select 1 from public.restaurants r
      where r.id = restaurant_id and public.can_manage_restaurant(r.id))
  );
create policy "restaurant_manager_update_assigned_menu" on public.menu_items
  for update to authenticated
  using (exists (select 1 from public.restaurants r
    where r.id = restaurant_id and public.can_manage_restaurant(r.id)))
  with check (exists (select 1 from public.restaurants r
    where r.id = restaurant_id and public.can_manage_restaurant(r.id)));
create policy "restaurant_manager_delete_assigned_menu" on public.menu_items
  for delete to authenticated using (
    exists (select 1 from public.restaurants r
      where r.id = restaurant_id and public.can_manage_restaurant(r.id))
  );
create policy "restaurant_manager_update_assigned_profile" on public.restaurants
  for update to authenticated
  using (public.can_manage_restaurant(id))
  with check (public.can_manage_restaurant(id));

create or replace function public.advance_food_order(
  p_order_id uuid,
  p_next_status text,
  p_cancel_reason text default ''
)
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
  select * into v_order from public.food_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  select owner_id into v_owner from public.restaurants where id = v_order.restaurant_id;

  if v_order.customer_id = (select auth.uid()) then
    v_allowed := v_order.status = 'placed' and p_next_status = 'cancelled'
      and length(trim(p_cancel_reason)) between 5 and 240;
  elsif v_owner = (select auth.uid()) or public.is_platform_owner()
     or public.can_manage_restaurant(v_order.restaurant_id) then
    v_allowed := (v_order.status = 'placed' and p_next_status in ('accepted', 'cancelled'))
      or (v_order.status = 'accepted' and p_next_status in ('preparing', 'cancelled'))
      or (v_order.status = 'preparing' and p_next_status = 'ready')
      or (v_order.status = 'ready' and p_next_status = 'completed');
  end if;
  if p_next_status = 'cancelled' and length(trim(p_cancel_reason)) not between 5 and 240 then
    raise exception 'A cancellation reason is required';
  end if;
  if not v_allowed then raise exception 'Order status transition is not allowed'; end if;

  update public.food_orders set status = p_next_status,
    cancellation_reason = case when p_next_status = 'cancelled' then trim(p_cancel_reason) else cancellation_reason end
  where id = p_order_id;

  if p_next_status = 'completed' then
    insert into public.ledger_entries (
      account_id, food_order_id, kind, amount_minor, currency, direction, idempotency_key, metadata
    ) values
      (v_order.customer_id, p_order_id, 'payment', v_order.total_minor, 'NGN', 'debit',
       'food:' || p_order_id::text || ':cash-customer', jsonb_build_object('method', 'cash')),
      (v_owner, p_order_id, 'payment', v_order.total_minor, 'NGN', 'credit',
       'food:' || p_order_id::text || ':cash-restaurant', jsonb_build_object('method', 'cash'));
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values ((select auth.uid()), 'food_order_status_changed', 'food_order', p_order_id::text,
    jsonb_build_object('previous_status', v_order.status, 'next_status', p_next_status));
end;
$$;
create policy "platform_profiles_support_read" on public.profiles
  for select to authenticated using (public.has_platform_permission('customers.read'));
create policy "platform_audit_logs_read" on public.audit_logs
  for select to authenticated using (
    public.is_platform_owner() or public.has_platform_permission('reports.read')
  );

create or replace function public.guard_staff_account_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_platform_owner() then
    raise exception 'Only the platform owner can change staff accounts';
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function public.get_my_platform_permissions()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(permission), array[]::text[])
  from unnest(array[
    'dashboard.read', 'rides.read', 'deliveries.read', 'restaurants.read',
    'orders.read', 'finance.read', 'payouts.review', 'reports.read',
    'kyc.read', 'kyc.review', 'customers.read', 'notifications.read', 'restaurants.manage'
  ]) as permission
  where public.has_platform_permission(permission);
$$;

grant execute on function public.get_my_platform_permissions() to authenticated;

create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and auth.uid() is not null then
    if public.is_platform_owner() then
      if new.id = (select auth.uid())
         or (new.role = 'admin' and not exists (
           select 1 from public.staff_accounts s where s.user_id = new.id
         ))
         or (new.role not in ('admin', 'customer')) then
        raise exception 'The platform owner role cannot be changed or assigned outside delegated staff';
      end if;
    else
      if new.role = 'admin'
         or not public.has_platform_permission('kyc.review')
         or new.role not in ('partner', 'restaurant') then
        raise exception 'The requested account role change is not permitted';
      end if;
    end if;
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
  if auth.uid() is not null and not public.is_platform_owner()
     and not public.has_platform_permission('kyc.review') then
    if tg_op = 'INSERT' and new.verification_status <> 'pending' then
      raise exception 'Partner verification can only be changed by authorised KYC reviewers';
    end if;
    if tg_op = 'UPDATE' and new.verification_status is distinct from old.verification_status then
      raise exception 'Partner verification can only be changed by authorised KYC reviewers';
    end if;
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
  if auth.uid() is not null and not public.is_platform_owner()
     and not public.has_platform_permission('kyc.review') then
    if tg_op = 'INSERT'
       and (new.review_status <> 'pending' or new.reviewed_by is not null) then
      raise exception 'Document review fields can only be set by authorised KYC reviewers';
    end if;
    if tg_op = 'UPDATE'
       and (new.review_status is distinct from old.review_status
         or new.reviewed_by is distinct from old.reviewed_by) then
      raise exception 'Document review fields can only be set by authorised KYC reviewers';
    end if;
  end if;
  return new;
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
  if auth.uid() is null or not public.has_platform_permission('kyc.review') then
    raise exception 'KYC review permission required';
  end if;
  select * into v_application from public.partner_applications
  where id = p_application_id and status = 'pending' for update;
  if not found then raise exception 'Application not found or already reviewed'; end if;

  if p_approved and v_application.kind = 'partner' then
    if not exists (
      select 1 from public.kyc_submissions k
      where k.user_id = v_application.applicant_id and k.status = 'approved'
    ) then
      raise exception 'Approved identity verification is required before partner activation';
    end if;
    select count(distinct document_type) into v_document_count
    from public.partner_documents
    where partner_id = v_application.applicant_id
      and document_type in ('identity', 'licence')
      and review_status = 'pending';
    if v_document_count < 2 then
      raise exception 'Identity and licence documents are required before approval';
    end if;
    insert into public.partner_profiles (id, vehicle_type, vehicle_registration, verification_status)
    values (v_application.applicant_id, v_application.vehicle_type, v_application.vehicle_registration, 'verified');
    update public.profiles set role = 'partner' where id = v_application.applicant_id;
  elsif p_approved then
    if not exists (
      select 1 from public.kyc_submissions k
      where k.user_id = v_application.applicant_id and k.status = 'approved'
    ) then
      raise exception 'Approved identity verification is required before restaurant activation';
    end if;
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
  if auth.uid() is null or not public.has_platform_permission('payouts.review') then
    raise exception 'Finance payout review permission required';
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
  if p_next_status = 'paid' and not exists (
    select 1 from public.payout_provider_confirmations c
    where c.payout_id = p_payout_id
      and c.provider_reference = trim(p_provider_reference)
      and c.status = 'succeeded'
  ) then
    raise exception 'A successful signed payment-provider payout confirmation is required';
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

create trigger staff_accounts_owner_guard
  before insert or update or delete on public.staff_accounts
  for each row execute function public.guard_staff_account_changes();

create or replace function public.prevent_ownership_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'Platform ownership is immutable after initial bootstrap';
end;
$$;

create trigger platform_ownership_immutable
  before update or delete on public.platform_ownership
  for each row execute function public.prevent_ownership_change();

create policy "owner_read_platform_ownership" on public.platform_ownership
  for select to authenticated using (public.is_platform_owner());

alter table public.profiles add column phone_verified_at timestamptz;
create index kyc_submissions_status_created_idx
  on public.kyc_submissions (status, created_at);
create index kyc_documents_submission_idx
  on public.kyc_documents (submission_id, document_type);
create index notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index payment_transactions_market_created_idx
  on public.payment_transactions (country_code, currency, created_at desc);

create or replace function public.sync_verified_auth_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set email = coalesce(new.email, ''),
      phone = case
        when new.phone_confirmed_at is not null then new.phone
        when old.phone is distinct from new.phone then null
        else phone
      end,
      phone_verified_at = case
        when new.phone_confirmed_at is not null then new.phone_confirmed_at
        when old.phone is distinct from new.phone then null
        else phone_verified_at
      end
  where id = new.id;
  return new;
end;
$$;

drop trigger if exists auth_user_profile_synced on auth.users;
create trigger auth_user_profile_synced
  after update of email, phone, phone_confirmed_at on auth.users
  for each row execute function public.sync_verified_auth_profile();

update public.profiles p
set phone = u.phone, phone_verified_at = u.phone_confirmed_at
from auth.users u
where p.id = u.id and u.phone_confirmed_at is not null;

create policy "admin_read_verification_documents_for_kyc" on storage.objects
  for select to authenticated
  using (bucket_id = 'verification-documents' and public.has_platform_permission('kyc.read'));

create or replace function public.guard_kyc_submission_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.has_platform_permission('kyc.review') then
    if new.user_id is distinct from old.user_id
       or new.reviewed_by is distinct from old.reviewed_by
       or new.reviewed_at is distinct from old.reviewed_at
       or new.review_note is distinct from old.review_note
       or (new.requested_information is distinct from old.requested_information
           and not (old.status = 'requires_information' and new.status = 'pending'
             and new.requested_information = ''))
        or (new.status is distinct from old.status
            and not (old.status = 'requires_information' and new.status = 'pending'))
       or (old.status = 'approved' or old.status = 'rejected') then
      raise exception 'Only authorised KYC reviewers can change review fields';
    end if;
  end if;
  return new;
end;
$$;

create trigger kyc_submission_review_guard
  before update on public.kyc_submissions
  for each row execute function public.guard_kyc_submission_fields();

create trigger market_configs_updated_at before update on public.market_configs
  for each row execute function public.set_updated_at();
create trigger market_service_areas_updated_at before update on public.market_service_areas
  for each row execute function public.set_updated_at();
create trigger market_payment_providers_updated_at before update on public.market_payment_providers
  for each row execute function public.set_updated_at();
create trigger kyc_submissions_updated_at before update on public.kyc_submissions
  for each row execute function public.set_updated_at();

create or replace function public.guard_staff_account_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_platform_owner() then
    raise exception 'Only the platform owner can change staff accounts';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
