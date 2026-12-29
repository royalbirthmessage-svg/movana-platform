# MOVANA

MOVANA is a mobility, delivery and local-commerce platform by Testihub Concepts, starting in Lagos, Nigeria. This repository contains the **Milestone 1 foundation**, **Milestone 2 customer/partner workflows**, and **Milestone 3 identity, staff-control and market-configuration work**. It is not a production-ready transportation or payments service.

## Architecture

- **Web/PWA:** Next.js 16 App Router, React 19, TypeScript, responsive navy/gold/white UI and installable web manifest.
- **Backend:** Supabase Auth and PostgreSQL. Normal account reads and workflows use the signed-in user session and RLS. A narrowly used server-only Supabase service-role client writes short-lived route quotes; its key is never exposed to client code.
- **Authorization:** New accounts are customers. Customer applications are reviewed before administrator approval assigns partner or restaurant roles. Database functions enforce ownership and legal state transitions; RLS scopes profiles, customer history, partner jobs/earnings, restaurant operations and administrator views.
- **Financial records:** Current operational amounts are integer kobo in `NGN`; presentation uses `Africa/Lagos`. Ride fares and pricing inputs are snapshotted. Default motorcycle/car commissions are 8%/10%, configurable by the owner and locked into each ride quote. Cash completions append immutable payment/commission ledger entries with unique idempotency keys. Payout requests reserve available recorded earnings; a payout cannot be recorded as paid until a signed provider-success confirmation exists.
- **Market configuration:** Market metadata defines Nigeria (`NGN`, `Africa/Lagos`, `en-NG`, `+234`) and a disabled UK staging market (`GBP`, `Europe/London`, `en-GB`, `+44`). Lagos is enabled; London is staged and disabled. Market pricing and payment-provider configuration are country-keyed. Current ride, delivery, food, commission, ledger and payout workflows remain NGN-only; GBP payments/operations must not be enabled until country-scoped transaction workflows and reconciliation are implemented and tested.
- **Package manager/runtime:** npm lockfile; Node.js 22.6+ recommended for the application and test runner.

## Implemented in Milestone 2

- **Customers:** Request motorcycle/car ride quotes, place package delivery requests with sender/recipient details, browse active restaurant menus and place pickup-only cash food orders. Customer history shows order and job statuses.
- **Drivers/riders:** Apply with vehicle details and private identity/licence document upload; availability is disabled until admin verification. Verified available partners can atomically accept matching ride requests or deliveries, advance the job lifecycle, and inspect recorded earnings/commission and request a payout.
- **Restaurants:** Apply for approval, manage their profile and menu availability/prices, accept or cancel new orders, prepare orders, mark them ready, and record cash pickup completion.
- **Administrators:** Review applications and private KYC documents, configure/audit active fare schedules and 8%/10% commission defaults, activate restaurants, monitor recent jobs/orders and advance payout requests.
- **Pricing and routes:** Fares are calculated server-side from active approved base/minimum/per-kilometre/per-minute prices and a Google Routes distance/duration estimate. Quotes expire after five minutes and can be consumed once. No prices are seeded or invented.
- **Operational guardrails:** User-scoped quote rate limiting, database ownership checks, private verification-document storage, legal status transitions and immutable financial entries.

Food orders are pickup-only. Online payment is disabled. Cash ledger entries represent a partner/restaurant completion attestation; they are not independently verified cash receipts. Live GPS, route geocoding UI, dispatch notifications, automated payouts, email/SMS/push, refunds and dispute handling are not implemented in this milestone.

## Milestone 3 additions

