"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import AgentTrainer from "@/components/AgentTrainer";
import type { Doc } from "@/components/SaveMazeDialog";
import GridView from "@/components/GridView";
import { Button } from "@/components/ui/button";
import {
  EMPTY,
  GOAL,
  SIZE,
  WALL,
  isSolvable,
  type Grid,
  type Pos,
} from "@/lib/env";
import { sameLayout, type ModelChoice, type SavedMaze } from "@/lib/savedMaze";
import { SpriteIcon, type SpriteKind } from "@/components/Sprite";
import { playSound } from "@/lib/sound";

// The app walks through stages in order: design the map (goal -> start ->
// walls), then train. Each stage replaces the previous one on screen.
const STAGES = ["goal", "start", "walls", "train"] as const;
type Stage = (typeof STAGES)[number];

// Named after what's on screen (portal / robot / cubes); in the code they're
// still goal / start / walls, matching env.ts.
const STEP_TEXT: Record<
  Stage,
  { label: string; title: string; text: string; sprite?: SpriteKind }
> = {
  goal: {
    label: "Portal",
    title: "Place the portal",
    text: "Click any tile to place the portal - it serves as the agent's goal.",
    sprite: "portal",
  },
  start: {
    label: "Robot",
    title: "Place the robot",
    text: "Click any open tile for the robot to start on.",
    sprite: "robot",
  },
  walls: {
    label: "Cubes",
    title: "Add cubes",
    text: "Click or drag to place cubes; do the same to remove them.",
    sprite: "cube",
  },
  train: {
    label: "Train",
    title: "Train your agent",
    text: "It learns inside the world model's imagination, then gets tested in the real maze.",
  },
};

const emptyGrid = (): Grid =>
  Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY));

const samePos = (a: Pos | null, row: number, col: number) =>
  a !== null && a.row === row && a.col === col;

