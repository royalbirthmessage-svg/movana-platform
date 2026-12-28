import { createClient } from "@/lib/supabase/server";

export type AccountRole = "customer" | "partner" | "restaurant" | "admin";

export type AccountContext = {
  client: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  role: AccountRole;
};

export type AccountResult =
  | { ok: true; account: AccountContext }
  | { ok: false; error: string };

const ACCOUNT_ROLES: readonly string[] = ["customer", "partner", "restaurant", "admin"];

export async function requireAccount(
  allowedRoles?: readonly AccountRole[],
): Promise<AccountResult> {
  const client = await createClient();
  const {
    data: { user },
    error: authError,
  } = await client.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: "Sign in to continue." };
  }

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profileError || !profile || !ACCOUNT_ROLES.includes(profile.role)) {
    return { ok: false, error: "Your account role could not be verified. Contact MOVANA support." };
  }

  const role = profile.role as AccountRole;
  if (allowedRoles && !allowedRoles.includes(role)) {
    return { ok: false, error: "This action is not available for your account." };
  }

  return { ok: true, account: { client, userId: user.id, role } };
}
