import { z } from "zod";

const supabaseEnvSchema = z.object({
  url: z.url(),
  anonKey: z.string().min(1),
});

export function isSupabaseConfigured(): boolean {
  return supabaseEnvSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  }).success;
}

export function getSupabaseEnv() {
  return supabaseEnvSchema.parse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
}
