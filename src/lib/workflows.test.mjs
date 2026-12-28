import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateAvailableEarnings,
  hasRequiredPartnerDocuments,
  isAllowedTransition,
  parseFoodCart,
} from "./workflows.ts";

const itemA = "00000000-0000-4000-8000-000000000001";
const itemB = "00000000-0000-4000-8000-000000000002";

test("food checkout accepts a bounded unique basket and rejects malformed or duplicate lines", () => {
  assert.deepEqual(parseFoodCart([
    { menu_item_id: itemA, quantity: 2 },
    { menu_item_id: itemB, quantity: 1 },
  ]), [
    { menu_item_id: itemA, quantity: 2 },
    { menu_item_id: itemB, quantity: 1 },
  ]);
  assert.equal(parseFoodCart([{ menu_item_id: itemA, quantity: 1 }, { menu_item_id: itemA, quantity: 2 }]), null);
  assert.equal(parseFoodCart([{ menu_item_id: itemA, quantity: 21 }]), null);
  assert.equal(parseFoodCart([{ menu_item_id: "bad-id", quantity: 1 }]), null);
  assert.equal(parseFoodCart([]), null);
});

test("ride, package delivery, and food order status workflows reject illegal transitions", () => {
  assert.equal(isAllowedTransition("ride", "matched", "driver_arriving"), true);
  assert.equal(isAllowedTransition("ride", "in_progress", "completed"), true);
  assert.equal(isAllowedTransition("ride", "completed", "in_progress"), false);
  assert.equal(isAllowedTransition("delivery", "picked_up", "in_transit"), true);
  assert.equal(isAllowedTransition("delivery", "matched", "delivered"), false);
  assert.equal(isAllowedTransition("food", "placed", "cancelled"), true);
  assert.equal(isAllowedTransition("food", "preparing", "cancelled"), false);
  assert.equal(isAllowedTransition("food", "ready", "completed"), true);
});

test("partner onboarding requires both identity and licence documents", () => {
  assert.equal(hasRequiredPartnerDocuments(["identity", "licence"]), true);
  assert.equal(hasRequiredPartnerDocuments(["identity", "identity"]), false);
  assert.equal(hasRequiredPartnerDocuments(["licence"]), false);
});

test("partner earnings reserve pending payouts and respect completed ledger debits", () => {
  const ledger = [
    { amount_minor: "10000", direction: "credit" },
    { amount_minor: "800", direction: "debit" },
    { amount_minor: "2000", direction: "debit" },
  ];
  const payouts = [
    { amount_minor: "1500", status: "requested" },
    { amount_minor: "500", status: "processing" },
    { amount_minor: "1000", status: "rejected" },
  ];
  assert.equal(calculateAvailableEarnings(ledger, payouts), 5_200n);
  assert.equal(calculateAvailableEarnings([{ amount_minor: "500", direction: "debit" }], []), 0n);
  assert.throws(() => calculateAvailableEarnings([{ amount_minor: "1", direction: "unknown" }], []), RangeError);
});
