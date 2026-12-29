"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import {
  acceptDelivery,
  acceptRide,
  addMenuItem,
  advanceDelivery,
  advanceFoodOrder,
  advanceRide,
  bookRide,
  confirmPhoneVerification,
  createDelivery,
  createRouteQuote,
  getVerificationDocumentUrl,
  manageStaffAccount,
  placeFoodOrder,
  requestPayout,
  reviewApplication,
  reviewKycSubmission,
  reviewPayout,
  sendPhoneVerification,
  saveCommissionRule,
  saveRestaurantProfile,
  saveServicePricing,
  setMarketEnabled,
  setRestaurantActive,
  setMenuItemAvailability,
  setPartnerAvailability,
  submitPartnerApplication,
  submitRestaurantApplication,
  submitKycDetails,
  uploadPartnerDocuments,
  uploadKycDocuments,
  type ActionResult,
} from "./actions";
import { formatNaira } from "@/lib/fare";
import { isAllowedTransition } from "@/lib/workflows";

type ServerAction = (formData: FormData) => Promise<ActionResult>;

function ActionForm({
  action,
  label,
  children,
  className,
}: {
  action: ServerAction;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    startTransition(async () => {
      const next = await action(values);
      setResult(next);
      if (next.ok) {
        form.reset();
      }
    });
  }

  return (
    <form className={className ?? "workflow-form"} onSubmit={submit}>
      {children}
      {result && (
        <p className={result.ok ? "form-feedback form-success" : "form-feedback form-error"} role={result.ok ? "status" : "alert"}>
          {result.ok ? result.message : result.error}
        </p>
      )}
      <button className="button button-small" type="submit" disabled={pending}>
        {pending ? "Saving…" : label}
      </button>
    </form>
  );
}

export function PhoneVerificationForms({ currentPhone }: { currentPhone: string }) {
  return (
    <div className="workflow-stack">
      <ActionForm action={sendPhoneVerification} label="Send verification code">
        <label className="field-label">Phone number (international format)
          <input name="phone" type="tel" autoComplete="tel" defaultValue={currentPhone} required placeholder="+2348012345678" />
        </label>
      </ActionForm>
      <ActionForm action={confirmPhoneVerification} label="Verify phone number">
        <label className="field-label">Phone number
          <input name="phone" type="tel" autoComplete="tel" defaultValue={currentPhone} required />
        </label>
        <label className="field-label">SMS verification code
          <input name="token" inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={8} required />
        </label>
      </ActionForm>
    </div>
  );
}

export function KycSubmissionForms({
  countryCode,
  existing,
  vehicleRequired,
}: {
  countryCode: "NG" | "GB";
  existing: { legalName: string; dateOfBirth: string; address: string; identityDocumentType: string; identityLastFour: string } | null;
  vehicleRequired: boolean;
}) {
  return (
    <div className="workflow-stack">
      <ActionForm action={submitKycDetails} label="Save identity details">
        <label className="field-label">Country
          <select name="countryCode" defaultValue={countryCode}><option value="NG">Nigeria</option><option value="GB">United Kingdom</option></select>
        </label>
        <label className="field-label">Legal name
          <input name="legalName" minLength={2} maxLength={160} defaultValue={existing?.legalName} required />
        </label>
        <label className="field-label">Date of birth
          <input name="dateOfBirth" type="date" defaultValue={existing?.dateOfBirth} required />
        </label>
        <label className="field-label">Home address
          <textarea name="address" minLength={5} maxLength={300} defaultValue={existing?.address} required />
        </label>
        <label className="field-label">Identity document
          <select name="identityDocumentType" defaultValue={existing?.identityDocumentType ?? "national_id"}>
            <option value="national_id">National ID</option><option value="passport">Passport</option><option value="drivers_licence">Driver licence</option>
          </select>
        </label>
        <label className="field-label">Last four characters of document number
          <input name="identityLastFour" minLength={4} maxLength={4} defaultValue={existing?.identityLastFour} required />
        </label>
        <p className="muted-small">Full document numbers are not stored. Identity and personal details are visible only to you and authorised KYC reviewers.</p>
      </ActionForm>
      <ActionForm action={uploadKycDocuments} label="Upload private KYC documents">
        <label className="field-label">Identity document (PDF/JPEG/PNG/WebP, max 10 MB)
          <input name="identityDocument" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required />
        </label>
        <label className="field-label">Profile photograph (JPEG/PNG/WebP, max 10 MB)
          <input name="profilePhoto" type="file" accept="image/jpeg,image/png,image/webp" required />
        </label>
        <label className="field-label">Vehicle documentation {vehicleRequired ? "(required)" : "(if applicable)"}
          <input name="vehicleDocument" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required={vehicleRequired} />
        </label>
      </ActionForm>
    </div>
  );
}

