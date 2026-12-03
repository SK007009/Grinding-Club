import { useTheme } from "../../context/ThemeContext";

/**
 * Sun / Moon pill. Sits in the top navbar of every non-exam page; a single
 * click flips the global theme (never the isolated NTA CBT runner).
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === "light";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isLight}
      aria-label={isLight ? "Switch to dark mode" : "Switch to light mode"}
      title={isLight ? "Switch to dark mode" : "Switch to light mode"}
      onClick={toggleTheme}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border border-twilight-line bg-twilight-surface/60 p-0.5 transition-colors hover:border-twilight-gold/50 ${className}`}
    >
      <span
        className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
          isLight
            ? "text-twilight-muted"
            : "bg-twilight-gold/20 text-twilight-gold"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden
          className="h-3.5 w-3.5 fill-none stroke-current"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
        </svg>
      </span>
      <span
        className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
          isLight
            ? "bg-twilight-gold/20 text-twilight-gold"
            : "text-twilight-muted"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden
          className="h-3.5 w-3.5 fill-none stroke-current"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
        </svg>
      </span>
    </button>
  );
}
