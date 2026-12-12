import { Link } from "react-router-dom";
import { LEGAL_CONFIG } from "../../lib/legalConfig";
import {
  LegalList,
  LegalNote,
  LegalPageLayout,
  LegalSection,
} from "./LegalPageLayout";

const SECTIONS = [
  { id: "policy", label: "Digital access policy" },
  { id: "exceptions", label: "When refunds are granted" },
  { id: "request", label: "How to request a refund" },
  { id: "timeline", label: "Refund timeline" },
  { id: "cancellation", label: "Cancellation" },
];

export default function RefundPolicyPage() {
  return (
    <LegalPageLayout
      title="Refund Policy"
      intro={
        <p>
          Protests sells digital access only. This page explains when a
          paid plan is refundable and how to raise a request.
        </p>
      }
      sections={SECTIONS}
    >
      <LegalSection id="policy" title="1. Digital access is non-refundable">
        <LegalNote>
          Paid plans (Pro Plus and Ultra) unlock instant digital access, cloud
          sync and AI PDF-to-CBT compute capacity. Every user can try Starter
          (₹0) and the 14-day Early Bird Pro tier (₹0) before paying. For that
          reason all paid plan purchases, including Early Bird offer plans, are
          non-refundable and non-transferable once activated.
        </LegalNote>
        <p>
          A plan is "activated" as soon as it is credited to your account. We do
          not refund a plan because you used it less than expected, because your
          exam date changed, or because you changed your mind after using the
          paid features.
        </p>
      </LegalSection>

      <LegalSection id="exceptions" title="2. When refunds are granted">
        <p>We do refund in these cases:</p>
        <LegalList
          items={[
            <>
              <strong className="text-twilight-ink">
                Duplicate payment
              </strong>{" "}
              — the same plan is charged twice, or a double debit occurs for one
              order.
            </>,
            <>
              <strong className="text-twilight-ink">
                Debited but not activated
              </strong>{" "}
              — money left your bank or UPI account, the plan did not activate,
              and we cannot fix the activation within 48 hours.
            </>,
            <>
              <strong className="text-twilight-ink">
                Wrong plan bought by mistake
              </strong>{" "}
              — reported within 24 hours of payment, with zero paid-tier
              PDF-to-CBT imports and no paid feature used. You may get a plan
              switch or a refund, at our review.
            </>,
          ]}
        />
        <p>
          Approved cases are paid back to the original payment method. A plan
          switch may replace a refund where both sides agree.
        </p>
      </LegalSection>

      <LegalSection id="request" title="3. How to request a refund">
        <p>
          Email{" "}
          <a
            href={`mailto:${LEGAL_CONFIG.supportEmail}`}
            className="text-twilight-gold hover:underline"
          >
            {LEGAL_CONFIG.supportEmail}
          </a>{" "}
          within 7 days of the transaction. Include:
        </p>
        <LegalList
          items={[
            "your registered email address;",
            "the transaction date and amount;",
            "the Razorpay Payment ID and Order ID;",
            "a short note on why you are asking.",
          ]}
        />
        <p>
          If your plan did not activate, do not pay again. Send the details and
          we will activate the plan or start the refund.
        </p>
      </LegalSection>

      <LegalSection id="timeline" title="4. Refund timeline">
        <p>
          We review a request and reply within 2 business days. An approved
          refund is credited to the original payment method within 5–7 business
          days. Your bank or UPI provider may take a little longer to show the
          credit, and we cannot control that settlement time.
        </p>
        <p>
          The gateway may deduct its own charges where the rules allow it. We
          tell you the exact amount before we approve a refund.
        </p>
      </LegalSection>

      <LegalSection id="cancellation" title="5. Cancellation">
        <p>
          Plans are one-time validity passes. There is no automatic renewal and
          no surprise auto-debit. If recurring subscriptions are introduced
          later, you may cancel before the next billing date and keep access
          until the end of the period you paid for.
        </p>
        <p>
          Questions about a charge: see{" "}
          <Link to="/contact" className="text-twilight-gold hover:underline">
            contact
          </Link>{" "}
          or read the{" "}
          <Link to="/terms" className="text-twilight-gold hover:underline">
            terms of service
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
