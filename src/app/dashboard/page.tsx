import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  Bike,
  CircleHelp,
  MapPinned,
  ShieldCheck,
  Utensils,
} from "lucide-react";
import { cookies } from "next/headers";
import { signOut } from "@/app/login/actions";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { logSupabaseError, repairOwnProfile } from "@/lib/profile";
import { formatNaira } from "@/lib/fare";
import { calculateCommission } from "@/lib/commission";
import { calculateAvailableEarnings, hasRequiredPartnerDocuments } from "@/lib/workflows";
import {
  ApplicationReviewControl,
  CommissionRuleForm,
  DeliveryRequestForm,
  DeliveryStatusControl,
  FoodOrderForm,
  FoodOrderStatusControl,
  KycReviewControl,
  KycSubmissionForms,
  MarketAvailabilityControl,
  MenuAvailabilityControl,
  MenuItemForm,
  OpenDeliveryAccept,
  OpenRideAccept,
  PartnerApplicationForms,
  PartnerAvailability,
  PhoneVerificationForms,
  PayoutRequestForm,
  PayoutReviewControl,
  RestaurantActivationControl,
  RestaurantProfileForm,
  RideRequestForm,
  RideStatusControl,
  ServicePricingForm,
  StaffAccountForm,
  VerificationDocumentLink,
} from "./workflow-forms";

export const metadata: Metadata = { title: "Your MOVANA" };

type AccountRole = "customer" | "partner" | "restaurant" | "admin";

const roleContent: Record<AccountRole, { label: string; title: string; description: string }> = {
  customer: {
    label: "CUSTOMER ACCOUNT",
    title: "Your city, within reach.",
    description: "Book a ride, send a package, or order pickup from an active Lagos restaurant.",
  },
  partner: {
    label: "DRIVER PARTNER",
    title: "Your partner workspace.",
    description: "See eligible requests, manage your assigned jobs, and track recorded earnings.",
  },
  restaurant: {
    label: "RESTAURANT PARTNER",
    title: "Your restaurant workspace.",
    description: "Keep your profile and menu current, then manage incoming pickup orders.",
  },
  admin: {
    label: "PLATFORM ADMINISTRATION",
    title: "Operations at a glance.",
    description: "Review onboarding, configure approved fares and commissions, and monitor platform activity.",
  },
};

const navItems: Record<AccountRole, Array<{ href: string; label: string }>> = {
  customer: [
    { href: "#rides", label: "Rides" },
    { href: "#deliveries", label: "Packages" },
    { href: "#food", label: "Food" },
    { href: "#history", label: "History" },
    { href: "#partner-application", label: "Partner with us" },
  ],
  partner: [
    { href: "#partner-status", label: "Availability" },
    { href: "#incoming", label: "Incoming jobs" },
    { href: "#active-jobs", label: "My jobs" },
    { href: "#earnings", label: "Earnings" },
  ],
  restaurant: [
    { href: "#restaurant-profile", label: "Restaurant" },
    { href: "#menu", label: "Menu" },
    { href: "#orders", label: "Orders" },
    { href: "#settlements", label: "Settlements" },
  ],
  admin: [
    { href: "#applications", label: "Applications" },
    { href: "#kyc", label: "KYC" },
    { href: "#pricing", label: "Pricing" },
    { href: "#operations", label: "Operations" },
    { href: "#markets", label: "Markets" },
    { href: "#payments", label: "Payments" },
    { href: "#payouts", label: "Payouts" },
    { href: "#staff", label: "Staff" },
    { href: "#audit", label: "Audit" },
  ],
};

function isAccountRole(role: string): role is AccountRole {
  return Object.hasOwn(roleContent, role);
}

function SetupMessage() {
  return (
    <main className="portal-page">
      <header className="portal-header">
        <Link className="brand" href="/"><span className="brand-mark">M</span><span>MOVANA</span></Link>
        <Link className="text-link" href="/">Back to home</Link>
      </header>
      <section className="portal-main">
        <div className="eyebrow">ACCOUNT SPACE</div>
        <h1>Secure access is being set up.</h1>
        <p className="portal-lede">MOVANA uses Supabase Auth and PostgreSQL. Connect a project and apply all documented database migrations to enable the protected workflows.</p>
        <div className="portal-alert"><ShieldCheck size={18} /><div><strong>Supabase configuration required</strong><p>Add the public project URL and anon key, the server-only service-role key used to store signed route quotes, and apply the documented database migrations.</p></div></div>
      </section>
    </main>
  );
}

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="dashboard-section" id={id}>
      <div className="dashboard-section-heading">
        <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
      </div>
      {children}
    </section>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="empty-state">{children}</p>;
}

function ErrorNotice({ message }: { message: string }) {
  return <div className="portal-error" role="alert">{message}</div>;
}

function StatusPill({ status }: { status: string }) {
  const className = status.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-");
  return <span className={`status-pill status-${className}`}>{status.replaceAll("_", " ")}</span>;
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time unavailable";
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Lagos",
  }).format(date);
}

function RecordCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return <article className={`record-card ${className ?? ""}`}>{children}</article>;
}

async function AccountVerificationSection({
  client,
  userId,
}: {
  client: Awaited<ReturnType<typeof createClient>>;
  userId: string;
}) {
  const [profileResult, kycResult, marketResult, applicationResult, notificationResult] = await Promise.all([
    client.from("profiles").select("phone, phone_verified_at, role").eq("id", userId).single(),
    client.from("kyc_submissions").select("id, country_code, legal_name, date_of_birth, address, identity_document_type, identity_last_four, status, review_note, requested_information").eq("user_id", userId).maybeSingle(),
    client.from("market_configs").select("country_code").eq("enabled", true).order("country_code"),
    client.from("partner_applications").select("kind").eq("applicant_id", userId).maybeSingle(),
    client.from("notifications").select("id, category, title, body, created_at, read_at")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
  ]);
  return (
    <>
      <Section id="account-verification" title="Account and identity verification" description="Phone OTPs use the configured Supabase SMS provider. Identity files are private and review access is restricted.">
        {profileResult.error || kycResult.error ? (
          <ErrorNotice message="Verification features are unavailable. Apply the Milestone 3 migration and configure the Supabase SMS provider." />
        ) : (
          <>
            <div className="portal-alert"><ShieldCheck size={18} /><div><strong>{profileResult.data?.phone_verified_at ? "Phone verified" : "Phone not verified"}</strong><p>{profileResult.data?.phone_verified_at ? profileResult.data.phone : "Verify your phone using a one-time SMS code."}</p></div></div>
            {!profileResult.data?.phone_verified_at && <PhoneVerificationForms currentPhone={profileResult.data?.phone ?? ""} />}
            <div className="record-heading"><strong>Identity review</strong><StatusPill status={kycResult.data?.status ?? "not submitted"} /></div>
            {kycResult.data?.review_note && <p>{kycResult.data.review_note}</p>}
            {kycResult.data?.requested_information && <p className="form-error">More information requested: {kycResult.data.requested_information}</p>}
            <KycSubmissionForms
              countryCode={kycResult.data?.country_code ?? (marketResult.data?.some((market) => market.country_code === "NG") ? "NG" : "GB")}
              vehicleRequired={profileResult.data?.role === "partner" || applicationResult.data?.kind === "partner"}
              existing={kycResult.data ? {
                legalName: kycResult.data.legal_name,
                dateOfBirth: kycResult.data.date_of_birth,
                address: kycResult.data.address,
                identityDocumentType: kycResult.data.identity_document_type,
                identityLastFour: kycResult.data.identity_last_four,
              } : null}
            />
            <h3 className="subsection-title">Account notifications</h3>
            <div className="record-list">
              {(notificationResult.data ?? []).map((notification) => (
                <RecordCard key={notification.id}>
                  <div className="record-heading"><strong>{notification.title}</strong><StatusPill status={notification.category} /></div>
                  <p>{notification.body}</p><small>{formatDate(notification.created_at)}{notification.read_at ? " · Read" : " · Unread"}</small>
                </RecordCard>
              ))}
              {!notificationResult.data?.length && <EmptyState>No account notifications yet.</EmptyState>}
            </div>
          </>
        )}
      </Section>
    </>
  );
}

