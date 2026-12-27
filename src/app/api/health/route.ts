import { isSupabaseConfigured } from "@/lib/env";

export function GET() {
  const configured = isSupabaseConfigured();
  return Response.json(
    {
      status: configured ? "ok" : "needs_configuration",
      services: {
        authentication: configured ? "configured" : "not_configured",
        payments: "not_configured",
        maps: "not_configured",
        notifications: "not_configured",
      },
    },
    { status: configured ? 200 : 503 },
  );
}
