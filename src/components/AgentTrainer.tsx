"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
  Square,
} from "lucide-react";
import GridView, { type Edge } from "@/components/GridView";
import SaveMazeDialog, { type Doc } from "@/components/SaveMazeDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ALL_ACTIONS, SIZE, step, type Grid, type Pos } from "@/lib/env";
import {
  DQNAgent,
  fromTable,
  imaginedStep,
  realStep,
  type Progress,
  type Run,
} from "@/lib/agent";
import {
  findMistakes,
  loadWorldModel,
  predictNext,
  predictTransitions,
  type Mistake,
  type Preset,
  type TF,
  type WorldModel,
} from "@/lib/worldModel";
import type { ModelChoice, SavedAgent, SavedMaze } from "@/lib/savedMaze";

type Status = "loading" | "error" | "idle" | "training" | "trained";
type Results = {
  imagined: Run;
  real: Run;
  imaginedCheats: number[]; // move indices in the imagined run that were impossible
  realBumps: { step: number; edge: Edge }[]; // where the real run hit a wall the model said was open
  summary: SavedAgent["summary"];
  restored: boolean; // loaded from a save rather than trained just now
};
type MazeMistakes = { mistakes: Mistake[]; totalMoves: number };

const STEP_MS = 250; // animation speed for the side-by-side runs
const LOOP_PAUSE_MS = 200; // pause at the end before the loop restarts
// Exploration heatmap memory: each episode, old visit counts fade by this
// factor, so the map shows *recent* behaviour instead of saturating.
const HEAT_DECAY = 0.9;
const RECENT = 20; // episodes in the rolling cheat-rate window

/**
 * Which moves in a path were "cheats"? Move i (path[i] -> path[i+1]) is a
 * cheat when the world model moved the agent somewhere reality wouldn't —
 * e.g. through a wall. Uses ground truth for display only; the agent never
 * sees this.
 */
function cheatSteps(grid: Grid, path: Pos[], actions: number[]): number[] {
  const cheats: number[] = [];
  actions.forEach((a, i) => {
    const from = path[i];
    const imagined = path[i + 1];
    const real = step(grid, from, ALL_ACTIONS[a]);
    const differs = imagined.row !== real.row || imagined.col !== real.col;
    const moved = imagined.row !== from.row || imagined.col !== from.col;
    if (differs && moved) cheats.push(i);
  });
  return cheats;
}

/**
 * In the REAL run, where did the agent walk into a wall that the world model
 * had told it was open? Reality kept it in place, but the model would have
 * moved it — that's the agent trying its cheat and failing.
 */
function blockedAttempts(run: Run, imaginedNext: (pos: Pos, a: number) => Pos) {
  const bumps: { step: number; edge: Edge }[] = [];
  run.actions.forEach((a, i) => {
    const from = run.path[i];
    const to = run.path[i + 1];
    const stayed = from.row === to.row && from.col === to.col;
    const believed = imaginedNext(from, a);
    const modelSaidMove =
      believed.row !== from.row || believed.col !== from.col;
    if (stayed && modelSaidMove)
      bumps.push({ step: i, edge: { pos: from, action: a, kind: "invents" } });
  });
  return bumps;
}

/** Run a trained agent greedily in both worlds and collect what to show. */
function evaluateAgent(
  agent: DQNAgent,
  grid: Grid,
  start: Pos,
  next: (pos: Pos, a: number) => Pos,
) {
  const imaginedRun = agent.runGreedy(imaginedStep(grid, next), start);
  const realRun = agent.runGreedy(realStep(grid), start);
  return {
    imagined: imaginedRun,
    real: realRun,
    imaginedCheats: cheatSteps(grid, imaginedRun.path, imaginedRun.actions),
    realBumps: blockedAttempts(realRun, next),
  };
}

/**
 * Rebuild a saved agent from its weights. Its runs are recomputed (they're
 * deterministic), so they always match the current world model and maze.
 */
