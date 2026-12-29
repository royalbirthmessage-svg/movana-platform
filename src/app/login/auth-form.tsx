"use client";

import Link from "next/link";
import { useActionState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { signIn, signUp } from "./actions";

export function AuthForm({
  mode,
  configured,
  registered,
  callbackError,
}: {
  mode: "signin" | "signup";
  configured: boolean;
  registered: boolean;
  callbackError: boolean;
}) {
  const action = mode === "signup" ? signUp : signIn;
  const [state, formAction, pending] = useActionState(action, undefined);
  const isSignup = mode === "signup";

  return (
    <div className="auth-form-wrap">
      <Link className="auth-back" href="/">
        <ArrowLeft size={14} /> Back to MOVANA
      </Link>
      <h2>{isSignup ? "Create your account" : "Welcome back"}</h2>
      <p className="auth-intro">
        {isSignup
          ? "One account for the journeys, deliveries and local finds ahead."
          : "Sign in to continue with MOVANA."}
      </p>
      {registered && (
        <p className="auth-success" role="status">
          Your account is set up. If email confirmation is enabled, check your inbox before signing in.
        </p>
      )}
      {callbackError && (
        <p className="auth-error" role="alert">
          We couldn’t complete the email confirmation. Request a fresh confirmation link and try again.
        </p>
      )}
      <form className="auth-form" action={formAction}>
        {isSignup && (
          <label className="field-label">
            Full name
            <input
              name="fullName"
              type="text"
              autoComplete="name"
              placeholder="Your name"
              minLength={2}
              maxLength={100}
              required
            />
          </label>
        )}
        <label className="field-label">
          Email address
          <input
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            maxLength={254}
            required
          />
        </label>
        <label className="field-label">
          Password
          <input
            name="password"
            type="password"
            autoComplete={isSignup ? "new-password" : "current-password"}
            placeholder={isSignup ? "At least 12 characters" : "Your password"}
            minLength={12}
            maxLength={128}
            required
          />
        </label>
        {state?.error && <p className="auth-error" role="alert">{state.error}</p>}
        {!configured && (
          <p className="setup-note">
            Account services are not connected yet. Set the Supabase URL and anon key to enable sign-in.
          </p>
        )}
        <button className="button auth-submit" type="submit" disabled={pending || !configured}>
          {pending ? "Please wait…" : isSignup ? "Create account" : "Sign in"}
          {!pending && <ArrowRight size={15} />}
        </button>
      </form>
      <p className="auth-switch">
        {isSignup ? "Already have an account? " : "New to MOVANA? "}
        <Link href={isSignup ? "/login" : "/login?mode=signup"}>
          {isSignup ? "Sign in" : "Create an account"}
        </Link>
      </p>
      {!isSignup && <p className="auth-switch"><Link href="/login/recover">Forgot password?</Link></p>}
    </div>
  );
}
