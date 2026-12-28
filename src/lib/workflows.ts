export type FoodCartLine = { menu_item_id: string; quantity: number };

export function parseFoodCart(value: unknown): FoodCartLine[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) return null;
  const seen = new Set<string>();
  const lines: FoodCartLine[] = [];
  for (const item of value) {
    if (
      !item ||
      typeof item !== "object" ||
      !("menu_item_id" in item) ||
      !("quantity" in item) ||
      typeof item.menu_item_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.menu_item_id) ||
      typeof item.quantity !== "number" ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 20 ||
      seen.has(item.menu_item_id)
    ) {
      return null;
    }
    seen.add(item.menu_item_id);
    lines.push({ menu_item_id: item.menu_item_id, quantity: item.quantity });
  }
  return lines;
}

const rideTransitions: Readonly<Record<string, readonly string[]>> = {
  matched: ["driver_arriving"],
  driver_arriving: ["in_progress"],
  in_progress: ["completed"],
};

const deliveryTransitions: Readonly<Record<string, readonly string[]>> = {
  matched: ["picked_up"],
  picked_up: ["in_transit"],
  in_transit: ["delivered"],
};

const foodOrderTransitions: Readonly<Record<string, readonly string[]>> = {
  placed: ["accepted", "cancelled"],
  accepted: ["preparing", "cancelled"],
  preparing: ["ready"],
  ready: ["completed"],
};

export function isAllowedTransition(
  workflow: "ride" | "delivery" | "food",
  currentStatus: string,
  nextStatus: string,
): boolean {
  const transitions =
    workflow === "ride" ? rideTransitions :
    workflow === "delivery" ? deliveryTransitions :
    foodOrderTransitions;
  return transitions[currentStatus]?.includes(nextStatus) ?? false;
}

export function hasRequiredPartnerDocuments(documentTypes: readonly string[]): boolean {
  const submitted = new Set(documentTypes);
  return submitted.has("identity") && submitted.has("licence");
}

export type LedgerBalanceEntry = { amount_minor: string | number; direction: string };
export type ReservedPayout = { amount_minor: string | number; status: string };

export function calculateAvailableEarnings(
  ledger: readonly LedgerBalanceEntry[],
  payouts: readonly ReservedPayout[],
): bigint {
  const balance = ledger.reduce((total, entry) => {
    if (entry.direction !== "credit" && entry.direction !== "debit") {
      throw new RangeError("Ledger entry direction is invalid.");
    }
    const amount = BigInt(entry.amount_minor);
    if (amount <= BigInt(0)) throw new RangeError("Ledger amount must be positive.");
    return total + (entry.direction === "credit" ? amount : -amount);
  }, BigInt(0));
  const reserved = payouts.reduce((total, payout) => {
    if (!["requested", "approved", "processing"].includes(payout.status)) return total;
    const amount = BigInt(payout.amount_minor);
    if (amount <= BigInt(0)) throw new RangeError("Payout amount must be positive.");
    return total + amount;
  }, BigInt(0));
  return balance > reserved ? balance - reserved : BigInt(0);
}
