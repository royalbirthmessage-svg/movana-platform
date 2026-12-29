import type { Metadata } from "next";
import Link from "next/link";
import { RecoveryForm } from "../recovery-form";

export const metadata: Metadata = { title: "Recover your MOVANA account" };

export default function RecoverPage() {
  return (
    <main className="auth-page">
      <aside className="auth-aside">
        <Link className="brand" href="/" aria-label="MOVANA home">
          <span className="brand-mark">M</span><span>MOVANA</span>
        </Link>
        <div className="auth-promise">
          <div className="eyebrow">SECURE ACCOUNT ACCESS</div>
          <h1>Back to<br />moving with<br /><em>confidence.</em></h1>
          <p>Recover account access through a private, single-use email link.</p>
        </div>
        <div className="auth-aside-foot">A Testihub Concepts company · Lagos, Nigeria</div>
      </aside>
      <section className="auth-content" aria-label="Password recovery">
        <RecoveryForm />
      </section>
    </main>
  );
}
