import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useDialogFocus } from "./useDialogFocus";

afterEach(cleanup);

function Dialog({ name, onClose, children }: { name: string; onClose: () => void; children?: React.ReactNode }) {
  const ref = useDialogFocus(true, onClose);
  return <div ref={ref} role="dialog" aria-label={name} tabIndex={-1}><button onClick={onClose}>Close {name}</button>{children}</div>;
}

it("keeps focus and Escape in the topmost dialog", () => {
  const closeOuter = vi.fn();
  const closeInner = vi.fn();
  render(<><Dialog name="outer" onClose={closeOuter} /><Dialog name="inner" onClose={closeInner} /></>);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close inner" }));
  screen.getByRole("button", { name: "Close outer" }).focus();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close inner" }));
  fireEvent.keyDown(window, { key: "Escape" });
  expect(closeInner).toHaveBeenCalledTimes(1);
  expect(closeOuter).not.toHaveBeenCalled();
});

it("moves focus from a closing dialog to its replacement", () => {
  function Flow() {
    const [step, setStep] = useState("pricing");
    return step === "pricing"
      ? <Dialog name="pricing" onClose={() => setStep("done")}><button onClick={() => setStep("signup")}>Sign up</button></Dialog>
      : step === "signup" ? <Dialog name="signup" onClose={() => setStep("done")} /> : null;
  }
  render(<Flow />);
  fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close signup" }));
});
