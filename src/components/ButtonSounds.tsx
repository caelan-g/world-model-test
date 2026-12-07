"use client";

import { useEffect } from "react";
import { playSound, preloadSounds } from "@/lib/sound";

// Any button click anywhere plays the select sound: one listener on the
// document instead of an onClick on every button. Maze squares are buttons
// too, but they have their own placement sounds, so they're skipped.
const BUTTONS = 'button, [role="button"], [data-slot="button"]';

export default function ButtonSounds() {
  useEffect(() => {
    preloadSounds();
    function onClick(e: MouseEvent) {
      const el = (e.target as Element | null)?.closest(BUTTONS);
      if (!el || el.closest("[data-row]")) return;
      if (el.matches(":disabled, [aria-disabled='true']")) return;
      playSound("button-select");
    }
    // Capture phase: runs even if a handler stops propagation.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
