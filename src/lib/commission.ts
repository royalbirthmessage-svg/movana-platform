export type RidePartnerType = "motorcycle" | "car";

export const DEFAULT_COMMISSION_BASIS_POINTS: Readonly<Record<RidePartnerType, number>> = {
  motorcycle: 800,
  car: 1000,
};

export function calculateCommission(
  grossAmountMinor: bigint,
  rateBasisPoints: number,
): { commissionMinor: bigint; partnerNetMinor: bigint } {
  if (grossAmountMinor <= BigInt(0)) {
    throw new RangeError("Gross amount must be a positive number of minor currency units.");
  }
  if (!Number.isInteger(rateBasisPoints) || rateBasisPoints < 0 || rateBasisPoints > 10_000) {
    throw new RangeError("Commission rate must be an integer between 0 and 10,000 basis points.");
  }

  const commissionMinor =
    (grossAmountMinor * BigInt(rateBasisPoints) + BigInt(5_000)) / BigInt(10_000);

  return {
    commissionMinor,
    partnerNetMinor: grossAmountMinor - commissionMinor,
  };
}
