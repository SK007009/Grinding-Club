import { useEffect, useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/**
 * Keeps scroll position per history entry.
 *
 * - A new page opens at the top.
 * - Back and forward restore the offset the reader left at.
 * - The CBT runner (/test/* and reattempt) manages its own scrolling and is
 *   never touched, so answering questions is not disrupted.
 */
const STORAGE_KEY = "jee-route-scroll";
const MAX_ENTRIES = 40;

type ScrollMap = Record<string, number>;

function isExamRoute(pathname: string): boolean {
  return pathname.startsWith("/test/") || pathname.endsWith("/reattempt");
}

function readMap(): ScrollMap {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as ScrollMap)
      : {};
  } catch {
    return {};
  }
}

function writeMap(map: ScrollMap) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage can be blocked; scroll restoration then simply does nothing.
  }
}

// jsdom (tests) flags scrollTo as not implemented, so only set the offset there.
function isJsdom(): boolean {
  return typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
}

function jumpTo(top: number) {
  if (typeof document === "undefined") return;
  if (isJsdom() || !("scrollBehavior" in document.documentElement.style)) {
    document.documentElement.scrollTop = top;
    if (document.body) document.body.scrollTop = top;
    return;
  }
  try {
    window.scrollTo({ top, left: 0, behavior: "instant" as ScrollBehavior });
  } catch {
    window.scrollTo(0, top);
  }
}

export function ScrollManager() {
  const location = useLocation();
  const navigationType = useNavigationType();

  // Save the offset for the current history entry as the reader scrolls.
  useEffect(() => {
    if (isExamRoute(location.pathname)) return;
    const key = location.key;
    if (!key) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const map = readMap();
        map[key] = window.scrollY;
        const keys = Object.keys(map);
        if (keys.length > MAX_ENTRIES) delete map[keys[0]];
        writeMap(map);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [location.key, location.pathname]);

  // New pages start at the top; back/forward restore the saved offset.
  useLayoutEffect(() => {
    if (isExamRoute(location.pathname)) return;
    if (location.hash) return; // In-page anchors keep the browser behaviour.

    if (navigationType === "POP") {
      const saved = readMap()[location.key];
      const target =
        typeof saved === "number" && Number.isFinite(saved) && saved > 0
          ? saved
          : 0;
      jumpTo(target);
      if (target === 0) return;
      // Lazy route chunks can finish after the first paint; retry once.
      const retry = window.setTimeout(() => {
        if (Math.abs(window.scrollY - target) > 2) jumpTo(target);
      }, 150);
      return () => window.clearTimeout(retry);
    }

    jumpTo(0);
  }, [location.key, location.pathname, location.hash, navigationType]);

  return null;
}
