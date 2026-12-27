import assert from "node:assert/strict";
import test from "node:test";
import { calculateCommission, DEFAULT_COMMISSION_BASIS_POINTS } from "./commission.ts";

test("applies the 8% motorcycle default without losing ledger units", () => {
  const result = calculateCommission(100_000n, DEFAULT_COMMISSION_BASIS_POINTS.motorcycle);
  assert.deepEqual(result, { commissionMinor: 8_000n, partnerNetMinor: 92_000n });
});

test("applies the 10% car default", () => {
  const result = calculateCommission(100_000n, DEFAULT_COMMISSION_BASIS_POINTS.car);
  assert.deepEqual(result, { commissionMinor: 10_000n, partnerNetMinor: 90_000n });
});

test("rounds fractional minor units half up and conserves the gross", () => {
  const result = calculateCommission(1n, 5_000);
  assert.deepEqual(result, { commissionMinor: 1n, partnerNetMinor: 0n });
  assert.equal(result.commissionMinor + result.partnerNetMinor, 1n);
});

test("rejects invalid amounts and commission rates", () => {
  assert.throws(() => calculateCommission(0n, 800), RangeError);
  assert.throws(() => calculateCommission(-1n, 800), RangeError);
  assert.throws(() => calculateCommission(100n, 10_001), RangeError);
  assert.throws(() => calculateCommission(100n, 1.5), RangeError);
});
