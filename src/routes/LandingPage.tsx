import { useNavigate } from "react-router-dom";
import { TestAnalyseRepeatShowcase } from "../components/landing/TestAnalyseRepeatShowcase";
import { SiteHeader } from "../components/layout/SiteHeader";

const FEATURES = [
  {
    title: "NTA CBT INTERFACE",
    copy: "Practice with a timer, question palette, and section layout inspired by the JEE Main CBT.",
  },
  {
    title: "PREVIOUS YEAR PAPERS",
    copy: "Solve real past JEE Main shifts under timed exam conditions and track your score, accuracy, and weak areas.",
  },
  {
    title: "CUSTOM PDF TO TEST",
    copy: "Upload a question paper, review the extracted questions, and turn it into a timed test.",
  },
];

export default function LandingPage() {
  const navigate = useNavigate();

  return (
    <div className="landing-shell min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader overlay />

      <main id="main-content" tabIndex={-1}>
      {/* Hero */}
      <section className="relative flex min-h-[calc(100vh-80px)] items-center overflow-hidden">
        {/* Left legibility wash for the editorial column */}
        <div className="hero-wash pointer-events-none absolute inset-0" />

        <div className="relative z-10 mx-auto w-full max-w-[1400px] px-5 pb-24 pt-28">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <div className="max-w-[580px]">
            <h1 className="font-display text-3xl font-semibold leading-tight sm:text-4xl xl:text-5xl">
              Practice JEE Main papers in a <span className="hero-gold text-twilight-gold">CBT format.</span>
            </h1>

            <p className="mt-6 max-w-md text-base leading-7 text-twilight-body">
              Take previous year papers, review your performance, and turn your own question PDFs into practice tests.
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <button type="button" onClick={() => navigate("/pyqs")} className="cbt-btn-primary min-h-11">Browse papers</button>
              <button type="button" onClick={() => navigate("/upload-pdf")} className="cbt-btn-secondary min-h-11">Convert a PDF</button>
            </div>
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
              <h2 className="font-display text-[24px] font-medium tracking-[-0.02em] text-twilight-ink sm:text-[30px]">
                Practice, review, and improve
              </h2>
            </div>
            <span className="h-px flex-1 bg-twilight-line sm:max-w-[280px]" />
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {FEATURES.map((feature) => (
              <article
                key={feature.title}
                className="group relative overflow-hidden border-transparent bg-transparent p-6 shadow-none transition-all duration-300"
              >
                <h3 className="text-base font-semibold normal-case tracking-normal text-twilight-ink">
                  {feature.title}
                </h3>
                <p className="mt-3 text-sm leading-6 text-twilight-body">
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
      </main>
    </div>
  );
}
