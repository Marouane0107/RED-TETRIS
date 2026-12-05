import { describe, expect, it } from "vitest";
import { isEditableOrInteractiveTarget, keyToAction } from "../src/hooks/useKeyboardControls";

describe("keyToAction", () => {
  it("maps the five mandatory keys to the shared PlayerAction values", () => {
    expect(keyToAction("ArrowLeft")).toBe("moveLeft");
    expect(keyToAction("ArrowRight")).toBe("moveRight");
    expect(keyToAction("ArrowUp")).toBe("rotate");
    expect(keyToAction("ArrowDown")).toBe("softDrop");
    expect(keyToAction(" ")).toBe("hardDrop");
  });

  it("returns null for unrelated keys", () => {
    expect(keyToAction("a")).toBeNull();
    expect(keyToAction("Enter")).toBeNull();
    expect(keyToAction("Shift")).toBeNull();
    expect(keyToAction("ArrowLeftArrowLeft")).toBeNull();
    expect(keyToAction("")).toBeNull();
  });
});

describe("isEditableOrInteractiveTarget", () => {
  it("ignores null and non-element targets", () => {
    expect(isEditableOrInteractiveTarget(null)).toBe(false);
    expect(isEditableOrInteractiveTarget(undefined)).toBe(false);
    expect(isEditableOrInteractiveTarget("div")).toBe(false);
    expect(isEditableOrInteractiveTarget({})).toBe(false);
  });

  it("does not intercept plain board cells or containers", () => {
    expect(isEditableOrInteractiveTarget({ tagName: "DIV" })).toBe(false);
    expect(isEditableOrInteractiveTarget({ tagName: "MAIN" })).toBe(false);
    expect(isEditableOrInteractiveTarget({ tagName: "SECTION" })).toBe(false);
  });

  it("ignores editable fields", () => {
    expect(isEditableOrInteractiveTarget({ tagName: "INPUT" })).toBe(true);
    expect(isEditableOrInteractiveTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isEditableOrInteractiveTarget({ tagName: "SELECT" })).toBe(true);
    expect(isEditableOrInteractiveTarget({ tagName: "div", isContentEditable: true })).toBe(true);
  });

  it("preserves button and link activation", () => {
    expect(isEditableOrInteractiveTarget({ tagName: "BUTTON" })).toBe(true);
    expect(isEditableOrInteractiveTarget({ tagName: "A" })).toBe(true);
    expect(isEditableOrInteractiveTarget({ tagName: "DIV", getAttribute: () => "button" })).toBe(true);
  });

  it("is case-insensitive for tag names", () => {
    expect(isEditableOrInteractiveTarget({ tagName: "button" })).toBe(true);
    expect(isEditableOrInteractiveTarget({ tagName: "input" })).toBe(true);
  });
});
