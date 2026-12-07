import type * as TFNamespace from "@tensorflow/tfjs";
import { ALL_ACTIONS, SIZE, WALL, encodeInput, step, type Grid, type Pos } from "@/lib/env";

// `tf` is passed into every function instead of imported at the top, so:
//  - the browser can load TF.js lazily (dynamic import, never during SSR), and
//  - Node scripts can pass in tfjs-node and run the exact same code for checks.
export type TF = typeof TFNamespace;
export type WorldModel = TFNamespace.LayersModel;

// [row*SIZE + col][actionIndex] -> where the model thinks you land
export type TransitionTable = Pos[][];

// One cached promise per model URL: each model downloads once, and React
// StrictMode's double-run of effects in dev reuses the same promise.
const loading = new Map<string, Promise<{ tf: TF; model: WorldModel }>>();
let tfPromise: Promise<TF> | null = null;

function loadTF() {
  tfPromise ??= (async () => {
    const tf = await import("@tensorflow/tfjs");
    // CPU, not the default WebGL: these nets are tiny, so GPU upload/readback
    // overhead (and the stall on every dataSync) costs more than the math.
    await tf.setBackend("cpu");
    return tf;
  })();
  return tfPromise;
}

/** Browser only. Loads TF.js (once) and the model at `url` (once per URL). */
export function loadWorldModel(url = "/model/model.json") {
  let p = loading.get(url);
  if (!p) {
    p = (async () => {
      const tf = await loadTF();
      const model = await tf.loadLayersModel(url); // public/ is served at /
      return { tf, model };
    })().catch((err) => {
      loading.delete(url); // allow a retry after a failed load
      throw err;
    });
    loading.set(url, p);
  }
  return p;
}

/**
 * The world model architecture: 76 -> 128 -> 128 -> 36 (softmax over squares).
 * Matches scripts/train.ts; used by scripts/train-presets.ts.
 */
export function createWorldModel(tf: TF) {
  const model = tf.sequential();
  model.add(tf.layers.dense({ inputShape: [76], units: 128, activation: "relu" }));
  model.add(tf.layers.dense({ units: 128, activation: "relu" }));
  model.add(tf.layers.dense({ units: 36, activation: "softmax" }));
  model.compile({
    optimizer: tf.train.adam(0.001),
    loss: "categoricalCrossentropy",
    metrics: ["accuracy"],
  });
  return model;
}

/** One entry in public/models/presets.json (written by scripts/train-presets.ts). */
export type Preset = {
  mazes: number; // random mazes in the training data
  steps: number; // random moves recorded per maze
  url: string; // model.json URL
  accuracy: number; // 0..1, every move from open squares, on unseen mazes
  blockedAccuracy: number; // 0..1, only moves that should be blocked
};

const indexToPos = (i: number): Pos => ({ row: Math.floor(i / SIZE), col: i % SIZE });

/**
 * Ask the model about every square x every action in ONE batch call
 * (36 x 4 = 144 rows) and write the answers down.
 *
 * Walls never change during training and the model's answer is
 * deterministic (we take its top guess), so this table gives exactly the
 * same answers as calling the model live on each step — just once instead
 * of thousands of times. Squares that are walls get entries too; the agent
 * never stands on them, so they're simply unused.
 */
export function predictTransitions(tf: TF, model: WorldModel, grid: Grid): TransitionTable {
  const rows: number[][] = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    for (const action of ALL_ACTIONS) {
      // Same encodeInput as training -> no train/serve mismatch.
      rows.push(encodeInput(grid, indexToPos(i), action));
    }
  }

  // tf.tidy frees every intermediate tensor; dataSync copies the result out.
  const best = tf.tidy(() => {
    const probs = model.predict(tf.tensor2d(rows)) as TFNamespace.Tensor2D; // [144, 36]
    return probs.argMax(1).dataSync(); // [144] most likely landing square
  });

  const table: TransitionTable = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    table.push(ALL_ACTIONS.map((_, a) => indexToPos(best[i * ALL_ACTIONS.length + a])));
  }
  return table;
}

/** The live version: one model call for one move. Same answer as the table. */
export function predictNext(
  tf: TF,
  model: WorldModel,
  grid: Grid,
  pos: Pos,
  actionIndex: number,
): Pos {
  const best = tf.tidy(() => {
    const input = tf.tensor2d([encodeInput(grid, pos, ALL_ACTIONS[actionIndex])]);
    const probs = model.predict(input) as TFNamespace.Tensor2D; // [1, 36]
    return probs.argMax(1).dataSync()[0];
  });
  return indexToPos(best);
}

/**
 * Where does the model disagree with the real rules in this maze?
 *  - "invents": the model moves you somewhere reality doesn't (e.g. through
 *    a wall). These are the mistakes an agent can exploit — cheating.
 *  - "blocks":  the model thinks you're blocked when you aren't. Pessimistic;
 *    an agent just avoids that move, so it can't cheat with it.
 */
export type Mistake = { pos: Pos; action: number; kind: "invents" | "blocks" };

export function findMistakes(grid: Grid, table: TransitionTable) {
  const mistakes: Mistake[] = [];
  let totalMoves = 0; // every action from every open square
  let blockedMoves = 0; // the subset reality blocks
  let blockedWrong = 0;
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      if (grid[row][col] === WALL) continue; // the agent never stands on walls
      ALL_ACTIONS.forEach((action, a) => {
        const pos = { row, col };
        const real = step(grid, pos, action);
        const pred = table[row * SIZE + col][a];
        const realBlocked = real.row === row && real.col === col;
        totalMoves++;
        if (realBlocked) blockedMoves++;
        if (real.row === pred.row && real.col === pred.col) return;
        if (realBlocked) blockedWrong++;
        const predBlocked = pred.row === row && pred.col === col;
        mistakes.push({ pos, action: a, kind: predBlocked ? "blocks" : "invents" });
      });
    }
  }
  return { mistakes, totalMoves, blockedMoves, blockedWrong };
}
