"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export type AuthFormState = { error?: string } | undefined;

const credentialsSchema = z.object({
  email: z.email().trim().max(254),
  password: z.string().min(8).max(128),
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
  if (!fields.success) return { error: "Enter a valid email and password (at least 8 characters)." };
  if (!isSupabaseConfigured()) return { error: "Account access is not configured yet. Please try again later." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(fields.data);
  if (error) return { error: "We couldn’t sign you in with those details. Check them and try again." };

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
    return { error: "Add your name, a valid email, and a password of at least 8 characters." };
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
  if (error) return { error: "We couldn’t create your account. Check your details or try signing in." };

  if (data.session) redirect("/dashboard");
  redirect("/login?registered=1");
}

export async function signOut() {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error("Unable to end this session. Please try again.");
  }
  redirect("/");
}
