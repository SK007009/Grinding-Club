/**
 * Central merchant / policy metadata.
 *
 * Edit the values here, in one place, before Razorpay KYC submission. Every
 * policy page and the site footer read from this object, so no page can drift
 * from the registered business details.
 */
export interface LegalConfig {
  brandName: string;
  /** Registered operator shown to the payment gateway and on every policy. */
  legalEntityName: string;
  businessType: string;
  websiteUrl: string;
  supportEmail: string;
  grievanceOfficerName: string;
  grievanceEmail: string;
  supportPhone: string;
  supportHours: string;
  registeredAddress: string;
  governingJurisdiction: string;
  lastUpdated: string;
}

export const LEGAL_CONFIG: LegalConfig = {
  brandName: "Protests",
  // TODO(pre-launch): replace with the registered proprietorship / company
  // name that matches the bank account and PAN submitted to Razorpay.
  legalEntityName: "Satyam Kumar",
  businessType: "Sole Proprietorship / Independent EdTech Platform",
  websiteUrl: "https://protests.in",
  supportEmail: "support@protests.in",
  grievanceOfficerName: "Satyam Kumar",
  grievanceEmail: "support@protests.in",
  supportPhone: "+91-9117590976",
  supportHours: "Monday to Saturday, 10:00 AM – 6:00 PM IST",
  registeredAddress:
    "C/o Anil Kumar, Near Patna Central School, New Jaganpura, East Jaganpura, Patna",
  governingJurisdiction: "Patna, Bihar, India",
  lastUpdated: "December 2026",
};

/** The public origin, with the configured site URL as the fallback. */
export function legalSiteOrigin(): string {
  try {
    if (typeof window !== "undefined" && window.location?.origin) {
      return window.location.origin;
    }
  } catch {
    // A blocked location object must never break a public page.
  }
  return LEGAL_CONFIG.websiteUrl;
}