// `initial` = a saved maze to open (from /mazes/[id]); omit for a blank editor.
export default function MazeEditor({ initial }: { initial?: SavedMaze }) {
  const [grid, setGrid] = useState<Grid>(() => initial?.grid ?? emptyGrid()); // 0 empty, 1 wall, 2 goal
  const [start, setStart] = useState<Pos | null>(initial?.start ?? null); // kept outside the grid, like env.ts
  // A saved maze opens straight on the training screen with its agent.
  const [stage, setStage] = useState<Stage>(initial ? "train" : "goal");
  // The most recent saved version of this maze (opened or just saved): its
  // agent is reused only while the maze + world model still match it.
  const [saved, setSaved] = useState<SavedMaze | null>(initial ?? null);
  const [model, setModel] = useState<ModelChoice | null>(
    initial?.model ?? null,
  );
  // Which way the step text slides in: forward = from the right, back = from the left.
  const [direction, setDirection] = useState<"forward" | "back">("forward");

  // Latest grid, updated synchronously on every change. Pointer events during
  // a drag can fire faster than React re-renders, and each one needs the
  // up-to-date grid to decide between the normal and the error sound.
  const gridRef = useRef(grid);
  function commit(next: Grid) {
    gridRef.current = next;
    setGrid(next);
  }

  const hasGoal = grid.some((r) => r.includes(GOAL));
  // Solvable = a path exists from the start to the goal (BFS in env.ts).
  const solvable = start !== null && isSolvable(grid, start);

  function go(next: Stage) {
    setDirection(
      STAGES.indexOf(next) >= STAGES.indexOf(stage) ? "forward" : "back",
    );
    setStage(next);
  }

  function handleClick(row: number, col: number) {
    const cell = grid[row][col];

    if (stage === "start") {
      if (cell === WALL || cell === GOAL) return rejected(); // start must be an open cell
      setStart({ row, col });
      playSound("agent-place");
      go("walls"); // one click is all this step needs
      return;
    }

    // Always copy before changing: React only re-renders on a new array.
    const next = grid.map((r) => [...r]);

    if (stage === "goal") {
      if (cell === WALL || samePos(start, row, col)) return rejected();
      // exactly one goal: clear the old one first
      for (const r of next) r.forEach((c, i) => c === GOAL && (r[i] = EMPTY));
      next[row][col] = GOAL;
      commit(next);
      playSound("portal-place");
      go("start"); // one click is all this step needs
      return;
    }

    if (stage === "walls") {
      if (cell === GOAL || samePos(start, row, col)) return rejected(); // can't wall over goal/start
      next[row][col] = cell === WALL ? EMPTY : WALL;
      commit(next);
      wallSound(next, next[row][col]);
    }
  }

  // Placing a wall: a thud (varied, so repeats don't sound robotic), or the
  // error sound if that wall leaves no path from start to goal. Erasing: the
  // same thud, softer and lower.
  function wallSound(next: Grid, value: number) {
    if (value === WALL) {
      const ok = start !== null && isSolvable(next, start);
      if (ok) playSound("block-place", { vary: 0.1 });
      else rejected();
    } else {
      playSound("block-place", { volume: 0.6, rate: 0.8, vary: 0.1 });
    }
  }

  // Anything that can't go where it was put (a cube on the robot or portal,
  // the robot on a cube, ...), or a cube that cuts the portal off.
  function rejected() {
    playSound("block-place-error", { vary: 0.05 });
  }

  // Drag painting for walls. The first cell decides the "brush": start on an
  // empty cell -> draw walls; start on a wall -> erase. (Toggling every cell
  // would flicker when you drag back over cells.) A ref, not state, because it
  // only matters during the drag and shouldn't cause re-renders.
  const brush = useRef<number | null>(null);

  function paint(row: number, col: number) {
    const value = brush.current;
    if (value === null) return;
    // Build on gridRef, not `grid`: several pointer events can fire before
    // React re-renders, and this closure's `grid` would be stale.
    const prev = gridRef.current;
    if (prev[row][col] === GOAL || samePos(start, row, col)) {
      if (value === WALL) rejected(); // painting cubes over the robot/portal
      return;
    }
    if (prev[row][col] === value) return;
    const next = prev.map((r) => [...r]);
    next[row][col] = value;
    commit(next);
    wallSound(next, value);
  }

  function handleDragStart(row: number, col: number) {
    const cell = gridRef.current[row][col];
    const locked = cell === GOAL || samePos(start, row, col);
    if (locked) {
      brush.current = null; // a drag that starts on the robot/portal paints nothing
      return rejected();
    }
    brush.current = cell === WALL ? EMPTY : WALL;
    paint(row, col);
  }

  const { title, text, sprite } = STEP_TEXT[stage];
  const doc: Doc | null = saved ? { id: saved.id, name: saved.name } : null;

  return (
    // maze-u: the pixel scale for the grid and the step sprite (globals.css).
    <section className="maze-u flex w-full flex-col items-center gap-6">
      <Stepper stage={stage} />

      {/* Step text. key={stage} remounts it on every step change, which
          replays the enter animation; direction picks the side it slides from.
          Fixed height + overflow-hidden so the maze below never moves. */}
      <div className="h-32 w-full max-w-xl overflow-hidden px-2 text-center sm:h-24">
        <div
          key={stage}
          className={`animate-in fade-in duration-300 ease-out ${
            direction === "forward"
              ? "slide-in-from-right-16"
              : "slide-in-from-left-16"
          }`}
        >
          {/* What this step places, at the board's pixel scale. */}
          <div className="flex items-center justify-center gap-5">
            {sprite && <SpriteIcon kind={sprite} />}
            <div className={sprite ? "text-left" : undefined}>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                {title}
              </h1>
              <p className="mt-2 text-muted-foreground">{text}</p>
            </div>
          </div>
        </div>
      </div>

      {stage !== "train" ? (
        <>
          <GridView
            grid={grid}
            agent={start ?? undefined}
            onCellClick={handleClick} // keyboard (Enter/Space) works too
            onDragStart={stage === "walls" ? handleDragStart : undefined}
            onDragOver={stage === "walls" ? paint : undefined}
          />

          {/* Fixed-height rows so the maze stays put between steps. */}
          <p className="h-5 text-sm text-destructive">
            {stage === "walls" &&
              !solvable &&
              "The robot can't reach the portal. Remove a cube to open a path."}
          </p>

          <div className="flex min-h-9 flex-wrap items-center justify-center gap-2">
            {stage === "goal" && hasGoal && (
              <Button variant="outline" onClick={() => go("start")}>
                Keep this portal <ArrowRight />
              </Button>
            )}
            {stage === "start" && (
              <>
                <Button variant="ghost" onClick={() => go("goal")}>
                  <ArrowLeft /> Back
                </Button>
                {start && (
                  <Button variant="outline" onClick={() => go("walls")}>
                    Keep the robot here <ArrowRight />
                  </Button>
                )}
              </>
            )}
            {stage === "walls" && (
              <>
                <Button variant="ghost" onClick={() => go("start")}>
                  <ArrowLeft /> Back
                </Button>
                <Button
                  variant="outline"
                  onClick={() =>
                    commit(
                      grid.map((r) => r.map((c) => (c === WALL ? EMPTY : c))),
                    )
                  }
                >
                  Clear cubes
                </Button>
                <Button onClick={() => go("train")} disabled={!solvable}>
                  Continue to training <ArrowRight />
                </Button>
              </>
            )}
          </div>
        </>
      ) : (
        start && (
          <div className="flex w-full flex-col items-center gap-4">
            <Button variant="ghost" onClick={() => go("walls")}>
              <ArrowLeft /> Edit maze
            </Button>
            {/* key = the maze itself: a different maze remounts the trainer, so a
                fresh agent is trained (its knowledge belongs to one maze). */}
            <AgentTrainer
              key={JSON.stringify({ grid, start })}
              grid={grid}
              start={start}
              model={model}
              onModelChange={setModel}
              savedAgent={savedAgentFor(saved, grid, start, model)}
              doc={doc}
              onSaved={(m) => {
                setSaved(m);
                setModel(m.model);
                // Keep the URL in step with what's open, without a reload.
                window.history.replaceState(null, "", `/mazes/${m.id}`);
              }}
            />
          </div>
        )
      )}
    </section>
  );
}