function PartnerCommissionEstimate({
  fareMinor,
  snapshot,
}: {
  fareMinor: string | number | null;
  snapshot: Record<string, unknown>;
}) {
  const basisPoints = Number(snapshot.commission_basis_points);
  if (fareMinor === null) return <small>Commission is shown after a valid fare is recorded.</small>;
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10_000) {
    return <small>Commission rate unavailable in this quote.</small>;
  }
  const result = calculateCommission(BigInt(fareMinor), basisPoints);
  return (
    <small>
      Partner commission {(basisPoints / 100).toFixed(2)}% ({formatNaira(result.commissionMinor)}) ·
      estimated net {formatNaira(result.partnerNetMinor)}
    </small>
  );
}

function CustomerDashboard({
  client,
  userId,
}: {
  client: Awaited<ReturnType<typeof createClient>>;
  userId: string;
}) {
  return renderCustomerDashboard(client, userId);
}

async function renderCustomerDashboard(
  client: Awaited<ReturnType<typeof createClient>>,
  userId: string,
) {
  const [applicationResult, rideResult, deliveryResult, orderResult, restaurantsResult] = await Promise.all([
    client.from("partner_applications").select("kind, status, review_note").eq("applicant_id", userId).maybeSingle(),
    client.from("rides").select("id, ride_type, status, pickup_label, dropoff_label, fare_minor, created_at").eq("customer_id", userId).order("created_at", { ascending: false }).limit(10),
    client.from("deliveries").select("id, status, pickup_address, dropoff_address, fare_minor, created_at").eq("customer_id", userId).order("created_at", { ascending: false }).limit(10),
    client.from("food_orders").select("id, status, items, total_minor, created_at, restaurants(name)").eq("customer_id", userId).order("created_at", { ascending: false }).limit(10),
    client.from("restaurants").select("id, name, address").eq("is_active", true).order("name"),
  ]);
  const restaurantIds = (restaurantsResult.data ?? []).map((restaurant) => restaurant.id);
  const menuResult = restaurantIds.length
    ? await client.from("menu_items").select("id, restaurant_id, name, description, price_minor").in("restaurant_id", restaurantIds).eq("available", true).order("name")
    : { data: [], error: null };
  const sectionErrors = [
    applicationResult.error,
    rideResult.error,
    deliveryResult.error,
    orderResult.error,
    restaurantsResult.error,
    menuResult.error,
  ].filter(Boolean);

  return (
    <>
      <AccountVerificationSection client={client} userId={userId} />
      {sectionErrors.length > 0 && <ErrorNotice message="Some MOVANA records could not be loaded. Check that all documented migrations are applied and refresh the page." />}
      <div className="customer-hero-grid">
        <article className="portal-card portal-card-wide">
          <span className="portal-card-icon"><Bike size={17} /></span>
          <h2>Ride around Lagos</h2>
          <p>See an approved fare before you request a motorcycle or car ride.</p>
        </article>
        <article className="portal-card portal-card-wide">
          <span className="portal-card-icon"><MapPinned size={17} /></span>
          <h2>Move a package</h2>
          <p>Get a route-based delivery estimate and share sender and recipient details.</p>
        </article>
        <article className="portal-card portal-card-wide">
          <span className="portal-card-icon"><Utensils size={17} /></span>
          <h2>Order from local kitchens</h2>
          <p>Menus reflect restaurant-published items and prices at the time you order.</p>
        </article>
      </div>

      <Section id="rides" title="Request a ride" description="Fare uses active administrator-approved pricing and a Google Routes estimate.">
        <RideRequestForm />
      </Section>
      <Section id="deliveries" title="Send a package" description="Route and fare are estimated by the configured route provider. Delivery is cash-only.">
        <DeliveryRequestForm />
      </Section>
      <Section id="food" title="Restaurant pickup" description="Pickup orders are priced from live menu records. Cash is recorded at completion.">
        <FoodOrderForm restaurants={restaurantsResult.data ?? []} menuItems={menuResult.data ?? []} />
      </Section>

      <Section id="history" title="Your recent activity">
        <div className="record-list">
          {(rideResult.data ?? []).map((ride) => (
            <RecordCard key={ride.id}>
              <div className="record-heading"><strong>{ride.ride_type === "motorcycle" ? "Motorcycle ride" : "Car ride"}</strong><StatusPill status={ride.status} /></div>
              <p>{ride.pickup_label} → {ride.dropoff_label}</p>
              <small>{ride.fare_minor ? formatNaira(ride.fare_minor) : "Fare unavailable"} · {formatDate(ride.created_at)}</small>
            </RecordCard>
          ))}
          {(deliveryResult.data ?? []).map((delivery) => (
            <RecordCard key={delivery.id}>
              <div className="record-heading"><strong>Package delivery</strong><StatusPill status={delivery.status} /></div>
              <p>{delivery.pickup_address} → {delivery.dropoff_address}</p>
              <small>{delivery.fare_minor ? formatNaira(delivery.fare_minor) : "Fare unavailable"} · {formatDate(delivery.created_at)}</small>
            </RecordCard>
          ))}
          {(orderResult.data ?? []).map((order) => (
            <RecordCard key={order.id}>
              <div className="record-heading"><strong>{order.restaurants[0]?.name ?? "Restaurant pickup"}</strong><StatusPill status={order.status} /></div>
              <p>{Array.isArray(order.items) ? order.items.map((item: { name: string; quantity: number }) => `${item.name} × ${item.quantity}`).join(", ") : "Order details"}</p>
              <small>{formatNaira(order.total_minor)} · {formatDate(order.created_at)}</small>
              <FoodOrderStatusControl id={order.id} status={order.status} customer />
            </RecordCard>
          ))}
          {!rideResult.data?.length && !deliveryResult.data?.length && !orderResult.data?.length && (
            <EmptyState>Your ride, delivery and food activity will appear here.</EmptyState>
          )}
        </div>
      </Section>
      <Section id="partner-application" title="Partner with MOVANA" description="Partner or restaurant access is enabled only after administrator review.">
        {applicationResult.error ? (
          <ErrorNotice message="Onboarding status is unavailable. Confirm the Milestone 2 database migration is applied." />
        ) : (
          <PartnerApplicationForms
            applicationStatus={applicationResult.data?.status}
            applicationKind={applicationResult.data?.kind}
          />
        )}
      </Section>
    </>
  );
}

