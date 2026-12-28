import assert from "node:assert/strict";
import test from "node:test";
import { getGoogleRoute, RouteProviderError } from "./providers/google-routes.ts";

test("requests route distance and duration from Google using a server-side API key", async () => {
  let request;
  const route = await getGoogleRoute(
    "Ikeja, Lagos",
    "Victoria Island, Lagos",
    "DRIVE",
    "server-test-key",
    async (url, options) => {
      request = { url, options };
      return Response.json({ routes: [{ distanceMeters: 24_000, duration: "1800.2s" }] });
    },
  );

  assert.deepEqual(route, { distanceMetres: 24_000, durationSeconds: 1_801 });
  assert.equal(request.url, "https://routes.googleapis.com/directions/v2:computeRoutes");
  assert.equal(request.options.headers["X-Goog-Api-Key"], "server-test-key");
  assert.equal(request.options.headers["X-Goog-FieldMask"], "routes.distanceMeters,routes.duration");
  assert.equal(JSON.parse(request.options.body).travelMode, "DRIVE");
});

test("uses the motorcycle route mode rather than substituting a car route", async () => {
  let requestedMode;
  await getGoogleRoute("Pickup", "Dropoff", "TWO_WHEELER", "key", async (_url, options) => {
    requestedMode = JSON.parse(options.body).travelMode;
    return Response.json({ routes: [{ distanceMeters: 5_000, duration: "600s" }] });
  });
  assert.equal(requestedMode, "TWO_WHEELER");
});

test("fails closed without provider credentials, route data, or a valid response", async () => {
  await assert.rejects(
    getGoogleRoute("A", "B", "DRIVE", ""),
    RouteProviderError,
  );
  await assert.rejects(
    getGoogleRoute("A", "B", "DRIVE", "key", async () => Response.json({ routes: [] })),
    /No usable route/,
  );
  await assert.rejects(
    getGoogleRoute("A", "B", "DRIVE", "key", async () =>
      Response.json({ routes: [{ distanceMeters: 2_000_001, duration: "600s" }] })),
    /No usable route/,
  );
  await assert.rejects(
    getGoogleRoute("A", "B", "DRIVE", "key", async () => new Response(null, { status: 403 })),
    /rejected this request/,
  );
  await assert.rejects(
    getGoogleRoute("A", "B", "DRIVE", "key", async () => { throw new Error("network"); }),
    /could not be reached/,
  );
});