// The saved agent only applies to the exact layout and world model it was
// trained with; after any edit the trainer starts fresh (preset is kept).
function savedAgentFor(
  saved: SavedMaze | null,
  grid: Grid,
  start: Pos,
  model: ModelChoice | null,
) {
  if (!saved?.agent || !sameLayout(saved, { grid, start })) return null;
  if (
    !model ||
    model.mazes !== saved.model.mazes ||
    model.steps !== saved.model.steps
  )
    return null;
  return saved.agent;
}

// "1 Goal — 2 Start — 3 Walls — 4 Train", current step highlighted.
function Stepper({ stage }: { stage: Stage }) {
  const current = STAGES.indexOf(stage);
  return (
    <ol className="flex items-center gap-2 text-sm">
      {STAGES.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          {i > 0 && (
            <span
              className={`h-px w-6 sm:w-10 ${i <= current ? "bg-primary" : "bg-border"}`}
            />
          )}
          <span
            className={`flex size-6 items-center justify-center rounded-full text-xs font-medium transition-colors ${
              i < current
                ? "bg-primary text-primary-foreground"
                : i === current
                  ? "bg-primary text-primary-foreground ring-4 ring-primary/20"
                  : "bg-neutral-200 text-muted-foreground dark:bg-neutral-800"
            }`}
          >
            {i < current ? <Check className="size-3.5" /> : i + 1}
          </span>
          {/* Mobile: numbers only, so the four steps fit on one line. */}
          <span
            className={`hidden sm:inline ${i === current ? "font-medium" : "text-muted-foreground"}`}
          >
            {STEP_TEXT[s].label}
          </span>
        </li>
      ))}
    </ol>
  );
}
