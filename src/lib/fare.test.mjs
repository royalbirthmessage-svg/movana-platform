import assert from "node:assert/strict";
import test from "node:test";
import { calculateFare, formatNaira } from "./fare.ts";

const pricing = {
  baseFareMinor: 1_000n,
  minimumFareMinor: 12_000n,
  perKilometreMinor: 5_000n,
  perMinuteMinor: 1_200n,
};

test("applies route distance and duration charges while respecting minimum fare", () => {
  assert.deepEqual(calculateFare(pricing, 1_500, 90), {
    fareMinor: 12_000n,
    distanceChargeMinor: 7_500n,
    timeChargeMinor: 1_800n,
  });
});

test("rounds each prorated kobo charge half-up", () => {
  const result = calculateFare(
    { ...pricing, baseFareMinor: 0n, minimumFareMinor: 0n, perKilometreMinor: 1n, perMinuteMinor: 0n },
    500,
    1,
  );
  assert.equal(result.distanceChargeMinor, 1n);
  assert.equal(result.fareMinor, 1n);
});

test("rejects invalid route and price inputs", () => {
  assert.throws(() => calculateFare(pricing, 0, 1), RangeError);
  assert.throws(() => calculateFare(pricing, 1, Number.MAX_SAFE_INTEGER + 1), RangeError);
  assert.throws(() => calculateFare({ ...pricing, minimumFareMinor: 500n }, 1, 1), RangeError);
  assert.throws(() => formatNaira(-1), RangeError);
});

test("formats kobo as Nigerian naira", () => {
  assert.match(formatNaira(12_345_678), /123,456\.78/);
  assert.match(formatNaira(0n), /0/);
});