export function KycReviewControl({ id }: { id: string }) {
  return (
    <ActionForm action={reviewKycSubmission} label="Save KYC decision">
      <input type="hidden" name="id" value={id} />
      <label className="field-label">Decision
        <select name="decision" defaultValue="in_review">
          <option value="in_review">In review</option><option value="requires_information">Request information</option>
          <option value="approved">Approve</option><option value="rejected">Reject</option>
        </select>
      </label>
      <label className="field-label">Review note or requested information
        <textarea name="note" minLength={3} maxLength={1000} required />
      </label>
    </ActionForm>
  );
}

export function StaffAccountForm() {
  return (
    <ActionForm action={manageStaffAccount} label="Save staff access">
      <label className="field-label">Registered account user ID
        <input name="userId" minLength={36} maxLength={36} required placeholder="Paste the user UUID from the account record" />
      </label>
      <label className="field-label">Role
        <select name="staffRole" defaultValue="operations_manager">
          <option value="operations_manager">Operations manager</option>
          <option value="finance_manager">Finance manager</option>
          <option value="kyc_officer">KYC officer</option>
          <option value="customer_support">Customer support</option>
          <option value="restaurant_manager">Restaurant manager</option>
          <option value="revoke">Revoke staff access</option>
        </select>
      </label>
      <label className="field-label">Restaurant ID (required for restaurant manager)
        <input name="restaurantId" minLength={36} maxLength={36} placeholder="Leave blank for other roles" />
      </label>
      <small>Only the platform owner can grant, change, or revoke access. The account must have a verified email.</small>
    </ActionForm>
  );
}

export function MarketAvailabilityControl({
  countryCode,
  enabled,
}: {
  countryCode: "NG" | "GB";
  enabled: boolean;
}) {
  return (
    <ActionForm action={setMarketEnabled} label={enabled ? "Disable market" : "Enable market"} className="inline-action-form">
      <input type="hidden" name="countryCode" value={countryCode} />
      <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
      {countryCode === "GB" && !enabled && <small>Activation is blocked until UK financial workflows are implemented and audited.</small>}
    </ActionForm>
  );
}

type Quote = {
  id: string;
  serviceCode: "ride_motorcycle" | "ride_car" | "delivery";
  origin: string;
  destination: string;
  distanceMetres: number;
  durationSeconds: number;
  fareMinor: string;
  baseFareMinor: string;
  minimumFareMinor: string;
  distanceChargeMinor: string;
  timeChargeMinor: string;
  expiresAt: string;
};

