export type RouteEstimate = {
  distanceMetres: number;
  durationSeconds: number;
};

type GoogleRoutesResponse = {
  routes?: Array<{ distanceMeters?: number; duration?: string }>;
};

export class RouteProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteProviderError";
  }
}

export async function getGoogleRoute(
  origin: string,
  destination: string,
  mode: "DRIVE" | "TWO_WHEELER",
  apiKey = process.env.GOOGLE_MAPS_API_KEY,
  fetcher: typeof fetch = fetch,
): Promise<RouteEstimate> {
  if (!apiKey) throw new RouteProviderError("Route estimates are not configured.");

  let response: Response;
  try {
    response = await fetcher("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": "routes.distanceMeters,routes.duration",
      },
      body: JSON.stringify({
        origin: { address: origin },
        destination: { address: destination },
        travelMode: mode,
        units: "METRIC",
      }),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
  } catch {
    throw new RouteProviderError("The route service could not be reached. Please try again.");
  }

  if (!response.ok) {
    throw new RouteProviderError(
      response.status === 400 || response.status === 403
        ? "The route service rejected this request. Check the address or contact support."
        : "The route service is temporarily unavailable. Please try again.",
    );
  }

  let result: GoogleRoutesResponse;
  try {
    result = (await response.json()) as GoogleRoutesResponse;
  } catch {
    throw new RouteProviderError("The route service returned an invalid response.");
  }

  const route = result.routes?.[0];
  const duration = route?.duration?.match(/^(\d+(?:\.\d+)?)s$/);
  const distanceMetres = route?.distanceMeters;
  const durationSeconds = duration ? Math.ceil(Number(duration[1])) : NaN;

  if (
    typeof distanceMetres !== "number" ||
    !Number.isSafeInteger(distanceMetres) ||
    distanceMetres <= 0 ||
    distanceMetres > 2_000_000 ||
    !Number.isSafeInteger(durationSeconds) ||
    durationSeconds <= 0 ||
    durationSeconds > 2_592_000
  ) {
    throw new RouteProviderError("No usable route was found for those addresses.");
  }

  return { distanceMetres, durationSeconds };
}
