import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NumericKeypad } from "./NumericKeypad";

afterEach(cleanup);

it("supports typing and the on-screen keypad with the same validation", () => {
  function Harness() {
    const [value, setValue] = useState<string | null>(null);
    return <NumericKeypad value={value} onChange={setValue} />;
  }
  render(<Harness />);
  const input = screen.getByRole("textbox", { name: "Numerical answer" }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: "-12.5" } });
  expect(input.value).toBe("-12.5");
  fireEvent.change(input, { target: { value: "-12.5x" } });
  expect(input.value).toBe("-12.5");
  fireEvent.click(screen.getByRole("button", { name: "Backspace" }));
  expect(input.value).toBe("-12.");
  fireEvent.click(screen.getByRole("button", { name: "3" }));
  expect(input.value).toBe("-12.3");
});
