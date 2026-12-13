import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BiblePickerButton } from "./bible-picker-button";
import { setFloatingTucked } from "./floating-drawer";

function phone(matches: boolean) {
  vi.stubGlobal("matchMedia", () => ({ matches }));
}

const button = () => screen.getByRole("button", { name: "voltar" });
const drag = (from: number, to: number) => {
  fireEvent(button(), new MouseEvent("pointerdown", { bubbles: true, clientX: from }));
  fireEvent(button(), new MouseEvent("pointerup", { bubbles: true, clientX: to }));
  fireEvent.click(button(), { detail: 1 });
};

describe("floating button drawer", () => {
  const action = vi.fn();
  beforeEach(() => {
    action.mockClear();
    setFloatingTucked(true);
    phone(true);
    render(<BiblePickerButton aria-label="voltar" onClick={action}>x</BiblePickerButton>);
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("starts tucked and the first tap only reveals", () => {
    expect(button().dataset.floating).toBe("tucked");
    fireEvent.click(button(), { detail: 1 });
    expect(button().dataset.floating).toBe("open");
    expect(action).not.toHaveBeenCalled();
    fireEvent.click(button(), { detail: 1 });
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("drags open toward the centre and tucks back toward the edge without acting", () => {
    drag(380, 300);
    expect(button().dataset.floating).toBe("open");
    drag(300, 380);
    expect(button().dataset.floating).toBe("tucked");
    expect(action).not.toHaveBeenCalled();
  });

  it("acts at once from the keyboard and on wide screens", () => {
    fireEvent.click(button(), { detail: 0 });
    phone(false);
    fireEvent.click(button(), { detail: 1 });
    expect(action).toHaveBeenCalledTimes(2);
  });
});
