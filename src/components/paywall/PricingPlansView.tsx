import {
  PRO_PDF_PARSE_LIMIT,
  PRO_PLUS_PDF_PARSE_LIMIT,
  PRO_TRIAL_DAYS,
} from "../../lib/supabase";
import type { PlanTier } from "../../lib/supabase";

interface TierFeatureSection {
  label: string;
  items: string[];
}

interface TierCard {
  id: PlanTier;
  name: string;
  badge?: string;
  regularPrice?: string;
  price: string;
  cadence: string;
  caption: string;
  sections: TierFeatureSection[];
  footnote?: string;
}

const TIERS: TierCard[] = [
  {
    id: "starter",
    name: "Starter",
    price: "₹0",
    cadence: "/ forever",
    caption: "No card required",
    sections: [
      {
        label: "Practice & Sync",
        items: ["Baseline PYQ practice", "Local Mistakes Hub (browser only)"],
      },
      { label: "PDF-to-CBT", items: ["3 PDF previews"] },
    ],
  },
  {
    id: "pro",
    name: "Pro",
    badge: "Early Bird Offer",
    regularPrice: "₹299",
    price: "₹0",
    cadence: `/ ${PRO_TRIAL_DAYS} days`,
    caption: `₹299 tier unlocked at ₹0 for ${PRO_TRIAL_DAYS} days when you sign up during the Early Bird offer.`,
    sections: [
      {
        label: "Practice & Sync",
        items: [
          "Full PYQ Bank & Analysis",
          "Supabase cloud sync (attempts, mistakes & revision notebooks)",
        ],
      },
      {
        label: "PDF-to-CBT",
        items: [`${PRO_PDF_PARSE_LIMIT} PDF-to-CBT imports`],
      },
    ],
    footnote: `Reverts cleanly to Starter after ${PRO_TRIAL_DAYS} days.`,
  },
  {
    id: "pro_plus",
    name: "Pro Plus",
    badge: "Early Bird Offer",
    regularPrice: "₹499",
    price: "₹99",
    cadence: "/ month",
    caption: "Early Bird price while the offer runs",
    sections: [
      {
        label: "Practice & Sync",
        items: [
          "Full PYQ Bank & deep Analysis",
          "Supabase cloud sync (attempts, mistakes & revision notebooks)",
        ],
      },
      {
        label: "PDF-to-CBT",
        items: [`${PRO_PLUS_PDF_PARSE_LIMIT} PDF-to-CBT imports`],
      },
    ],
  },
  {
    id: "ultra",
    name: "Ultra",
    badge: "Early Bird Offer",
    regularPrice: "₹799",
    price: "₹149",
    cadence: "/ month",
    caption: "Everything in Pro Plus, unlocked",
    sections: [
      {
        label: "Practice & Sync",
        items: [
          "Everything in Pro Plus",
          "Full cross-device attempt history",
        ],
      },
      { label: "PDF-to-CBT", items: ["Unlimited PDF-to-CBT imports"] },
    ],
  },
];

// Cards sit directly on the canvas: only a hairline border and a whisper of
// surface, so no second panel floats inside the full-page layout.
const CARD_BASE =
  "relative flex h-full flex-col rounded-lg border p-6 transition-colors";
const CARD_CURRENT = "border-twilight-gold/70 bg-twilight-gold/10";
const CARD_HIGHLIGHT = "border-twilight-gold/50 bg-twilight-surface/40";
const CARD_PLAIN = "border-twilight-line/70 bg-twilight-surface/25";

const PRIMARY_BUTTON =
  "cbt-btn w-full justify-center border-twilight-gold bg-twilight-gold text-twilight-bg hover:bg-twilight-gold-hover disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON =
  "cbt-btn-secondary w-full justify-center disabled:cursor-not-allowed disabled:opacity-60";

