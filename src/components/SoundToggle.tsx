"use client";

import { useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isMuted, playSound, setMuted, subscribeMuted } from "@/lib/sound";

// Mute switch in the nav. The server can't know the saved choice, so it
// renders "sound on"; the client swaps in the real value after hydration.
export default function SoundToggle() {
  const muted = useSyncExternalStore(subscribeMuted, isMuted, () => false);

  function toggle() {
    setMuted(!muted);
    // The global button sound was skipped (still muted when it ran), so play
    // it now as confirmation that sound is back on.
    if (muted) playSound("button-select");
  }

  const label = muted ? "Unmute sound effects" : "Mute sound effects";
  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label={label} title={label} aria-pressed={muted}>
      {muted ? <VolumeX /> : <Volume2 />}
    </Button>
  );
}
