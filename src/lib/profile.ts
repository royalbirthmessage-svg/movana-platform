import type { createClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

type SupabaseError = {
  code?: string;
  message: string;
  details?: string;
  hint?: string;
};

export function logSupabaseError(event: string, error: SupabaseError) {
  console.error(event, {
    code: error.code ?? null,
    message: error.message,
    details: error.details ?? null,
    hint: error.hint ?? null,
  });
}

export async function repairOwnProfile(
  client: SupabaseServerClient,
): Promise<boolean> {
  const { error } = await client.rpc("ensure_current_profile");
  if (error) {
    logSupabaseError("movana.profile.repair_failed", error);
    return false;
  }

  console.info("movana.profile.repair_completed");
  return true;
}
