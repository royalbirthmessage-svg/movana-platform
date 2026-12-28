import { isSupabaseConfigured } from "@/lib/env";

export function GET() {
  const configured = isSupabaseConfigured();
  const quoteStorageConfigured = configured && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const mapsConfigured = Boolean(process.env.GOOGLE_MAPS_API_KEY);
  return Response.json(
    {
      status: configured && quoteStorageConfigured && mapsConfigured ? "ok" : "needs_configuration",
      services: {
        authentication: configured ? "configured" : "not_configured",
        quote_storage: quoteStorageConfigured ? "configured" : "not_configured",
        maps: mapsConfigured ? "configured" : "not_configured",
        payments: "not_configured",
        notifications: "not_configured",
      },
    },
    { status: configured && quoteStorageConfigured && mapsConfigured ? 200 : 503 },
  );
}
