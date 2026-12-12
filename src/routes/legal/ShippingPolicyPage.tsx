import { Link } from "react-router-dom";
import { LEGAL_CONFIG } from "../../lib/legalConfig";
import {
  LegalList,
  LegalNote,
  LegalPageLayout,
  LegalSection,
} from "./LegalPageLayout";

const SECTIONS = [
  { id: "digital-only", label: "Digital-only platform" },
  { id: "delivery", label: "Digital delivery timeline" },
  { id: "delayed", label: "Delayed activation" },
  { id: "contact", label: "Need help?" },
];

export default function ShippingPolicyPage() {
  return (
    <LegalPageLayout
      title="Shipping Policy"
      intro={
        <p>
          Protests is online software. Nothing is posted or couriered, so
          this page explains how digital access is delivered.
        </p>
      }
      sections={SECTIONS}
    >
      <LegalSection id="digital-only" title="1. Digital-only platform">
        <LegalNote>
          Protests is a 100% digital online educational software platform
          (SaaS). There are no physical books, kits, printed papers or goods, so
          no shipment is created. Shipping charges are ₹0.
        </LegalNote>
        <p>
          You do not need to give a delivery address to buy a plan. All access
          is tied to your registered account and works on any supported browser.
        </p>
      </LegalSection>

      <LegalSection id="delivery" title="2. Digital delivery timeline">
        <p>
          Paid tier entitlements (Pro Plus and Ultra) are delivered
          electronically and activated immediately after payment confirmation.
          In normal conditions this takes seconds. If the payment gateway is slow
          to settle, activation completes within 15 minutes.
        </p>
        <LegalList
          items={[
            "Access appears on the same registered account used at checkout.",
            "No activation code, courier tracking number or postal delivery applies.",
            "A receipt and payment reference come from the payment gateway by email.",
          ]}
        />
      </LegalSection>

      <LegalSection id="delayed" title="3. Delayed activation">
        <p>
          If your plan does not show within 15 minutes, try these steps first:
        </p>
        <LegalList
          items={[
            "refresh the page;",
            "sign out and sign back in;",
            "open the pricing page and check the plan shown on your account.",
          ]}
        />
        <p>
          If access still does not appear, email{" "}
          <a
            href={`mailto:${LEGAL_CONFIG.supportEmail}`}
            className="text-twilight-gold hover:underline"
          >
            {LEGAL_CONFIG.supportEmail}
          </a>{" "}
          with your registered email address and Razorpay Payment/Order ID. We
          activate the plan manually within 24 hours. Do not pay again.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="4. Need help?">
        <p>
          Support hours: {LEGAL_CONFIG.supportHours}. Refund rules are on the{" "}
          <Link
            to="/refund-policy"
            className="text-twilight-gold hover:underline"
          >
            refund policy
          </Link>{" "}
          page, and other contact options are on the{" "}
          <Link to="/contact" className="text-twilight-gold hover:underline">
            contact
          </Link>{" "}
          page.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
