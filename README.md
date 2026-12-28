# MOVANA

MOVANA is a mobility, delivery and local-commerce platform by Testihub Concepts, starting in Lagos, Nigeria. This repository contains **Milestone 1 foundation** and **Milestone 2 customer, partner and operations workflows**. It is a functioning MVP foundation, not a production-ready transportation or payments service.

## Architecture

- **Web/PWA:** Next.js 16 App Router, React 19, TypeScript, responsive navy/gold/white UI and installable web manifest.
- **Backend:** Supabase Auth and PostgreSQL. Normal account reads and workflows use the signed-in user session and RLS. A narrowly used server-only Supabase service-role client writes short-lived route quotes; its key is never exposed to client code.
- **Authorization:** New accounts are customers. Customer applications are reviewed before administrator approval assigns partner or restaurant roles. Database functions enforce ownership and legal state transitions; RLS scopes profiles, customer history, partner jobs/earnings, restaurant operations and administrator views.
- **Financial records:** Monetary amounts are integer kobo in `NGN`; presentation uses `Africa/Lagos`. Ride fares and pricing inputs are snapshotted. Default motorcycle/car commissions are 8%/10%, configurable by an administrator and locked into each ride quote. Cash completions append immutable payment/commission ledger entries with unique idempotency keys. Payout requests reserve available recorded earnings and add a debit only when manually marked paid.
- **Package manager/runtime:** npm lockfile; Node.js 22.6+ recommended for the application and test runner.

## Implemented in Milestone 2

- **Customers:** Request motorcycle/car ride quotes, place package delivery requests with sender/recipient details, browse active restaurant menus and place pickup-only cash food orders. Customer history shows order and job statuses.
- **Drivers/riders:** Apply with vehicle details and private identity/licence document upload; availability is disabled until admin verification. Verified available partners can atomically accept matching ride requests or deliveries, advance the job lifecycle, and inspect recorded earnings/commission and request a payout.
- **Restaurants:** Apply for approval, manage their profile and menu availability/prices, accept or cancel new orders, prepare orders, mark them ready, and record cash pickup completion.
- **Administrators:** Review applications and private KYC documents, configure/audit active fare schedules and 8%/10% commission defaults, activate restaurants, monitor recent jobs/orders and advance payout requests.
- **Pricing and routes:** Fares are calculated server-side from active approved base/minimum/per-kilometre/per-minute prices and a Google Routes distance/duration estimate. Quotes expire after five minutes and can be consumed once. No prices are seeded or invented.
- **Operational guardrails:** User-scoped quote rate limiting, database ownership checks, private verification-document storage, legal status transitions and immutable financial entries.

Food orders are pickup-only. Online payment is disabled. Cash ledger entries represent a partner/restaurant completion attestation; they are not independently verified cash receipts. Live GPS, route geocoding UI, dispatch notifications, automated payouts, email/SMS/push, refunds and dispute handling are not implemented in this milestone.

## Local setup

1. Install Node.js 22.6+ and run `npm ci`.
2. Create a Supabase project and copy `.env.example` to `.env.local`. Configure:
   - `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` with the project URL and public anon/publishable key.
   - `SUPABASE_SERVICE_ROLE_KEY` with the server-only service-role key. It is used only by the quote persistence module. Never add the `NEXT_PUBLIC_` prefix or expose this key to the browser.
   - `NEXT_PUBLIC_APP_URL` with the local or deployed canonical origin.
   - `GOOGLE_MAPS_API_KEY` with a server-only key allowed to use Google Routes API. Enable the Routes API and the requested `DRIVE` and `TWO_WHEELER` modes for the project.
3. Apply **both** migrations, in timestamp order, using the Supabase SQL Editor or CLI:
   - `supabase/migrations/202612270001_foundation.sql`
   - `supabase/migrations/202612280001_milestone_2_workflows.sql`
   Optionally run `supabase/seed.sql`; it inserts only missing 8% motorcycle/10% car commission rules. It does not create demonstration customers, fares, menu items or transactions.
4. In Supabase Auth, set the Site URL and exact callback allowlist (for local development, `http://localhost:3000/auth/callback`). Configure email delivery and confirmation.
5. Start with `npm run dev`, then open `http://localhost:3000`.

