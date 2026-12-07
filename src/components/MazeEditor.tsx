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

// The app walks through stages in order: design the map (goal -> start ->
// walls), then train. Each stage replaces the previous one on screen.
const STAGES = ["goal", "start", "walls", "train"] as const;
type Stage = (typeof STAGES)[number];

const STEP_TEXT: Record<Stage, { label: string; title: string; text: string }> = {
  goal: { label: "Goal", title: "Place the goal", text: "Click any square to put the goal there." },
  start: { label: "Start", title: "Place the start", text: "Click an open square for the agent to start on." },
  walls: {
    label: "Walls",
    title: "Add walls",
    text: "Click or drag to draw walls; start a drag on a wall to erase.",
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
  const [model, setModel] = useState<ModelChoice | null>(initial?.model ?? null);
  // Which way the step text slides in: forward = from the right, back = from the left.
  const [direction, setDirection] = useState<"forward" | "back">("forward");

  const hasGoal = grid.some((r) => r.includes(GOAL));
  // Solvable = a path exists from the start to the goal (BFS in env.ts).
  const solvable = start !== null && isSolvable(grid, start);

  function go(next: Stage) {
    setDirection(STAGES.indexOf(next) >= STAGES.indexOf(stage) ? "forward" : "back");
    setStage(next);
  }

  function handleClick(row: number, col: number) {
    const cell = grid[row][col];

    if (stage === "start") {
      if (cell === WALL || cell === GOAL) return; // start must be an open cell
      setStart({ row, col });
      go("walls"); // one click is all this step needs
      return;
    }

    // Always copy before changing: React only re-renders on a new array.
    const next = grid.map((r) => [...r]);

    if (stage === "goal") {
      if (cell === WALL || samePos(start, row, col)) return;
      // exactly one goal: clear the old one first
      for (const r of next) r.forEach((c, i) => c === GOAL && (r[i] = EMPTY));
      next[row][col] = GOAL;
      setGrid(next);
      go("start"); // one click is all this step needs
      return;
    }

    if (stage === "walls") {
      if (cell === GOAL || samePos(start, row, col)) return; // can't wall over goal/start
      next[row][col] = cell === WALL ? EMPTY : WALL;
      setGrid(next);
    }
  }

  // Drag painting for walls. The first cell decides the "brush": start on an
  // empty cell -> draw walls; start on a wall -> erase. (Toggling every cell
  // would flicker when you drag back over cells.) A ref, not state, because it
  // only matters during the drag and shouldn't cause re-renders.
  const brush = useRef<number | null>(null);

  function paint(row: number, col: number) {
    const value = brush.current;
    if (value === null || samePos(start, row, col)) return;
    // Functional update: several pointer events can fire before React
    // re-renders, so always build on the latest grid, not the one in this closure.
    setGrid((prev) => {
      if (prev[row][col] === GOAL || prev[row][col] === value) return prev;
      const next = prev.map((r) => [...r]);
      next[row][col] = value;
      return next;
    });
  }

  function handleDragStart(row: number, col: number) {
    const cell = grid[row][col];
    const locked = cell === GOAL || samePos(start, row, col);
    brush.current = locked ? null : cell === WALL ? EMPTY : WALL;
    paint(row, col);
  }

  const { title, text } = STEP_TEXT[stage];
  const doc: Doc | null = saved ? { id: saved.id, name: saved.name } : null;

  return (
    <section className="flex w-full flex-col items-center gap-6">
      <Stepper stage={stage} />

      {/* Step text. key={stage} remounts it on every step change, which
          replays the enter animation; direction picks the side it slides from.
          Fixed height + overflow-hidden so the maze below never moves. */}
      <div className="h-24 w-full max-w-xl overflow-hidden px-2 text-center">
        <div
          key={stage}
          className={`animate-in fade-in duration-300 ease-out ${
            direction === "forward" ? "slide-in-from-right-16" : "slide-in-from-left-16"
          }`}
        >
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-muted-foreground">{text}</p>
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
            {stage === "walls" && !solvable &&
              "The goal can't be reached from the start. Remove a wall to open a path."}
          </p>

          <div className="flex h-9 items-center gap-2">
            {stage === "goal" && hasGoal && (
              <Button variant="outline" onClick={() => go("start")}>
                Keep this goal <ArrowRight />
              </Button>
            )}
            {stage === "start" && (
              <>
                <Button variant="ghost" onClick={() => go("goal")}>
                  <ArrowLeft /> Back
                </Button>
                {start && (
                  <Button variant="outline" onClick={() => go("walls")}>
                    Keep this start <ArrowRight />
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
                  onClick={() => setGrid(grid.map((r) => r.map((c) => (c === WALL ? EMPTY : c))))}
                >
                  Clear walls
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
function savedAgentFor(saved: SavedMaze | null, grid: Grid, start: Pos, model: ModelChoice | null) {
  if (!saved?.agent || !sameLayout(saved, { grid, start })) return null;
  if (!model || model.mazes !== saved.model.mazes || model.steps !== saved.model.steps) return null;
  return saved.agent;
}

// "1 Goal — 2 Start — 3 Walls — 4 Train", current step highlighted.
function Stepper({ stage }: { stage: Stage }) {
  const current = STAGES.indexOf(stage);
  return (
    <ol className="flex items-center gap-2 text-sm">
      {STAGES.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          {i > 0 && <span className={`h-px w-6 sm:w-10 ${i <= current ? "bg-primary" : "bg-border"}`} />}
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
          <span className={i === current ? "font-medium" : "text-muted-foreground"}>
            {STEP_TEXT[s].label}
          </span>
        </li>
      ))}
    </ol>
  );
}
