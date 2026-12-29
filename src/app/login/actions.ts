"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/env";
import { logSupabaseError } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";

export type AuthFormState = { error?: string } | undefined;

const credentialsSchema = z.object({
  email: z.email().trim().max(254),
  password: z.string().min(12).max(128),
});

const signupSchema = credentialsSchema.extend({
  fullName: z.string().trim().min(2).max(100),
});

export async function signIn(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const fields = credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!fields.success) return { error: "Enter a valid email and password (at least 12 characters)." };
  if (!isSupabaseConfigured()) return { error: "Account access is not configured yet. Please try again later." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(fields.data);
  if (error) {
    logSupabaseError("movana.auth.sign_in_failed", error);
    return { error: "We couldn’t sign you in with those details. Check them and try again." };
  }

  redirect("/dashboard");
}

export async function signUp(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const fields = signupSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!fields.success) {
    return { error: "Add your name, a valid email, and a password of at least 12 characters." };
  }
  if (!isSupabaseConfigured()) return { error: "Account access is not configured yet. Please try again later." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: fields.data.email,
    password: fields.data.password,
    options: {
      data: { full_name: fields.data.fullName },
      ...(process.env.NEXT_PUBLIC_APP_URL
        ? { emailRedirectTo: new URL("/auth/callback", process.env.NEXT_PUBLIC_APP_URL).toString() }
        : {}),
    },
  });
  if (error) {
    logSupabaseError("movana.auth.sign_up_failed", error);
    return { error: "We couldn’t create your account. Check your details or try signing in." };
  }

  if (data.session) redirect("/dashboard");
  redirect("/login?registered=1");
}

export async function signOut() {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { error } = await supabase.auth.signOut({ scope: "global" });
    if (error) throw new Error("Unable to end this session. Please try again.");
  }
  redirect("/");
}

export async function requestPasswordReset(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const fields = z.object({ email: z.email().trim().max(254) }).safeParse({
    email: formData.get("email"),
  });
  if (!fields.success) return { error: "Enter a valid email address." };
  if (!isSupabaseConfigured()) return { error: "Account access is not configured yet." };

  const supabase = await createClient();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const redirectTo = new URL("/auth/callback?next=%2Flogin%2Freset-password", appUrl).toString();
  const { error } = await supabase.auth.resetPasswordForEmail(fields.data.email, { redirectTo });
  if (error) return { error: "We couldn’t start password recovery. Check the address and try again." };
  return {};
}

export async function resetPassword(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const fields = z.object({
    password: z.string().min(12).max(128),
    confirmPassword: z.string().min(12).max(128),
  }).safeParse({
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!fields.success || fields.data.password !== fields.data.confirmPassword) {
    return { error: "Use matching passwords with at least 12 characters." };
  }
  if (!isSupabaseConfigured()) return { error: "Account access is not configured yet." };

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "This reset link is invalid or expired. Request a new one." };
  const { error } = await supabase.auth.updateUser({ password: fields.data.password });
  if (error) return { error: "The password could not be updated. Request a new reset link." };
  const { error: signOutError } = await supabase.auth.signOut({ scope: "global" });
  if (signOutError) return { error: "Password changed, but other sessions could not be ended. Contact support." };
  redirect("/login?reset=1");
}