export function RideRequestForm() {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [pending, startTransition] = useTransition();

  function quoteRoute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    startTransition(async () => {
      setQuote(null);
      setQuoteError("");
      const result = await createRouteQuote(values);
      if (!result.ok) setQuoteError(result.error);
      else if (result.data) setQuote(result.data);
    });
  }

  return (
    <div className="workflow-stack">
      <form className="workflow-form" onSubmit={quoteRoute}>
        <label className="field-label">Ride type
          <select name="serviceCode" defaultValue="ride_motorcycle">
            <option value="ride_motorcycle">Motorcycle</option>
            <option value="ride_car">Car</option>
          </select>
        </label>
        <label className="field-label">Pickup address
          <input name="origin" autoComplete="street-address" minLength={3} maxLength={200} required placeholder="Street, area, Lagos" />
        </label>
        <label className="field-label">Destination
          <input name="destination" minLength={3} maxLength={200} required placeholder="Street, area, Lagos" />
        </label>
        {quoteError && <p className="form-feedback form-error" role="alert">{quoteError}</p>}
        <button className="button button-small" type="submit" disabled={pending}>
          {pending ? "Checking route…" : "Get fare estimate"}
        </button>
      </form>
      {quote && (
        <div className="quote-card">
          <div className="quote-title"><strong>Estimated cash fare</strong><span>{formatNaira(quote.fareMinor)}</span></div>
          <p>{quote.origin} → {quote.destination}</p>
          <div className="fare-breakdown">
            <span>Base fare <strong>{formatNaira(quote.baseFareMinor)}</strong></span>
            <span>Distance <strong>{formatNaira(quote.distanceChargeMinor)}</strong></span>
            <span>Time <strong>{formatNaira(quote.timeChargeMinor)}</strong></span>
            {BigInt(quote.minimumFareMinor) > BigInt(quote.baseFareMinor) + BigInt(quote.distanceChargeMinor) + BigInt(quote.timeChargeMinor) && (
              <span>Minimum fare adjustment <strong>{formatNaira(BigInt(quote.minimumFareMinor) - BigInt(quote.baseFareMinor) - BigInt(quote.distanceChargeMinor) - BigInt(quote.timeChargeMinor))}</strong></span>
            )}
            <span>Estimated total <strong>{formatNaira(quote.fareMinor)}</strong></span>
          </div>
          <small>{(quote.distanceMetres / 1000).toFixed(1)} km · {Math.ceil(quote.durationSeconds / 60)} min · Route provided by Google</small>
          <ActionForm action={bookRide} label="Request this ride" className="quote-confirm">
            <input type="hidden" name="quoteId" value={quote.id} />
            <input type="hidden" name="serviceCode" value={quote.serviceCode} />
            <input type="hidden" name="paymentMethod" value="cash" />
          </ActionForm>
          <small>Quote expires in five minutes. Online payment is not configured; this request is cash-only.</small>
        </div>
      )}
    </div>
  );
}

export function DeliveryRequestForm() {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [pending, startTransition] = useTransition();

  function quoteRoute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    values.set("serviceCode", "delivery");
    startTransition(async () => {
      setQuote(null);
      setQuoteError("");
      const result = await createRouteQuote(values);
      if (!result.ok) setQuoteError(result.error);
      else if (result.data) setQuote(result.data);
    });
  }

  return (
    <div className="workflow-stack">
      <form className="workflow-form" onSubmit={quoteRoute}>
        <label className="field-label">Pickup address
          <input name="origin" autoComplete="street-address" minLength={3} maxLength={200} required placeholder="Street, area, Lagos" />
        </label>
        <label className="field-label">Recipient address
          <input name="destination" minLength={3} maxLength={200} required placeholder="Street, area, Lagos" />
        </label>
        {quoteError && <p className="form-feedback form-error" role="alert">{quoteError}</p>}
        <button className="button button-small" type="submit" disabled={pending}>
          {pending ? "Checking route…" : "Get delivery estimate"}
        </button>
      </form>
      {quote && (
        <div className="quote-card">
          <div className="quote-title"><strong>Estimated cash delivery fee</strong><span>{formatNaira(quote.fareMinor)}</span></div>
          <p>{quote.origin} → {quote.destination}</p>
          <div className="fare-breakdown">
            <span>Base fee <strong>{formatNaira(quote.baseFareMinor)}</strong></span>
            <span>Distance <strong>{formatNaira(quote.distanceChargeMinor)}</strong></span>
            <span>Time <strong>{formatNaira(quote.timeChargeMinor)}</strong></span>
            {BigInt(quote.minimumFareMinor) > BigInt(quote.baseFareMinor) + BigInt(quote.distanceChargeMinor) + BigInt(quote.timeChargeMinor) && (
              <span>Minimum fare adjustment <strong>{formatNaira(BigInt(quote.minimumFareMinor) - BigInt(quote.baseFareMinor) - BigInt(quote.distanceChargeMinor) - BigInt(quote.timeChargeMinor))}</strong></span>
            )}
            <span>Estimated total <strong>{formatNaira(quote.fareMinor)}</strong></span>
          </div>
          <small>{(quote.distanceMetres / 1000).toFixed(1)} km · {Math.ceil(quote.durationSeconds / 60)} min · Google route</small>
          <ActionForm action={createDelivery} label="Request package delivery" className="quote-confirm">
            <input type="hidden" name="quoteId" value={quote.id} />
            <label className="field-label">Sender name<input name="senderName" minLength={2} maxLength={100} required /></label>
            <label className="field-label">Sender phone<input name="senderPhone" type="tel" autoComplete="tel" required /></label>
            <label className="field-label">Recipient name<input name="recipientName" minLength={2} maxLength={100} required /></label>
            <label className="field-label">Recipient phone<input name="recipientPhone" type="tel" required /></label>
          </ActionForm>
          <small>Quote expires in five minutes. Pay cash to your assigned delivery partner.</small>
        </div>
      )}
    </div>
  );
}

