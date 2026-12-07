import type { CSSProperties } from "react";
import {
  ap,
  FACING_ROW,
  PORTAL_FRAMES,
  PROP,
  ROBOT_H,
  ROBOT_IDLE_FRAMES,
  ROBOT_W,
  SPRITES,
} from "@/lib/sprites";

// Shared sprite styles, so the maze grid and the step header draw sprites the
// same way. Sizes are in art pixels at the inherited scale (--u, see ap()).

export const PORTAL_CYCLE_MS = 1200;
export const IDLE_CYCLE_MS = 2000; // robot idle: 8 frames (head bob, blink)

type Vars = CSSProperties & Record<`--${string}`, string>;

/** A static 22x22 prop sprite (cube, ghost cube). */
export function propStyle(url: string): CSSProperties {
  return {
    width: ap(PROP),
    height: ap(PROP),
    backgroundImage: `url(${url})`,
    backgroundSize: `${ap(PROP)} ${ap(PROP)}`,
  };
}

/** The portal, swirling unless `still`. */
export function portalStyle(still = false): Vars {
  const strip = ap(PROP * PORTAL_FRAMES);
  return {
    "--strip": strip,
    width: ap(PROP),
    height: ap(PROP),
    backgroundImage: `url(${SPRITES.portal})`,
    backgroundSize: `${strip} ${ap(PROP)}`,
    animation: still
      ? undefined
      : `sprite-strip ${PORTAL_CYCLE_MS}ms steps(${PORTAL_FRAMES}) infinite`,
  };
}

/** The robot standing still, facing the camera, idling. */
export function robotIdleStyle(): Vars {
  const strip = ap(ROBOT_W * ROBOT_IDLE_FRAMES);
  return {
    "--strip": strip,
    width: ap(ROBOT_W),
    height: ap(ROBOT_H),
    backgroundImage: `url(${SPRITES.robotIdle})`,
    backgroundSize: `${strip} ${ap(ROBOT_H * 4)}`,
    backgroundPositionY: ap(-FACING_ROW.down * ROBOT_H),
    animation: `sprite-strip-idle ${IDLE_CYCLE_MS}ms steps(${ROBOT_IDLE_FRAMES}) infinite`,
  };
}

export type SpriteKind = "cube" | "portal" | "robot";

/** A standalone sprite, e.g. next to the step title. */
export function SpriteIcon({ kind }: { kind: SpriteKind }) {
  const style =
    kind === "cube"
      ? propStyle(SPRITES.cube)
      : kind === "portal"
        ? portalStyle()
        : robotIdleStyle();
  return <span aria-hidden className="sprite-anim pixelated inline-block shrink-0" style={style} />;
}
