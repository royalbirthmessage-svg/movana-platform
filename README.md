# MOVANA

MOVANA is a mobility, delivery and local-commerce platform by Testihub Concepts, beginning in Lagos, Nigeria. This repository currently contains **Milestone 1: application foundation, account access and database security baseline**. It is an MVP foundation, not a production-ready operating platform.

## Architecture

- **Web/PWA foundation:** Next.js 16 App Router, React 19, TypeScript, responsive mobile-first UI and installable web manifest.
- **Backend:** Supabase Auth and PostgreSQL. Server-side actions use the public anon key with the signed-in user session; no service-role key is used or exposed.
- **Authorization:** Authenticated account roles are stored in PostgreSQL, assigned as `customer` at registration, and checked in the server-rendered dashboard. Row Level Security (RLS) scopes profile, partner, restaurant, ride, delivery, order, ledger and payout records. Database triggers prevent self-service role escalation, partner verification, restaurant activation and document review changes.
- **Financial foundation:** Amounts are stored as integer minor units (kobo) with `NGN`; timestamps are stored as `timestamptz` and should be presented in `Africa/Lagos`. Ledger rows are immutable and idempotency/reference fields are unique. Default ride commission rules are 8% for motorcycles and 10% for cars; administrators can configure rates. No fare amounts are seeded or advertised until approved Lagos pricing is configured.
- **Runtime and package manager:** Node.js 22.6+ and npm for the complete app and test toolchain (Next.js itself supports Node 20.9+). Exact top-level framework versions are recorded in `package.json` and `package-lock.json`; use `npm ci` for reproducible installs.

The current home page is public. Supabase-backed sign-up/sign-in and the `/dashboard` role gate become active when a Supabase project is configured. `/api/health` reports which external adapters remain unconfigured; it does not claim that unavailable services are operating.

## Local setup

1. Install Node.js 20.9 or newer, then run `npm ci`.
2. Create a Supabase project. Copy `.env.example` to `.env.local` and set:
   - `NEXT_PUBLIC_SUPABASE_URL`: the project URL.
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: the project’s public anon/publishable key (never a service-role key).
   - `NEXT_PUBLIC_APP_URL`: the canonical app origin, such as `http://localhost:3000`.
3. Apply `supabase/migrations/202612270001_foundation.sql` using the Supabase SQL Editor or the Supabase CLI migration workflow. Optionally run `supabase/seed.sql`; it inserts only missing default commission rules and creates no fake users, fares or transactions.
4. In Supabase Auth, set the local Site URL and allow the redirect URL `http://localhost:3000/auth/callback`. Configure email delivery and confirmation settings for the environment.
5. Run `npm run dev` and open `http://localhost:3000`.

Do not commit `.env.local`. `.env.example` contains names and safe placeholders only. The service-role key, payment credentials and provider secrets must remain server-only; the current milestone does not need a service-role key.

### Administrator bootstrap

New users are always created as customers; signup metadata cannot assign a privileged role. To grant the first administrator, register their account, verify the email, then use a trusted Supabase SQL Editor session to promote that exact profile:

```sql
update public.profiles
set role = 'admin'
where email = 'verified-admin@example.com';
```

Restrict access to the SQL Editor and perform this as an audited operator. Do not expose role assignment in public signup forms.

## Database and security

The migration creates account roles, partner and restaurant profiles, menus, rides, deliveries, food orders, configurable service pricing and commissions, immutable ledger entries, payout requests, audit records, and partner document metadata. Service pricing has **no fabricated seed values**. An authorized operator must enter approved rates before estimates or bookings can be offered.

Identity documents use a private `verification-documents` Storage bucket, size and MIME-type limits, owner-scoped uploads, and administrator-only object reads. Do not store document contents in public buckets or log sensitive document data.

The public client key is safe to use only with the included RLS policies. Never disable RLS to make a query work. Privileged workflows (booking, payment reconciliation, refunds, admin actions) must be implemented as server-side operations with authorization checks and audit/ledger writes. Payment callbacks must verify signatures and use idempotency before changing financial state.

## API and integration status

| Surface | Current behavior |
| --- | --- |
| `GET /api/health` | Reports Supabase configuration and explicitly reports payments, maps and notifications as not configured. Returns HTTP 503 until Supabase is configured. |
| `/login` | Server-validated Supabase email/password signup and signin; signup creates only customer accounts. Email confirmation returns through `/auth/callback`. |
| `/dashboard` | Server verifies the authenticated user, fetches their RLS-protected profile, and renders the role-specific foundation view. |
| Rides, delivery, food ordering, payment, live maps, notifications | Not implemented or represented as active in this milestone. |

Paystack is the planned Nigeria payment adapter. Before enabling it, add server-only Paystack keys, verify webhook signatures, implement replay-safe event persistence, and reconcile cash and online events to the ledger. Map, email, SMS and push adapters likewise require provider credentials and end-to-end tests. No card data is stored by MOVANA.

## Quality checks

```bash
npm run test       # commission calculation unit tests
npm run typecheck  # Next route type generation and TypeScript check
npm run lint       # ESLint
npm run build      # production build
```

The current automated tests cover commission defaults, minor-unit rounding, amount conservation and invalid inputs. Supabase integration/RLS tests, payment/webhook tests, booking flow tests and Playwright end-to-end tests are outstanding; external-service behavior has not been tested without credentials.

## Deployment

Deploy the Next.js application to a Node-compatible host and connect it to a managed Supabase project. Apply reviewed migrations before directing traffic. Set the production Supabase URL/public key and canonical `NEXT_PUBLIC_APP_URL` in the deployment’s environment; configure exact Auth callback allowlists, email delivery, TLS, backups, monitoring and log retention. Keep provider secrets in the host’s server-side secret store, never in client bundles or repository files.

Before production, configure reviewed Lagos pricing, run RLS and cross-account access tests against a non-production Supabase project, perform a security review, complete data-protection and operational policies, and validate all payment/refund/payout reconciliation paths. Add shared-store rate limiting before exposing high-risk APIs.

## Milestones

1. **Foundation (current):** responsive brand shell, Supabase account signup/signin, server-side role dashboard, initial PostgreSQL schema/RLS and financial data constraints.
2. **Next:** validated onboarding and profile management, verified driver/restaurant operations, configurable fares and a real estimate/request flow.
3. **Then:** assignment/tracking, deliveries and food orders, provider adapters and audited payment/ledger workflows.
4. **Before launch:** dispute/admin operations, notifications, integration and end-to-end test suites, deployment hardening and operational controls.

### Outstanding production requirements

- Supabase project configuration, reviewed migration application and live auth/email-confirmation testing.
- Approved service fares, pricing administration and verified distance/time provider.
- Partner KYC review workflow and secure document access tests.
- Customer booking, driver assignment, trip status and location tracking.
- Delivery, restaurant onboarding, menu/order/settlement operations and cancellation rules.
- Paystack checkout/webhook verification, duplicate-event tests, refunds, cash reconciliation, commissions and payout processing.
- Email/SMS/push provider adapters, durable shared rate limiting, audit instrumentation and monitoring.
- Cross-role RLS integration tests, API integration tests, booking/partner-acceptance E2E tests and CI/deployment workflow.
- Production security, privacy, compliance, support, incident-response and financial reconciliation reviews.