- **Authentication:** Supabase email/password registration and sign-in remain available to customers and future partners. Signup never accepts a role. Password-recovery email links exchange through the existing PKCE callback, require a one-time authenticated reset session, and globally sign out sessions after password changes. Logout uses Supabase global scope. Server-rendered requests validate users through the existing cookie/session refresh proxy. A missing profile is repaired only for the signed-in user with a database function that always assigns the `customer` role; it cannot assign administrator or staff permissions.
- **Phone verification:** Signed-in accounts can request and confirm Supabase Auth phone-change OTPs using E.164 numbers. Verified phone state is synchronized from `auth.users`; KYC approval requires a verified phone. Configure an SMS provider and rate limits in Supabase Auth before enabling this flow.
- **KYC:** Users submit legal name, birth date, country, address, identity type and only the last four identity characters. Identity, profile-photo and partner vehicle files are signature-checked and stored in a private `kyc-private` bucket. KYC officers can inspect files using 120-second signed URLs, request information, approve/reject, and create in-app notifications and audit records. Partner/restaurant application approval now requires approved identity verification.
- **Owner and staff control:** `platform_ownership` is a one-time immutable owner binding. Only the owner can delegate or revoke staff roles. Operations, finance, KYC, support and restaurant manager roles have database-defined read/write grants; staff cannot assign roles or replace the owner. KYC decisions and finance payout actions are permission-checked in Postgres. `/dashboard` is the exact administrative URL; owner and delegated staff accounts receive the appropriate role-scoped view.
- **Administrative overview:** The owner view reads actual profiles, applications, KYC cases, rides, deliveries, orders, pricing/commissions, payouts, payment records, market config, staff records and audit events. Empty records display as empty; no sample financial/operational figures are fabricated.
- **Market/payment metadata:** NG and GB market, service-area and payment-provider config tables establish country-specific currency, timezone, locale, phone prefix and secret-name metadata without storing provider secrets in the database. Paystack (NG) and Stripe (GB) are staged as disabled provider config, not working payment integrations.

### Secure platform-owner activation

Apply all migrations first, create and email-verify the intended owner account through `/login`, and verify its exact auth UUID. In a trusted Supabase SQL Editor session, replace the email literal with the exact verified owner email and run this once:

```sql
begin;
do $$
declare
  v_owner uuid;
begin
  select id into strict v_owner
  from auth.users
  where lower(email) = lower('owner@example.com')
    and email_confirmed_at is not null;

  if exists (select 1 from public.platform_ownership) then
    raise exception 'MOVANA already has a platform owner; bootstrap is one-time';
  end if;

  update public.profiles set role = 'admin' where id = v_owner;
  if not found then raise exception 'Owner profile not found'; end if;
  insert into public.platform_ownership (singleton, owner_id) values (true, v_owner);
end
$$;
commit;
```

The ownership row cannot be changed or deleted through the application. Keep the owner account protected with a unique strong password and Supabase MFA. The owner grants staff access from `/dashboard` using the registered account UUID; the target email must be verified. Do not grant `admin` from public signup, and do not share SQL Editor access.

Staff roles are `operations_manager`, `finance_manager`, `kyc_officer`, `customer_support`, and `restaurant_manager`. Permissions are checked in database functions and RLS, not merely hidden in the UI. Only the owner has full administration and staff-management authority.

### Milestone 3 integration and production limits

- Configure Supabase project URL/anon key and server-only service role key; apply all four migrations in timestamp order.
- Configure Supabase Auth email delivery, email confirmation, recovery redirect allowlist and SMS/phone-change provider. Supabase’s provider/rate limits and real message delivery have not been tested here.
- Google Routes needs its server-side API key, billing, Routes API permissions and field validation for `TWO_WHEELER`.
- Payment transaction/market tables are foundations only. There is no Paystack/Stripe checkout, signed webhook endpoint, settlement reconciliation or automatic payout integration. Do not accept online payments or record provider transactions as paid. Payout status `paid` is blocked until the webhook integration writes a verified success confirmation.
- In-app KYC notification rows are recorded; email/SMS/push delivery adapters are not implemented. Reports and staff dashboards are limited to current stored records; finance currency-specific settlement for GBP is not implemented.
- The UK market is intentionally disabled. Current booking and ledger functions, restaurant menus, payouts and commission paths are NGN-only; no GBP transaction can be considered supported until all these paths are market-scoped and integration-tested.
- No live Supabase project/provider credentials were supplied, so deployment migrations, managed Supabase RLS/auth behavior, email/SMS delivery, payment verification, and end-to-end booking/KYC/staff authorization could not be validated against the target services. All three migrations were executed on local PostgreSQL 17 with minimal Auth/Storage schema stubs; owner delegation, KYC approval/notification/audit, and payout confirmation blocking were exercised locally.

## Local setup