function PartnerDashboard({ client, userId }: { client: Awaited<ReturnType<typeof createClient>>; userId: string }) {
  return renderPartnerDashboard(client, userId);
}

async function renderPartnerDashboard(client: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const [profileResult, openRidesResult, openDeliveriesResult, ridesResult, deliveriesResult, ledgerResult, payoutResult] = await Promise.all([
    client.from("partner_profiles").select("vehicle_type, vehicle_registration, verification_status, availability").eq("id", userId).single(),
    client.from("rides").select("id, ride_type, pickup_label, dropoff_label, fare_minor, pricing_snapshot, created_at").eq("status", "requested").is("partner_id", null).order("created_at").limit(10),
    client.from("deliveries").select("id, pickup_address, dropoff_address, fare_minor, created_at").eq("status", "requested").is("partner_id", null).order("created_at").limit(10),
    client.from("rides").select("id, ride_type, status, pickup_label, dropoff_label, fare_minor, final_fare_minor, pricing_snapshot, created_at").eq("partner_id", userId).order("created_at", { ascending: false }).limit(15),
    client.from("deliveries").select("id, status, pickup_address, dropoff_address, fare_minor, created_at").eq("partner_id", userId).order("created_at", { ascending: false }).limit(15),
    client.from("ledger_entries").select("id, kind, amount_minor, direction, created_at, ride_id, delivery_id").eq("account_id", userId).order("created_at", { ascending: false }).limit(100),
    client.from("payout_requests").select("id, amount_minor, status, created_at").eq("partner_id", userId).order("created_at", { ascending: false }).limit(10),
  ]);
  const ledger = ledgerResult.data ?? [];
  const availableEarnings = calculateAvailableEarnings(ledger, payoutResult.data ?? []);
  const commission = ledger.filter((entry) => entry.kind === "commission")
    .reduce((sum, entry) => sum + BigInt(entry.amount_minor), BigInt(0));
  const sectionErrors = [profileResult.error, openRidesResult.error, openDeliveriesResult.error, ridesResult.error, deliveriesResult.error, ledgerResult.error, payoutResult.error].filter(Boolean);

  return (
    <>
      <AccountVerificationSection client={client} userId={userId} />
      {sectionErrors.length > 0 && <ErrorNotice message="Some partner records could not be loaded. Confirm your verification and migration setup, then refresh." />}
      <div className="metrics-grid">
        <article className="metric-card"><span>Available recorded balance</span><strong>{formatNaira(availableEarnings)}</strong><small>Ledger balance less pending payout requests</small></article>
        <article className="metric-card"><span>Commission recorded</span><strong>{formatNaira(commission)}</strong><small>Only completed motorcycle/car rides</small></article>
        <article className="metric-card"><span>Verification</span><strong className="metric-status">{profileResult.data?.verification_status ?? "unknown"}</strong><small>{profileResult.data?.vehicle_type ?? "Vehicle"} · {profileResult.data?.vehicle_registration ?? "Registration unavailable"}</small></article>
      </div>
      <Section id="partner-status" title="Availability">
        {profileResult.data?.verification_status === "verified" ? (
          <PartnerAvailability available={profileResult.data.availability} />
        ) : (
          <div className="portal-alert"><ShieldCheck size={18} /><div><strong>Verification is required before going online</strong><p>Upload identity and driver licence documents; an administrator must review them. Your availability stays off until verified.</p></div></div>
        )}
      </Section>
      <Section id="incoming" title="Incoming requests" description="Requests are visible only to verified, available partners. Accepting is atomic; the first partner to accept gets the job.">
        <div className="record-list">
          {(openRidesResult.data ?? []).map((ride) => (
            <RecordCard key={ride.id}>
              <div className="record-heading"><strong>{ride.ride_type === "motorcycle" ? "Motorcycle ride" : "Car ride"}</strong><span>{formatNaira(ride.fare_minor)}</span></div>
              <p>{ride.pickup_label} → {ride.dropoff_label}</p><small>{formatDate(ride.created_at)}</small>
              <PartnerCommissionEstimate fareMinor={ride.fare_minor} snapshot={ride.pricing_snapshot} />
              <OpenRideAccept id={ride.id} />
            </RecordCard>
          ))}
          {(openDeliveriesResult.data ?? []).map((delivery) => (
            <RecordCard key={delivery.id}>
              <div className="record-heading"><strong>Package delivery</strong><span>{formatNaira(delivery.fare_minor)}</span></div>
              <p>{delivery.pickup_address} → {delivery.dropoff_address}</p><small>{formatDate(delivery.created_at)}</small>
              <OpenDeliveryAccept id={delivery.id} />
            </RecordCard>
          ))}
          {!openRidesResult.data?.length && !openDeliveriesResult.data?.length && <EmptyState>No requests are currently available to your account.</EmptyState>}
        </div>
      </Section>
      <Section id="active-jobs" title="My jobs">
        <div className="record-list">
          {(ridesResult.data ?? []).map((ride) => (
            <RecordCard key={ride.id}>
              <div className="record-heading"><strong>{ride.ride_type === "motorcycle" ? "Motorcycle ride" : "Car ride"}</strong><StatusPill status={ride.status} /></div>
              <p>{ride.pickup_label} → {ride.dropoff_label}</p>
              <small>{formatNaira(ride.final_fare_minor ?? ride.fare_minor)} · {formatDate(ride.created_at)}</small>
              <PartnerCommissionEstimate fareMinor={ride.final_fare_minor ?? ride.fare_minor} snapshot={ride.pricing_snapshot} />
              <RideStatusControl id={ride.id} status={ride.status} />
            </RecordCard>
          ))}
          {(deliveriesResult.data ?? []).map((delivery) => (
            <RecordCard key={delivery.id}>
              <div className="record-heading"><strong>Package delivery</strong><StatusPill status={delivery.status} /></div>
              <p>{delivery.pickup_address} → {delivery.dropoff_address}</p>
              <small>{formatNaira(delivery.fare_minor)} · {formatDate(delivery.created_at)}</small>
              <DeliveryStatusControl id={delivery.id} status={delivery.status} />
            </RecordCard>
          ))}
          {!ridesResult.data?.length && !deliveriesResult.data?.length && <EmptyState>Jobs accepted by you will appear here.</EmptyState>}
        </div>
      </Section>
      <Section id="earnings" title="Earnings and payouts" description="Only reconciled cash completions and approved payouts affect the ledger.">
        <div className="earnings-grid">
          <PayoutRequestForm />
          <div className="record-list">
            {(payoutResult.data ?? []).map((payout) => (
              <RecordCard key={payout.id}>
                <div className="record-heading"><strong>{formatNaira(payout.amount_minor)}</strong><StatusPill status={payout.status} /></div>
                <small>{formatDate(payout.created_at)}</small>
              </RecordCard>
            ))}
            {!payoutResult.data?.length && <EmptyState>No payout requests yet.</EmptyState>}
          </div>
        </div>
        <p className="muted-small">Payout requests are reviewed by MOVANA. Payment-provider fees and transfer automation are not configured; no withdrawal is represented as free.</p>
      </Section>
    </>
  );
}

