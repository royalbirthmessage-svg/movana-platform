"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestPasswordReset, resetPassword } from "./actions";

export function RecoveryForm({ reset = false }: { reset?: boolean }) {
  const action = reset ? resetPassword : requestPasswordReset;
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <div className="auth-form-wrap">
      <Link className="auth-back" href="/login">Back to sign in</Link>
      <h2>{reset ? "Choose a new password" : "Reset your password"}</h2>
      <p className="auth-intro">
        {reset
          ? "Set a new password for your MOVANA account."
          : "We’ll send a single-use recovery link if the account can receive email."}
      </p>
      {!reset && (
        <p className="setup-note">
          Configure Supabase email delivery and allowlist `/auth/callback?next=/login/reset-password`.
        </p>
      )}
      <form className="auth-form" action={formAction}>
        {!reset ? (
          <label className="field-label">
            Email address
            <input name="email" type="email" autoComplete="email" maxLength={254} required />
          </label>
        ) : (
          <>
            <label className="field-label">
              New password
              <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
            </label>
            <label className="field-label">
              Confirm new password
              <input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
            </label>
          </>
        )}
        {state?.error && <p className="auth-error" role="alert">{state.error}</p>}
        {state && !state.error && <p className="auth-success" role="status">If the account is eligible, follow the recovery instructions sent to its email.</p>}
        <button className="button auth-submit" type="submit" disabled={pending}>
          {pending ? "Please wait…" : reset ? "Update password" : "Send recovery link"}
        </button>
      </form>
    </div>
  );
}
