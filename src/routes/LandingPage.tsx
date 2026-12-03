import { useNavigate } from "react-router-dom";
import { ArchwayHeroScene } from "../components/landing/ArchwayHeroScene";
import { SiteHeader } from "../components/layout/SiteHeader";

const FEATURES = [
  {
    title: "NTA CBT Fidelity",
    copy: "Rehearse in the exact exam shell — the 3-hour clock, section palettes, reviewed answers and the five official state shapes.",
  },
  {
    title: "PYQ Archive",
    copy: "Every JEE Main session in chunked, CDN-cached archives. Zero database egress, instant cold starts, offline-friendly review.",
  },
  {
    title: "Custom PDF-to-CBT Engine",
    copy: "Drop any coaching paper. Vision AI extracts the questions, you fix the LaTeX and crop diagrams, then launch a timed test.",
  },
];

export default function LandingPage() {
  const navigate = useNavigate();

  return (
    <div className="landing-shell min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader overlay />

      {/* Hero */}
      <section className="relative flex min-h-screen items-center overflow-hidden">
        <ArchwayHeroScene />

        {/* Left legibility wash for the editorial column */}
        <div className="hero-wash pointer-events-none absolute inset-0" />

        <div className="relative z-10 mx-auto w-full max-w-[1400px] px-5 pb-24 pt-28">
          <div className="max-w-[580px] lg:w-[42%]">
            <p className="text-[9.5px] font-medium uppercase tracking-[0.4em] text-twilight-gold/80">
              JEE Main · Computer Based Test
            </p>

            <h1 className="mt-6 font-display text-[44px] font-light leading-[1.04] tracking-[-0.035em] sm:text-[56px] xl:text-[66px]">
              <span className="block text-twilight-ink">Step through</span>
              <span className="hero-gold block text-twilight-gold">
                to 99%ile &amp; your dream NIT.
              </span>
            </h1>

            <p className="mt-6 max-w-md text-[13.5px] leading-7 text-twilight-muted sm:text-[14px]">
              Authentic NTA CBT mock tests, full JEE Main PYQ archives, and instant
              AI conversion of any coaching PDF into an exam-ready test.
            </p>

            <button
              type="button"
              onClick={() => navigate("/pyqs")}
              className="group mt-9 inline-flex items-center gap-4"
            >
              <span className="cta-ring relative flex h-12 w-12 items-center justify-center overflow-hidden rounded-full border transition-all duration-300">
                <span
                  aria-hidden
                  className="text-[17px] transition-transform duration-300 group-hover:translate-x-0.5"
                >
                  →
                </span>
              </span>
              <span className="cta-label text-[10px] font-semibold uppercase tracking-[0.34em] transition-colors">
                Get Started
              </span>
            </button>

            <div className="mt-14 flex items-center gap-3">
              <span className="text-[8.5px] font-medium uppercase tracking-[0.4em] text-twilight-muted">
                Scroll
              </span>
              <span className="hero-scroll-line h-12 w-px bg-gradient-to-b from-twilight-gold/70 to-transparent" />
            </div>
          </div>
        </div>
      </section>

      {/* Feature showcase */}
      <section
        id="features"
        className="features-band relative border-t border-twilight-line px-5 py-20"
      >
        <div className="mx-auto max-w-[1200px]">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[9px] font-medium uppercase tracking-[0.4em] text-twilight-gold/70">
                Built for serious aspirants
              </p>
              <h2 className="mt-3 font-display text-[24px] font-light tracking-[-0.02em] text-twilight-ink sm:text-[30px]">
                Three tools. One exam-ready loop.
              </h2>
            </div>
            <span className="h-px flex-1 bg-twilight-line sm:max-w-[280px]" />
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {FEATURES.map((feature, index) => (
              <article
                key={feature.title}
                className="glass-card group relative overflow-hidden p-6 transition-all duration-300 hover:border-twilight-gold/35"
              >
                <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-twilight-gold/5 blur-2xl transition-opacity group-hover:opacity-100" />
                <span className="font-mono text-[10px] tracking-[0.2em] text-twilight-gold/70">
                  0{index + 1}
                </span>
                <h3 className="mt-7 text-[12px] font-semibold uppercase tracking-[0.2em] text-twilight-ink">
                  {feature.title}
                </h3>
                <p className="mt-3 text-[12.5px] leading-6 text-twilight-muted">
                  {feature.copy}
                </p>
                <span className="mt-7 block h-px w-10 bg-twilight-gold/40 transition-all duration-300 group-hover:w-16" />
              </article>
            ))}
          </div>

          <p className="mt-14 text-[9.5px] uppercase tracking-[0.28em] text-twilight-muted/60">
            Practice replica of the NTA CBT interface · Not affiliated with NTA
          </p>
        </div>
      </section>
    </div>
  );
}
