import type { PlayerAction } from "@red-tetris/shared";
import { useEffect, useRef } from "react";

const KEY_TO_ACTION: Readonly<Record<string, PlayerAction>> = {
  ArrowLeft: "moveLeft",
  ArrowRight: "moveRight",
  ArrowUp: "rotate",
  ArrowDown: "softDrop",
  " ": "hardDrop",
};

/** Maps a KeyboardEvent.key to the authoritative shared action, or null. */
export function keyToAction(key: string): PlayerAction | null {
  return KEY_TO_ACTION[key] ?? null;
}

interface TargetLike {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
  readonly getAttribute?: (name: string) => string | null;
}

const INTERACTIVE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"]);

/**
 * Returns true for editable fields and interactive elements whose native
 * keyboard behavior must be preserved (typing, form controls, button/space
 * activation). Duck-typed so it is safe to call outside a browser DOM.
 */
export function isEditableOrInteractiveTarget(target: unknown): boolean {
  if (target === null || typeof target !== "object") return false;
  const element = target as TargetLike;
  if (typeof element.tagName === "string" && INTERACTIVE_TAGS.has(element.tagName.toUpperCase())) {
    return true;
  }
  if (element.isContentEditable === true) return true;
  return element.getAttribute?.("role") === "button";
}

/**
 * Registers a single window keydown listener while gameplay controls are
 * enabled. Handled keys prevent default scrolling; Space repeats are suppressed
 * so a held Space cannot fire repeated hard drops. Editable and interactive
 * targets are left untouched. The cleanup runs on disable and unmount, which
 * also keeps React StrictMode from stacking duplicate listeners.
 */
export function useKeyboardControls(enabled: boolean, onAction: (action: PlayerAction) => void): void {
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (isEditableOrInteractiveTarget(event.target)) return;
      const action = keyToAction(event.key);
      if (action === null) return;
      if (action === "hardDrop" && event.repeat) return;
      event.preventDefault();
      onActionRef.current(action);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [enabled]);
}
