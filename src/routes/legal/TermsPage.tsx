import { Link } from "react-router-dom";
import { LEGAL_CONFIG } from "../../lib/legalConfig";
import { LegalPageLayout, LegalSection } from "./LegalPageLayout";

const SECTIONS = [
  { id: "acceptance", label: "Acceptance of terms" },
  { id: "eligibility", label: "Eligibility" },
  { id: "accounts", label: "Accounts & licence" },
  { id: "plans", label: "Plans & entitlements" },
  { id: "uploads", label: "Your PDFs & IP" },
  { id: "accuracy", label: "Accuracy disclaimer" },
  { id: "termination", label: "Suspension & termination" },
  { id: "liability", label: "Limitation of liability" },
  { id: "law", label: "Governing law" },
];

export default function TermsPage() {
  return (
    <LegalPageLayout
      title="Terms of Service"
      intro={
        <p>
          These terms govern your use of Protests. By creating an account,
          taking a test or buying a plan, you agree to them. Read them with the{" "}
          <Link to="/privacy" className="text-twilight-gold hover:underline">
            privacy policy
          </Link>
          .
        </p>
      }
      sections={SECTIONS}
    >
      <LegalSection id="acceptance" title="1. Acceptance of terms">
        <p>
          Protests is operated by {LEGAL_CONFIG.legalEntityName} (
          {LEGAL_CONFIG.businessType}). If you do not agree to these terms, do
          not use the platform.
        </p>
        <p>
          We may update these terms. A material change is shown on this page
          with a new "last updated" date, and it applies from that date. A
          change never takes away a paid period you already bought.
        </p>
      </LegalSection>

      <LegalSection id="eligibility" title="2. Eligibility">
        <p>
          You must be at least 13 years old to create an account. If you are
          under 18, you may use Protests only with the consent of a parent
          or legal guardian, who accepts these terms on your behalf. A guardian
          is responsible for any payment made from their account or device.
        </p>
      </LegalSection>

      <LegalSection id="accounts" title="3. Accounts & single-user licence">
        <p>
          Keep your login secure and tell us at once if you suspect misuse. We
          grant you one personal, non-transferable, non-exclusive licence to use
          Protests for your own exam preparation. You must not:
        </p>
        <ul className="space-y-1.5">
          <li>share an account, or resell access to it;</li>
          <li>publish, resell or redistribute login credentials;</li>
          <li>
            scrape, crawl or bulk-download content with automated tools, or copy
            the question bank into another product;
          </li>
          <li>
            create multiple throwaway accounts to get around PDF-to-CBT limits,
            trial limits or other usage caps;
          </li>
          <li>reverse engineer, attack or overload the service or its APIs.</li>
        </ul>
        <p>
          We may apply fair-use rate limits and may suspend an account that
          breaks these rules.
        </p>
      </LegalSection>

      <LegalSection id="plans" title="4. Plans & entitlements">
        <p>
          Plans are one-time validity passes. Prices are in Indian Rupees (INR)
          and include applicable taxes unless stated otherwise.
        </p>
        <ul className="space-y-1.5">
          <li>
            <strong className="text-twilight-ink">Starter — ₹0</strong>: PYQ
            practice and local (browser-only) Mistakes Hub, with 3 PDF previews.
          </li>
          <li>
            <strong className="text-twilight-ink">Early Bird Pro</strong>: ₹299
            regular price, offered at ₹0 for a 14-day trial to new accounts.
            Includes 10 PDF-to-CBT imports and cloud sync. The account reverts
            to Starter when the trial ends.
          </li>
          <li>
            <strong className="text-twilight-ink">Early Bird Pro Plus</strong>:
            ₹499 regular price, offered at ₹99 while the Early Bird offer runs.
            Includes 30 PDF-to-CBT imports and cloud sync.
          </li>
          <li>
            <strong className="text-twilight-ink">Early Bird Ultra</strong>:
            ₹799 regular price, offered at ₹149 while the Early Bird offer runs.
            Includes unlimited PDF-to-CBT imports and cloud sync.
          </li>
        </ul>
        <p>
          Early-bird promotional prices may be revised for future purchases. A
          revision never changes a plan period you already paid for. PDF-to-CBT
          imports are counted per successful extraction; an unused allowance
          does not carry over to another plan period.
        </p>
        <p>
          Payments are handled by a third-party gateway. Refunds are covered by
          the{" "}
          <Link
            to="/refund-policy"
            className="text-twilight-gold hover:underline"
          >
            refund policy
          </Link>
          .
        </p>
      </LegalSection>

      <LegalSection id="uploads" title="5. Your PDFs & intellectual property">
        <p>
          When you upload a PDF, you confirm that you have the right to use it
          for your own practice. Do not upload material that you are not allowed
          to copy, or content that is unlawful, harmful or infringing.
        </p>
        <p>
          Protests does not claim ownership of the study material you
          upload. You keep your rights in it. We process it only to build your
          practice test and store it on your account, and we may delete it when
          you ask or when your account is closed. The platform itself — its
          interface, code, notes and original question content — stays our
          property and is licensed to you only as described above.
        </p>
      </LegalSection>

      <LegalSection id="accuracy" title="6. Accuracy & educational disclaimer">
        <p>
          Questions extracted from your PDF by AI are a study aid. They can
          contain errors, so check the LaTeX, options and answer key before you
          rely on them. Analytics, difficulty estimates and score trends are
          estimates from your own attempts.
        </p>
        <p>
          No rank, percentile or admission outcome is promised. Protests
          is not affiliated with the NTA or any government body, and it is not a
          substitute for official exam information.
        </p>
      </LegalSection>

      <LegalSection id="termination" title="7. Suspension & termination">
        <p>
          You may stop using the service at any time and ask us to delete your
          account. We may suspend or end access if you break these terms, if we
          must do so by law, or if the service is withdrawn. Where a suspension
          is our fault and not caused by misuse, we will refund the unused part
          of a paid plan at our discretion.
        </p>
      </LegalSection>

      <LegalSection id="liability" title="8. Limitation of liability">
        <p>
          The service is provided "as is". To the maximum extent allowed by law,
          we are not liable for indirect or consequential loss, lost data, lost
          study time or exam outcomes. Where liability cannot be excluded, our
          total liability for a claim is limited to the amount you paid us in
          the 3 months before the claim.
        </p>
        <p>
          Nothing here limits a right that Indian consumer law gives you and
          that cannot be waived.
        </p>
      </LegalSection>

      <LegalSection id="law" title="9. Governing law & jurisdiction">
        <p>
          These terms are governed by the laws of India. The courts at{" "}
          <strong className="text-twilight-ink">
            {LEGAL_CONFIG.governingJurisdiction}
          </strong>{" "}
          have exclusive jurisdiction over any dispute, subject to any mandatory
          consumer forum.
        </p>
        <p>
          Questions about these terms:{" "}
          <a
            href={`mailto:${LEGAL_CONFIG.supportEmail}`}
            className="text-twilight-gold hover:underline"
          >
            {LEGAL_CONFIG.supportEmail}
          </a>
          .
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
