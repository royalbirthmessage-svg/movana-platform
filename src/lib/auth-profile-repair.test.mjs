import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../../supabase/migrations/202612300001_auth_profile_repair.sql", import.meta.url),
  "utf8",
);
const foundation = await readFile(
  new URL("../../supabase/migrations/202612270001_foundation.sql", import.meta.url),
  "utf8",
);
const authActions = await readFile(new URL("../app/login/actions.ts", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../app/dashboard/page.tsx", import.meta.url), "utf8");
const account = await readFile(new URL("./account.ts", import.meta.url), "utf8");
const profile = await readFile(new URL("./profile.ts", import.meta.url), "utf8");

test("registration and login use Supabase Auth and report server diagnostics without exposing them", () => {
  assert.match(authActions, /auth\.signUp\(\{/);
  assert.match(authActions, /data: \{ full_name: fields\.data\.fullName \}/);
  assert.match(authActions, /auth\.signInWithPassword\(fields\.data\)/);
  assert.match(authActions, /movana\.auth\.sign_up_failed/);
  assert.match(authActions, /movana\.auth\.sign_in_failed/);
  assert.match(authActions, /We couldn’t create your account/);
  assert.match(authActions, /We couldn’t sign you in/);
  assert.doesNotMatch(authActions, /role:\s*formData\.get/);
});

test("auth-user trigger creates customer profiles and backfills users missing profiles", () => {
  assert.match(migration, /drop trigger if exists auth_user_profile_created on auth\.users/i);
  assert.match(migration, /after insert on auth\.users/i);
  assert.match(migration, /coalesce\(new\.raw_user_meta_data ->> 'full_name', ''\)/);
  assert.match(migration, /'customer'\s*\)\s*on conflict \(id\) do nothing/i);
  assert.match(migration, /left join public\.profiles p on p\.id = u\.id\s+where p\.id is null/i);
  assert.match(foundation, /id uuid primary key references auth\.users\(id\) on delete cascade/);
});

test("missing profile recovery is restricted to auth.uid and cannot grant a role", () => {
  const repairStart = migration.indexOf("create or replace function public.ensure_current_profile");
  const repairEnd = migration.indexOf("\n$$;", repairStart);
  assert.notEqual(repairStart, -1);
  assert.notEqual(repairEnd, -1);
  const repair = migration.slice(repairStart, repairEnd);

  assert.match(repair, /security definer/i);
  assert.match(repair, /v_user_id uuid := auth\.uid\(\)/);
  assert.match(repair, /where u\.id = v_user_id/);
  assert.match(repair, /'customer'/);
  assert.match(repair, /on conflict \(id\) do nothing/i);
  assert.match(migration, /revoke all on function public\.ensure_current_profile\(\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.ensure_current_profile\(\) to authenticated/i);
  assert.doesNotMatch(repair, /p_role|role\s*:=|admin/i);
});

test("dashboard and API authorization retry missing own profiles, preserve role checks, and log query failures", () => {
  assert.match(dashboard, /\.eq\("id", user\.id\)\s*\.maybeSingle\(\)/);
  assert.match(dashboard, /repairOwnProfile\(client\)/);
  assert.match(dashboard, /movana\.dashboard\.profile_load_failed/);
  assert.match(dashboard, /AUTH_PROFILE_UNAVAILABLE/);
  assert.match(account, /repairOwnProfile\(client\)/);
  assert.match(account, /\["customer", "partner", "restaurant", "admin"\]/);
  assert.match(account, /ACCOUNT_ROLES\.includes\(profile\.role\)/);
  assert.match(account, /movana\.account\.profile_load_failed/);
  assert.match(foundation, /id = \(select auth\.uid\(\)\) or public\.is_platform_admin\(\)/);
  assert.match(profile, /client\.rpc\("ensure_current_profile"\)/);
  assert.match(profile, /movana\.profile\.repair_failed/);
});
