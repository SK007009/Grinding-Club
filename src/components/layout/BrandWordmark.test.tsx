import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { BrandWordmark } from "./BrandWordmark";

// Every non-test source file plus the HTML shell, as raw text. Used to guard
// against a legacy brand string leaking back into a user-facing surface.
const SOURCE_FILES = import.meta.glob(
  ["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}"],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

let indexHtml = "";
try {
  indexHtml = (await import("/index.html?raw")).default as string;
} catch {
  indexHtml = "";
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

describe("BrandWordmark", () => {
  it("renders Pro and tests as one accessible word", () => {
    const { container } = render(<BrandWordmark />);
    const mark = screen.getByLabelText("Protests");

    expect(mark.getAttribute("role")).toBe("img");
    expect(container.textContent).toBe("Protests");
    expect(mark.textContent).toBe("Protests");
  });

  it("splits the word into a gold Pro and a theme-ink tests", () => {
    render(<BrandWordmark />);
    const mark = screen.getByLabelText("Protests");
    const spans = Array.from(mark.querySelectorAll("span"));

    expect(spans).toHaveLength(2);
    expect(spans[0].textContent).toBe("Pro");
    expect(spans[0].className).toContain("text-twilight-gold");
    expect(spans[1].textContent).toBe("tests");
    expect(spans[1].className).toContain("text-twilight-ink");
    expect(spans[1].className).not.toContain("text-twilight-gold");
  });

  it("forces white tests on an always-dark surface", () => {
    render(<BrandWordmark onDark />);
    const mark = screen.getByLabelText("Protests");
    const spans = Array.from(mark.querySelectorAll("span"));

    expect(spans[0].className).toContain("text-twilight-gold");
    expect(spans[1].className).toContain("text-white");
  });

  it("passes caller type classes to the wrapper", () => {
    render(<BrandWordmark className="text-[14px] uppercase" />);
    const mark = screen.getByLabelText("Protests");
    expect(mark.className).toContain("text-[14px]");
    expect(mark.className).toContain("uppercase");
  });

  it("uses theme tokens only", () => {
    const { container } = render(<BrandWordmark />);
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{6}/i);
  });
});

describe("legacy brand guard", () => {
  const LEGACY = /grinder/i;

  it("index.html carries the Protests brand only", () => {
    expect(indexHtml).not.toBe("");
    expect(indexHtml).toContain("<title>Protests</title>");
    expect(indexHtml).not.toMatch(LEGACY);
    expect(indexHtml).not.toMatch(/grinders\.club|grindersclub\.in/i);
  });

  it("no user-facing source file keeps a legacy brand string", () => {
    const offenders = Object.entries(SOURCE_FILES)
      .filter(([, text]) => LEGACY.test(text))
      .map(([file]) => file);

    expect(offenders).toEqual([]);
  });

  it("scans a realistic number of source files", () => {
    expect(Object.keys(SOURCE_FILES).length).toBeGreaterThan(40);
  });
});
