import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "./auth-form";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Your account" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; registered?: string; callback?: string; reset?: string }>;
}) {
  const params = await searchParams;
  const mode = params.mode === "signup" ? "signup" : "signin";

  return (
    <main className="auth-page">
      <aside className="auth-aside">
        <Link className="brand" href="/" aria-label="MOVANA home">
          <span className="brand-mark">M</span><span>MOVANA</span>
        </Link>
        <div className="auth-promise">
          <div className="eyebrow">LAGOS, WITH YOU</div>
          <h1>Move through<br />your day with<br /><em>more ease.</em></h1>
          <p>Rides, deliveries and neighbourhood favourites — thoughtfully brought together for the way our city moves.</p>
        </div>
        <div className="auth-aside-foot">A Testihub Concepts company · Lagos, Nigeria</div>
      </aside>
      <section className="auth-content" aria-label="Account access">
        <AuthForm
          mode={mode}
          configured={isSupabaseConfigured()}
          registered={params.registered === "1"}
          callbackError={params.callback === "error"}
        />
        {params.reset === "1" && <p className="auth-success" role="status">Password updated. Other active sessions have been signed out.</p>}
      </section>
    </main>
  );
}
