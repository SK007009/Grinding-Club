/**
 * Payments are not open yet. While the payment window is under work, the
 * pricing plans stay hidden and users see a notice that the Pro tier is free
 * until the deadline. The check reads the current date on every call, so the
 * notice disappears and the plans show again once the date passes.
 */
export const FREE_PRO_UNTIL_LABEL = "16 February 2027";

/**
 * First moment the payment window is treated as open: 00:00 local time on
 * 17 February 2027 in India (after the end of 16 February 2027 IST).
 */
export function paymentWindowOpensAt(): Date {
  return new Date("2027-02-16T18:30:00.000Z");
}

/** True while the payment window is still under work. */
export function isPaymentWindowClosed(nowMs: number = Date.now()): boolean {
  return nowMs < paymentWindowOpensAt().getTime();
}
