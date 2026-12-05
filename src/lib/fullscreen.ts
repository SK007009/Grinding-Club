type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenDocument = Document & {
  webkitExitFullscreen?: () => Promise<void> | void;
  mozCancelFullScreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
};

/** True when any vendor flavour of the Fullscreen API is active. */
export function isFullscreen(): boolean {
  if (typeof document === "undefined") return false;
  const doc = document as FullscreenDocument;
  return Boolean(
    doc.fullscreenElement ||
      doc.webkitFullscreenElement ||
      doc.mozFullScreenElement ||
      doc.msFullscreenElement,
  );
}

/**
 * Enter full screen. Must be called from a user gesture (click/keydown);
 * a refused or unsupported request is swallowed, never thrown.
 */
export async function enterFullscreen(): Promise<void> {
  if (typeof document === "undefined" || isFullscreen()) return;

  const element = document.documentElement as FullscreenElement;
  try {
    if (element.requestFullscreen) {
      await element.requestFullscreen();
    } else if (element.webkitRequestFullscreen) {
      await Promise.resolve(element.webkitRequestFullscreen());
    } else if (element.mozRequestFullScreen) {
      await Promise.resolve(element.mozRequestFullScreen());
    } else if (element.msRequestFullscreen) {
      await Promise.resolve(element.msRequestFullscreen());
    }
  } catch {
    // Browsers may block it (iframe, permissions, gesture already spent).
  }
}

/** Exit full screen safely, even if the document was never full screen. */
export async function exitFullscreen(): Promise<void> {
  if (typeof document === "undefined" || !isFullscreen()) return;

  const doc = document as FullscreenDocument;
  try {
    if (doc.exitFullscreen) {
      await doc.exitFullscreen();
    } else if (doc.webkitExitFullscreen) {
      await Promise.resolve(doc.webkitExitFullscreen());
    } else if (doc.mozCancelFullScreen) {
      await Promise.resolve(doc.mozCancelFullScreen());
    } else if (doc.msExitFullscreen) {
      await Promise.resolve(doc.msExitFullscreen());
    }
  } catch {
    // Nothing to do: Esc or a browser policy already left full screen.
  }
}

/** Toggle full screen without ever throwing on blocked calls. */
export async function toggleFullscreen(): Promise<void> {
  if (isFullscreen()) {
    await exitFullscreen();
  } else {
    await enterFullscreen();
  }
}