function RestaurantDashboard({ client, userId }: { client: Awaited<ReturnType<typeof createClient>>; userId: string }) {
  return renderRestaurantDashboard(client, userId);
}

async function renderRestaurantDashboard(client: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { data: restaurant, error: restaurantError } = await client.from("restaurants")
    .select("id, name, description, address, is_active").eq("owner_id", userId).maybeSingle();
  if (restaurantError || !restaurant) {
    return <ErrorNotice message="Restaurant profile is not available. Apply for restaurant onboarding or contact an administrator." />;
  }
  const [menuResult, ordersResult, ledgerResult] = await Promise.all([
    client.from("menu_items").select("id, name, description, price_minor, available").eq("restaurant_id", restaurant.id).order("name"),
    client.from("food_orders").select("id, status, items, total_minor, created_at, cancellation_reason").eq("restaurant_id", restaurant.id).order("created_at", { ascending: false }).limit(30),
    client.from("ledger_entries").select("id, kind, amount_minor, direction, provider_reference, food_order_id, created_at").eq("account_id", userId).order("created_at", { ascending: false }).limit(50),
  ]);

  return (
    <>
      <AccountVerificationSection client={client} userId={userId} />
      {menuResult.error || ordersResult.error || ledgerResult.error ? <ErrorNotice message="Some restaurant data could not be loaded. Confirm the Milestone 2 migration is applied." /> : null}
      <div className="portal-alert"><Utensils size={18} /><div><strong>{restaurant.is_active ? "Restaurant is active" : "Awaiting activation"}</strong><p>{restaurant.is_active ? "Customers can browse available items and place cash pickup orders." : "An administrator must activate your restaurant before customers can place orders."}</p></div></div>
      <Section id="restaurant-profile" title="Restaurant profile">
        <RestaurantProfileForm name={restaurant.name} address={restaurant.address} description={restaurant.description} />
      </Section>
      <Section id="menu" title="Menu management" description="Prices are set in NGN and are copied into each order at checkout.">
        <div className="restaurant-grid">
          <MenuItemForm />
          <div className="record-list">
            {(menuResult.data ?? []).map((item) => (
              <RecordCard key={item.id}>
                <div className="record-heading"><strong>{item.name}</strong><span>{formatNaira(item.price_minor)}</span></div>
                <p>{item.description}</p><StatusPill status={item.available ? "available" : "unavailable"} />
                <MenuAvailabilityControl id={item.id} available={item.available} />
              </RecordCard>
            ))}
            {!menuResult.data?.length && <EmptyState>Add menu items to begin building your menu.</EmptyState>}
          </div>
        </div>
      </Section>
      <Section id="orders" title="Incoming orders" description="Only cash pickup orders are enabled in this milestone.">
        <div className="record-list">
          {(ordersResult.data ?? []).map((order) => (
            <RecordCard key={order.id}>
              <div className="record-heading"><strong>Pickup order · {formatNaira(order.total_minor)}</strong><StatusPill status={order.status} /></div>
              <p>{Array.isArray(order.items) ? order.items.map((item: { name: string; quantity: number; line_total_minor: string }) => `${item.name} × ${item.quantity} (${formatNaira(item.line_total_minor)})`).join(", ") : "Order items"}</p>
              {order.cancellation_reason && <small>Cancellation: {order.cancellation_reason}</small>}
              <small>{formatDate(order.created_at)}</small>
              <FoodOrderStatusControl id={order.id} status={order.status} />
            </RecordCard>
          ))}
          {!ordersResult.data?.length && <EmptyState>New pickup orders will appear here.</EmptyState>}
        </div>
      </Section>
      <Section id="settlements" title="Cash settlement records" description="These are ledger records from pickup-order completion, not bank settlement or provider payouts.">
        <div className="record-list">
          {(ledgerResult.data ?? []).map((entry) => (
            <RecordCard key={entry.id}>
              <div className="record-heading"><strong>{entry.kind.replaceAll("_", " ")}</strong><span>{entry.direction === "debit" ? "−" : "+"}{formatNaira(entry.amount_minor)}</span></div>
              <small>{formatDate(entry.created_at)} · Order {entry.food_order_id ?? "unlinked"} {entry.provider_reference ? `· ${entry.provider_reference}` : ""}</small>
            </RecordCard>
          ))}
          {!ledgerResult.data?.length && <EmptyState>Completed cash pickup ledger records will appear here.</EmptyState>}
        </div>
      </Section>
    </>
  );
}

function AdminDashboard({ client }: { client: Awaited<ReturnType<typeof createClient>> }) {
  return renderAdminDashboard(client);
}

