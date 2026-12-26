import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { SiteHeader } from "../../components/layout/SiteHeader";
import { LEGAL_CONFIG } from "../../lib/legalConfig";

interface LegalPageLayoutProps {
  title: string;
  intro?: ReactNode;
  sections: { id: string; label: string }[];
  children: ReactNode;
}

/**
 * Shared shell for every public policy page: jump-link contents, a single
 * readable prose column, the last-updated stamp and a back-to-home link.
 */
export function LegalPageLayout({
  title,
  intro,
  sections,
  children,
}: LegalPageLayoutProps) {
  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1100px] px-5 py-12">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
          <nav
            aria-label="On this page"
            className="lg:sticky lg:top-24 lg:self-start"
          >
            <p className="text-[10px] font-bold uppercase tracking-[0.26em] text-twilight-faint">
              On this page
            </p>
            <ul className="mt-3 space-y-1.5">
              {sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="text-[12.5px] leading-5 text-twilight-muted transition-colors hover:text-twilight-gold"
                  >
                    {section.label}
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-6 space-y-1.5 border-t border-twilight-line pt-4 text-[11px] text-twilight-faint">
              <p>Last updated: {LEGAL_CONFIG.lastUpdated}</p>
              <p>
                <Link
                  to="/"
                  className="text-twilight-gold transition-colors hover:underline"
                >
                  ← Back to home
                </Link>
              </p>
            </div>
          </nav>

          <article className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-twilight-gold/80">
              Legal &amp; Policies
            </p>
            <h1 className="mt-3 font-display text-[30px] font-light leading-tight tracking-[-0.02em] text-twilight-ink sm:text-[38px]">
              {title}
            </h1>
            {intro && (
              <div className="mt-4 max-w-2xl text-[12.5px] leading-6 text-twilight-body">
                {intro}
              </div>
            )}

            <div className="mt-8 max-w-2xl space-y-8">{children}</div>

            <div className="mt-10 max-w-2xl border-t border-twilight-line pt-5">
              <Link
                to="/"
                className="text-[11px] font-medium uppercase tracking-[0.2em] text-twilight-muted transition-colors hover:text-twilight-gold"
              >
                ← Back to home
              </Link>
            </div>
          </article>
        </div>
      </main>
    </div>
  );
}

export function LegalSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-[14px] font-semibold text-twilight-ink">{title}</h2>
      <div className="mt-2 space-y-2 text-[12.5px] leading-6 text-twilight-body">
        {children}
      </div>
    </section>
  );
}

export function LegalList({ items }: { items: ReactNode[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((item, index) => (
        <li key={index} className="flex gap-2">
          <span aria-hidden className="mt-0.5 shrink-0 text-twilight-gold">
            ·
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function LegalNote({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-twilight-gold/40 bg-twilight-gold/10 px-4 py-3 text-[12px] leading-6 text-twilight-ink">
      {children}
    </div>
  );
}
