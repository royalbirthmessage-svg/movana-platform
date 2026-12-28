import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../../supabase/migrations/202612280001_milestone_2_workflows.sql", import.meta.url),
  "utf8",
);

function functionBody(name) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  assert.notEqual(start, -1, `expected function ${name}`);
  const end = migration.indexOf("\n$$;", start);
  assert.notEqual(end, -1, `expected function body for ${name}`);
  return migration.slice(start, end);
}

test("ride and delivery bookings require owned, live, single-use quotes and cash", () => {
  const rideBooking = functionBody("create_ride_from_quote");
  const deliveryBooking = functionBody("create_delivery_from_quote");
  for (const body of [rideBooking, deliveryBooking]) {
    assert.match(body, /auth\.uid\(\)/);
    assert.match(body, /p_payment_method <> 'cash'/);
    assert.match(body, /customer_id = \(select auth\.uid\(\)\)/);
    assert.match(body, /consumed_at is null/);
    assert.match(body, /expires_at > now\(\)/);
    assert.match(body, /for update/);
    assert.match(body, /set consumed_at = now\(\)/);
  }
});

test("job assignment checks verified availability and completion appends idempotent ledger rows", () => {
  const acceptRide = functionBody("accept_ride_request");
  assert.match(acceptRide, /verification_status <> 'verified'/);
  assert.match(acceptRide, /not v_partner\.availability/);
  assert.match(acceptRide, /partner_id is null and status = 'requested'/);
  const advanceRide = functionBody("advance_partner_ride");
  assert.match(advanceRide, /where id = p_ride_id and partner_id = \(select auth\.uid\(\)\)/);
  assert.match(advanceRide, /commission_basis_points/);
  assert.match(advanceRide, /:commission/);
  const advanceDelivery = functionBody("advance_partner_delivery");
  assert.match(advanceDelivery, /delivery:.*cash-partner/);
});

test("food checkout re-prices active menu items and order completion uses unique cash ledger keys", () => {
  const checkout = functionBody("create_food_order");
  assert.match(checkout, /mi\.restaurant_id = p_restaurant_id/);
  assert.match(checkout, /mi\.available/);
  assert.match(checkout, /mi\.price_minor \* x\.quantity/);
  assert.match(checkout, /'pickup'/);
  const advanceOrder = functionBody("advance_food_order");
  assert.match(advanceOrder, /length\(trim\(p_cancel_reason\)\) between 5 and 240/);
  assert.match(advanceOrder, /:cash-customer/);
  assert.match(advanceOrder, /:cash-restaurant/);
});

test("partner onboarding, payout balances and protected admin review are database-enforced", () => {
  const reviewApplication = functionBody("review_partner_application");
  assert.match(reviewApplication, /not public\.is_platform_admin\(\)/);
  assert.match(reviewApplication, /document_type in \('identity', 'licence'\)/);
  assert.match(reviewApplication, /status = 'pending'/);
  const payout = functionBody("create_payout_request");
  assert.match(payout, /role = 'partner'/);
  assert.match(payout, /v_available - v_reserved/);
  const reviewPayout = functionBody("review_payout_request");
  assert.match(reviewPayout, /not public\.is_platform_admin\(\)/);
  assert.match(reviewPayout, /payout:' \|\| p_payout_id::text/);
  assert.match(reviewPayout, /verified provider transfer reference/i);
  assert.match(migration, /add column provider_reference text unique/);
  assert.match(migration, /alter table public\.ride_quotes enable row level security/);
  assert.doesNotMatch(migration, /create policy .*ride_quotes/i);
  assert.match(migration, /drop policy if exists "payouts_admin_update"/);
});