Without `GOOGLE_MAPS_API_KEY`, ride and package route quoting is disabled with an explicit error. Without `SUPABASE_SERVICE_ROLE_KEY`, server-issued quotes cannot be persisted and booking remains unavailable. Without active administrator-approved pricing, that service cannot be quoted. These integrations have not been exercised against live credentials in this environment.

### Administrator bootstrap

Register and verify the first admin account, then promote that exact account from a trusted, access-controlled Supabase SQL Editor session:

```sql
update public.profiles
set role = 'admin'
where email = 'verified-admin@example.com';
```

Do not expose role selection through public signup. Audit and restrict access to the SQL Editor.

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

Food cancellation is allowed before preparation starts and requires a reason. Pickup cash is recorded when the restaurant completes the order. Ride commission is computed from the rate stored in its quote; later rate changes do not rewrite past quotes or ledger entries. For cash rides, the partner’s ledger records gross cash, commission debit and the resulting net balance. Payout status `paid` must only be set after an operator independently confirms the transfer.

## Database and security notes

The initial migration supplies profiles, partner/restaurant/menu records, pricing, jobs, orders, KYC metadata, commissions, immutable ledger and payouts. Milestone 2 adds applications, private one-use route quotes, rate-limit windows, atomic booking/order/job/payout functions and operation audit events.

All exposed data tables use RLS. Sensitive lifecycle writes go through authenticated Postgres functions that check `auth.uid()`, role, ownership, current status and payment method. The application does not accept online-payment requests. KYC objects remain in a private bucket with file type/size limits, owner-scoped upload/read, and short-lived signed links available only to administrators. The service-role credential is used server-side only; do not use it for normal user data reads.

The current cash ledger is an auditable operational record, not bank settlement reconciliation. Payout transfers are manual. Do not report fees as free: withdrawal provider costs and automated payout integrations are not configured.

## Testing and quality checks

```bash
npm run test       # commission, fare/rounding, route adapter, cart, lifecycle, KYC and earnings tests
npm run typecheck  # Next route generation and TypeScript
npm run lint       # ESLint
npm run build      # optimized production build
```

Unit tests cover 8%/10% commission math, fare minimum/rounding, Google Routes request/response and fail-closed behavior, cart validation, allowed workflow transitions, KYC document requirements, and payout-reserved earnings. No Supabase project or Google/Paystack credentials were available here, so database/RLS integration tests and live provider/e2e flows could not be run. No fake provider response is used at runtime.

## Deployment and outstanding requirements

Deploy on a Node-compatible host and managed Supabase project. Apply reviewed migrations, set exact auth callback allowlists, store all secrets in server-side deployment secrets, configure TLS/backups/log retention/monitoring, and verify RLS with separate customer/partner/restaurant/admin test identities before opening access.

Before a public Lagos launch, complete or configure:

- Google Routes billing/API permissions, `TWO_WHEELER` availability for the chosen region, service-area boundaries, accurate address workflows and field testing.
- Administrator approval of real fare schedules, taxes/fees policy, restaurant terms and cancellation/support policies.
- Supabase integration tests for RLS isolation, security-definer functions, application review, quote reuse/expiry, concurrent job acceptance, order state and ledger idempotency.
- Paystack test credentials, signed webhook verification, duplicate-event protection and payment/refund reconciliation before enabling online methods.
- Reconciled cash reporting and verified partner identity/vehicle documents, administrator audit process, data-retention/privacy and operational reviews.
- Payout provider configuration and fee disclosure before any withdrawal is called free or automated.
- Live tracking/Realtime, notification adapters, support/dispute workflows, durable observability, and end-to-end booking/partner-acceptance tests.

## Milestones

1. **Foundation — complete:** branded app/PWA, Supabase auth, roles, initial schema and RLS baseline.
2. **Customer and partner workflows — implemented, awaiting configured-service validation:** ride/delivery quotes and requests, cash pickup ordering, partner/restaurant onboarding and dashboards, admin review/pricing, ledger-based commissions and payout requests.
3. **Next:** real provider-backed online payments, delivery dispatch and live tracking, food delivery assignment, notifications and support/disputes.
4. **Launch readiness:** live Supabase/provider integration tests, E2E coverage, compliance/security review, monitored deployment and operational reconciliation.
