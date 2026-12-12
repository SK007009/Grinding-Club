import { Link } from "react-router-dom";
import { LEGAL_CONFIG } from "../../lib/legalConfig";
import { LegalPageLayout, LegalSection } from "./LegalPageLayout";

const SECTIONS = [
  { id: "what-we-build", label: "What Protests is" },
  { id: "how-it-works", label: "How practice works" },
  { id: "independent", label: "Independent platform" },
  { id: "operator", label: "Who operates it" },
];

export default function AboutPage() {
  return (
    <LegalPageLayout
      title="About Protests"
      intro={
        <p>
          Protests is an online practice platform for JEE Main aspirants.
          It puts a real NTA-style computer-based test (CBT) shell around your
          own question papers, then shows you exactly where your marks leak.
        </p>
      }
      sections={SECTIONS}
    >
      <LegalSection id="what-we-build" title="What Protests is">
        <p>
          One workspace for the full practice loop: take a mock in the same
          interface as the real exam, analyse every question, then revise the
          mistakes you repeat.
        </p>
        <ul className="space-y-1.5">
          <li>
            <strong className="text-twilight-ink">CBT mock test runner</strong> —
            a full-screen NTA-style paper with the question palette, timer and
            +4 / −1 marking.
          </li>
          <li>
            <strong className="text-twilight-ink">Growing PYQ archive</strong> —
            previous-year JEE Main papers, added over time and kept in the same
            exam shell.
          </li>
          <li>
            <strong className="text-twilight-ink">Performance analysis</strong> —
            accuracy, time per question, subject and chapter splits, plus a score
            trend across attempts.
          </li>
          <li>
            <strong className="text-twilight-ink">
              Mistakes Hub and Revision Notebooks
            </strong>{" "}
            — your wrong and skipped questions collected for reattempt, kept in
            this browser on Starter and synced to your account on paid plans.
          </li>
          <li>
            <strong className="text-twilight-ink">PDF-to-CBT converter</strong> —
            upload a question paper, let AI extract the questions, fix the LaTeX
            and diagrams, paste the answer key and launch a mock.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="how-it-works" title="How practice works">
        <p>
          Starter is free forever: practice PYQs as a guest and keep your
          Mistakes Hub in this browser. Every new account also gets the Pro tier
          free for a limited Early Bird trial, with cloud sync and a larger
          PDF-to-CBT allowance. Paid plans add more PDF-to-CBT capacity and full
          cross-device history.
        </p>
        <p>
          See current INR prices on the{" "}
          <Link to="/pricing" className="text-twilight-gold hover:underline">
            pricing page
          </Link>
          . Questions about a plan or a payment go to{" "}
          <Link to="/contact" className="text-twilight-gold hover:underline">
            contact
          </Link>
          .
        </p>
      </LegalSection>

      <LegalSection id="independent" title="Independent platform">
        <p>
          Protests is an independent educational technology platform. It
          is <strong className="text-twilight-ink">not</strong> affiliated with,
          endorsed by or officially connected to the National Testing Agency
          (NTA), JEE Main, the National Informatics Centre or any government
          body.
        </p>
        <p>
          "JEE Main" and "NTA" are used only to describe the exam pattern that a
          practice paper follows. All question papers, solutions and notes are
          study material, and they do not come from an official examination
          body. A practice score, rank projection or percentile estimate is not
          a real result and gives no guarantee of your performance in any exam.
        </p>
      </LegalSection>

      <LegalSection id="operator" title="Who operates it">
        <ul className="space-y-1.5">
          <li>
            <strong className="text-twilight-ink">Brand</strong>:{" "}
            {LEGAL_CONFIG.brandName}
          </li>
          <li>
            <strong className="text-twilight-ink">Operated by</strong>:{" "}
            {LEGAL_CONFIG.legalEntityName} (
            {LEGAL_CONFIG.businessType})
          </li>
          <li>
            <strong className="text-twilight-ink">Registered address</strong>:{" "}
            {LEGAL_CONFIG.registeredAddress}
          </li>
          <li>
            <strong className="text-twilight-ink">Support</strong>:{" "}
            <a
              href={`mailto:${LEGAL_CONFIG.supportEmail}`}
              className="text-twilight-gold hover:underline"
            >
              {LEGAL_CONFIG.supportEmail}
            </a>{" "}
            · {LEGAL_CONFIG.supportHours}
          </li>
          <li>
            <strong className="text-twilight-ink">Website</strong>:{" "}
            {LEGAL_CONFIG.websiteUrl}
          </li>
        </ul>
      </LegalSection>
    </LegalPageLayout>
  );
}
