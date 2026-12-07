"use client";

import { useEffect, useState, type CSSProperties } from "react";
import type { Pos } from "@/lib/env";
import {
  ap,
  FACING_ROW,
  ROBOT_FRAMES,
  ROBOT_H,
  ROBOT_IDLE_FRAMES,
  ROBOT_W,
  SPRITES,
  TILE,
  type Facing,
} from "@/lib/sprites";

// One cell's walk. Just under AgentTrainer's STEP_MS (250) so each step lands
// before the next begins.
const MOVE_MS = 220;
// Keep the legs moving a little past the end of a step, so back-to-back steps
// read as one continuous walk instead of walk-stop-walk.
const WALK_LINGER_MS = 120;
const WALK_CYCLE_MS = 400; // all 4 frames
const IDLE_CYCLE_MS = 2000; // 8 frames: head bob, then a blink

type Props = {
  pos: Pos;
  animate?: boolean; // false = always snap, never walk (e.g. compact previews)
};

/**
 * The agent, drawn as a layer over the grid (not inside a cell) so it can move
 * between cells.
 *
 * A move to a neighbouring cell is a walk: face that way, glide there, and run
 * the walk cycle. Anything else (first render, the training grid jumping to the
 * end of each episode, a loop restarting, the editor's start moving far) is a
 * snap: gliding across the board there would look like walking through walls.
 */
export default function Robot({ pos, animate = true }: Props) {
  const [shown, setShown] = useState(pos);
  const [facing, setFacing] = useState<Facing>("down");
  const [walking, setWalking] = useState(false);
  const [moves, setMoves] = useState(0); // bumps on every walk step

  // React to a new position during render (not in an effect), so the first
  // paint at the new position already has the right transition on/off.
  if (pos.row !== shown.row || pos.col !== shown.col) {
    const dr = pos.row - shown.row;
    const dc = pos.col - shown.col;
    const step = animate && Math.abs(dr) + Math.abs(dc) === 1;
    setShown(pos);
    setWalking(step);
    if (step) {
      setFacing(dr === 1 ? "down" : dr === -1 ? "up" : dc === 1 ? "right" : "left");
      setMoves((m) => m + 1);
    }
  }

  // Stop the walk cycle once the robot has arrived (re-armed by each step).
  useEffect(() => {
    if (!walking) return;
    const id = setTimeout(() => setWalking(false), MOVE_MS + WALK_LINGER_MS);
    return () => clearTimeout(id);
  }, [walking, moves]);

  // Centred in the tile, standing 1 art px low so its feet sit on the panel.
  // (In art pixels; ap() turns them into CSS px at the grid's scale.)
  const x = shown.col * TILE + (TILE - ROBOT_W) / 2;
  const y = shown.row * TILE + (TILE - ROBOT_H) / 2 + 1;
  // Walking uses the walk sheet; standing still loops the idle sheet (only
  // when animated: compact previews stay on a still frame).
  const idle = !walking && animate;
  const frames = idle ? ROBOT_IDLE_FRAMES : ROBOT_FRAMES;
  const sheetW = ap(ROBOT_W * frames);

  const style: CSSProperties & Record<"--strip", string> = {
    "--strip": sheetW,
    width: ap(ROBOT_W),
    height: ap(ROBOT_H),
    transform: `translate(${ap(x)}, ${ap(y)})`,
    // steps(TILE): glide in whole art pixels, so the robot never sits between
    // pixels of the grid it's walking on.
    transition: walking ? `transform ${MOVE_MS}ms steps(${TILE}, end)` : "none",
    backgroundImage: `url(${idle ? SPRITES.robotIdle : SPRITES.robot})`,
    backgroundSize: `${sheetW} ${ap(ROBOT_H * 4)}`,
    backgroundPositionY: ap(-FACING_ROW[facing] * ROBOT_H),
    // Different names so switching walk <-> idle restarts the cycle at frame 0
    // (same keyframes; only the name differs).
    animation: walking
      ? `sprite-strip ${WALK_CYCLE_MS}ms steps(${ROBOT_FRAMES}) infinite`
      : idle
        ? `sprite-strip-idle ${IDLE_CYCLE_MS}ms steps(${ROBOT_IDLE_FRAMES}) infinite`
        : undefined,
  };

  return (
    <span
      aria-hidden
      className="sprite-anim pixelated pointer-events-none absolute top-0 left-0"
      style={style}
    />
  );
}
