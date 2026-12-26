import { Link } from "react-router-dom";
import { LEGAL_CONFIG } from "../../lib/legalConfig";
import {
  LegalList,
  LegalNote,
  LegalPageLayout,
  LegalSection,
} from "./LegalPageLayout";

const SECTIONS = [
  { id: "collect", label: "Information we collect" },
  { id: "payments", label: "Payment data" },
  { id: "processors", label: "Third-party processors" },
  { id: "storage", label: "Cookies & local storage" },
  { id: "retention", label: "Retention & your rights" },
  { id: "deletion", label: "Account & data deletion" },
  { id: "grievance", label: "Grievance officer" },
];

export default function PrivacyPage() {
  return (
    <LegalPageLayout
      title="Privacy Policy"
      intro={
        <p>
          This policy explains what Protests collects, why it collects it
          and the control you have. It follows India's Digital Personal Data
          Protection Act (DPDP) principles and the IT Intermediary Guidelines.
        </p>
      }
      sections={SECTIONS}
    >
      <LegalSection id="collect" title="1. Information we collect">
        <LegalList
          items={[
            <>
              <strong className="text-twilight-ink">Account details</strong>:
              email address and display name, created with email and password or
              with Google sign-in through Supabase Auth.
            </>,
            <>
              <strong className="text-twilight-ink">Academic usage data</strong>:
              test attempts, answers, accuracy and time analytics, mistakes and
              revision notebooks, saved custom papers.
            </>,
            <>
              <strong className="text-twilight-ink">Uploaded PDFs</strong>:
              question papers you submit to the PDF-to-CBT pipeline, including
              the page images used for extraction.
            </>,
            <>
              <strong className="text-twilight-ink">Support reports</strong>:
              the message and optional reply email you submit, the page path,
              and any paper and question reference shown in the report form.
              If signed in, your account ID and plan are also recorded.
            </>,
            <>
              <strong className="text-twilight-ink">
                Device preferences
              </strong>
              : theme choice and guest attempts or mistakes kept in browser
              localStorage and sessionStorage.
            </>,
          ]}
        />
        <p>
          We do not ask for your address, exam roll number, Aadhaar or any
          sensitive identity document to use the platform.
        </p>
      </LegalSection>

      <LegalSection id="payments" title="2. Payment data">
        <LegalNote>
          All payments are processed securely by an RBI-regulated third-party
          payment gateway such as Razorpay. Protests does not store card
          numbers, CVV codes, UPI PINs or netbanking passwords.
        </LegalNote>
        <p>
          We receive and store only the payment and order reference IDs, the
          plan bought, the amount and the date. We use them to activate your
          plan, answer support queries and meet accounting duties. Your card and
          UPI details go directly to the gateway and are handled under its own
          privacy policy.
        </p>
      </LegalSection>

      <LegalSection id="processors" title="3. Third-party processors">
        <p>We share the minimum data needed with these service providers:</p>
        <LegalList
          items={[
            <>
              <strong className="text-twilight-ink">Supabase</strong> — account
              authentication and database storage.
            </>,
            <>
              <strong className="text-twilight-ink">Vercel</strong> — website
              hosting and serverless APIs.
            </>,
            <>
              <strong className="text-twilight-ink">
                AI extraction providers (Google Gemini, Groq)
              </strong>{" "}
              — used only to turn your submitted PDF page images into CBT
              questions.
            </>,
            <>
              <strong className="text-twilight-ink">Payment gateway</strong> —
              to take a payment and send us the activation result.
            </>,
          ]}
        />
        <p>
          We do not sell your data, and we do not share it with advertisers.
        </p>
      </LegalSection>

      <LegalSection id="storage" title="4. Cookies & local storage">
        <p>
          Protests uses no advertising cookies. Essential browser storage
          keeps your theme, a guest session's attempts and mistakes, and small
          cached preferences. Clearing site data signs you out of local state but
          does not delete attempts already synced to your account.
        </p>
      </LegalSection>

      <LegalSection id="retention" title="5. Retaining and using your data">
        <p>
          We keep account and practice data while your account is active, so
          your history and analytics keep working. Uploaded PDFs are kept only
          as long as you keep the papers they produced. We keep payment records
          for the period tax and accounting law requires.
        </p>
        <p>You can ask us to:</p>
        <LegalList
          items={[
            "see a copy of the personal data we hold about you;",
            "correct data that is wrong;",
            "export your attempts and mistakes;",
            "delete your account and its data;",
            "withdraw consent for optional processing.",
          ]}
        />
      </LegalSection>

      <LegalSection id="deletion" title="6. Account & data deletion">
        <p>
          To export or delete your data, email{" "}
          <a
            href={`mailto:${LEGAL_CONFIG.supportEmail}`}
            className="text-twilight-gold hover:underline"
          >
            {LEGAL_CONFIG.supportEmail}
          </a>{" "}
          from your registered address with the subject "Data request". We
          confirm the request, then complete it within 7–14 business days. Data
          we must keep for tax or legal reasons is retained for that period only.
        </p>
        <p>
          You can also delete individual saved papers and mistakes inside the
          app at any time. See the{" "}
          <Link to="/terms" className="text-twilight-gold hover:underline">
            terms of service
          </Link>{" "}
          for account rules.
        </p>
      </LegalSection>

      <LegalSection id="grievance" title="7. Grievance officer">
        <p>
          Complaints about personal data are handled by the Grievance Officer
          under India's IT Intermediary Guidelines and DPDP principles. We
          acknowledge a complaint within 48 hours and resolve it within 15 days.
        </p>
        <ul className="space-y-1.5">
          <li>
            <strong className="text-twilight-ink">Name</strong>:{" "}
            {LEGAL_CONFIG.grievanceOfficerName}
          </li>
          <li>
            <strong className="text-twilight-ink">Email</strong>:{" "}
            <a
              href={`mailto:${LEGAL_CONFIG.grievanceEmail}`}
              className="text-twilight-gold hover:underline"
            >
              {LEGAL_CONFIG.grievanceEmail}
            </a>
          </li>
          <li>
            <strong className="text-twilight-ink">Address</strong>:{" "}
            {LEGAL_CONFIG.registeredAddress}
          </li>
        </ul>
        <p>
          The data controller is {LEGAL_CONFIG.legalEntityName} (
          {LEGAL_CONFIG.businessType}).
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
