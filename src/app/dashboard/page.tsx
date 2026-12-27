import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Bike, CircleHelp, ClipboardList, MapPinned, ShieldCheck, Utensils } from "lucide-react";
import { cookies } from "next/headers";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/login/actions";

export const metadata: Metadata = { title: "Your MOVANA" };

type AccountRole = "customer" | "partner" | "restaurant" | "admin";

const roleContent: Record<AccountRole, { label: string; title: string; description: string }> = {
  customer: {
    label: "CUSTOMER ACCOUNT",
    title: "Your city, within reach.",
    description: "Your MOVANA account is ready. Service booking becomes available as pricing and local operating integrations are configured.",
  },
  partner: {
    label: "PARTNER SPACE",
    title: "Let’s get you moving.",
    description: "Your partner account is active. Job dispatch and earnings will be available after partner verification and operating services are configured.",
  },
  restaurant: {
    label: "RESTAURANT SPACE",
    title: "Your restaurant, together.",
    description: "Your restaurant account is active. Menus and order operations will be available once onboarding and service configuration are complete.",
  },
  admin: {
    label: "ADMINISTRATION",
    title: "Platform operations.",
    description: "You have an administrator account. Operational tools will be enabled as the platform services are delivered.",
  },
};

function isAccountRole(role: string): role is AccountRole {
  return Object.hasOwn(roleContent, role);
}

function SetupMessage() {
  return (
    <main className="portal-page">
      <header className="portal-header">
        <Link className="brand" href="/"><span className="brand-mark">M</span><span>MOVANA</span></Link>
        <Link className="text-link" href="/">Back to home</Link>
      </header>
      <section className="portal-main">
        <div className="eyebrow">ACCOUNT SPACE</div>
        <h1>Secure access is being set up.</h1>
        <p className="portal-lede">MOVANA uses Supabase Auth and PostgreSQL. Connect a project to enable account sessions and role-protected services.</p>
        <div className="portal-alert"><ShieldCheck size={18} /><div><strong>Supabase configuration required</strong><p>Add the public project URL and anon key to the server environment, then apply the database migration. No account data is stored in this app until a project is connected.</p></div></div>
      </section>
    </main>
  );
}

export default async function DashboardPage() {
  await cookies();
  if (!isSupabaseConfigured()) return <SetupMessage />;

  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) redirect("/login");

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("full_name, role")
    .eq("id", user.id)
    .single();

  if (profileError || !profile) {
    return (
      <main className="portal-page">
        <header className="portal-header"><Link className="brand" href="/"><span className="brand-mark">M</span><span>MOVANA</span></Link></header>
        <section className="portal-main"><div className="portal-error" role="alert">We couldn’t load your account profile. Please refresh or contact MOVANA support.</div></section>
      </main>
    );
  }

  const roleValue: unknown = profile.role;
  if (typeof roleValue !== "string" || !isAccountRole(roleValue)) {
    return (
      <main className="portal-page">
        <header className="portal-header"><Link className="brand" href="/"><span className="brand-mark">M</span><span>MOVANA</span></Link></header>
        <section className="portal-main"><div className="portal-error" role="alert">This account does not have a supported MOVANA role. Contact support for help.</div></section>
      </main>
    );
  }

  const role = roleValue;
  const content = roleContent[role];

  const cardItems =
    role === "admin"
      ? [
          { icon: ShieldCheck, title: "Governed access", text: "Administrator access is assigned only through a trusted database operation." },
          { icon: ClipboardList, title: "Operational records", text: "Monitoring and audit tools will use role-scoped, auditable access." },
          { icon: CircleHelp, title: "Support", text: "Support and dispute tooling will be delivered with the operations milestone." },
        ]
      : role === "partner"
        ? [
            { icon: Bike, title: "Partner verification", text: "Identity and vehicle document review will be available in the partner onboarding milestone." },
            { icon: MapPinned, title: "Service availability", text: "Job matching is not active until dispatch and maps integrations are configured." },
            { icon: ClipboardList, title: "Earnings records", text: "No earnings are shown until eligible trips and reconciled ledger entries exist." },
          ]
        : role === "restaurant"
          ? [
              { icon: Utensils, title: "Restaurant onboarding", text: "Business verification and outlet setup will be available in the restaurant milestone." },
              { icon: ClipboardList, title: "Menu and orders", text: "Menu publishing and incoming order management are not active yet." },
              { icon: CircleHelp, title: "Settlement records", text: "Settlement history will appear only after reconciled orders are processed." },
            ]
          : [
              { icon: Bike, title: "Rides around Lagos", text: "Motorcycle and car ride booking will be enabled when approved fares and maps services are configured." },
              { icon: MapPinned, title: "Send a package", text: "Delivery booking will follow the verified pickup, route and payment flow." },
              { icon: Utensils, title: "Discover local food", text: "Restaurant menus and ordering will be available as verified restaurant partners join." },
            ];

  return (
    <main className="portal-page">
      <header className="portal-header">
        <Link className="brand" href="/"><span className="brand-mark">M</span><span>MOVANA</span></Link>
        <div>
          <span className="portal-user">{profile.full_name || user.email}</span>
          <form action={signOut}><button className="portal-signout" type="submit">Sign out</button></form>
        </div>
      </header>
      <section className="portal-main">
        <div className="eyebrow">{content.label}</div>
        <h1>{content.title}</h1>
        <p className="portal-lede">{content.description}</p>
        <div className="portal-alert"><ShieldCheck size={18} /><div><strong>Your account is protected</strong><p>Access to account data is limited by your MOVANA role and enforced by PostgreSQL row-level security.</p></div></div>
        <div className="portal-grid">
          {cardItems.map(({ icon: Icon, title, text }) => (
            <article className="portal-card" key={title}>
              <span className="portal-card-icon"><Icon size={17} /></span>
              <h2>{title}</h2>
              <p>{text}</p>
            </article>
          ))}
        </div>
        <Link className="service-link" href="/">Return to MOVANA home <ArrowRight size={14} /></Link>
      </section>
    </main>
  );
}
