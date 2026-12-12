import { LEGAL_CONFIG } from "../../lib/legalConfig";
import {
  LegalNote,
  LegalPageLayout,
  LegalSection,
} from "./LegalPageLayout";

const SECTIONS = [
  { id: "billing", label: "Billing & activation help" },
  { id: "support", label: "Student support" },
  { id: "grievance", label: "Grievance officer" },
  { id: "operator", label: "Operator details" },
];

export default function ContactPage() {
  return (
    <LegalPageLayout
      title="Contact us"
      intro={
        <p>
          Questions about a plan, a payment or your practice data? Email us and
          include your registered email address so we can find your account
          quickly.
        </p>
      }
      sections={SECTIONS}
    >
      <LegalSection id="billing" title="Billing & activation help">
        <LegalNote>
          If money was debited from your bank/UPI but your plan did not
          activate, do not pay again — email us with your registered email
          address and Razorpay Payment/Order ID and we will activate your plan
          or initiate a refund.
        </LegalNote>
        <p>
          Send payment queries to{" "}
          <a
            href={`mailto:${LEGAL_CONFIG.supportEmail}`}
            className="text-twilight-gold hover:underline"
          >
            {LEGAL_CONFIG.supportEmail}
          </a>{" "}
          with the transaction date, amount and Payment/Order ID. Refund rules
          are on the{" "}
          <a href="/refund-policy" className="text-twilight-gold hover:underline">
            refund policy
          </a>{" "}
          page.
        </p>
      </LegalSection>

      <LegalSection id="support" title="Student support">
        <ul className="space-y-1.5">
          <li>
            <strong className="text-twilight-ink">Email</strong>:{" "}
            <a
              href={`mailto:${LEGAL_CONFIG.supportEmail}`}
              className="text-twilight-gold hover:underline"
            >
              {LEGAL_CONFIG.supportEmail}
            </a>
          </li>
          <li>
            <strong className="text-twilight-ink">Phone</strong>:{" "}
            <a
              href={`tel:${LEGAL_CONFIG.supportPhone.replace(/[^+\d]/g, "")}`}
              className="text-twilight-gold hover:underline"
            >
              {LEGAL_CONFIG.supportPhone}
            </a>
          </li>
          <li>
            <strong className="text-twilight-ink">Hours</strong>:{" "}
            {LEGAL_CONFIG.supportHours}
          </li>
          <li>
            <strong className="text-twilight-ink">Response time</strong>: we
            answer most emails within two business days.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="grievance" title="Grievance officer">
        <p>
          For a complaint about content, a payment, or the handling of your
          personal data, write to the Grievance Officer. We acknowledge
          complaints within 48 hours and resolve them within 15 days.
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
            <strong className="text-twilight-ink">Phone</strong>:{" "}
            {LEGAL_CONFIG.supportPhone}
          </li>
          <li>
            <strong className="text-twilight-ink">Address</strong>:{" "}
            {LEGAL_CONFIG.registeredAddress}
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="operator" title="Operator details">
        <ul className="space-y-1.5">
          <li>
            <strong className="text-twilight-ink">Brand</strong>:{" "}
            {LEGAL_CONFIG.brandName}
          </li>
          <li>
            <strong className="text-twilight-ink">Legal entity</strong>:{" "}
            {LEGAL_CONFIG.legalEntityName}
          </li>
          <li>
            <strong className="text-twilight-ink">Business type</strong>:{" "}
            {LEGAL_CONFIG.businessType}
          </li>
          <li>
            <strong className="text-twilight-ink">Registered address</strong>:{" "}
            {LEGAL_CONFIG.registeredAddress}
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
