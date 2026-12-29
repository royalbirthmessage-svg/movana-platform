import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../../supabase/migrations/202612290001_security_markets_kyc.sql", import.meta.url),
  "utf8",
);
const actions = await readFile(new URL("../app/dashboard/actions.ts", import.meta.url), "utf8");

function functionBody(name) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  assert.notEqual(start, -1, `expected function ${name}`);
  const end = migration.indexOf("\n$$;", start);
  assert.notEqual(end, -1, `expected function body for ${name}`);
  return migration.slice(start, end);
}

test("owner identity is one-time and staff delegation cannot elevate or self-manage", () => {
  assert.match(migration, /create table public\.platform_ownership/);
  assert.match(migration, /platform_ownership_immutable/);
  assert.match(functionBody("manage_staff_account"), /Only the platform owner/);
  assert.match(functionBody("manage_staff_account"), /p_user_id = \(select auth\.uid\(\)\)/);
  assert.match(functionBody("manage_staff_account"), /email_confirmed_at is not null/);
  assert.match(functionBody("guard_profile_role"), /new\.role = 'admin'/);
  assert.match(functionBody("has_platform_permission"), /when 'finance_manager'/);
  assert.match(functionBody("has_platform_permission"), /when 'kyc_officer'/);
  assert.match(functionBody("has_platform_permission"), /when 'restaurant_manager'/);
  assert.match(migration, /create policy "staff_read_self_or_owner"/);
});

test("KYC review requires required documents and verified phone, then notifies and audits", () => {
  const review = functionBody("review_kyc_submission");
  assert.match(review, /has_platform_permission\('kyc\.review'\)/);
  assert.match(review, /phone_confirmed_at is not null/);
  assert.match(review, /Reviewers cannot review their own identity submissions/);
  assert.match(review, /document_type = 'identity'/);
  assert.match(review, /document_type = 'profile_photo'/);
  assert.match(review, /document_type = 'vehicle'/);
  assert.match(review, /insert into public\.notifications/);
  assert.match(review, /insert into public\.audit_logs/);
  assert.match(migration, /values \('kyc-private', 'kyc-private', false/);
  assert.match(migration, /create policy "kyc_read_own_or_authorized_documents"/);
  assert.match(actions, /createSignedUrl\(fields\.data\.path, 120\)/);
  assert.match(actions, /verifyOtp\(\{/);
  assert.match(actions, /type: "phone_change"/);
});

test("Nigeria and UK use fixed market currencies and UK cannot be enabled prematurely", () => {
  assert.match(migration, /\('NG', 'Nigeria', 'NGN', 'Africa\/Lagos', 'en-NG', '\+234', true\)/);
  assert.match(migration, /\('GB', 'United Kingdom', 'GBP', 'Europe\/London', 'en-GB', '\+44', false\)/);
  assert.match(migration, /market_activation_guard/);
  assert.match(migration, /UK activation is blocked/);
  assert.match(migration, /unique \(country_code, service_code\)/);
});

test("payouts require a signed provider success record before marking paid", () => {
  const payout = functionBody("review_payout_request");
  assert.match(migration, /create table public\.payout_provider_confirmations/);
  assert.match(migration, /revoke all on public\.payout_provider_confirmations from anon, authenticated/);
  assert.match(payout, /successful signed payment-provider payout confirmation is required/);
  assert.match(payout, /provider_reference = trim\(p_provider_reference\)/);
});
