// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { PlayerAction } from "@red-tetris/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useKeyboardControls } from "../src/hooks/useKeyboardControls";

function Probe({ enabled, onAction }: { readonly enabled: boolean; readonly onAction: (action: PlayerAction) => void }) {
  useKeyboardControls(enabled, onAction);
  return null;
}

const cleanups: Array<() => void> = [];

function renderProbe(enabled: boolean, onAction: (action: PlayerAction) => void, strict = false): void {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      strict ? (
        <StrictMode>
          <Probe enabled={enabled} onAction={onAction} />
        </StrictMode>
      ) : (
        <Probe enabled={enabled} onAction={onAction} />
      ),
    );
  });
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function dispatchKey(key: string, repeat = false, target?: EventTarget): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, repeat, bubbles: true, cancelable: true });
  (target ?? window).dispatchEvent(event);
  return event;
}

describe("useKeyboardControls", () => {
  it("maps all five keys to the shared actions through the listener", () => {
    const onAction = vi.fn<(action: PlayerAction) => void>();
    renderProbe(true, onAction);

    dispatchKey("ArrowLeft");
    dispatchKey("ArrowRight");
    dispatchKey("ArrowUp");
    dispatchKey("ArrowDown");
    dispatchKey(" ");

    expect(onAction.mock.calls.map((call) => call[0])).toEqual([
      "moveLeft",
      "moveRight",
      "rotate",
      "softDrop",
      "hardDrop",
    ]);
  });

  it("prevents default scrolling for handled keys while active", () => {
    const onAction = vi.fn<(action: PlayerAction) => void>();
    renderProbe(true, onAction);

    const event = dispatchKey("ArrowDown");
    expect(event.defaultPrevented).toBe(true);
    expect(onAction).toHaveBeenCalledWith("softDrop");
  });

  it("ignores unrelated keys without preventing their default behavior", () => {
    const onAction = vi.fn<(action: PlayerAction) => void>();
    renderProbe(true, onAction);

    const event = dispatchKey("a");
    expect(onAction).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("registers a keydown listener when enabled and removes it on unmount", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");
    const onAction = vi.fn<(action: PlayerAction) => void>();

    renderProbe(true, onAction);
    expect(addSpy.mock.calls.some(([event]) => event === "keydown")).toBe(true);

    const cleanup = cleanups[cleanups.length - 1]!;
    cleanup();
    expect(removeSpy.mock.calls.some(([event]) => event === "keydown")).toBe(true);

    addSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it("does not listen when gameplay is disabled", () => {
    const onAction = vi.fn<(action: PlayerAction) => void>();
    renderProbe(false, onAction);

    dispatchKey("ArrowLeft");
    expect(onAction).not.toHaveBeenCalled();
  });

  it("does not stack duplicate listeners under StrictMode", () => {
    const onAction = vi.fn<(action: PlayerAction) => void>();
    renderProbe(true, onAction, true);

    dispatchKey("ArrowLeft");
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("supports repeated movement and soft drop but suppresses held-Space hard drops", () => {
    const onAction = vi.fn<(action: PlayerAction) => void>();
    renderProbe(true, onAction);

    dispatchKey("ArrowLeft", true);
    expect(onAction).toHaveBeenCalledWith("moveLeft");

    dispatchKey("ArrowDown", true);
    expect(onAction).toHaveBeenCalledWith("softDrop");

    dispatchKey(" ", true);
    expect(onAction).not.toHaveBeenCalledWith("hardDrop");

    dispatchKey(" ", false);
    expect(onAction).toHaveBeenCalledWith("hardDrop");
  });

  it("does not intercept keyboard input inside editable fields", () => {
    const onAction = vi.fn<(action: PlayerAction) => void>();
    renderProbe(true, onAction);

    const input = document.createElement("input");
    document.body.appendChild(input);
    const event = dispatchKey("ArrowLeft", false, input);

    expect(onAction).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("preserves keyboard activation of buttons", () => {
    const onAction = vi.fn<(action: PlayerAction) => void>();
    renderProbe(true, onAction);

    const button = document.createElement("button");
    document.body.appendChild(button);
    const event = dispatchKey(" ", false, button);

    expect(onAction).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
