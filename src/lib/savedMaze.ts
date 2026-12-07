import { EMPTY, GOAL, SIZE, WALL, isSolvable, type Grid, type Pos } from "@/lib/env";

/** A trained agent, as saved. Runs/cheats are NOT stored: they're recomputed
 *  on load from these weights + the world model, so they can't go stale. */
export type SavedAgent = {
  weights: { shape: number[]; values: number[] }[]; // Q-net, 36 -> 64 -> 4
  heat: number[] | null; // final exploration heatmap (36 values, 0..1)
  summary: {
    episodes: number;
    successRate: number; // last 20 training episodes, in imagination
    seconds: number;
    imaginedReached: boolean;
    realReached: boolean;
  };
};

export type ModelChoice = { mazes: number; steps: number }; // world-model preset

/** What the user edits and saves (no id/timestamps yet). */
export type MazeDraft = {
  name: string;
  grid: Grid;
  start: Pos;
  model: ModelChoice;
  agent: SavedAgent | null;
};

export type SavedMaze = MazeDraft & { id: string; createdAt: string; updatedAt: string };

export const MAX_NAME = 80;

const isInt = (x: unknown): x is number => Number.isInteger(x);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

function parseGrid(x: unknown): Grid | null {
  if (!Array.isArray(x) || x.length !== SIZE) return null;
  let goals = 0;
  for (const row of x) {
    if (!Array.isArray(row) || row.length !== SIZE) return null;
    for (const c of row) {
      if (c !== EMPTY && c !== WALL && c !== GOAL) return null;
      if (c === GOAL) goals++;
    }
  }
  return goals === 1 ? (x as Grid) : null;
}

function parsePos(x: unknown): Pos | null {
  if (!isObj(x) || !isInt(x.row) || !isInt(x.col)) return null;
  if (x.row < 0 || x.row >= SIZE || x.col < 0 || x.col >= SIZE) return null;
  return { row: x.row, col: x.col };
}

function parseAgent(x: unknown): SavedAgent | null {
  if (!isObj(x) || !Array.isArray(x.weights) || !isObj(x.summary)) return null;
  for (const w of x.weights) {
    if (!isObj(w) || !Array.isArray(w.shape) || !Array.isArray(w.values)) return null;
    if (!w.shape.every(isInt) || !w.values.every(isNum)) return null;
    const size = (w.shape as number[]).reduce((a, b) => a * b, 1);
    if (size !== w.values.length) return null;
  }
  const s = x.summary;
  if (!isInt(s.episodes) || !isNum(s.successRate) || !isNum(s.seconds)) return null;
  if (typeof s.imaginedReached !== "boolean" || typeof s.realReached !== "boolean") return null;
  const heat =
    Array.isArray(x.heat) && x.heat.length === SIZE * SIZE && x.heat.every(isNum)
      ? (x.heat as number[])
      : null;
  return { weights: x.weights as SavedAgent["weights"], heat, summary: s as SavedAgent["summary"] };
}

/**
 * Validate anything claiming to be a maze draft (from localStorage, the
 * database, or the editor before a write). Returns null if it's not usable.
 */
export function parseDraft(x: unknown): MazeDraft | null {
  if (!isObj(x)) return null;
  const name = typeof x.name === "string" ? x.name.trim() : "";
  if (name.length < 1 || name.length > MAX_NAME) return null;
  const grid = parseGrid(x.grid);
  const start = parsePos(x.start);
  if (!grid || !start || grid[start.row][start.col] !== EMPTY) return null;
  if (!isSolvable(grid, start)) return null;
  const m = x.model;
  if (!isObj(m) || !isInt(m.mazes) || !isInt(m.steps)) return null;
  const agent = x.agent == null ? null : parseAgent(x.agent);
  if (x.agent != null && !agent) return null;
  return { name, grid, start, model: { mazes: m.mazes, steps: m.steps }, agent };
}

export function parseSavedMaze(x: unknown): SavedMaze | null {
  const draft = parseDraft(x);
  if (!draft || !isObj(x) || typeof x.id !== "string") return null;
  const createdAt = typeof x.createdAt === "string" ? x.createdAt : new Date(0).toISOString();
  const updatedAt = typeof x.updatedAt === "string" ? x.updatedAt : createdAt;
  return { ...draft, id: x.id, createdAt, updatedAt };
}

/** Same maze layout? (Used to decide whether a saved agent still applies.) */
export const sameLayout = (a: { grid: Grid; start: Pos }, b: { grid: Grid; start: Pos }) =>
  JSON.stringify([a.grid, a.start]) === JSON.stringify([b.grid, b.start]);