async function renderAdminDashboard(client: Awaited<ReturnType<typeof createClient>>) {
  const { data: owner } = await client.rpc("is_platform_owner");
  if (!owner) return renderStaffDashboard(client);

  const [applicationsResult, pricingResult, commissionResult, ridesResult, deliveriesResult, ordersResult, payoutsResult, restaurantsResult] = await Promise.all([
    client.from("partner_applications").select("id, applicant_id, kind, status, vehicle_type, vehicle_registration, restaurant_name, restaurant_address, created_at").eq("status", "pending").order("created_at"),
    client.from("service_pricing").select("country_code, service_code, base_fare_minor, minimum_fare_minor, per_kilometre_minor, per_minute_minor, active").eq("country_code", "NG").order("service_code"),
    client.from("commission_rules").select("ride_type, rate_basis_points").order("ride_type"),
    client.from("rides").select("id, ride_type, status, pickup_label, dropoff_label, fare_minor, customer_id, partner_id, created_at").order("created_at", { ascending: false }).limit(50),
    client.from("deliveries").select("id, status, pickup_address, dropoff_address, fare_minor, customer_id, partner_id, created_at").order("created_at", { ascending: false }).limit(50),
    client.from("food_orders").select("id, status, total_minor, customer_id, restaurant_id, created_at").order("created_at", { ascending: false }).limit(50),
    client.from("payout_requests").select("id, partner_id, amount_minor, status, created_at").order("created_at", { ascending: false }).limit(50),
    client.from("restaurants").select("id, name, owner_id, is_active, address").order("name"),
  ]);
  const [staffResult, marketResult, providersResult, kycResult] = await Promise.all([
    client.from("staff_accounts").select("user_id, staff_role, active, created_at, profiles(full_name, email)").order("created_at", { ascending: false }),
    client.from("market_configs").select("country_code, country_name, currency_code, timezone_name, enabled").order("country_code"),
    client.from("market_payment_providers").select("country_code, provider_code, enabled, required_secret_names").order("country_code"),
    client.from("kyc_submissions").select("id, user_id, country_code, legal_name, status, review_note, requested_information, created_at").in("status", ["pending", "in_review", "requires_information"]).order("created_at").limit(50),
  ]);
  const [profilesResult, paymentsResult, auditResult] = await Promise.all([
    client.from("profiles").select("id, email, full_name, phone, role, created_at").order("created_at", { ascending: false }).limit(100),
    client.from("payment_transactions").select("id, user_id, country_code, currency, amount_minor, provider, provider_reference, status, created_at").order("created_at", { ascending: false }).limit(100),
    client.from("audit_logs").select("id, actor_id, action, entity_type, entity_id, created_at").order("created_at", { ascending: false }).limit(100),
  ]);
  const kycIds = (kycResult.data ?? []).map((item) => item.id);
  const kycDocuments = kycIds.length
    ? await client.from("kyc_documents").select("submission_id, document_type, storage_path, review_status").in("submission_id", kycIds)
    : { data: [], error: null };
  const applications = applicationsResult.data ?? [];
  const documentResult = applications.length
    ? await client.from("partner_documents").select("partner_id, document_type, storage_path, review_status").in("partner_id", applications.map((application) => application.applicant_id))
    : { data: [], error: null };
  const fetchErrors = [applicationsResult.error, pricingResult.error, commissionResult.error, ridesResult.error, deliveriesResult.error, ordersResult.error, payoutsResult.error, restaurantsResult.error, documentResult.error, staffResult.error, marketResult.error, providersResult.error, kycResult.error, kycDocuments.error, profilesResult.error, paymentsResult.error, auditResult.error].filter(Boolean);

  return (
    <>
      {fetchErrors.length > 0 && <ErrorNotice message="Some administrator records could not be loaded. Confirm that all documented migrations are applied." />}
      <div className="metrics-grid">
        <article className="metric-card"><span>Pending applications</span><strong>{applications.length}</strong><small>Driver and restaurant reviews</small></article>
        <article className="metric-card"><span>Ride requests</span><strong>{ridesResult.data?.length ?? "—"}</strong><small>Recent operational records</small></article>
        <article className="metric-card"><span>Payout requests</span><strong>{payoutsResult.data?.filter((payout) => payout.status === "requested").length ?? "—"}</strong><small>Awaiting first review</small></article>
      </div>
      <Section id="applications" title="Onboarding review">
        <div className="record-list">
          {applications.map((application) => {
            const docs = (documentResult.data ?? []).filter((doc) => doc.partner_id === application.applicant_id);
            return (
              <RecordCard key={application.id}>
                <div className="record-heading"><strong>{application.kind === "partner" ? "Driver partner" : application.restaurant_name}</strong><StatusPill status={application.status} /></div>
                <p>{application.kind === "partner"
                  ? `${application.vehicle_type} · ${application.vehicle_registration}`
                  : application.restaurant_address}</p>
                <small>Applicant ID {application.applicant_id} · {formatDate(application.created_at)}</small>
                {docs.map((doc) => <VerificationDocumentLink key={doc.storage_path} path={doc.storage_path} type={doc.document_type} />)}
                {application.kind === "partner" && !hasRequiredPartnerDocuments(docs.map((doc) => doc.document_type)) && (
                  <small className="form-error">Identity and licence documents are both required before approval.</small>
                )}
                <ApplicationReviewControl id={application.id} />
              </RecordCard>
            );
          })}
          {!applications.length && <EmptyState>There are no pending applications.</EmptyState>}
        </div>
      </Section>
      <Section id="kyc" title="Identity verification queue" description="Private documents are opened using short-lived, permission-checked links.">
        <div className="record-list">
          {(kycResult.data ?? []).map((submission) => (
            <RecordCard key={submission.id}>
              <div className="record-heading"><strong>{submission.legal_name} · {submission.country_code}</strong><StatusPill status={submission.status} /></div>
              <small>{formatDate(submission.created_at)} · Applicant {submission.user_id}</small>
              {(kycDocuments.data ?? []).filter((document) => document.submission_id === submission.id).map((document) => (
                <VerificationDocumentLink key={document.storage_path} path={document.storage_path} type={document.document_type} bucket="kyc-private" />
              ))}
              <KycReviewControl id={submission.id} />
            </RecordCard>
          ))}
          {!kycResult.data?.length && <EmptyState>No identity submissions are awaiting review.</EmptyState>}
        </div>
      </Section>
      <Section id="pricing" title="Approved pricing and commissions" description="No default fares are invented. Activate a service only after approving its Lagos price schedule.">
        <div className="pricing-grid">
          {(["ride_motorcycle", "ride_car", "delivery"] as const).map((serviceCode) => {
            const pricing = pricingResult.data?.find((item) => item.service_code === serviceCode);
            const toNaira = (value: string | number | undefined) => value === undefined ? "" : (Number(value) / 100).toFixed(2);
            return (
              <div className="pricing-card" key={serviceCode}>
                <div className="record-heading"><strong>{serviceCode.replaceAll("_", " ")}</strong><StatusPill status={pricing?.active ? "active" : "inactive"} /></div>
                <ServicePricingForm serviceCode={serviceCode} values={pricing ? {
                  baseFare: toNaira(pricing.base_fare_minor),
                  minimumFare: toNaira(pricing.minimum_fare_minor),
                  perKilometre: toNaira(pricing.per_kilometre_minor),
                  perMinute: toNaira(pricing.per_minute_minor),
                  active: pricing.active,
                } : undefined} />
              </div>
            );
          })}
        </div>
        <div className="commission-grid">
          {(["motorcycle", "car"] as const).map((rideType) => {
            const rule = commissionResult.data?.find((item) => item.ride_type === rideType);
            return rule ? <CommissionRuleForm key={rideType} rideType={rideType} rateBasisPoints={rule.rate_basis_points} /> : null;
          })}
        </div>
      </Section>
      <Section id="operations" title="Platform operations">
        <h3 className="subsection-title">Customers, riders and drivers</h3>
        <div className="record-list">
          {(profilesResult.data ?? []).map((account) => (
            <RecordCard key={account.id}>
              <div className="record-heading"><strong>{account.full_name || account.email}</strong><StatusPill status={account.role} /></div>
              <small>{account.email} · {account.phone ?? "Phone unverified"} · {formatDate(account.created_at)}</small>
              <small>Account {account.id}</small>
            </RecordCard>
          ))}
          {!profilesResult.data?.length && <EmptyState>No customer or partner accounts.</EmptyState>}
        </div>
        <h3 className="subsection-title">Restaurants</h3>
        <div className="record-list">
          {(restaurantsResult.data ?? []).map((restaurant) => (
            <RecordCard key={restaurant.id}>
              <div className="record-heading"><strong>{restaurant.name}</strong><StatusPill status={restaurant.is_active ? "active" : "inactive"} /></div>
              <p>{restaurant.address}</p><small>Owner {restaurant.owner_id}</small>
              <RestaurantActivationControl id={restaurant.id} active={restaurant.is_active} />
            </RecordCard>
          ))}
          {!restaurantsResult.data?.length && <EmptyState>No restaurant profiles yet.</EmptyState>}
        </div>
        <h3 className="subsection-title">Recent rides and deliveries</h3>
        <div className="record-list">
          {(ridesResult.data ?? []).map((ride) => (
            <RecordCard key={ride.id}>
              <div className="record-heading"><strong>{ride.ride_type} ride · {formatNaira(ride.fare_minor)}</strong><StatusPill status={ride.status} /></div>
              <p>{ride.pickup_label} → {ride.dropoff_label}</p><small>{formatDate(ride.created_at)} · Customer {ride.customer_id} · Partner {ride.partner_id ?? "unassigned"}</small>
            </RecordCard>
          ))}
          {(deliveriesResult.data ?? []).map((delivery) => (
            <RecordCard key={delivery.id}>
              <div className="record-heading"><strong>Package delivery · {formatNaira(delivery.fare_minor)}</strong><StatusPill status={delivery.status} /></div>
              <p>{delivery.pickup_address} → {delivery.dropoff_address}</p><small>{formatDate(delivery.created_at)} · Customer {delivery.customer_id} · Partner {delivery.partner_id ?? "unassigned"}</small>
            </RecordCard>
          ))}
          {!ridesResult.data?.length && !deliveriesResult.data?.length && <EmptyState>No ride or delivery requests yet.</EmptyState>}
        </div>
        <h3 className="subsection-title">Recent food orders</h3>
        <div className="record-list">
          {(ordersResult.data ?? []).map((order) => (
            <RecordCard key={order.id}>
              <div className="record-heading"><strong>Pickup order · {formatNaira(order.total_minor)}</strong><StatusPill status={order.status} /></div>
              <small>{formatDate(order.created_at)} · Customer {order.customer_id}</small>
              <FoodOrderStatusControl id={order.id} status={order.status} />
            </RecordCard>
          ))}
          {!ordersResult.data?.length && <EmptyState>No food orders yet.</EmptyState>}
        </div>
      </Section>
      <Section id="payments" title="Payments and reconciliation" description="No online payment provider is active. These records are provider-verification records, not a simulated payment feed.">
        <div className="record-list">
          {(paymentsResult.data ?? []).map((payment) => (
            <RecordCard key={payment.id}>
              <div className="record-heading"><strong>{payment.currency} {payment.amount_minor} · {payment.country_code}</strong><StatusPill status={payment.status} /></div>
              <small>{payment.provider} · {payment.provider_reference ?? "no provider reference"} · {formatDate(payment.created_at)}</small>
            </RecordCard>
          ))}
          {!paymentsResult.data?.length && <EmptyState>No payment-provider transactions have been recorded.</EmptyState>}
        </div>
      </Section>
      <Section id="payouts" title="Payout review" description="Mark payouts paid only after the transfer is verified outside MOVANA. No payment-provider transfer is configured.">
        <div className="record-list">
          {(payoutsResult.data ?? []).map((payout) => (
            <RecordCard key={payout.id}>
              <div className="record-heading"><strong>{formatNaira(payout.amount_minor)}</strong><StatusPill status={payout.status} /></div>
              <small>Partner {payout.partner_id} · {formatDate(payout.created_at)}</small>
              <PayoutReviewControl id={payout.id} status={payout.status} />
            </RecordCard>
          ))}
          {!payoutsResult.data?.length && <EmptyState>No payout requests yet.</EmptyState>}
        </div>
      </Section>
      <Section id="markets" title="Market configuration" description="The United Kingdom is staged but disabled until its payment, service-area, and operational requirements are configured and validated.">
        <div className="record-list">
          {(marketResult.data ?? []).map((market) => (
            <RecordCard key={market.country_code}>
              <div className="record-heading"><strong>{market.country_name} ({market.country_code})</strong><StatusPill status={market.enabled ? "enabled" : "disabled"} /></div>
              <small>{market.currency_code} · {market.timezone_name}</small>
              <MarketAvailabilityControl countryCode={market.country_code} enabled={market.enabled} />
            </RecordCard>
          ))}
        </div>
        <h3 className="subsection-title">Payment provider configuration</h3>
        <div className="record-list">
          {(providersResult.data ?? []).map((provider) => (
            <RecordCard key={`${provider.country_code}-${provider.provider_code}`}>
              <div className="record-heading"><strong>{provider.country_code} · {provider.provider_code}</strong><StatusPill status={provider.enabled ? "enabled" : "credentials required"} /></div>
              <small>Server secrets required: {provider.required_secret_names.join(", ") || "none listed"}</small>
              <small>Credentials are never stored in platform tables.</small>
            </RecordCard>
          ))}
        </div>
      </Section>
      <Section id="staff" title="Delegated staff access" description="Staff cannot grant access, change the owner, or promote themselves.">
        <StaffAccountForm />
        <div className="record-list">
          {(staffResult.data ?? []).map((staff) => (
            <RecordCard key={staff.user_id}>
              <div className="record-heading"><strong>{staff.profiles?.[0]?.full_name || staff.profiles?.[0]?.email || staff.user_id}</strong><StatusPill status={staff.active ? staff.staff_role.replaceAll("_", " ") : "inactive"} /></div>
              <small>{staff.user_id} · Added {formatDate(staff.created_at)}</small>
            </RecordCard>
          ))}
          {!staffResult.data?.length && <EmptyState>No delegated staff accounts.</EmptyState>}
        </div>
      </Section>
      <Section id="audit" title="Administrative audit log">
        <div className="record-list">
          {(auditResult.data ?? []).map((event) => (
            <RecordCard key={event.id}>
              <div className="record-heading"><strong>{event.action.replaceAll("_", " ")}</strong><small>{formatDate(event.created_at)}</small></div>
              <small>{event.entity_type} {event.entity_id ?? ""} · Actor {event.actor_id ?? "system"}</small>
            </RecordCard>
          ))}
          {!auditResult.data?.length && <EmptyState>No administrative audit events recorded.</EmptyState>}
        </div>
      </Section>
    </>
  );
}

