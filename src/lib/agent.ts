import type * as TFNamespace from "@tensorflow/tfjs";
import { ALL_ACTIONS, SIZE, outcome, stepEnv, type Grid, type Pos, type StepResult } from "@/lib/env";
import type { TF, TransitionTable } from "@/lib/worldModel";

const NUM_STATES = SIZE * SIZE; // agent input: its position only (one-hot, 36)
const NUM_ACTIONS = ALL_ACTIONS.length; // 4
const idx = (p: Pos) => p.row * SIZE + p.col;

// ---------------------------------------------------------------------------
// Step functions: "I'm here and do action a — what happens?"
// The agent only ever sees this interface, so it can't tell (and doesn't
// care) whether answers come from the real maze or the world model.
// ---------------------------------------------------------------------------
export type StepFn = (pos: Pos, actionIndex: number) => StepResult;

/** Ground truth: the hand-coded rules in env.ts. Used only for testing. */
export const realStep =
  (grid: Grid): StepFn =>
  (pos, a) =>
    stepEnv(grid, pos, ALL_ACTIONS[a]);

/**
 * Imagination: `next` says where the world model thinks you land; the reward
 * is computed by hand from that landing square with the same rule as the real
 * env (outcome). Pass a table lookup or a live model call as `next`.
 */
export const imaginedStep =
  (grid: Grid, next: (pos: Pos, actionIndex: number) => Pos): StepFn =>
  (pos, a) => {
    const landed = next(pos, a);
    return { pos: landed, ...outcome(grid, landed) };
  };

/** `next` backed by the cached 144-answer table. */
export const fromTable =
  (table: TransitionTable) =>
  (pos: Pos, a: number): Pos =>
    table[idx(pos)][a];

// ---------------------------------------------------------------------------
// DQN agent
// ---------------------------------------------------------------------------
export type TrainOptions = {
  episodes: number;
  maxSteps: number; // per episode; stops endless wandering early in training
  gamma: number; // discount: reward now beats the same reward later -> shorter paths
  learningRate: number;
  batchSize: number;
  bufferSize: number;
  warmup: number; // collect this many moves before learning starts
  targetSync: number; // copy Q-net -> target net every N updates
  epsilonEnd: number;
  epsilonDecayFraction: number; // fraction of episodes over which epsilon falls 1 -> end
};

export const DEFAULT_OPTIONS: TrainOptions = {
  episodes: 300,
  maxSteps: 50,
  gamma: 0.95,
  learningRate: 1e-3,
  batchSize: 32,
  bufferSize: 5000,
  warmup: 200,
  targetSync: 200,
  epsilonEnd: 0.05,
  epsilonDecayFraction: 0.7,
};

export type Progress = {
  episode: number;
  episodes: number;
  epsilon: number;
  successRate: number; // reached goal, last 20 episodes (with exploration on)
  avgSteps: number; // last 20 episodes
  path: Pos[]; // squares visited in this episode (start included), for visualising exploration
  actions: number[]; // actions[i] took the agent from path[i] to path[i+1]
};

export type Run = { path: Pos[]; actions: number[]; reachedGoal: boolean };

type Experience = { s: number; a: number; r: number; s2: number; done: boolean };

export class DQNAgent {
  private q: TFNamespace.Sequential; // learns: "how good is each action from here?"
  private target: TFNamespace.Sequential; // lagged copy used to compute learning targets
  private optimizer: TFNamespace.Optimizer;
  private buffer: Experience[] = [];
  private updates = 0;
  readonly opts: TrainOptions;

  constructor(
    private tf: TF,
    opts: Partial<TrainOptions> = {},
  ) {
    this.opts = { ...DEFAULT_OPTIONS, ...opts };
    this.q = this.buildNet();
    this.target = this.buildNet();
    this.target.trainable = false; // only ever overwritten by syncTarget()
    this.syncTarget();
    this.optimizer = tf.train.adam(this.opts.learningRate);
  }

  // 36 -> 64 -> 4. Output layer is linear: Q-values are unbounded scores, not probabilities.
  private buildNet() {
    const net = this.tf.sequential();
    net.add(this.tf.layers.dense({ inputShape: [NUM_STATES], units: 64, activation: "relu" }));
    net.add(this.tf.layers.dense({ units: NUM_ACTIONS }));
    return net;
  }

  private syncTarget() {
    this.target.setWeights(this.q.getWeights());
  }

  private oneHot(states: number[]) {
    return this.tf.oneHot(this.tf.tensor1d(states, "int32"), NUM_STATES).toFloat();
  }

  /** Q-values for every square at once: [36][4]. Cheap (one batch call). */
  allQ(): number[][] {
    const flat = this.tf.tidy(() => {
      const all = Array.from({ length: NUM_STATES }, (_, i) => i);
      return (this.q.predict(this.oneHot(all)) as TFNamespace.Tensor2D).dataSync();
    });
    return Array.from({ length: NUM_STATES }, (_, i) =>
      Array.from(flat.slice(i * NUM_ACTIONS, (i + 1) * NUM_ACTIONS)),
    );
  }

  private qValues(s: number): number[] {
    return this.tf.tidy(() =>
      Array.from((this.q.predict(this.oneHot([s])) as TFNamespace.Tensor2D).dataSync()),
    );
  }

