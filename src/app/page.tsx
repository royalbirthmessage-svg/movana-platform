import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Bike,
  Boxes,
  CarFront,
  ChevronRight,
  Clock3,
  MapPin,
  ShieldCheck,
  Utensils,
} from "lucide-react";

const services = [
  {
    icon: CarFront,
    title: "City rides",
    description: "Comfortable rides across Lagos, on your schedule.",
    label: "Motorcycle or car",
  },
  {
    icon: Boxes,
    title: "Send a package",
    description: "Get the things that matter across town with care.",
    label: "Same-city delivery",
  },
  {
    icon: Utensils,
    title: "Food, made local",
    description: "Discover neighbourhood kitchens and their menus.",
    label: "Restaurant orders",
  },
];

export default function Home() {
  return (
    <main>
      <header className="site-header">
        <Link className="brand" href="/" aria-label="MOVANA home">
          <span className="brand-mark">M</span>
          <span>MOVANA</span>
        </Link>
        <nav className="header-nav" aria-label="Main navigation">
          <a href="#services">Our services</a>
          <a href="#how-it-works">How it works</a>
        </nav>
        <div className="header-actions">
          <Link className="text-link" href="/login">Sign in</Link>
          <Link className="button button-small" href="/login?mode=signup">
            Get started <ArrowRight size={15} />
          </Link>
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> MADE FOR LAGOS</div>
          <h1>Make every<br />move <em>matter.</em></h1>
          <p className="hero-lede">
            Your city, moving in the right direction. Get there, send it, or
            find something delicious — all in one place.
          </p>
          <div className="hero-actions">
            <Link className="button" href="/login?mode=signup">
              Start moving <ArrowRight size={16} />
            </Link>
            <Link className="button button-light" href="/login">I have an account</Link>
          </div>
          <div className="hero-trust">
            <ShieldCheck size={17} strokeWidth={1.7} />
            <span>Thoughtful service. Clear pricing. People first.</span>
          </div>
        </div>

        <div className="hero-art" aria-label="Illustration of connected city journeys">
          <div className="art-sun" />
          <div className="art-route route-one" />
          <div className="art-route route-two" />
          <div className="art-pin pin-one"><MapPin size={17} fill="currentColor" /></div>
          <div className="art-pin pin-two"><MapPin size={17} fill="currentColor" /></div>
          <div className="art-card art-card-top">
            <span className="art-icon"><Bike size={19} /></span>
            <span><strong>Your city ride</strong><small>One less thing to plan</small></span>
            <ChevronRight className="art-chevron" size={16} />
          </div>
          <div className="art-card art-card-bottom">
            <span className="art-icon gold-icon"><Utensils size={18} /></span>
            <span><strong>Something good</strong><small>From a local kitchen</small></span>
            <span className="art-live"><i /> READY</span>
          </div>
          <div className="art-city">
            <div className="city-building city-a"><i /><i /><i /><i /></div>
            <div className="city-building city-b"><i /><i /><i /><i /><i /><i /></div>
            <div className="city-building city-c"><i /><i /><i /><i /></div>
            <div className="city-building city-d"><i /><i /><i /><i /><i /></div>
            <div className="city-ground" />
          </div>
          <div className="art-caption"><span>06° 27′ N</span><span>LAGOS, NIGERIA</span></div>
        </div>
      </section>

      <section className="service-strip" aria-label="MOVANA advantages">
        <div><span className="strip-icon"><Clock3 size={17} /></span><span><strong>One simple app</strong><small>More time for what matters</small></span></div>
        <div><span className="strip-icon"><ShieldCheck size={17} /></span><span><strong>People come first</strong><small>Built with care and accountability</small></span></div>
        <div><span className="strip-icon"><MapPin size={17} /></span><span><strong>Rooted in Lagos</strong><small>Made for how our city moves</small></span></div>
      </section>

      <section className="services-section" id="services">
        <div className="section-heading">
          <div><div className="eyebrow">ONE CITY, MANY WAYS</div><h2>What can we help you with?</h2></div>
          <p>Move through your day with a little more ease.</p>
        </div>
        <div className="service-grid">
          {services.map(({ icon: Icon, title, description, label }, index) => (
            <article className={`service-card service-card-${index + 1}`} key={title}>
              <div className="service-card-top"><span className="service-icon"><Icon size={21} /></span><span className="service-label">{label}</span></div>
              <h3>{title}</h3>
              <p>{description}</p>
              <Link className="service-link" href="/login?mode=signup">Explore service <ArrowRight size={15} /></Link>
            </article>
          ))}
        </div>
      </section>

      <section className="journey-section" id="how-it-works">
        <div className="journey-number">01 <span>/ 03</span></div>
        <div className="journey-copy">
          <div className="eyebrow">A BETTER WAY TO GET THERE</div>
          <h2>Good journeys<br />start with <em>clarity.</em></h2>
          <p>Know what to expect, stay in control, and get support when you need it. We’re building a more considered way to move around Lagos.</p>
          <Link className="button" href="/login?mode=signup">Create your account <ArrowRight size={16} /></Link>
        </div>
        <div className="journey-visual">
          <div className="journey-line"><span /><span /><span /></div>
          <div className="journey-stop stop-a"><ArrowUpRight size={18} /><span><strong>Where you are</strong><small>Your day starts here</small></span></div>
          <div className="journey-stop stop-b"><ArrowDownLeft size={18} /><span><strong>Where you’re going</strong><small>We’ll help you get there</small></span></div>
          <div className="journey-note">LAGOS, WITH YOU.</div>
        </div>
      </section>

      <footer className="site-footer">
        <Link className="brand footer-brand" href="/"><span className="brand-mark">M</span><span>MOVANA</span></Link>
        <p>Moving Lagos forward, together.</p>
        <div className="footer-links"><Link href="/login">Sign in</Link><Link href="/login?mode=signup">Create account</Link></div>
        <span className="copyright">© Testihub Concepts</span>
      </footer>
    </main>
  );
}
