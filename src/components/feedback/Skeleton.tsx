/**
 * Skeleton loaders that mirror the final layout, so content swaps in without
 * a jump. The global reduced-motion rule stops the pulse animation.
 */
export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`block animate-pulse rounded bg-twilight-sunken ${className}`}
    />
  );
}

/** Route-level suspense fallback: header, title, then paper-card rows. */
export function PageSkeleton({ label = "Loading page…" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="min-h-screen bg-twilight-bg px-5 py-8 text-twilight-ink"
    >
      <span className="sr-only">{label}</span>
      <div className="mx-auto w-full max-w-[1200px]">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-3 h-8 w-3/4 max-w-md" />
        <Skeleton className="mt-3 h-4 w-1/2 max-w-sm" />
        <div className="mt-8 flex flex-wrap gap-3">
          <Skeleton className="h-11 w-full sm:w-72" />
          <Skeleton className="h-11 w-32" />
        </div>
        <div className="mt-6 space-y-2">
          <CardRowSkeleton />
          <CardRowSkeleton />
          <CardRowSkeleton />
          <CardRowSkeleton />
        </div>
      </div>
    </div>
  );
}

/** A single paper-card shaped row, used in lists and page fallbacks. */
export function CardRowSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`glass-card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
        compact ? "sm:p-3" : ""
      }`}
    >
      <div className="min-w-0 flex-1">
        <Skeleton className="h-4 w-1/2 max-w-xs" />
        <Skeleton className="mt-3 h-3 w-2/3 max-w-sm" />
      </div>
      <Skeleton className="h-10 w-28 shrink-0 rounded-md" />
    </div>
  );
}

/** Reserved block for chart and summary panels. */
export function PanelSkeleton({ className = "h-40" }: { className?: string }) {
  return (
    <div className="glass-card p-5">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-5 w-1/3 max-w-[200px]" />
      <Skeleton className={`mt-4 w-full ${className}`} />
    </div>
  );
}