  /**
   * Train purely through `stepFn` (imagination, in this app). Yields to the
   * browser after every episode so the page stays responsive.
   */
  async train(
    stepFn: StepFn,
    start: Pos,
    onProgress?: (p: Progress) => void,
    shouldStop?: () => boolean,
  ): Promise<Progress> {
    const o = this.opts;
    const recent: { reached: boolean; steps: number }[] = [];
    let progress: Progress = { episode: 0, episodes: o.episodes, epsilon: 1, successRate: 0, avgSteps: 0, path: [start], actions: [] };

    for (let ep = 0; ep < o.episodes; ep++) {
      // Exploration: start fully random, trust the network more over time.
      const epsilon = Math.max(o.epsilonEnd, 1 - ((1 - o.epsilonEnd) * ep) / (o.episodes * o.epsilonDecayFraction));
      let pos = start;
      let steps = 0;
      let reached = false;
      const path: Pos[] = [start];
      const actions: number[] = [];

      for (let t = 0; t < o.maxSteps; t++) {
        const s = idx(pos);
        const a =
          Math.random() < epsilon ? Math.floor(Math.random() * NUM_ACTIONS) : argMax(this.qValues(s));

        const result = stepFn(pos, a);
        this.remember({ s, a, r: result.reward, s2: idx(result.pos), done: result.done });

        if (this.buffer.length >= o.warmup) this.learn();

        pos = result.pos;
        path.push(pos);
        actions.push(a);
        steps++;
        if (result.done) {
          reached = true;
          break;
        }
      }

      recent.push({ reached, steps });
      if (recent.length > 20) recent.shift();
      progress = {
        episode: ep + 1,
        episodes: o.episodes,
        epsilon,
        successRate: recent.filter((e) => e.reached).length / recent.length,
        avgSteps: recent.reduce((sum, e) => sum + e.steps, 0) / recent.length,
        path,
        actions,
      };
      onProgress?.(progress);

      await this.tf.nextFrame(); // let React repaint between episodes
      if (shouldStop?.()) break;
    }
    return progress;
  }

  private remember(e: Experience) {
    this.buffer.push(e);
    if (this.buffer.length > this.opts.bufferSize) this.buffer.shift(); // forget the oldest
  }

  /**
   * One DQN update on a random batch of past moves (replay). Random batches
   * break up the strong correlation between consecutive moves, which keeps
   * learning stable.
   *
   * Target:  y = r + gamma * max_a' Q_target(s', a')   (just r if the episode ended)
   * Loss:    (Q(s, a) - y)^2, only for the action actually taken.
   */
  private learn() {
    const { tf, opts } = this;
    const batch = Array.from(
      { length: opts.batchSize },
      () => this.buffer[Math.floor(Math.random() * this.buffer.length)],
    );

    tf.tidy(() => {
      const states = this.oneHot(batch.map((b) => b.s));
      const nextStates = this.oneHot(batch.map((b) => b.s2));
      const rewards = tf.tensor1d(batch.map((b) => b.r));
      const notDone = tf.tensor1d(batch.map((b) => (b.done ? 0 : 1)));
      const actionMask = tf.oneHot(tf.tensor1d(batch.map((b) => b.a), "int32"), NUM_ACTIONS).toFloat();

      // Computed outside the gradient: targets are treated as fixed labels.
      const maxNextQ = (this.target.predict(nextStates) as TFNamespace.Tensor2D).max(1);
      const y = rewards.add(maxNextQ.mul(notDone).mul(opts.gamma));

      this.optimizer.minimize(() => {
        const q = this.q.apply(states, { training: true }) as TFNamespace.Tensor2D;
        const qTaken = q.mul(actionMask).sum(1); // Q(s, a) for the action that was taken
        return tf.losses.meanSquaredError(y, qTaken) as TFNamespace.Scalar;
      });
    });

    this.updates++;
    if (this.updates % opts.targetSync === 0) this.syncTarget();
  }

  /** Follow the learned policy with no exploration (training is not affected). */
  runGreedy(stepFn: StepFn, start: Pos, maxSteps = this.opts.maxSteps): Run {
    const q = this.allQ(); // policy is fixed during a run, so one snapshot is enough
    const path: Pos[] = [start];
    const actions: number[] = [];
    let pos = start;
    for (let t = 0; t < maxSteps; t++) {
      const a = argMax(q[idx(pos)]);
      const result = stepFn(pos, a);
      pos = result.pos;
      path.push(pos);
      actions.push(a);
      if (result.done) return { path, actions, reachedGoal: true };
    }
    return { path, actions, reachedGoal: false };
  }

  /** The Q-network's weights as plain numbers (for saving). */
  exportWeights(): { shape: number[]; values: number[] }[] {
    return this.q.getWeights().map((w) => ({ shape: w.shape, values: Array.from(w.dataSync()) }));
  }

  /** Restore saved weights (shapes must match this architecture). */
  importWeights(weights: { shape: number[]; values: number[] }[]) {
    const current = this.q.getWeights();
    const same =
      weights.length === current.length &&
      weights.every((w, i) => w.shape.join() === current[i].shape.join());
    if (!same) throw new Error("Saved agent doesn't match this network's shape.");
    const tensors = weights.map((w) => this.tf.tensor(w.values, w.shape));
    this.q.setWeights(tensors); // copies values into the layer variables
    tensors.forEach((t) => t.dispose());
    this.syncTarget();
  }

  dispose() {
    this.q.dispose();
    this.target.dispose();
    this.optimizer.dispose();
  }
}

function argMax(values: number[]): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) if (values[i] > values[best]) best = i;
  return best;
}
