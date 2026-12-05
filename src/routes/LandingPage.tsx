import { useNavigate } from "react-router-dom";
import { TestAnalyseRepeatShowcase } from "../components/landing/TestAnalyseRepeatShowcase";
import { SiteHeader } from "../components/layout/SiteHeader";

const FEATURES = [
  {
    title: "NTA CBT INTERFACE",
    copy: "Practice in the exact JEE Main exam screen with the 3-hour timer, question palette, and section layout so exam day feels familiar.",
  },
  {
    title: "PREVIOUS YEAR PAPERS",
    copy: "Solve real past JEE Main shifts under timed exam conditions and track your score, accuracy, and weak areas.",
  },
  {
    title: "CUSTOM PDF TO TEST",
    copy: "Turn any coaching sheet or test PDF into a timed CBT mock test in seconds and review every mistake afterward.",
  },
];

export default function LandingPage() {
  const navigate = useNavigate();

  return (
    <div className="landing-shell min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader overlay />

      {/* Hero */}
      <section className="relative flex min-h-[calc(100vh-80px)] items-center overflow-hidden">
        {/* Left legibility wash for the editorial column */}
        <div className="hero-wash pointer-events-none absolute inset-0" />

        <div className="relative z-10 mx-auto w-full max-w-[1400px] px-5 pb-24 pt-28">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <div className="max-w-[580px]">
            <h1 className="font-display text-[44px] font-light leading-[1.04] tracking-[-0.035em] sm:text-[56px] xl:text-[66px]">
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
              </div>
            </div>

            <div className="lg:col-span-7">
              <TestAnalyseRepeatShowcase />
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
              <p className="text-xl font-bold uppercase tracking-[0.18em] text-twilight-gold/70 md:text-2xl">
                BUILT FOR SERIOUS ASPIRANTS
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
                className="group relative overflow-hidden border-transparent bg-transparent p-6 shadow-none transition-all duration-300"
              >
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
