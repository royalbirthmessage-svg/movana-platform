import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const authActions = await readFile(new URL("../app/login/actions.ts", import.meta.url), "utf8");
const callback = await readFile(new URL("../app/auth/callback/route.ts", import.meta.url), "utf8");
const recoveryForm = await readFile(new URL("../app/login/recovery-form.tsx", import.meta.url), "utf8");
const dashboardActions = await readFile(new URL("../app/dashboard/actions.ts", import.meta.url), "utf8");

test("public signup creates only customer accounts; signout ends global sessions", () => {
  assert.match(authActions, /auth\.signUp\(\{/);
  assert.match(authActions, /data: \{ full_name: fields\.data\.fullName \}/);
  assert.doesNotMatch(authActions, /role:\s*formData\.get/);
  assert.match(authActions, /signOut\(\{ scope: "global" \}\)/);
});

test("password reset requires an authenticated callback session and matching long passwords", () => {
  assert.match(authActions, /resetPasswordForEmail/);
  assert.match(authActions, /auth\.getUser\(\)/);
  assert.match(authActions, /auth\.updateUser\(\{ password: fields\.data\.password \}\)/);
  assert.match(authActions, /Use matching passwords with at least 12 characters/);
  assert.match(callback, /exchangeCodeForSession\(code\)/);
  assert.match(callback, /candidate\.origin === origin/);
  assert.match(recoveryForm, /\/auth\/callback\?next=\/login\/reset-password/);
});

test("phone OTP is sent and confirmed through Supabase Auth on behalf of the active user", () => {
  const start = dashboardActions.indexOf("export async function sendPhoneVerification");
  const end = dashboardActions.indexOf("export async function submitKycDetails", start);
  const phoneActions = dashboardActions.slice(start, end);
  assert.match(phoneActions, /accountFor\(\["customer", "partner", "restaurant", "admin"\]\)/);
  assert.match(phoneActions, /updateUser\(\{ phone: fields\.data\.phone \}\)/);
  assert.match(phoneActions, /verifyOtp\(\{/);
  assert.match(phoneActions, /type: "phone_change"/);
  assert.ok(phoneActions.includes("regex(/^\\+[1-9]\\d{7,14}$/)"));
});
