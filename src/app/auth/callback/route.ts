import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { logSupabaseError } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(new URL("/login?callback=error", request.url));
  }

  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const requestedPath = searchParams.get("next");
  let destination = new URL("/dashboard", origin);
  if (requestedPath?.startsWith("/") && !requestedPath.startsWith("//")) {
    const candidate = new URL(requestedPath, origin);
    if (candidate.origin === origin) destination = candidate;
  }

  if (!code) return NextResponse.redirect(new URL("/login?callback=error", origin));

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    logSupabaseError("movana.auth.callback_exchange_failed", error);
    return NextResponse.redirect(new URL("/login?callback=error", origin));
  }

  return NextResponse.redirect(destination);
}
