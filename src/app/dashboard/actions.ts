"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccount, type AccountRole } from "@/lib/account";
import { calculateFare } from "@/lib/fare";
import { RouteProviderError, getGoogleRoute } from "@/lib/providers/google-routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseFoodCart } from "@/lib/workflows";
import { isAllowedVerificationDocument, VERIFICATION_FILE_LIMIT_BYTES } from "@/lib/verification-documents";

export type ActionResult<T = unknown> =
  | { ok: true; message: string; data?: T }
  | { ok: false; error: string };

type QuoteResult = {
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

const serviceCodeSchema = z.enum(["ride_motorcycle", "ride_car", "delivery"]);
const paymentMethodSchema = z.literal("cash");
const uuidSchema = z.uuid();
const nameSchema = z.string().trim().min(2).max(100);
const phoneSchema = z.string().trim().regex(/^[+\d][\d\s()-]{6,22}$/);

function parseNairaToKobo(value: FormDataEntryValue | null): bigint | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replaceAll(",", "");
  const match = normalized.match(/^(0|[1-9]\d{0,10})(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  return BigInt(match[1]) * BigInt(100) + BigInt((match[2] ?? "").padEnd(2, "0") || "0");
}

async function accountFor(
  roles: readonly AccountRole[],
) {
  return requireAccount(roles);
}

export async function createRouteQuote(formData: FormData): Promise<ActionResult<QuoteResult>> {
  const fields = z.object({
    serviceCode: serviceCodeSchema,
    origin: z.string().trim().min(3).max(200),
    destination: z.string().trim().min(3).max(200),
  }).safeParse({
    serviceCode: formData.get("serviceCode"),
    origin: formData.get("origin"),
    destination: formData.get("destination"),
  });
  if (!fields.success) return { ok: false, error: "Enter valid pickup and destination addresses." };
  if (fields.data.origin.localeCompare(fields.data.destination, undefined, { sensitivity: "base" }) === 0) {
    return { ok: false, error: "Pickup and destination must be different." };
  }

  const accountResult = await accountFor(["customer"]);
  if (!accountResult.ok) return accountResult;
  const { account } = accountResult;
  const { data: market } = await account.client.from("market_configs")
    .select("country_code").eq("country_code", "NG").eq("enabled", true).maybeSingle();
  if (!market) return { ok: false, error: "The Nigeria market is not enabled." };
  const { data: rateAllowed, error: rateError } = await account.client.rpc("consume_rate_limit", {
    p_bucket: "route_quote",
    p_limit: 10,
    p_window_seconds: 60,
  });
  if (rateError || !rateAllowed) {
    return { ok: false, error: "Too many quote requests. Wait a minute and try again." };
  }

  const { data: pricingRow, error: pricingError } = await account.client
    .from("service_pricing")
    .select("base_fare_minor, minimum_fare_minor, per_kilometre_minor, per_minute_minor")
    .eq("country_code", "NG")
    .eq("service_code", fields.data.serviceCode)
    .eq("active", true)
    .single();
  if (pricingError || !pricingRow) {
    return { ok: false, error: "This service does not have approved pricing yet." };
  }

  const { data: commissionRow, error: commissionError } =
    fields.data.serviceCode === "ride_motorcycle" || fields.data.serviceCode === "ride_car"
      ? await account.client
          .from("commission_rules")
          .select("rate_basis_points")
          .eq("ride_type", fields.data.serviceCode === "ride_motorcycle" ? "motorcycle" : "car")
          .single()
      : { data: null, error: null };
  if (commissionError) return { ok: false, error: "Commission configuration could not be loaded." };

  let route;
  try {
    route = await getGoogleRoute(
      fields.data.origin,
      fields.data.destination,
      fields.data.serviceCode === "ride_car" ? "DRIVE" : "TWO_WHEELER",
    );
  } catch (error) {
    if (error instanceof RouteProviderError) return { ok: false, error: error.message };
    return { ok: false, error: "Could not estimate this route. Please try again." };
  }

  const pricing = {
    baseFareMinor: BigInt(pricingRow.base_fare_minor),
    minimumFareMinor: BigInt(pricingRow.minimum_fare_minor),
    perKilometreMinor: BigInt(pricingRow.per_kilometre_minor),
    perMinuteMinor: BigInt(pricingRow.per_minute_minor),
  };
  const fare = calculateFare(pricing, route.distanceMetres, route.durationSeconds);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const pricingSnapshot = {
    service_code: fields.data.serviceCode,
    currency: "NGN",
    base_fare_minor: pricing.baseFareMinor.toString(),
    minimum_fare_minor: pricing.minimumFareMinor.toString(),
    per_kilometre_minor: pricing.perKilometreMinor.toString(),
    per_minute_minor: pricing.perMinuteMinor.toString(),
    distance_charge_minor: fare.distanceChargeMinor.toString(),
    time_charge_minor: fare.timeChargeMinor.toString(),
    fare_minor: fare.fareMinor.toString(),
    route_provider: "google_routes",
    commission_basis_points: commissionRow?.rate_basis_points ?? null,
  };

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { ok: false, error: "Server-side quote storage is not configured. Contact MOVANA support." };
  }
  const admin = createAdminClient();
  const { data: quote, error: quoteError } = await admin
    .from("ride_quotes")
    .insert({
      customer_id: account.userId,
      service_code: fields.data.serviceCode,
      origin_label: fields.data.origin,
      destination_label: fields.data.destination,
      distance_metres: route.distanceMetres,
      duration_seconds: route.durationSeconds,
      fare_minor: fare.fareMinor.toString(),
      pricing_snapshot: pricingSnapshot,
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (quoteError || !quote) {
    console.error("movana.quote.persist_failed", quoteError?.code ?? "unknown");
    return { ok: false, error: "Could not save the quote. Please try again." };
  }

  return {
    ok: true,
    message: "Quote ready. It is valid for five minutes.",
    data: {
      id: quote.id,
      serviceCode: fields.data.serviceCode,
      origin: fields.data.origin,
      destination: fields.data.destination,
      distanceMetres: route.distanceMetres,
      durationSeconds: route.durationSeconds,
      fareMinor: fare.fareMinor.toString(),
      baseFareMinor: pricing.baseFareMinor.toString(),
      minimumFareMinor: pricing.minimumFareMinor.toString(),
      distanceChargeMinor: fare.distanceChargeMinor.toString(),
      timeChargeMinor: fare.timeChargeMinor.toString(),
      expiresAt,
    },
  };
}

export async function bookRide(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const fields = z.object({
    quoteId: uuidSchema,
    serviceCode: z.enum(["ride_motorcycle", "ride_car"]),
    paymentMethod: paymentMethodSchema,
  }).safeParse({
    quoteId: formData.get("quoteId"),
    serviceCode: formData.get("serviceCode"),
    paymentMethod: formData.get("paymentMethod"),
  });
  if (!fields.success) return { ok: false, error: "Request a new ride quote before booking." };

  const accountResult = await accountFor(["customer"]);
  if (!accountResult.ok) return accountResult;
  const { data: rideId, error } = await accountResult.account.client.rpc("create_ride_from_quote", {
    p_quote_id: fields.data.quoteId,
    p_ride_type: fields.data.serviceCode === "ride_motorcycle" ? "motorcycle" : "car",
    p_payment_method: "cash",
  });
  if (error || !rideId) return { ok: false, error: "Ride request could not be placed. The quote may have expired or already been used." };

  revalidatePath("/dashboard");
  return { ok: true, message: "Ride request placed. A verified partner can now accept it.", data: { id: rideId } };
}

export async function createDelivery(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const fields = z.object({
    quoteId: uuidSchema,
    senderName: nameSchema,
    senderPhone: phoneSchema,
    recipientName: nameSchema,
    recipientPhone: phoneSchema,
  }).safeParse({
    quoteId: formData.get("quoteId"),
    senderName: formData.get("senderName"),
    senderPhone: formData.get("senderPhone"),
    recipientName: formData.get("recipientName"),
    recipientPhone: formData.get("recipientPhone"),
  });
  if (!fields.success) return { ok: false, error: "Enter valid sender and recipient details." };

  const accountResult = await accountFor(["customer"]);
  if (!accountResult.ok) return accountResult;
  const { data: deliveryId, error } = await accountResult.account.client.rpc("create_delivery_from_quote", {
    p_quote_id: fields.data.quoteId,
    p_sender_name: fields.data.senderName,
    p_sender_phone: fields.data.senderPhone,
    p_recipient_name: fields.data.recipientName,
    p_recipient_phone: fields.data.recipientPhone,
    p_payment_method: "cash",
  });
  if (error || !deliveryId) return { ok: false, error: "Delivery request could not be placed. The quote may have expired or already been used." };

  revalidatePath("/dashboard");
  return { ok: true, message: "Delivery request placed. A verified partner can now accept it.", data: { id: deliveryId } };
}

export async function placeFoodOrder(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const rawCart = formData.get("cart");
  let cart: unknown;
  try {
    cart = typeof rawCart === "string" ? JSON.parse(rawCart) : null;
  } catch {
    return { ok: false, error: "Your basket is invalid. Please update it and try again." };
  }
  const restaurantId = uuidSchema.safeParse(formData.get("restaurantId"));
  const validCart = parseFoodCart(cart);
  if (!restaurantId.success || !validCart) {
    return { ok: false, error: "Add available menu items before checking out." };
  }

  const accountResult = await accountFor(["customer"]);
  if (!accountResult.ok) return accountResult;
  const { data: orderId, error } = await accountResult.account.client.rpc("create_food_order", {
    p_restaurant_id: restaurantId.data,
    p_cart: validCart,
  });
  if (error || !orderId) return { ok: false, error: "Food order could not be placed. One or more items may be unavailable." };

  revalidatePath("/dashboard");
  return { ok: true, message: "Pickup order placed with cash payment.", data: { id: orderId } };
}

export async function submitPartnerApplication(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    vehicleType: z.enum(["motorcycle", "car"]),
    vehicleRegistration: z.string().trim().min(3).max(24),
  }).safeParse({
    vehicleType: formData.get("vehicleType"),
    vehicleRegistration: formData.get("vehicleRegistration"),
  });
  if (!fields.success) return { ok: false, error: "Enter a valid vehicle type and registration." };

  const accountResult = await accountFor(["customer"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("submit_partner_application", {
    p_kind: "partner",
    p_vehicle_type: fields.data.vehicleType,
    p_vehicle_registration: fields.data.vehicleRegistration,
    p_restaurant_name: null,
    p_restaurant_address: null,
  });
  if (error) return { ok: false, error: "Partner application could not be saved. You may already have a pending application." };

  revalidatePath("/dashboard");
  return { ok: true, message: "Partner application saved. Upload identity and licence documents to complete review." };
}

export async function submitRestaurantApplication(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    name: z.string().trim().min(2).max(160),
    address: z.string().trim().min(5).max(240),
  }).safeParse({
    name: formData.get("name"),
    address: formData.get("address"),
  });
  if (!fields.success) return { ok: false, error: "Enter a restaurant name and complete address." };

  const accountResult = await accountFor(["customer"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("submit_partner_application", {
    p_kind: "restaurant",
    p_vehicle_type: null,
    p_vehicle_registration: null,
    p_restaurant_name: fields.data.name,
    p_restaurant_address: fields.data.address,
  });
  if (error) return { ok: false, error: "Restaurant application could not be saved. You may already have a pending application." };

  revalidatePath("/dashboard");
  return { ok: true, message: "Restaurant application submitted for administrator review." };
}

const documentTypes = [
  { field: "identityDocument", type: "identity" as const },
  { field: "licenceDocument", type: "licence" as const },
];
const documentMimeTypes: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function uploadPartnerDocuments(formData: FormData): Promise<ActionResult> {
  const accountResult = await accountFor(["customer"]);
  if (!accountResult.ok) return accountResult;
  const { account } = accountResult;

  const { data: application, error: applicationError } = await account.client
    .from("partner_applications")
    .select("id, kind, status")
    .eq("applicant_id", account.userId)
    .maybeSingle();
  if (applicationError || !application || application.kind !== "partner" || application.status !== "pending") {
    return { ok: false, error: "Submit a pending driver-partner application before uploading documents." };
  }

  const files: Array<{ file: File; type: "identity" | "licence"; extension: string }> = [];
  for (const document of documentTypes) {
    const value = formData.get(document.field);
    if (typeof File === "undefined" || !(value instanceof File) || value.size === 0) {
      return { ok: false, error: "Upload both an identity document and a driver licence." };
    }
    const extension = documentMimeTypes[value.type];
    if (!extension || value.size > VERIFICATION_FILE_LIMIT_BYTES) {
      return { ok: false, error: "Documents must be PDF, JPEG, PNG, or WebP files up to 10 MB." };
    }
    files.push({ file: value, type: document.type, extension });
  }

  for (const { file, type, extension } of files) {
    const fileBytes = new Uint8Array(await file.arrayBuffer());
    if (!isAllowedVerificationDocument(file.type, file.size, fileBytes)) {
      return { ok: false, error: "A document’s file contents do not match its declared file type." };
    }
    const storagePath = `${account.userId}/${randomUUID()}.${extension}`;
    const { error: uploadError } = await account.client.storage
      .from("verification-documents")
      .upload(storagePath, fileBytes, { contentType: file.type, upsert: false });
    if (uploadError) return { ok: false, error: "A document could not be uploaded. Check your connection and try again." };

    const { error: metadataError } = await account.client.from("partner_documents").insert({
      partner_id: account.userId,
      storage_path: storagePath,
      document_type: type,
    });
    if (metadataError) {
      const { error: cleanupError } = await account.client.storage
        .from("verification-documents")
        .remove([storagePath]);
      if (cleanupError) console.error("movana.document.cleanup_failed", cleanupError.name);
      return { ok: false, error: "Document metadata could not be saved. Please upload that document again." };
    }
  }

  revalidatePath("/dashboard");
  return { ok: true, message: "Identity and licence documents uploaded to private storage." };
}

export async function setPartnerAvailability(formData: FormData): Promise<ActionResult> {
  const fields = z.object({ available: z.enum(["true", "false"]) }).safeParse({
    available: formData.get("available"),
  });
  if (!fields.success) return { ok: false, error: "Choose whether you are available." };

  const accountResult = await accountFor(["partner"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client
    .from("partner_profiles")
    .update({ availability: fields.data.available === "true" })
    .eq("id", accountResult.account.userId);
  if (error) return { ok: false, error: "Availability could not be updated. Verified partners only can go online." };

  revalidatePath("/dashboard");
  return { ok: true, message: fields.data.available === "true" ? "You are available for requests." : "You are offline." };
}

const uuidFormSchema = z.object({ id: uuidSchema });

export async function acceptRide(formData: FormData): Promise<ActionResult> {
  const fields = uuidFormSchema.safeParse({ id: formData.get("id") });
  if (!fields.success) return { ok: false, error: "Select a valid ride request." };
  const accountResult = await accountFor(["partner"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("accept_ride_request", { p_ride_id: fields.data.id });
  if (error) return { ok: false, error: "This ride was taken or is not available for your verified vehicle." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Ride accepted. You are now offline until you choose to go online again." };
}

export async function advanceRide(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    id: uuidSchema,
    nextStatus: z.enum(["driver_arriving", "in_progress", "completed"]),
  }).safeParse({ id: formData.get("id"), nextStatus: formData.get("nextStatus") });
  if (!fields.success) return { ok: false, error: "Invalid ride update." };
  const accountResult = await accountFor(["partner"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("advance_partner_ride", {
    p_ride_id: fields.data.id,
    p_next_status: fields.data.nextStatus,
  });
  if (error) return { ok: false, error: "Ride status could not be updated. Check the ride state and try again." };
  revalidatePath("/dashboard");
  return { ok: true, message: fields.data.nextStatus === "completed"
    ? "Ride completed. Cash payment and commission were recorded in the ledger."
    : "Ride status updated." };
}

export async function acceptDelivery(formData: FormData): Promise<ActionResult> {
  const fields = uuidFormSchema.safeParse({ id: formData.get("id") });
  if (!fields.success) return { ok: false, error: "Select a valid delivery request." };
  const accountResult = await accountFor(["partner"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("accept_delivery_request", {
    p_delivery_id: fields.data.id,
  });
  if (error) return { ok: false, error: "This delivery was taken or is no longer available." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Delivery accepted." };
}

export async function advanceDelivery(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    id: uuidSchema,
    nextStatus: z.enum(["picked_up", "in_transit", "delivered"]),
  }).safeParse({ id: formData.get("id"), nextStatus: formData.get("nextStatus") });
  if (!fields.success) return { ok: false, error: "Invalid delivery update." };
  const accountResult = await accountFor(["partner"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("advance_partner_delivery", {
    p_delivery_id: fields.data.id,
    p_next_status: fields.data.nextStatus,
  });
  if (error) return { ok: false, error: "Delivery status could not be updated. Check the delivery state and try again." };
  revalidatePath("/dashboard");
  return { ok: true, message: fields.data.nextStatus === "delivered"
    ? "Delivery completed. Cash payment was recorded in the ledger."
    : "Delivery status updated." };
}

export async function requestPayout(formData: FormData): Promise<ActionResult> {
  const amountMinor = parseNairaToKobo(formData.get("amountNaira"));
  if (amountMinor === null || amountMinor <= BigInt(0)) {
    return { ok: false, error: "Enter a valid payout amount in naira." };
  }
  const accountResult = await accountFor(["partner"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("create_payout_request", {
    p_amount_minor: amountMinor.toString(),
  });
  if (error) return { ok: false, error: "Payout request exceeds your available recorded earnings or could not be submitted." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Payout request submitted for administrator review. Provider fees are not configured." };
}

export async function addMenuItem(formData: FormData): Promise<ActionResult> {
  const priceMinor = parseNairaToKobo(formData.get("priceNaira"));
  const fields = z.object({
    restaurantId: uuidSchema.optional(),
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().max(1000),
  }).safeParse({
    restaurantId: formData.get("restaurantId") || undefined,
    name: formData.get("name"),
    description: formData.get("description") ?? "",
  });
  if (!fields.success || priceMinor === null || priceMinor <= BigInt(0)) {
    return { ok: false, error: "Enter a menu item name and a positive price in naira." };
  }
  const accountResult = await accountFor(["restaurant", "admin"]);
  if (!accountResult.ok) return accountResult;
  const { account } = accountResult;
  let restaurantId = fields.data.restaurantId;
  if (account.role === "restaurant") {
    const { data: restaurant, error: restaurantError } = await account.client
      .from("restaurants").select("id").eq("owner_id", account.userId).single();
    if (restaurantError || !restaurant) return { ok: false, error: "Restaurant profile could not be loaded." };
    restaurantId = restaurant.id;
  }
  if (!restaurantId) return { ok: false, error: "Select the restaurant assigned to this staff account." };
  const { data: allowed } = await account.client.rpc("can_manage_restaurant", { p_restaurant_id: restaurantId });
  if (!allowed) return { ok: false, error: "You do not have access to manage this restaurant." };
  const { error } = await account.client.from("menu_items").insert({
    restaurant_id: restaurantId,
    name: fields.data.name,
    description: fields.data.description,
    price_minor: priceMinor.toString(),
  });
  if (error) return { ok: false, error: "Menu item could not be saved." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Menu item added. It is visible to customers when your restaurant is active." };
}

export async function saveRestaurantProfile(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    restaurantId: uuidSchema.optional(),
    name: z.string().trim().min(2).max(160),
    address: z.string().trim().min(5).max(240),
    description: z.string().trim().max(1000),
  }).safeParse({
    restaurantId: formData.get("restaurantId") || undefined,
    name: formData.get("name"),
    address: formData.get("address"),
    description: formData.get("description") ?? "",
  });
  if (!fields.success) return { ok: false, error: "Enter a business name and complete address." };
  const accountResult = await accountFor(["restaurant", "admin"]);
  if (!accountResult.ok) return accountResult;
  const { restaurantId, ...restaurantFields } = fields.data;
  let update = accountResult.account.client.from("restaurants").update(restaurantFields);
  if (accountResult.account.role === "restaurant") {
    update = update.eq("owner_id", accountResult.account.userId);
  } else if (restaurantId) {
    const { data: allowed } = await accountResult.account.client.rpc("can_manage_restaurant", { p_restaurant_id: restaurantId });
    if (!allowed) return { ok: false, error: "You do not have access to manage this restaurant." };
    update = update.eq("id", restaurantId);
  } else {
    return { ok: false, error: "Select the restaurant assigned to this staff account." };
  }
  const { error } = await update;
  if (error) return { ok: false, error: "Restaurant profile could not be updated." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Restaurant profile updated." };
}

export async function setMenuItemAvailability(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    id: uuidSchema,
    available: z.enum(["true", "false"]),
  }).safeParse({ id: formData.get("id"), available: formData.get("available") });
  if (!fields.success) return { ok: false, error: "Invalid menu item update." };
  const accountResult = await accountFor(["restaurant", "admin"]);
  if (!accountResult.ok) return accountResult;
  if (accountResult.account.role === "admin") {
    const { data: item } = await accountResult.account.client.from("menu_items").select("restaurant_id")
      .eq("id", fields.data.id).maybeSingle();
    if (!item) return { ok: false, error: "Menu item is unavailable to this account." };
    const { data: allowed } = await accountResult.account.client.rpc("can_manage_restaurant", { p_restaurant_id: item.restaurant_id });
    if (!allowed) return { ok: false, error: "You do not have access to manage this restaurant." };
  }
  const { error } = await accountResult.account.client.from("menu_items")
    .update({ available: fields.data.available === "true" })
    .eq("id", fields.data.id);
  if (error) return { ok: false, error: "Menu availability could not be updated." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Menu availability updated." };
}

export async function advanceFoodOrder(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    id: uuidSchema,
    nextStatus: z.enum(["accepted", "preparing", "ready", "completed", "cancelled"]),
    reason: z.string().trim().max(240).optional(),
  }).safeParse({
    id: formData.get("id"),
    nextStatus: formData.get("nextStatus"),
    reason: formData.get("reason") ?? "",
  });
  if (!fields.success) return { ok: false, error: "Invalid food order update." };
  const accountResult = await accountFor(["customer", "restaurant", "admin"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("advance_food_order", {
    p_order_id: fields.data.id,
    p_next_status: fields.data.nextStatus,
    p_cancel_reason: fields.data.reason ?? "",
  });
  if (error) return { ok: false, error: "Order status could not be updated. Cancellation is available only before preparation." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Food order status updated." };
}

export async function reviewApplication(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    id: uuidSchema,
    decision: z.enum(["approve", "reject"]),
    note: z.string().trim().max(500).optional(),
  }).safeParse({
    id: formData.get("id"),
    decision: formData.get("decision"),
    note: formData.get("note") ?? "",
  });
  if (!fields.success) return { ok: false, error: "Invalid application review." };
  const accountResult = await accountFor(["admin"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("review_partner_application", {
    p_application_id: fields.data.id,
    p_approved: fields.data.decision === "approve",
    p_review_note: fields.data.note ?? "",
  });
  if (error) return { ok: false, error: "Application review could not be completed. Partner approval requires identity and licence documents." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Application decision saved and audit logged." };
}

export async function getVerificationDocumentUrl(formData: FormData): Promise<ActionResult<{ url: string }>> {
  const fields = z.object({
    path: z.string().min(1).max(500),
    bucket: z.enum(["verification-documents", "kyc-private"]).default("verification-documents"),
  }).safeParse({
    path: formData.get("path"),
    bucket: formData.get("bucket") ?? "verification-documents",
  });
  if (!fields.success) return { ok: false, error: "Invalid document request." };
  const accountResult = await accountFor(["admin"]);
  if (!accountResult.ok) return accountResult;
  const { data, error } = await accountResult.account.client.storage
    .from(fields.data.bucket)
    .createSignedUrl(fields.data.path, 120);
  if (error || !data?.signedUrl) return { ok: false, error: "This private document could not be opened." };
  return { ok: true, message: "Temporary review link created.", data: { url: data.signedUrl } };
}

export async function saveServicePricing(formData: FormData): Promise<ActionResult> {
  const codes = ["ride_motorcycle", "ride_car", "delivery"] as const;
  const fields = z.object({
    serviceCode: z.enum(codes),
    active: z.enum(["true", "false"]),
  }).safeParse({
    serviceCode: formData.get("serviceCode"),
    active: formData.get("active"),
  });
  const baseFare = parseNairaToKobo(formData.get("baseFareNaira"));
  const minimumFare = parseNairaToKobo(formData.get("minimumFareNaira"));
  const perKilometre = parseNairaToKobo(formData.get("perKilometreNaira"));
  const perMinute = parseNairaToKobo(formData.get("perMinuteNaira"));
  if (
    !fields.success || baseFare === null || minimumFare === null ||
    perKilometre === null || perMinute === null ||
    baseFare < BigInt(0) || minimumFare < baseFare ||
    perKilometre < BigInt(0) || perMinute < BigInt(0)
  ) {
    return { ok: false, error: "Enter valid non-negative prices; minimum fare must cover the base fare." };
  }
  const accountResult = await accountFor(["admin"]);
  if (!accountResult.ok) return accountResult;
  const { data: owner } = await accountResult.account.client.rpc("is_platform_owner");
  if (!owner) return { ok: false, error: "Only the platform owner can change platform fare pricing." };
  const { error } = await accountResult.account.client.from("service_pricing").upsert({
    country_code: "NG",
    service_code: fields.data.serviceCode,
    currency: "NGN",
    base_fare_minor: baseFare.toString(),
    minimum_fare_minor: minimumFare.toString(),
    per_kilometre_minor: perKilometre.toString(),
    per_minute_minor: perMinute.toString(),
    active: fields.data.active === "true",
    updated_by: accountResult.account.userId,
  }, { onConflict: "country_code,service_code" });
  if (error) return { ok: false, error: "Pricing could not be saved. Check administrator access and database setup." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Pricing saved and recorded in the audit log." };
}

export async function saveCommissionRule(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    rideType: z.enum(["motorcycle", "car"]),
    ratePercent: z.string().regex(/^(?:0|[1-9]\d?)(?:\.\d{1,2})?$/),
  }).safeParse({
    rideType: formData.get("rideType"),
    ratePercent: formData.get("ratePercent"),
  });
  const rate = fields.success ? Number(fields.data.ratePercent) : NaN;
  if (!fields.success || !Number.isFinite(rate) || rate < 0 || rate > 100) {
    return { ok: false, error: "Enter a commission rate from 0% to 100%." };
  }
  const rateBasisPoints = Math.round(rate * 100);
  const accountResult = await accountFor(["admin"]);
  if (!accountResult.ok) return accountResult;
  const { data: owner } = await accountResult.account.client.rpc("is_platform_owner");
  if (!owner) return { ok: false, error: "Only the platform owner can change commission rules." };
  const { error } = await accountResult.account.client.from("commission_rules").upsert({
    ride_type: fields.data.rideType,
    rate_basis_points: rateBasisPoints,
    updated_by: accountResult.account.userId,
  }, { onConflict: "ride_type" });
  if (error) return { ok: false, error: "Commission could not be saved. Check administrator access." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Commission updated and audit logged. Future completed rides use this rate." };
}

export async function setRestaurantActive(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    id: uuidSchema,
    active: z.enum(["true", "false"]),
  }).safeParse({ id: formData.get("id"), active: formData.get("active") });
  if (!fields.success) return { ok: false, error: "Invalid restaurant update." };
  const accountResult = await accountFor(["admin"]);
  if (!accountResult.ok) return accountResult;
  const { data: owner } = await accountResult.account.client.rpc("is_platform_owner");
  if (!owner) return { ok: false, error: "Only the platform owner can activate or deactivate restaurants." };
  const { error } = await accountResult.account.client.from("restaurants")
    .update({ is_active: fields.data.active === "true" })
    .eq("id", fields.data.id);
  if (error) return { ok: false, error: "Restaurant activation could not be updated." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Restaurant activation updated." };
}

export async function reviewPayout(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    id: uuidSchema,
    nextStatus: z.enum(["approved", "processing", "paid", "rejected"]),
    providerReference: z.string().trim().max(120).optional(),
  }).safeParse({ id: formData.get("id"), nextStatus: formData.get("nextStatus") });
  if (!fields.success) return { ok: false, error: "Invalid payout review." };
  const providerReference = z.string().trim().min(3).max(120).safeParse(formData.get("providerReference"));
  if (fields.data.nextStatus === "paid" && !providerReference.success) {
    return { ok: false, error: "Enter the verified payment-provider transfer reference before marking paid." };
  }
  const accountResult = await accountFor(["admin"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("review_payout_request", {
    p_payout_id: fields.data.id,
    p_next_status: fields.data.nextStatus,
    p_provider_reference: fields.data.nextStatus === "paid" ? providerReference.data : null,
  });
  if (error) return { ok: false, error: "Payout status could not be updated." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Payout status updated and audited." };
}

export async function sendPhoneVerification(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/),
  }).safeParse({ phone: formData.get("phone") });
  if (!fields.success) return { ok: false, error: "Enter a phone number in international format, such as +2348012345678." };
  const accountResult = await accountFor(["customer", "partner", "restaurant", "admin"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.auth.updateUser({ phone: fields.data.phone });
  if (error) return { ok: false, error: "Phone verification could not be sent. Check the number and SMS provider configuration." };
  return { ok: true, message: "Verification code sent by the configured Supabase phone provider." };
}

export async function confirmPhoneVerification(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/),
    token: z.string().trim().regex(/^\d{6,8}$/),
  }).safeParse({ phone: formData.get("phone"), token: formData.get("token") });
  if (!fields.success) return { ok: false, error: "Enter the phone number and verification code." };
  const accountResult = await accountFor(["customer", "partner", "restaurant", "admin"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.auth.verifyOtp({
    phone: fields.data.phone,
    token: fields.data.token,
    type: "phone_change",
  });
  if (error) return { ok: false, error: "The phone verification code is invalid or expired." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Phone number verified." };
}

export async function submitKycDetails(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    countryCode: z.enum(["NG", "GB"]),
    legalName: z.string().trim().min(2).max(160),
    dateOfBirth: z.iso.date(),
    address: z.string().trim().min(5).max(300),
    identityDocumentType: z.enum(["national_id", "passport", "drivers_licence"]),
    identityLastFour: z.string().trim().regex(/^[A-Za-z0-9]{4}$/),
  }).safeParse({
    countryCode: formData.get("countryCode"),
    legalName: formData.get("legalName"),
    dateOfBirth: formData.get("dateOfBirth"),
    address: formData.get("address"),
    identityDocumentType: formData.get("identityDocumentType"),
    identityLastFour: formData.get("identityLastFour"),
  });
  if (!fields.success || new Date(fields.data.dateOfBirth).getTime() > Date.now() - 18 * 365.25 * 24 * 60 * 60 * 1000) {
    return { ok: false, error: "Enter valid identity details. Applicants must be at least 18." };
  }
  const accountResult = await accountFor(["customer", "partner", "restaurant"]);
  if (!accountResult.ok) return accountResult;
  const { data: enabledMarket } = await accountResult.account.client.from("market_configs")
    .select("country_code").eq("country_code", fields.data.countryCode).eq("enabled", true).maybeSingle();
  if (!enabledMarket) return { ok: false, error: "Identity verification is not enabled for that market yet." };
  const { error } = await accountResult.account.client.from("kyc_submissions").upsert({
    user_id: accountResult.account.userId,
    country_code: fields.data.countryCode,
    legal_name: fields.data.legalName,
    date_of_birth: fields.data.dateOfBirth,
    address: fields.data.address,
    identity_document_type: fields.data.identityDocumentType,
    identity_last_four: fields.data.identityLastFour,
    status: "pending",
    requested_information: "",
  }, { onConflict: "user_id" });
  if (error) return { ok: false, error: "Verification details could not be saved. Check that the Milestone 3 migration is applied." };
  revalidatePath("/dashboard");
  return { ok: true, message: "Identity details submitted for verification." };
}

export async function uploadKycDocuments(formData: FormData): Promise<ActionResult> {
  const accountResult = await accountFor(["customer", "partner", "restaurant"]);
  if (!accountResult.ok) return accountResult;
  const { account } = accountResult;
  const [{ data: submission, error: submissionError }, { data: application }] = await Promise.all([
    account.client.from("kyc_submissions").select("id, country_code").eq("user_id", account.userId).single(),
    account.client.from("partner_applications").select("kind").eq("applicant_id", account.userId).maybeSingle(),
  ]);
  if (submissionError || !submission) return { ok: false, error: "Submit identity details before uploading verification documents." };

  const types = [
    { field: "identityDocument", type: "identity" as const, required: true },
    { field: "profilePhoto", type: "profile_photo" as const, required: true },
    { field: "vehicleDocument", type: "vehicle" as const, required: account.role === "partner" || application?.kind === "partner" },
  ];
  const uploads: Array<{ file: File; type: (typeof types)[number]["type"]; extension: string }> = [];
  for (const item of types) {
    const value = formData.get(item.field);
    if (value instanceof File && value.size > 0) {
      const extension = documentMimeTypes[value.type];
      if (!extension || value.size > VERIFICATION_FILE_LIMIT_BYTES ||
          (item.type === "profile_photo" && value.type === "application/pdf")) {
        return { ok: false, error: "Documents must be PDF, JPEG, PNG, or WebP files up to 10 MB." };
      }
      uploads.push({ file: value, type: item.type, extension });
    } else if (item.required) {
      return { ok: false, error: "Upload identity and profile-photo documents; partners must also upload vehicle documents." };
    }
  }
  for (const { file, type, extension } of uploads) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isAllowedVerificationDocument(file.type, file.size, bytes)) {
      return { ok: false, error: "A document’s contents do not match its declared file type." };
    }
    const path = `${account.userId}/${randomUUID()}.${extension}`;
    const { error: storageError } = await account.client.storage.from("kyc-private")
      .upload(path, bytes, { contentType: file.type, upsert: false });
    if (storageError) return { ok: false, error: "A private verification document could not be uploaded." };
    const { error: metadataError } = await account.client.from("kyc_documents").insert({
      user_id: account.userId,
      submission_id: submission.id,
      storage_path: path,
      document_type: type,
      content_type: file.type,
    });
    if (metadataError) {
      const { error: cleanupError } = await account.client.storage.from("kyc-private").remove([path]);
      if (cleanupError) console.error("movana.kyc_document.cleanup_failed", cleanupError.name);
      return { ok: false, error: "Document records could not be saved. Please upload again." };
    }
  }
  revalidatePath("/dashboard");
  return { ok: true, message: "Documents uploaded to private verification storage." };
}

export async function reviewKycSubmission(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    id: uuidSchema,
    decision: z.enum(["in_review", "requires_information", "approved", "rejected"]),
    note: z.string().trim().min(3).max(1000),
  }).safeParse({
    id: formData.get("id"),
    decision: formData.get("decision"),
    note: formData.get("note"),
  });
  if (!fields.success) return { ok: false, error: "Provide a valid KYC decision and review note." };
  const accountResult = await accountFor(["admin"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("review_kyc_submission", {
    p_submission_id: fields.data.id,
    p_decision: fields.data.decision,
    p_note: fields.data.note,
  });
  if (error) return { ok: false, error: "KYC review was denied or could not be completed." };
  revalidatePath("/dashboard");
  return { ok: true, message: "KYC decision saved, an in-app notification was recorded, and an audit entry was written." };
}

export async function manageStaffAccount(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    userId: uuidSchema,
    staffRole: z.enum(["operations_manager", "finance_manager", "kyc_officer", "customer_support", "restaurant_manager", "revoke"]),
    active: z.enum(["true", "false"]).default("true"),
    restaurantId: uuidSchema.optional(),
  }).safeParse({
    userId: formData.get("userId"),
    staffRole: formData.get("staffRole"),
    active: formData.get("active") ?? "true",
    restaurantId: formData.get("restaurantId") || undefined,
  });
  if (!fields.success) return { ok: false, error: "Select a registered user and valid staff role." };
  const accountResult = await accountFor(["admin"]);
  if (!accountResult.ok) return accountResult;
  const { error } = await accountResult.account.client.rpc("manage_staff_account", {
    p_user_id: fields.data.userId,
    p_staff_role: fields.data.staffRole === "revoke" ? null : fields.data.staffRole,
    p_active: fields.data.active === "true",
    p_restaurant_id: fields.data.restaurantId ?? null,
  });
  if (error) return { ok: false, error: "Only the platform owner can manage staff. The target must have a verified account." };
  revalidatePath("/dashboard");
  return { ok: true, message: fields.data.staffRole === "revoke" ? "Staff access revoked and audited." : "Staff role saved and audited." };
}

export async function setMarketEnabled(formData: FormData): Promise<ActionResult> {
  const fields = z.object({
    countryCode: z.enum(["NG", "GB"]),
    enabled: z.enum(["true", "false"]),
  }).safeParse({
    countryCode: formData.get("countryCode"),
    enabled: formData.get("enabled"),
  });
  if (!fields.success) return { ok: false, error: "Invalid market configuration." };
  const accountResult = await accountFor(["admin"]);
  if (!accountResult.ok) return accountResult;
  const { data: isOwner } = await accountResult.account.client.rpc("is_platform_owner");
  if (!isOwner) return { ok: false, error: "Only the platform owner can manage country markets." };
  const { error } = await accountResult.account.client.from("market_configs")
    .update({ enabled: fields.data.enabled === "true" })
    .eq("country_code", fields.data.countryCode);
  if (error) return {
    ok: false,
    error: fields.data.countryCode === "GB" && fields.data.enabled === "true"
      ? "UK operations remain blocked until GBP rides, orders, ledger, and payout reconciliation are implemented and validated."
      : "Market availability could not be changed.",
  };
  revalidatePath("/dashboard");
  return { ok: true, message: "Market availability updated." };
}