1. Install Node.js 22.6+ and run `npm ci`.
2. Create a Supabase project and copy `.env.example` to `.env.local`. Configure:
   - `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` with the project URL and public anon/publishable key.
   - `SUPABASE_SERVICE_ROLE_KEY` with the server-only service-role key. It is used only by the quote persistence module. Never add the `NEXT_PUBLIC_` prefix or expose this key to the browser.
   - `NEXT_PUBLIC_APP_URL` with the local or deployed canonical origin.
   - `GOOGLE_MAPS_API_KEY` with a server-only key allowed to use Google Routes API. Enable the Routes API and the requested `DRIVE` and `TWO_WHEELER` modes for the project.
   - A production canonical `NEXT_PUBLIC_APP_URL`; allow `/auth/callback` and `/auth/callback?next=/login/reset-password` in Supabase Auth redirect URLs.
   - Configure email and phone/SMS providers in Supabase Auth. Provider settings are not committed to the repository.
3. Apply all migrations, in timestamp order, using the Supabase SQL Editor or CLI:
   - `supabase/migrations/202612270001_foundation.sql`
   - `supabase/migrations/202612280001_milestone_2_workflows.sql`
   - `supabase/migrations/202612290001_security_markets_kyc.sql`
   - `supabase/migrations/202612300001_auth_profile_repair.sql`
   Optionally run `supabase/seed.sql`; it inserts only missing 8% motorcycle/10% car commission rules. It does not create demonstration customers, fares, menu items or transactions.
4. In Supabase Auth, set the Site URL and exact callback allowlist (for local development, `http://localhost:3000/auth/callback`). Configure email delivery and confirmation.
5. Start with `npm run dev`, then open `http://localhost:3000`. The customer/partner/admin dashboard URL is `http://localhost:3000/dashboard`.

### Authentication profile troubleshooting

New auth users receive a customer profile from the `auth.users` insert trigger. Migration `202612300001_auth_profile_repair.sql` reinstalls that trigger idempotently, backfills missing profiles as customers, and provides a signed-in-user-only repair RPC. The RPC cannot alter an existing profile or assign administrator/staff roles. Profile reads continue to use the existing self/admin RLS policy.

Server logs use `movana.auth.*`, `movana.profile.*`, and `movana.dashboard.profile_load_failed` event names with Supabase error code/message details and no credentials. If the dashboard shows `AUTH_PROFILE_UNAVAILABLE`, check those server logs, confirm all migrations are applied to the same Supabase project referenced by Vercel, and validate the auth-user trigger and the user's own profile row. Never repair a user by granting elevated roles or disabling RLS.

Without `GOOGLE_MAPS_API_KEY`, ride and package route quoting is disabled with an explicit error. Without `SUPABASE_SERVICE_ROLE_KEY`, server-issued quotes cannot be persisted and booking remains unavailable. Without active administrator-approved pricing, that service cannot be quoted. These integrations have not been exercised against live credentials in this environment.

## API and workflow behavior

| Surface | Behavior |
| --- | --- |
| `/login`, `/auth/callback` | Supabase email/password signup/signin and email-confirmation callback. Signup role is always customer. |
| `/dashboard` | Server verifies the current user and renders customer, partner, restaurant or admin pages from their protected profile. |
| Customer route quote | Server rate-limits, reads an active price and commission, calls Google Routes server-side, calculates and stores a five-minute one-use quote. |
| Ride/delivery booking | Authenticated PostgreSQL functions consume the owned quote once and persist a cash request with the fare snapshot. |
| Food checkout | A database function re-reads current active menu prices, validates item availability/quantities, snapshots the basket, and creates a cash pickup order atomically. |
| Partner lifecycle | Verified partners only; conditional updates make request acceptance single-winner. Assigned partners alone may advance rides/deliveries. Completion and ledger entries occur in one database transaction. |
| `GET /api/health` | Reports Supabase, quote-storage and Maps configuration. Returns 503 while core quote dependencies are missing. Payments and notification providers remain explicitly unconfigured. |

Food cancellation is allowed before preparation starts and requires a reason. Pickup cash is recorded when the restaurant completes the order. Ride commission is computed from the rate stored in its quote; later rate changes do not rewrite past quotes or ledger entries. For cash rides, the partner’s ledger records gross cash, commission debit and the resulting net balance. Payout status `paid` is database-blocked until an authenticated provider success webhook records a matching confirmation.