type Restaurant = { id: string; name: string; address: string };
type MenuItem = { id: string; restaurant_id: string; name: string; description: string; price_minor: string | number };

export function FoodOrderForm({
  restaurants,
  menuItems,
}: {
  restaurants: Restaurant[];
  menuItems: MenuItem[];
}) {
  const [restaurantId, setRestaurantId] = useState(restaurants[0]?.id ?? "");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [result, setResult] = useState<ActionResult<{ id: string }> | null>(null);
  const [pending, startTransition] = useTransition();
  const availableItems = menuItems.filter((item) => item.restaurant_id === restaurantId);
  const cart = Object.entries(quantities)
    .filter(([, quantity]) => quantity > 0)
    .map(([menu_item_id, quantity]) => ({ menu_item_id, quantity }));

  function checkout() {
    const values = new FormData();
    values.set("restaurantId", restaurantId);
    values.set("cart", JSON.stringify(cart));
    startTransition(async () => {
      const next = await placeFoodOrder(values);
      setResult(next);
      if (next.ok) setQuantities({});
    });
  }

  if (!restaurants.length) {
    return <p className="empty-state">No active restaurants have published menus yet.</p>;
  }

  return (
    <div className="food-order">
      <label className="field-label">Restaurant
        <select value={restaurantId} onChange={(event) => { setRestaurantId(event.target.value); setQuantities({}); setResult(null); }}>
          {restaurants.map((restaurant) => <option key={restaurant.id} value={restaurant.id}>{restaurant.name} · {restaurant.address}</option>)}
        </select>
      </label>
      <div className="menu-list">
        {availableItems.map((item) => (
          <div className="menu-item" key={item.id}>
            <div><strong>{item.name}</strong><p>{item.description}</p><small>{formatNaira(item.price_minor)}</small></div>
            <div className="quantity-control" aria-label={`${item.name} quantity`}>
              <button type="button" aria-label={`Remove one ${item.name}`} onClick={() => setQuantities((current) => ({ ...current, [item.id]: Math.max(0, (current[item.id] ?? 0) - 1) }))}>−</button>
              <span>{quantities[item.id] ?? 0}</span>
              <button type="button" aria-label={`Add one ${item.name}`} onClick={() => setQuantities((current) => ({ ...current, [item.id]: Math.min(20, (current[item.id] ?? 0) + 1) }))}>+</button>
            </div>
          </div>
        ))}
        {!availableItems.length && <p className="empty-state">This restaurant has no available menu items.</p>}
      </div>
      {result && <p className={result.ok ? "form-feedback form-success" : "form-feedback form-error"} role={result.ok ? "status" : "alert"}>{result.ok ? result.message : result.error}</p>}
      <button className="button button-small" type="button" disabled={pending || !cart.length} onClick={checkout}>
        {pending ? "Placing order…" : "Place pickup order · cash"}
      </button>
      <small>Pickup only. Cash payment is recorded when the restaurant marks the order complete.</small>
    </div>
  );
}

