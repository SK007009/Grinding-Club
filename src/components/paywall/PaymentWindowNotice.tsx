import { FREE_PRO_UNTIL_LABEL } from "../../lib/paymentWindow";

/**
 * Shown in place of the plan cards while the payment window is under work.
 */
export function PaymentWindowNotice() {
  return (
    <section
      role="status"
      className="mx-auto max-w-2xl rounded-lg border border-twilight-gold/40 bg-twilight-gold/10 p-6 text-center"
    >
      <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-twilight-gold">
        Payments coming soon
      </p>
      <h2 className="mt-2 font-display text-xl font-semibold text-twilight-ink">
        Our payment window is under work
      </h2>
      <p className="mt-2 text-[13px] leading-6 text-twilight-body">
        All users get the free Pro tier until {FREE_PRO_UNTIL_LABEL}. No payment
        or card is needed.
      </p>
    </section>
  );
}
