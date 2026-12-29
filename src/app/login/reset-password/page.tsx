import type { Metadata } from "next";
import Link from "next/link";
import { RecoveryForm } from "../recovery-form";

export const metadata: Metadata = { title: "Set a new MOVANA password" };

export default function ResetPasswordPage() {
  return (
    <main className="auth-page">
      <aside className="auth-aside">
        <Link className="brand" href="/" aria-label="MOVANA home">
          <span className="brand-mark">M</span><span>MOVANA</span>
        </Link>
        <div className="auth-promise">
          <div className="eyebrow">SECURE ACCOUNT ACCESS</div>
          <h1>A safer<br />start, right<br /><em>away.</em></h1>
          <p>Your recovery link is single-use. Choose a new password to continue.</p>
        </div>
        <div className="auth-aside-foot">A Testihub Concepts company · Lagos, Nigeria</div>
      </aside>
      <section className="auth-content" aria-label="Set a new password">
        <RecoveryForm reset />
      </section>
    </main>
  );
}