function cardClasses(isCurrent: boolean, isHighlight: boolean): string {
  if (isCurrent) return `${CARD_BASE} ${CARD_CURRENT}`;
  if (isHighlight) return `${CARD_BASE} ${CARD_HIGHLIGHT}`;
  return `${CARD_BASE} ${CARD_PLAIN}`;
}

export function planActionLabel(tier: PlanTier, id: PlanTier): string {
  if (tier === id) return "Current plan";
  if (id === "starter") return "Free tier";
  if (id === "pro") return "Upgrade to Pro";
  if (id === "pro_plus") return "Upgrade to Pro Plus";
  return "Upgrade to Ultra";
}

export interface PricingPlansViewProps {
  /** The viewer's effective tier; drives "Current plan" and the highlight. */
  tier: PlanTier;
  highlightTier?: PlanTier | null;
  /** Days left in an active Pro trial, shown on the current Pro card. */
  trialDays?: number;
  busy?: boolean;
  onSelect: (id: PlanTier) => void;
}

/**
 * The single source of truth for the four-tier Early Bird pricing grid. Both
 * the paywall modal and the public `/pricing` page render this view, so the
 * prices can never drift apart.
 */
export function PricingPlansView({
  tier,
  highlightTier = null,
  trialDays = 0,
  busy = false,
  onSelect,
}: PricingPlansViewProps) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
      {TIERS.map((item) => {
        const isCurrent = tier === item.id;
        const isHighlight = highlightTier === item.id;
        const label = planActionLabel(tier, item.id);
        const disabled = busy || isCurrent || item.id === "starter";
        const primary = !disabled && (item.id === "pro" || isHighlight);

        return (
          <div
            key={item.id}
            data-tier={item.id}
            data-current={isCurrent ? "true" : "false"}
            data-highlight={isHighlight ? "true" : "false"}
            className={cardClasses(isCurrent, isHighlight)}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-display text-[15px] font-semibold text-twilight-ink">
                {item.name}
              </p>
              {isCurrent && (
                <span className="rounded-full border border-twilight-gold/40 bg-twilight-gold/10 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.1em] text-twilight-gold">
                  Your plan
                </span>
              )}
            </div>

            {item.badge && (
              <span className="mt-3 w-fit rounded-full border border-twilight-gold/40 bg-twilight-gold/10 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.1em] text-twilight-gold">
                {item.badge}
              </span>
            )}

            <div className="mt-4 flex items-baseline gap-2">
              {item.regularPrice && (
                <span className="text-[15px] font-medium text-twilight-faint line-through">
                  {item.regularPrice}
                </span>
              )}
              <span className="font-display text-[34px] font-bold leading-none tracking-tight text-twilight-ink">
                {item.price}
              </span>
              <span className="text-[12px] text-twilight-muted">
                {item.cadence}
              </span>
            </div>
            <p className="mt-2 min-h-8 text-[11.5px] leading-4 text-twilight-muted">
              {isCurrent && item.id === "pro" && trialDays > 0
                ? `${trialDays} day${trialDays === 1 ? "" : "s"} left`
                : item.caption}
            </p>

            <button
              type="button"
              onClick={() => onSelect(item.id)}
              disabled={disabled}
              className={`mt-4 ${primary ? PRIMARY_BUTTON : SECONDARY_BUTTON}`}
            >
              {label}
            </button>

            <div className="mt-6 border-t border-twilight-line/70" />

            <div className="mt-5 flex flex-1 flex-col gap-5">
              {item.sections.map((section) => (
                <div key={section.label}>
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-twilight-faint">
                    {section.label}
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {section.items.map((feature) => (
                      <li
                        key={feature}
                        className="flex gap-2 text-[12px] leading-5 text-twilight-body"
                      >
                        <span
                          aria-hidden
                          className="mt-0.5 shrink-0 text-twilight-gold"
                        >
                          ✓
                        </span>
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            {item.footnote && (
              <p className="mt-5 text-[11px] leading-4 text-twilight-faint">
                {item.footnote}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