export function PartnerApplicationForms({
  applicationStatus,
  applicationKind,
}: {
  applicationStatus?: string;
  applicationKind?: string;
}) {
  const [kind, setKind] = useState<"partner" | "restaurant">("partner");
  if (applicationStatus === "pending") {
    return (
      <div className="workflow-stack">
        <p className="status-line">Application status: <strong>Pending review</strong></p>
        {applicationKind === "partner" && (
          <ActionForm action={uploadPartnerDocuments} label="Upload documents">
            <label className="field-label">Identity document (PDF/JPEG/PNG/WebP, max 10 MB)<input name="identityDocument" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required /></label>
            <label className="field-label">Driver licence (PDF/JPEG/PNG/WebP, max 10 MB)<input name="licenceDocument" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required /></label>
          </ActionForm>
        )}
        <p className="muted-small">Documents are stored privately and reviewed by an administrator.</p>
      </div>
    );
  }
  if (applicationStatus === "approved") {
    return <p className="status-line">Your application was approved. Refresh or sign in again if your role has not updated.</p>;
  }
  if (applicationStatus === "rejected") {
    return <p className="status-line">Your previous application was declined. You may submit an updated application.</p>;
  }

  return (
    <div className="workflow-stack">
      <div className="role-picker" role="group" aria-label="Choose partner application">
        <button type="button" className={kind === "partner" ? "role-choice selected" : "role-choice"} onClick={() => setKind("partner")}>Driver partner</button>
        <button type="button" className={kind === "restaurant" ? "role-choice selected" : "role-choice"} onClick={() => setKind("restaurant")}>Restaurant</button>
      </div>
      {kind === "partner" ? (
        <ActionForm action={submitPartnerApplication} label="Save driver application">
          <label className="field-label">Vehicle type<select name="vehicleType"><option value="motorcycle">Motorcycle</option><option value="car">Car</option></select></label>
          <label className="field-label">Vehicle registration<input name="vehicleRegistration" minLength={3} maxLength={24} required /></label>
        </ActionForm>
      ) : (
        <ActionForm action={submitRestaurantApplication} label="Submit restaurant application">
          <label className="field-label">Business name<input name="name" minLength={2} maxLength={160} required /></label>
          <label className="field-label">Restaurant address<input name="address" minLength={5} maxLength={240} required /></label>
        </ActionForm>
      )}
    </div>
  );
}

export function PartnerAvailability({ available }: { available: boolean }) {
  return (
    <ActionForm action={setPartnerAvailability} label={available ? "Go offline" : "Go online"}>
      <input type="hidden" name="available" value={available ? "false" : "true"} />
      <p className="muted-small">Verified partners only. Accepting a job takes you offline until you choose to return.</p>
    </ActionForm>
  );
}

export function RideStatusControl({ id, status }: { id: string; status: string }) {
  const nextStatus: Record<string, string> = {
    matched: "driver_arriving",
    driver_arriving: "in_progress",
    in_progress: "completed",
  };
  const next = nextStatus[status];
  if (!next || !isAllowedTransition("ride", status, next)) return null;
  const labels: Record<string, string> = {
    driver_arriving: "At pickup",
    in_progress: "Start trip",
    completed: "Complete ride",
  };
  return (
    <ActionForm action={advanceRide} label={labels[next]}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="nextStatus" value={next} />
    </ActionForm>
  );
}

export function DeliveryStatusControl({ id, status }: { id: string; status: string }) {
  const nextStatus: Record<string, string> = { matched: "picked_up", picked_up: "in_transit", in_transit: "delivered" };
  const next = nextStatus[status];
  if (!next || !isAllowedTransition("delivery", status, next)) return null;
  const labels: Record<string, string> = { picked_up: "Confirm pickup", in_transit: "Start delivery", delivered: "Mark delivered" };
  return (
    <ActionForm action={advanceDelivery} label={labels[next]}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="nextStatus" value={next} />
    </ActionForm>
  );
}

export function OpenRideAccept({ id }: { id: string }) {
  return <ActionForm action={acceptRide} label="Accept ride"><input type="hidden" name="id" value={id} /></ActionForm>;
}