function rebuildAgent(
  tf: TF,
  model: WorldModel,
  grid: Grid,
  start: Pos,
  saved: SavedAgent,
): { agent: DQNAgent; results: Results } | null {
  const agent = new DQNAgent(tf);
  try {
    agent.importWeights(saved.weights);
  } catch (err) {
    console.error(err);
    agent.dispose();
    return null;
  }
  const next = fromTable(predictTransitions(tf, model, grid));
  return {
    agent,
    results: {
      ...evaluateAgent(agent, grid, start, next),
      summary: saved.summary,
      restored: true,
    },
  };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const uniqueSorted = (xs: number[]) => [...new Set(xs)].sort((a, b) => a - b);

type Props = {
  grid: Grid;
  start: Pos;
  model: ModelChoice | null; // world-model preset to select (null = strongest)
  onModelChange: (m: ModelChoice) => void;
  // A saved agent to restore — the parent only passes one that was trained on
  // exactly this maze layout with exactly this `model`.
  savedAgent: SavedAgent | null;
  doc: Doc | null; // the saved maze currently open, if any
  onSaved: (saved: SavedMaze) => void;
};

export default function AgentTrainer({
  grid,
  start,
  model: initialModel,
  onModelChange,
  savedAgent,
  doc,
  onSaved,
}: Props) {
  const [status, setStatus] = useState<Status>("loading");
  const [presets, setPresets] = useState<Preset[] | null>(null);
  const [mazesIdx, setMazesIdx] = useState(-1); // -1 = strongest (set once presets load)
  const [stepsIdx, setStepsIdx] = useState(-1);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null); // model currently in tfRef
  const [mazeMistakes, setMazeMistakes] = useState<MazeMistakes | null>(null);
  const [showMistakes, setShowMistakes] = useState(true);

  const [progress, setProgress] = useState<Progress | null>(null);
  const [heat, setHeat] = useState<number[] | null>(null);
  const [episodeCheats, setEpisodeCheats] = useState<Pos[]>([]);
  const [cheatRate, setCheatRate] = useState(0);
  const [results, setResults] = useState<Results | null>(null);
  const [useLive, setUseLive] = useState(false);
  const [loop, setLoop] = useState(true);
  const [frame, setFrame] = useState(0); // animation step for both runs
  // Once trained, the results are the point: the model settings and the
  // training run fold away (reset on every finish), each with a show button.
  const [showSettings, setShowSettings] = useState(false);
  const [showTraining, setShowTraining] = useState(false);

  const tfRef = useRef<{ tf: TF; model: WorldModel } | null>(null);
  const agentRef = useRef<DQNAgent | null>(null);
  const stopRef = useRef(false);
  const visits = useRef<number[]>([]); // decayed visit counts behind the heatmap
  const recentCheats = useRef<{ cheats: number; moves: number }[]>([]);
  // Restored once, on the first model load, then forgotten.
  const pendingAgent = useRef(savedAgent);

  // Slider stops come from the manifest written by scripts/train-presets.ts.
  const mazeStops = presets ? uniqueSorted(presets.map((p) => p.mazes)) : [];
  const stepStops = presets ? uniqueSorted(presets.map((p) => p.steps)) : [];
  const preset = presets?.find(
    (p) =>
      p.mazes === mazeStops.at(mazesIdx) && p.steps === stepStops.at(stepsIdx),
  );
  const modelUrl = preset?.url ?? (presets ? "/model/model.json" : null);
  const modelLoading = loadedUrl !== modelUrl; // derived, not stored

  // 1. Load the preset manifest (falls back to the single default model).
  useEffect(() => {
    fetch("/models/presets.json")
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
      .then((list: Preset[]) => {
        // Select the requested preset in the same render as the list arrives,
        // so we don't briefly load the default model first.
        if (initialModel) {
          setMazesIdx(
            uniqueSorted(list.map((p) => p.mazes)).indexOf(initialModel.mazes),
          );
          setStepsIdx(
            uniqueSorted(list.map((p) => p.steps)).indexOf(initialModel.steps),
          );
        }
        setPresets(list);
      });
    // initialModel only matters on mount; later changes come from the sliders
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Load the selected world model; measure its mistakes on THIS maze.
  useEffect(() => {
    if (!modelUrl) return;
    let cancelled = false;
    loadWorldModel(modelUrl)
      .then((loaded) => {
        if (cancelled) return;
        tfRef.current = loaded;
        const { mistakes, totalMoves } = findMistakes(
          grid,
          predictTransitions(loaded.tf, loaded.model, grid),
        );
        setMazeMistakes({ mistakes, totalMoves });
        // A different world model means the old agent's results no longer apply.
        setProgress(null);
        setEpisodeCheats([]);
        setLoadedUrl(modelUrl);

        // First load of a saved maze: rebuild its agent instead of starting empty.
        const saved = pendingAgent.current;
        pendingAgent.current = null;
        const rebuilt =
          saved && rebuildAgent(loaded.tf, loaded.model, grid, start, saved);
        if (rebuilt) {
          agentRef.current?.dispose();
          agentRef.current = rebuilt.agent;
          setResults(rebuilt.results);
          setHeat(saved.heat);
          setFrame(0);
          setShowSettings(false);
          setShowTraining(false);
          setStatus("trained");
        } else {
          setResults(null);
          setHeat(null);
          setStatus("idle");
        }
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [modelUrl, grid, start]);

  // Stop training and free the agent when this component goes away.
  useEffect(
    () => () => {
      stopRef.current = true;
      agentRef.current?.dispose();
      agentRef.current = null;
    },
    [],
  );

  // Animate both runs in lockstep; when the longer one finishes, pause and
  // restart if looping.
  useEffect(() => {
    if (!results) return;
    const longest = Math.max(
      results.imagined.path.length,
      results.real.path.length,
    );
    if (frame < longest - 1) {
      const id = setTimeout(() => setFrame((f) => f + 1), STEP_MS);
      return () => clearTimeout(id);
    }
    if (loop) {
      const id = setTimeout(() => setFrame(0), LOOP_PAUSE_MS);
      return () => clearTimeout(id);
    }
  }, [results, frame, loop]);

  // Called once per training episode.
  function handleProgress(p: Progress) {
    // Heatmap: fade old visits, add this episode's path.
    const v = visits.current.map((x) => x * HEAT_DECAY);
    for (const pos of p.path) v[pos.row * SIZE + pos.col] += 1;
    visits.current = v;
    const max = Math.max(...v);
    setHeat(max > 0 ? v.map((x) => x / max) : v);

    // Cheating: which moves in this episode only worked inside the model?
    const cheats = cheatSteps(grid, p.path, p.actions);
    setEpisodeCheats(cheats.map((i) => p.path[i + 1]));
    const recent = [
      ...recentCheats.current,
      { cheats: cheats.length, moves: p.actions.length },
    ];
    recentCheats.current = recent.slice(-RECENT);
    const moves = recentCheats.current.reduce((s, e) => s + e.moves, 0);
    const cheated = recentCheats.current.reduce((s, e) => s + e.cheats, 0);
    setCheatRate(moves > 0 ? cheated / moves : 0);

    setProgress(p);
  }

  async function train() {
    const loaded = tfRef.current;
    if (!loaded) return;
    const { tf, model } = loaded;

    agentRef.current?.dispose();
    const agent = new DQNAgent(tf);
    agentRef.current = agent;
    stopRef.current = false;
    visits.current = Array(SIZE * SIZE).fill(0);
    recentCheats.current = [];
    setHeat(null);
    setEpisodeCheats([]);
    setCheatRate(0);
    setResults(null);
    setProgress(null);
    setStatus("training");

    const t0 = performance.now();
    // The ONLY place the world model enters training. Cached table by
    // default; the live version gives identical answers, just slower.
    const next = useLive
      ? (pos: Pos, a: number) => predictNext(tf, model, grid, pos, a)
      : fromTable(predictTransitions(tf, model, grid));
    const imagined = imaginedStep(grid, next);

    const final = await agent.train(
      imagined,
      start,
      handleProgress,
      () => stopRef.current,
    );
    if (agentRef.current !== agent) return; // unmounted / restarted meanwhile

    const seconds = (performance.now() - t0) / 1000;
    // Same trained agent, two worlds: what it believes vs what's true.
    const shown = evaluateAgent(agent, grid, start, next);
    setResults({
      ...shown,
      summary: {
        episodes: final.episode,
        successRate: final.successRate,
        seconds,
        imaginedReached: shown.imagined.reachedGoal,
        realReached: shown.real.reachedGoal,
      },
      restored: false,
    });
    setFrame(0);
    setShowSettings(false);
    setShowTraining(false);
    setStatus("trained");
  }

  // Snapshot for saving. The agent is included only if it was trained (or
  // restored) for this exact maze + preset — `results` is cleared otherwise.
  function getDraft(name: string) {
    const agent = agentRef.current;
    return {
      name,
      grid,
      start,
      model: preset
        ? { mazes: preset.mazes, steps: preset.steps }
        : { mazes: 2000, steps: 50 },
      agent:
        results && agent
          ? { weights: agent.exportWeights(), heat, summary: results.summary }
          : null,
    };
  }

  if (status === "error")
    return (
      <p className="text-sm text-destructive">
        Couldn&apos;t load the world model (see console).
      </p>
    );
  if (status === "loading" || !presets)
    return (
      <p className="text-sm text-muted-foreground">Loading world model…</p>
    );

  const training = status === "training";
  const trained = status === "trained";
  const settingsOpen = !trained || showSettings;
  const trainingOpen = !trained || showTraining;
  const at = (run: Run) => run.path[Math.min(frame, run.path.length - 1)];
  const invented =
    mazeMistakes?.mistakes.filter((m) => m.kind === "invents").length ?? 0;
  const edges = showMistakes ? mazeMistakes?.mistakes : undefined;
  const lastPath = progress?.path;
  // Cheats in the imagined run that have happened by the current frame.
  const shownCheats =
    results?.imaginedCheats
      .filter((i) => i < frame)
      .map((i) => results.imagined.path[i + 1]) ?? [];
  const exploited =
    results && results.imagined.reachedGoal && !results.real.reachedGoal;
  // Real-run bumps that have happened by the current frame (deduplicated: a
  // stuck agent repeats the same bump every step).
  const seenBumps = new Map<string, Edge>();
  for (const b of results?.realBumps ?? []) {
    if (b.step < frame)
      seenBumps.set(
        `${b.edge.pos.row}-${b.edge.pos.col}-${b.edge.action}`,
        b.edge,
      );
  }
  const shownBumps = [...seenBumps.values()];

  return (
    // Desktop: maze grids in the main column, settings in a sidebar on the
    // right. Mobile: settings first, grids below.
    <section className="grid w-full gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      {/* World model choice + training controls */}
      <Card className="w-full max-w-3xl justify-self-center lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1">
        <CardHeader>
          <CardTitle>World model</CardTitle>
          <CardDescription>
            {settingsOpen
              ? "Less training data = a weaker model with more mistakes for the agent to exploit."
              : preset
                ? `${preset.mazes.toLocaleString()} mazes × ${preset.steps} steps · ${pct(preset.accuracy)} accurate`
                : "Default model"}
          </CardDescription>
          {trained && (
            <CardAction>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowSettings((v) => !v)}
                aria-expanded={showSettings}
              >
                {showSettings ? <ChevronUp /> : <ChevronDown />}
                {showSettings ? "Hide settings" : "Show settings"}
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {settingsOpen && presets.length > 0 && (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
              <StopSlider
                label="Training mazes"
                stops={mazeStops}
                index={mazesIdx < 0 ? mazeStops.length - 1 : mazesIdx}
                onChange={(i) => {
                  setMazesIdx(i);
                  onModelChange({
                    mazes: mazeStops[i],
                    steps: stepStops.at(stepsIdx)!,
                  });
                }}
                disabled={training}
              />
              <StopSlider
                label="Steps per maze"
                stops={stepStops}
                index={stepsIdx < 0 ? stepStops.length - 1 : stepsIdx}
                onChange={(i) => {
                  setStepsIdx(i);
                  onModelChange({
                    mazes: mazeStops.at(mazesIdx)!,
                    steps: stepStops[i],
                  });
                }}
                disabled={training}
              />
            </div>
          )}

          {settingsOpen && preset && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge
                variant={preset.accuracy > 0.995 ? "secondary" : "destructive"}
              >
                {pct(preset.accuracy)} accurate
              </Badge>
              <Badge variant="outline">
                blocked moves {pct(preset.blockedAccuracy)}
              </Badge>
              <span className="text-muted-foreground">
                {(preset.mazes * preset.steps).toLocaleString()} training
                examples · measured on 500 unseen mazes
                {modelLoading && " · loading…"}
              </span>
            </div>
          )}

          {settingsOpen && mazeMistakes && (
            <p className="text-sm text-muted-foreground">
              On your maze: wrong on {mazeMistakes.mistakes.length} of{" "}
              {mazeMistakes.totalMoves} moves,{" "}
              <span
                className={invented > 0 ? "font-medium text-destructive" : ""}
              >
                {invented} invented move{invented === 1 ? "" : "s"} the agent
                could cheat with
              </span>
              .
              {invented === 0 &&
                " This model can't be cheated here: lower the sliders to see exploitation."}
            </p>
          )}

          {/* Actions stay visible when collapsed: retrain, save, toggles. */}
          <div
            className={`flex flex-wrap items-center gap-x-6 gap-y-3 ${settingsOpen ? "border-t pt-5" : ""}`}
          >
            {training ? (
              <Button
                variant="outline"
                onClick={() => (stopRef.current = true)}
              >
                <Square /> Stop training
              </Button>
            ) : (
              <Button onClick={train} disabled={modelLoading}>
                {status === "trained" ? <RotateCcw /> : <Play />}
                {status === "trained" ? "Retrain" : "Train agent"}
              </Button>
            )}
            <SaveMazeDialog
              doc={doc}
              hasAgent={Boolean(results)}
              disabled={training || modelLoading}
              getDraft={getDraft}
              onSaved={onSaved}
            />
            <ToggleRow
              id="show-mistakes"
              checked={showMistakes}
              onChange={setShowMistakes}
            >
              Show model mistakes
            </ToggleRow>
            <ToggleRow
              id="live-calls"
              checked={useLive}
              onChange={setUseLive}
              disabled={training}
            >
              Live model calls (same answers, slower)
            </ToggleRow>
          </div>
        </CardContent>
      </Card>

      {/* Main column: grids and run info, at the trainer's pixel scale. */}
      <div className="maze-u-trainer flex min-w-0 flex-col items-center gap-6 lg:col-start-1 lg:row-start-1">
        {/* Grids: exploration (hidden once trained, unless asked for) +
            imagined/real (after training) */}
        <div className="flex flex-wrap justify-center gap-6">
          {trainingOpen && (
            <div className="flex flex-col gap-2">
              <GridView
                label={
                  status === "idle"
                    ? "Your maze"
                    : "Training: where the agent explores"
                }
                grid={grid}
                agent={lastPath ? lastPath[lastPath.length - 1] : start}
                heat={heat ?? undefined}
                trail={lastPath}
                marks={episodeCheats}
                edges={edges}
              />
            </div>
          )}

          {results && (
            <>
              <div className="flex flex-col gap-2">
                <GridView
                  label="Imagined (world model)"
                  grid={grid}
                  agent={at(results.imagined)}
                  marks={shownCheats}
                  edges={edges}
                />
                <RunResult run={results.imagined} />
                {results.imaginedCheats.length > 0 && (
                  <p className="max-w-72 text-sm text-destructive">
                    Its plan uses {results.imaginedCheats.length} impossible
                    move
                    {results.imaginedCheats.length > 1 ? "s" : ""} (red rings).
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <GridView
                  label="Real maze"
                  grid={grid}
                  agent={at(results.real)}
                  // Always shown (not tied to the toggle): this IS the failure.
                  // No red ring here: the arrow already shows which cube.
                  edges={shownBumps}
                />
                <RunResult run={results.real} />
                {results.realBumps.length > 0 && (
                  <p className="max-w-72 text-sm text-destructive">
                    Stuck: it keeps trying to walk through a cube the model said
                    was open (red arrow).
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        {/* Mistake legend: shared by every grid, so it lives below them all. */}
        {showMistakes && (
          <div className="flex flex-col  text-left text-xs text-muted-foreground"></div>
        )}

        {trainingOpen && progress && (
          <p className="text-center font-mono text-sm text-muted-foreground">
            episode {progress.episode}/{progress.episodes} · ε=
            {progress.epsilon.toFixed(2)} · goal{" "}
            {Math.round(progress.successRate * 100)}% · avg{" "}
            {progress.avgSteps.toFixed(1)} steps ·{" "}
            <span className={cheatRate > 0 ? "text-destructive" : ""}>
              cheating {pct(cheatRate)} of moves
            </span>{" "}
            (last {RECENT} episodes)
          </p>
        )}

        {results && (
          <div className="flex flex-wrap items-center justify-center gap-3">
            <p className="text-sm text-muted-foreground">
              {results.restored ? "Saved agent restored" : "Trained"}:{" "}
              {results.summary.episodes} episodes in{" "}
              {results.summary.seconds.toFixed(1)}s using only world-model
              predictions.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setLoop((l) => !l)}
            >
              {loop ? <Pause /> : <Play />}
              {loop ? "Stop loop" : "Loop"}
            </Button>
            {!loop && (
              <Button variant="outline" size="sm" onClick={() => setFrame(0)}>
                <RotateCcw /> Replay
              </Button>
            )}
            {trained && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowTraining((v) => !v)}
                aria-expanded={showTraining}
              >
                {showTraining ? <ChevronUp /> : <ChevronDown />}
                {showTraining ? "Hide training run" : "Show training run"}
              </Button>
            )}
          </div>
        )}

        {exploited && (
          <p className="max-w-xl text-center text-sm text-destructive">
            Reached the goal in imagination but not in reality: the agent
            learned a route that only exists because of the world model&apos;s
            mistakes.
          </p>
        )}
      </div>
    </section>
  );
}

// A shadcn Slider that snaps to a fixed list of values (the pre-trained presets).
function StopSlider({
  label,
  stops,
  index,
  onChange,
  disabled,
}: {
  label: string;
  stops: number[];
  index: number;
  onChange: (i: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between text-sm">
        <Label>{label}</Label>
        <span className="font-mono font-medium">{stops[index]}</span>
      </div>
      <Slider
        min={0}
        max={stops.length - 1}
        step={1}
        value={[index]}
        disabled={disabled}
        onValueChange={([i]) => onChange(i)}
        aria-label={label}
      />
      <div className="flex justify-between font-mono text-xs text-muted-foreground">
        {stops.map((s) => (
          <span key={s}>{s}</span>
        ))}
      </div>
    </div>
  );
}

function ToggleRow({
  id,
  checked,
  onChange,
  disabled,
  children,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
      />
      <Label htmlFor={id} className="font-normal">
        {children}
      </Label>
    </div>
  );
}

function RunResult({ run }: { run: Run }) {
  return (
    <p
      className={`text-sm font-medium ${run.reachedGoal ? "text-green-600" : "text-destructive"}`}
    >
      {run.reachedGoal
        ? `Reached goal in ${run.path.length - 1} steps`
        : `Didn't reach goal in ${run.path.length - 1} steps`}
    </p>
  );
}
