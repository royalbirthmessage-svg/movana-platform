export type FarePricing = {
  baseFareMinor: bigint;
  minimumFareMinor: bigint;
  perKilometreMinor: bigint;
  perMinuteMinor: bigint;
};

export type FareEstimate = {
  fareMinor: bigint;
  distanceChargeMinor: bigint;
  timeChargeMinor: bigint;
};

function roundRatio(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / BigInt(2)) / denominator;
}

export function calculateFare(
  pricing: FarePricing,
  distanceMetres: number,
  durationSeconds: number,
): FareEstimate {
  if (
    !Number.isSafeInteger(distanceMetres) ||
    distanceMetres <= 0 ||
    !Number.isSafeInteger(durationSeconds) ||
    durationSeconds <= 0
  ) {
    throw new RangeError("Route distance and duration must be positive safe integers.");
  }
  if (
    pricing.baseFareMinor < BigInt(0) ||
    pricing.minimumFareMinor < pricing.baseFareMinor ||
    pricing.perKilometreMinor < BigInt(0) ||
    pricing.perMinuteMinor < BigInt(0)
  ) {
    throw new RangeError("Pricing values are invalid.");
  }

  const distanceChargeMinor = roundRatio(
    pricing.perKilometreMinor * BigInt(distanceMetres),
    BigInt(1000),
  );
  const timeChargeMinor = roundRatio(
    pricing.perMinuteMinor * BigInt(durationSeconds),
    BigInt(60),
  );
  const calculated = pricing.baseFareMinor + distanceChargeMinor + timeChargeMinor;

  return {
    fareMinor: calculated > pricing.minimumFareMinor ? calculated : pricing.minimumFareMinor,
    distanceChargeMinor,
    timeChargeMinor,
  };
}

export function formatNaira(amountMinor: bigint | number | string): string {
  const minor = typeof amountMinor === "bigint" ? Number(amountMinor) : Number(amountMinor);
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new RangeError("Currency amount must be a non-negative safe integer.");
  }
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}