async function renderStaffDashboard(client: Awaited<ReturnType<typeof createClient>>) {
  const [{ data: staff }, { data: rawPermissions }] = await Promise.all([
    client.from("staff_accounts").select("staff_role, active, restaurant_id").maybeSingle(),
    client.rpc("get_my_platform_permissions"),
  ]);
  if (!staff?.active) {
    return <ErrorNotice message="This account has no active delegated staff access. Contact the platform owner." />;
  }
  const permissions = new Set<string>((rawPermissions ?? []) as string[]);
  const [kycResult, applicationsResult, payoutResult, ridesResult, deliveriesResult, ordersResult, restaurantsResult, profilesResult, notificationsResult, assignedRestaurantResult] = await Promise.all([
    client.from("kyc_submissions").select("id, user_id, country_code, legal_name, status, created_at")
      .in("status", ["pending", "in_review", "requires_information"]).order("created_at").limit(50),
    client.from("partner_applications").select("id, applicant_id, kind, vehicle_type, vehicle_registration, restaurant_name, restaurant_address, created_at")
      .eq("status", "pending").order("created_at").limit(50),
    client.from("payout_requests").select("id, partner_id, amount_minor, status, created_at")
      .order("created_at", { ascending: false }).limit(50),
    client.from("rides").select("id, ride_type, status, pickup_label, dropoff_label, fare_minor, created_at")
      .order("created_at", { ascending: false }).limit(30),
    client.from("deliveries").select("id, status, pickup_address, dropoff_address, fare_minor, created_at")
      .order("created_at", { ascending: false }).limit(30),
    client.from("food_orders").select("id, status, total_minor, created_at")
      .order("created_at", { ascending: false }).limit(30),
    client.from("restaurants").select("id, name, is_active, address").order("name"),
    client.from("profiles").select("id, full_name, email, role, created_at").order("created_at", { ascending: false }).limit(50),
    client.from("notifications").select("id, user_id, category, title, body, created_at").order("created_at", { ascending: false }).limit(50),
    staff.staff_role === "restaurant_manager" && staff.restaurant_id
      ? client.from("restaurants").select("id, name, description, address, is_active").eq("id", staff.restaurant_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const kycIds = (kycResult.data ?? []).map((item) => item.id);
  const [kycDocuments, applicationDocuments] = await Promise.all([
    permissions.has("kyc.read") && kycIds.length
      ? client.from("kyc_documents").select("submission_id, document_type, storage_path").in("submission_id", kycIds)
      : Promise.resolve({ data: [], error: null }),
    permissions.has("kyc.read") && applicationsResult.data?.length
      ? client.from("partner_documents").select("partner_id, document_type, storage_path").in("partner_id", applicationsResult.data.map((application) => application.applicant_id))
      : Promise.resolve({ data: [], error: null }),
  ]);
  const errors = [kycResult.error, applicationsResult.error, payoutResult.error, ridesResult.error, deliveriesResult.error, ordersResult.error, restaurantsResult.error, profilesResult.error, notificationsResult.error, assignedRestaurantResult.error, kycDocuments.error, applicationDocuments.error].filter(Boolean);
  return (
    <>
      {errors.length > 0 && <ErrorNotice message="Some permission-scoped records could not be loaded. Confirm that the Milestone 3 migration is applied." />}
      <div className="portal-alert"><ShieldCheck size={18} /><div><strong>{staff.staff_role.replaceAll("_", " ")}</strong><p>Access is limited to this role’s assigned responsibilities. PostgreSQL rechecks every privileged change.</p></div></div>
      {permissions.has("kyc.read") && <Section id="staff-kyc" title="KYC review">
        <div className="record-list">
          {(kycResult.data ?? []).map((submission) => (
            <RecordCard key={submission.id}>
              <div className="record-heading"><strong>{submission.legal_name} · {submission.country_code}</strong><StatusPill status={submission.status} /></div>
              <small>{formatDate(submission.created_at)} · Applicant {submission.user_id}</small>
              {(kycDocuments.data ?? []).filter((document) => document.submission_id === submission.id).map((document) => (
                <VerificationDocumentLink key={document.storage_path} path={document.storage_path} type={document.document_type} bucket="kyc-private" />
              ))}
              {permissions.has("kyc.review") && <KycReviewControl id={submission.id} />}
            </RecordCard>
          ))}
          {!kycResult.data?.length && <EmptyState>No KYC submissions awaiting review.</EmptyState>}
        </div>
        <h3 className="subsection-title">Partner and restaurant applications</h3>
        <div className="record-list">
          {(applicationsResult.data ?? []).map((application) => {
            const docs = (applicationDocuments.data ?? []).filter((document) => document.partner_id === application.applicant_id);
            return <RecordCard key={application.id}>
              <div className="record-heading"><strong>{application.kind === "partner" ? `${application.vehicle_type} partner` : application.restaurant_name}</strong><StatusPill status="pending" /></div>
              <p>{application.kind === "partner" ? application.vehicle_registration : application.restaurant_address}</p>
              {docs.map((document) => <VerificationDocumentLink key={document.storage_path} path={document.storage_path} type={document.document_type} />)}
              {application.kind === "partner" && !hasRequiredPartnerDocuments(docs.map((document) => document.document_type)) && <small className="form-error">Identity and licence documents are required.</small>}
              {permissions.has("kyc.review") && <ApplicationReviewControl id={application.id} />}
            </RecordCard>;
          })}
          {!applicationsResult.data?.length && <EmptyState>No onboarding applications require review.</EmptyState>}
        </div>
      </Section>}
      {permissions.has("finance.read") && <Section id="staff-finance" title="Payouts">
        <div className="record-list">
          {(payoutResult.data ?? []).map((payout) => (
            <RecordCard key={payout.id}>
              <div className="record-heading"><strong>{formatNaira(payout.amount_minor)}</strong><StatusPill status={payout.status} /></div>
              <small>{formatDate(payout.created_at)} · Partner {payout.partner_id}</small>
              {permissions.has("payouts.review") && <PayoutReviewControl id={payout.id} status={payout.status} />}
            </RecordCard>
          ))}
          {!payoutResult.data?.length && <EmptyState>No payout requests.</EmptyState>}
        </div>
      </Section>}
      {permissions.has("customers.read") && <Section id="staff-customers" title="Customer support records">
        <div className="record-list">{(profilesResult.data ?? []).map((account) => (
          <RecordCard key={account.id}>
            <div className="record-heading"><strong>{account.full_name || account.email}</strong><StatusPill status={account.role} /></div>
            <small>{account.email} · {formatDate(account.created_at)} · {account.id}</small>
          </RecordCard>
        ))}{!profilesResult.data?.length && <EmptyState>No customer accounts.</EmptyState>}</div>
        {permissions.has("notifications.read") && <div className="record-list">{(notificationsResult.data ?? []).map((notice) => (
          <RecordCard key={notice.id}>
            <div className="record-heading"><strong>{notice.title}</strong><StatusPill status={notice.category} /></div>
            <p>{notice.body}</p><small>Recipient {notice.user_id} · {formatDate(notice.created_at)}</small>
          </RecordCard>
        ))}{!notificationsResult.data?.length && <EmptyState>No in-app notifications have been recorded.</EmptyState>}</div>}
      </Section>}
      {permissions.has("rides.read") && <Section id="staff-operations" title="Ride and delivery operations">
        <div className="record-list">{(ridesResult.data ?? []).map((ride) => (
          <RecordCard key={ride.id}>
            <div className="record-heading"><strong>{ride.ride_type} ride · {formatNaira(ride.fare_minor)}</strong><StatusPill status={ride.status} /></div>
            <p>{ride.pickup_label} → {ride.dropoff_label}</p><small>{formatDate(ride.created_at)}</small>
          </RecordCard>
        ))}</div>
        <div className="record-list">{(deliveriesResult.data ?? []).map((item) => (
          <RecordCard key={item.id}>
            <div className="record-heading"><strong>Package delivery · {formatNaira(item.fare_minor)}</strong><StatusPill status={item.status} /></div>
            <p>{item.pickup_address} → {item.dropoff_address}</p>
          </RecordCard>
        ))}</div>
      </Section>}
      {permissions.has("restaurants.read") && <Section id="staff-restaurants" title="Restaurants and orders">
        <div className="record-list">{(restaurantsResult.data ?? []).map((restaurant) => (
          <RecordCard key={restaurant.id}>
            <div className="record-heading"><strong>{restaurant.name}</strong><StatusPill status={restaurant.is_active ? "active" : "inactive"} /></div>
            <p>{restaurant.address}</p>
          </RecordCard>
        ))}</div>
        {permissions.has("orders.read") && <div className="record-list">{(ordersResult.data ?? []).map((order) => (
          <RecordCard key={order.id}>
            <div className="record-heading"><strong>Restaurant order</strong><StatusPill status={order.status} /></div>
            <small>{formatNaira(order.total_minor)} · {formatDate(order.created_at)}</small>
            {["placed", "accepted", "preparing", "ready"].includes(order.status) && <FoodOrderStatusControl id={order.id} status={order.status} />}
          </RecordCard>
        ))}</div>}
      </Section>}
      {staff.staff_role === "restaurant_manager" && assignedRestaurantResult.data && <Section id="assigned-restaurant" title="Assigned restaurant management">
        <RestaurantProfileForm
          restaurantId={assignedRestaurantResult.data.id}
          name={assignedRestaurantResult.data.name}
          address={assignedRestaurantResult.data.address}
          description={assignedRestaurantResult.data.description}
        />
        <MenuItemForm restaurantId={assignedRestaurantResult.data.id} />
        <AssignedRestaurantMenu client={client} restaurantId={assignedRestaurantResult.data.id} />
      </Section>}
      {permissions.has("dashboard.read") && permissions.size === 1 && (
        <EmptyState>No operational modules are assigned to this account.</EmptyState>
      )}
    </>
  );
}

async function AssignedRestaurantMenu({
  client,
  restaurantId,
}: {
  client: Awaited<ReturnType<typeof createClient>>;
  restaurantId: string;
}) {
  const { data, error } = await client.from("menu_items")
    .select("id, name, description, price_minor, available")
    .eq("restaurant_id", restaurantId).order("name");
  if (error) return <ErrorNotice message="Assigned menu items could not be loaded." />;
  return (
    <div className="record-list">
      {(data ?? []).map((item) => (
        <RecordCard key={item.id}>
          <div className="record-heading"><strong>{item.name}</strong><span>{formatNaira(item.price_minor)}</span></div>
          <p>{item.description}</p><MenuAvailabilityControl id={item.id} available={item.available} />
        </RecordCard>
      ))}
      {!data?.length && <EmptyState>This restaurant has no menu items.</EmptyState>}
    </div>
  );
}

export default async function DashboardPage() {
  await cookies();
  if (!isSupabaseConfigured()) return <SetupMessage />;

  const client = await createClient();
  const { data: { user }, error: userError } = await client.auth.getUser();
  if (userError || !user) redirect("/login");
  let { data: profile, error: profileError } = await client
    .from("profiles")
    .select("full_name, role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profileError && !profile) {
    const repaired = await repairOwnProfile(client);
    if (repaired) {
      ({ data: profile, error: profileError } = await client
        .from("profiles")
        .select("full_name, role")
        .eq("id", user.id)
        .maybeSingle());
    }
  }

  if (profileError || !profile) {
    if (profileError) {
      logSupabaseError("movana.dashboard.profile_load_failed", profileError);
    } else {
      console.error("movana.dashboard.profile_missing_after_repair");
    }
    return (
      <main className="portal-page">
        <section className="portal-main">
          <ErrorNotice message="Your sign-in succeeded, but your account profile is unavailable. Sign out and try again. If this continues, contact MOVANA support and quote AUTH_PROFILE_UNAVAILABLE." />
          <form action={signOut}><button className="portal-signout" type="submit">Sign out</button></form>
        </section>
      </main>
    );
  }

  const roleValue: unknown = profile.role;
  if (typeof roleValue !== "string" || !isAccountRole(roleValue)) {
    return <main className="portal-page"><section className="portal-main"><ErrorNotice message="This account does not have a supported MOVANA role. Contact support for help." /></section></main>;
  }
  const role = roleValue;
  const content = roleContent[role];

  return (
    <main className="portal-page">
      <header className="portal-header">
        <Link className="brand" href="/"><span className="brand-mark">M</span><span>MOVANA</span></Link>
        <nav className="dashboard-nav" aria-label={`${content.label} navigation`}>
          {navItems[role].map((item) => <a href={item.href} key={item.href}>{item.label}</a>)}
        </nav>
        <div className="portal-account-actions">
          <span className="portal-user">{profile.full_name || user.email}</span>
          <form action={signOut}><button className="portal-signout" type="submit">Sign out</button></form>
        </div>
      </header>
      <section className="portal-main dashboard-main">
        <div className="eyebrow">{content.label}</div>
        <h1>{content.title}</h1>
        <p className="portal-lede">{content.description}</p>
        <div className="portal-alert"><ShieldCheck size={18} /><div><strong>Secure role-scoped account</strong><p>Your account and financial records are protected by role checks and PostgreSQL row-level security. Cash-only flows are enabled; online payments and live GPS are not configured.</p></div></div>
        {role === "customer" && <CustomerDashboard client={client} userId={user.id} />}
        {role === "partner" && <PartnerDashboard client={client} userId={user.id} />}
        {role === "restaurant" && <RestaurantDashboard client={client} userId={user.id} />}
        {role === "admin" && <AdminDashboard client={client} />}
        <Link className="service-link dashboard-home-link" href="/">Return to MOVANA home <ArrowRight size={14} /></Link>
      </section>
      <footer className="dashboard-footer">
        <span><CircleHelp size={15} /> Support features are not configured in this milestone.</span>
        <span>Africa/Lagos · NGN · Testihub Concepts</span>
      </footer>
    </main>
  );
}