## Database and security notes

The initial migration supplies profiles, partner/restaurant/menu records, pricing, jobs, orders, KYC metadata, commissions, immutable ledger and payouts. Milestone 2 adds applications, private one-use route quotes, rate-limit windows, atomic booking/order/job/payout functions and operation audit events. Milestone 3 adds immutable ownership binding, scoped staff permissions, market/provider configuration, KYC submissions/documents, payment transaction records and in-app notifications.

All exposed data tables use RLS. Sensitive lifecycle writes go through authenticated Postgres functions that check `auth.uid()`, role, ownership, current status and payment method. The application does not accept online-payment requests. KYC objects remain in a private bucket with file type/size limits, owner-scoped upload/read, and short-lived signed links available only to authorised KYC reviewers and the owner. The service-role credential is used server-side only; do not use it for normal user data reads.

The current cash ledger is an auditable operational record, not bank settlement reconciliation. Payout transfers are manual. Do not report fees as free: withdrawal provider costs and automated payout integrations are not configured.

## Testing and quality checks

```bash
npm run test       # commission, fare, route adapter, auth, KYC, ownership, permissions, payout, and workflow contracts
npm run typecheck  # Next route generation and TypeScript
npm run lint       # ESLint
npm run build      # optimized production build
```

Tests cover 8%/10% commission math, fare minimum/rounding, Google Routes request/response and fail-closed behavior, cart validation, allowed workflow transitions, auth/reset/phone contracts, profile-trigger repair and retrieval contracts, KYC document requirements, owner/staff permission migration contracts, payout provider-confirmation guards, and payout-reserved earnings. Migration grammar is parsed locally. No Supabase project or Google/Paystack/Stripe credentials were available here, so migration execution, database/RLS integration tests and live provider/e2e flows could not be run. No fake provider response is used at runtime.

## Deployment and outstanding requirements

Deploy on a Node-compatible host and managed Supabase project. Apply reviewed migrations, set exact auth callback allowlists, store all secrets in server-side deployment secrets, configure TLS/backups/log retention/monitoring, and verify RLS with separate customer/partner/restaurant/admin test identities before opening access.

Before a public Lagos launch, complete or configure:

- Google Routes billing/API permissions, `TWO_WHEELER` availability for the chosen region, service-area boundaries, accurate address workflows and field testing.
- Administrator approval of real fare schedules, taxes/fees policy, restaurant terms and cancellation/support policies.
- Supabase integration tests for RLS isolation, security-definer functions, application review, quote reuse/expiry, concurrent job acceptance, order state and ledger idempotency.
- Apply `202612300001_auth_profile_repair.sql` to the production Supabase project and verify its migration history; validate login, email-confirmation callback, profile repair, and role isolation with real test accounts. The current environment has no Vercel CLI, Supabase CLI, deployment variables, or authorized secret metadata, so target project IDs, Vercel environment variable names/targets, and production migration status were not inspectable.
- Paystack test credentials, signed webhook verification, duplicate-event protection and payment/refund reconciliation before enabling online methods.
- Reconciled cash reporting and verified partner identity/vehicle documents, administrator audit process, data-retention/privacy and operational reviews.
- Payout provider configuration and fee disclosure before any withdrawal is called free or automated.
- Live tracking/Realtime, notification adapters, support/dispute workflows, durable observability, and end-to-end booking/partner-acceptance tests.

## Milestones

1. **Foundation — complete:** branded app/PWA, Supabase auth, roles, initial schema and RLS baseline.
2. **Customer and partner workflows — implemented, awaiting configured-service validation:** ride/delivery quotes and requests, cash pickup ordering, partner/restaurant onboarding and dashboards, admin review/pricing, ledger-based commissions and payout requests.
3. **Identity, staff control and markets — implemented, awaiting configured-service validation:** password recovery, phone OTP flow, KYC submissions/review, owner-only staff delegation, audit records, NG/GB market scaffolding and payout confirmation gate.
4. **Next:** real provider-backed online payments and signed payout webhooks, GBP-scoped country workflows, delivery dispatch/live tracking, external notifications and support/disputes.
5. **Launch readiness:** live Supabase/provider integration tests, E2E coverage, compliance/security review, monitored deployment and operational reconciliation.