export function OpenDeliveryAccept({ id }: { id: string }) {
  return <ActionForm action={acceptDelivery} label="Accept delivery"><input type="hidden" name="id" value={id} /></ActionForm>;
}

export function PayoutRequestForm() {
  return (
    <ActionForm action={requestPayout} label="Request payout">
      <label className="field-label">Amount (NGN)<input name="amountNaira" inputMode="decimal" pattern="[0-9,]+(\.[0-9]{1,2})?" required placeholder="0.00" /></label>
      <small>Payout requests are reviewed by MOVANA. Provider fees and transfer time are not configured.</small>
    </ActionForm>
  );
}

export function MenuItemForm({ restaurantId }: { restaurantId?: string } = {}) {
  return (
    <ActionForm action={addMenuItem} label="Add menu item">
      {restaurantId && <input type="hidden" name="restaurantId" value={restaurantId} />}
      <label className="field-label">Item name<input name="name" minLength={1} maxLength={160} required /></label>
      <label className="field-label">Description<input name="description" maxLength={1000} /></label>
      <label className="field-label">Price (NGN)<input name="priceNaira" inputMode="decimal" pattern="[0-9,]+(\.[0-9]{1,2})?" required /></label>
    </ActionForm>
  );
}

export function RestaurantProfileForm({
  name,
  address,
  description,
  restaurantId,
}: {
  name: string;
  address: string;
  description: string;
  restaurantId?: string;
}) {
  return (
    <ActionForm action={saveRestaurantProfile} label="Save restaurant profile">
      {restaurantId && <input type="hidden" name="restaurantId" value={restaurantId} />}
      <label className="field-label">Business name<input name="name" defaultValue={name} minLength={2} maxLength={160} required /></label>
      <label className="field-label">Address<input name="address" defaultValue={address} minLength={5} maxLength={240} required /></label>
      <label className="field-label">Description<input name="description" defaultValue={description} maxLength={1000} /></label>
    </ActionForm>
  );
}

export function MenuAvailabilityControl({ id, available }: { id: string; available: boolean }) {
  return (
    <ActionForm action={setMenuItemAvailability} label={available ? "Mark unavailable" : "Mark available"} className="inline-action-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="available" value={available ? "false" : "true"} />
    </ActionForm>
  );
}

export function FoodOrderStatusControl({ id, status, customer }: { id: string; status: string; customer?: boolean }) {
  if (customer) {
    if (status !== "placed") return null;
    return (
      <ActionForm action={advanceFoodOrder} label="Cancel order" className="inline-action-form">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="nextStatus" value="cancelled" />
        <label className="field-label">Reason<input name="reason" minLength={5} maxLength={240} required placeholder="Why are you cancelling?" /></label>
      </ActionForm>
    );
  }

  const nextStatus: Record<string, string> = {
    placed: "accepted",
    accepted: "preparing",
    preparing: "ready",
    ready: "completed",
  };
  const next = nextStatus[status];
  if (!next || !isAllowedTransition("food", status, next)) return null;
  const label: Record<string, string> = {
    accepted: "Accept order",
    preparing: "Start preparing",
    ready: "Ready for pickup",
    completed: "Complete pickup",
  };
  return (
    <>
      <ActionForm action={advanceFoodOrder} label={label[next]} className="inline-action-form">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="nextStatus" value={next} />
      </ActionForm>
      {isAllowedTransition("food", status, "cancelled") && (
        <ActionForm action={advanceFoodOrder} label="Cancel order" className="inline-action-form">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="nextStatus" value="cancelled" />
          <label className="field-label">Reason<input name="reason" minLength={5} maxLength={240} required /></label>
        </ActionForm>
      )}
    </>
  );
}

export function ApplicationReviewControl({ id }: { id: string }) {
  return (
    <ActionForm action={reviewApplication} label="Save review">
      <input type="hidden" name="id" value={id} />
      <label className="field-label">Decision<select name="decision"><option value="approve">Approve</option><option value="reject">Reject</option></select></label>
      <label className="field-label">Review note<input name="note" maxLength={500} /></label>
    </ActionForm>
  );
}

