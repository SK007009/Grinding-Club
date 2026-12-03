/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Twilight Horizon — channel tokens flip with `data-theme` on <html>.
        // Dark Mode = the original palette; Light Mode = Sky Blue (see index.css).
        // Never read these inside .nta-exam-scope: the exam shell is hard-coded.
        twilight: {
          bg: "rgb(var(--tw-bg) / <alpha-value>)",
          obsidian: "rgb(var(--tw-obsidian) / <alpha-value>)",
          surface: "rgb(var(--tw-surface) / <alpha-value>)",
          sunken: "rgb(var(--tw-sunken) / <alpha-value>)",
          line: "rgb(var(--tw-line))",
          edge: "rgb(var(--tw-edge))",
          ink: "rgb(var(--tw-ink) / <alpha-value>)",
          body: "rgb(var(--tw-body) / <alpha-value>)",
          muted: "rgb(var(--tw-muted) / <alpha-value>)",
          faint: "rgb(var(--tw-faint) / <alpha-value>)",
          gold: "rgb(var(--tw-gold) / <alpha-value>)",
          "gold-hover": "rgb(var(--tw-gold-hover) / <alpha-value>)",
        },
        // NTA exam chrome — isolated to the CBT runner.
        nta: {
          navy: "#12294a",
          bar: "#1b3a63",
          accent: "#0b6fc2",
          canvas: "#f4f6f9",
          line: "#c8d2e0",
        },
        state: {
          answered: "#4CAF50",
          "not-answered": "#E53935",
          visited: "#E0E0E0",
          marked: "#673AB7",
        },
      },
      fontFamily: {
        sans: ["Plus Jakarta Sans", "Outfit", "Inter", "system-ui", "sans-serif"],
        display: ["Outfit", "Plus Jakarta Sans", "system-ui", "sans-serif"],
        mono: ["Consolas", "SFMono-Regular", "ui-monospace", "monospace"],
      },
      boxShadow: {
        cbt: "0 1px 2px rgba(16, 24, 40, 0.06), 0 1px 3px rgba(16, 24, 40, 0.10)",
        twilight: "0 40px 120px -48px rgba(0, 0, 0, 0.9)",
      },
    },
  },
  plugins: [],
};
