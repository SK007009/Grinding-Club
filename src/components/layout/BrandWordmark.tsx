interface BrandWordmarkProps {
  /** Extra type classes (size, tracking, casing); colours stay in the wordmark. */
  className?: string;
  /** Force white `tests` on an always-dark surface that ignores the theme. */
  onDark?: boolean;
}

/**
 * The single brand mark: "Pro" in the Twilight gold accent and "tests" in the
 * theme ink (crisp white in Dark Mode, deep slate in Light Mode). The wrapper
 * carries `aria-label="Protests"` and the two spans are hidden from assistive
 * tech, so the name is announced once, as one word.
 */
export function BrandWordmark({
  className = "",
  onDark = false,
}: BrandWordmarkProps) {
  return (
    <span
      role="img"
      aria-label="Protests"
      className={`inline-flex items-baseline whitespace-nowrap font-bold leading-none ${className}`}
    >
      <span aria-hidden className="text-twilight-gold">
        Pro
      </span>
      <span
        aria-hidden
        className={onDark ? "text-white" : "text-twilight-ink"}
      >
        tests
      </span>
    </span>
  );
}