export function VerificationDocumentLink({
  path,
  type,
  bucket = "verification-documents",
}: {
  path: string;
  type: string;
  bucket?: "verification-documents" | "kyc-private";
}) {
  const [result, setResult] = useState<ActionResult<{ url: string }> | null>(null);
  const [pending, startTransition] = useTransition();
  function openDocument() {
    const formData = new FormData();
    formData.set("path", path);
    formData.set("bucket", bucket);
    startTransition(async () => setResult(await getVerificationDocumentUrl(formData)));
  }
  return (
    <div className="document-link">
      <button type="button" className="text-action" onClick={openDocument} disabled={pending}>
        {pending ? "Opening…" : `Open ${type} document`}
      </button>
      {result?.ok && result.data && <a href={result.data.url} target="_blank" rel="noreferrer">Open private file</a>}
      {result && !result.ok && <span className="form-error">{result.error}</span>}
    </div>
  );
}

export function RestaurantActivationControl({ id, active }: { id: string; active: boolean }) {
  return (
    <ActionForm action={setRestaurantActive} label={active ? "Deactivate restaurant" : "Activate restaurant"} className="inline-action-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={active ? "false" : "true"} />
    </ActionForm>
  );
}

export function ServicePricingForm({
  serviceCode,
  values,
}: {
  serviceCode: string;
  values?: {
    baseFare: string;
    minimumFare: string;
    perKilometre: string;
    perMinute: string;
    active: boolean;
  };
}) {
  return (
    <ActionForm action={saveServicePricing} label="Save approved pricing">
      <input type="hidden" name="serviceCode" value={serviceCode} />
      <label className="field-label">Base fare (NGN)<input name="baseFareNaira" inputMode="decimal" defaultValue={values?.baseFare ?? ""} required /></label>
      <label className="field-label">Minimum fare (NGN)<input name="minimumFareNaira" inputMode="decimal" defaultValue={values?.minimumFare ?? ""} required /></label>
      <label className="field-label">Per kilometre (NGN)<input name="perKilometreNaira" inputMode="decimal" defaultValue={values?.perKilometre ?? ""} required /></label>
      <label className="field-label">Per minute (NGN)<input name="perMinuteNaira" inputMode="decimal" defaultValue={values?.perMinute ?? ""} required /></label>
      <label className="field-label">Status<select name="active" defaultValue={values?.active ? "true" : "false"}><option value="false">Inactive</option><option value="true">Active</option></select></label>
      <small>All values are NGN and must be approved before activation. Saving is audit logged.</small>
    </ActionForm>
  );
}

export function PayoutReviewControl({ id, status }: { id: string; status: string }) {
  const allowed: Record<string, string[]> = {
    requested: ["approved", "rejected"],
    approved: ["processing", "rejected"],
  };
  const transitions = allowed[status] ?? [];
  if (!transitions.length) return null;
  return (
    <ActionForm action={reviewPayout} label="Update payout">
      <input type="hidden" name="id" value={id} />
      <label className="field-label">Next status<select name="nextStatus">{transitions.map((next) => <option key={next} value={next}>{next}</option>)}</select></label>
      {transitions.includes("paid") && <label className="field-label">Provider transfer reference<input name="providerReference" minLength={3} maxLength={120} /></label>}
      {status === "processing" && <small>Payout cannot be marked paid until a signed provider success webhook has confirmed the transfer. Provider integration is not configured.</small>}
    </ActionForm>
  );
}

export function CommissionRuleForm({ rideType, rateBasisPoints }: { rideType: "motorcycle" | "car"; rateBasisPoints: number }) {
  return (
    <ActionForm action={saveCommissionRule} label="Save commission">
      <input type="hidden" name="rideType" value={rideType} />
      <label className="field-label">{rideType === "motorcycle" ? "Motorcycle" : "Car"} commission (%)
        <input name="ratePercent" type="number" min="0" max="100" step="0.01" defaultValue={(rateBasisPoints / 100).toFixed(2)} required />
      </label>
      <small>Applied at completion to future rides. Existing ledger entries remain unchanged.</small>
    </ActionForm>
  );
}
