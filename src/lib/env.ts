export const SIZE = 6;
export const EMPTY = 0,
  WALL = 1,
  GOAL = 2;

// order matches the one-hot vector: [up, down, left, right]
const MOVES = [
  [-1, 0], // up
  [1, 0], // down
  [0, -1], // left
  [0, 1], // right
];

export type Pos = { row: number; col: number };
export type Grid = number[][];
export type Action = [number, number, number, number];
export type Dataset = {
  mazes: Grid[];
  moves: number[][]; // [mazeId, row, col, action, nextRow, nextCol, reward, done]
};
export type StepResult = { pos: Pos; reward: number; done: boolean };

export const UP: Action = [1, 0, 0, 0];
export const DOWN: Action = [0, 1, 0, 0];
export const LEFT: Action = [0, 0, 1, 0];
export const RIGHT: Action = [0, 0, 0, 1];

export const ALL_ACTIONS: Action[] = [UP, DOWN, LEFT, RIGHT];
const randInt = (n: number) => Math.floor(Math.random() * n);

export type Sample = {
  input: number[];
  target: number[];
  reward: number;
  done: boolean;
};

/**
 * Moves agent within bounds
 *
 * @param {Grid} grid - The 6x6 grid in 2d array form
 * @param {Pos} pos - The agent's current position, [x,y]
 * @param {Action} action - The intended agent action
 * @returns {array} Updated grid with agent position
 */
export function step(grid: Grid, pos: Pos, action: Action): Pos {
  // find which slot of the vector is 1, then look up its move
  const [dr, dc] = MOVES[action.indexOf(1)];
  const row = pos.row + dr;
  const col = pos.col + dc;

  const outOfBounds = row < 0 || row >= SIZE || col < 0 || col >= SIZE;
  if (outOfBounds || grid[row][col] === WALL) {
    return pos; // blocked: stay in place
  }
  return { row, col };
}

/**
 * World-model input: walls + agent position + action.
 * The goal is deliberately NOT included — it never changes where the agent
 * ends up, so the model shouldn't see it. Reward is computed by hand from the
 * predicted position instead; the agent's policy is what needs the goal.
 *
 * @param {array} grid - The grid, with 0's for empty, 1's for walls, 2's for goal
 * @param {array} pos - Agent position
 * @param {array} action - Intended action for agent
 * @returns {array} Wall grid + agent grid + action vector (76 values)
 */
export function encodeInput(grid: Grid, pos: Pos, action: Action): number[] {
  const walls: number[] = [];
  const agent: number[] = [];

  // row by row, left to right: the same order as the flattened example
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      walls.push(grid[r][c] === WALL ? 1 : 0);
      agent.push(r === pos.row && c === pos.col ? 1 : 0);
    }
  }

  // 36 + 36 + 4 = 76
  return [...walls, ...agent, ...action];
}

/**
 * Encodes agent position into 36 dimension array
 *
 * @param {Pos} nextPos - The agent position, [x,y]
 * @returns {array} Flattened 6x6 grid in single array, 1,0's indicating agent position
 */
export function encodeTarget(nextPos: Pos): number[] {
  const target = Array(SIZE * SIZE).fill(0);
  target[nextPos.row * SIZE + nextPos.col] = 1;
  return target;
}

/**
 * Calls step and then checks if agent has reached goal
 *
 * @param {Grid} grid - The 6x6 grid in 2d array form
 * @param {Pos} pos - The agent's current position, [x,y]
 * @param {Action} action - The intended agent action
 * @returns {dictionary} Po
 */
export function stepEnv(grid: Grid, pos: Pos, action: Action): StepResult {
  const next = step(grid, pos, action);
  return { pos: next, ...outcome(grid, next) };
}

/**
 * The reward rule, on its own: +1 and episode over on the goal, -0.01 per
 * step otherwise. Shared by the real env and imagined (world-model) steps,
 * so both are scored identically — only *where you land* differs.
 *
 * @param {Grid} grid - The 6x6 grid (0 empty, 1 wall, 2 goal)
 * @param {Pos} pos - Where the agent landed
 */
export function outcome(grid: Grid, pos: Pos): { reward: number; done: boolean } {
  const reachedGoal = grid[pos.row][pos.col] === GOAL;
  return { reward: reachedGoal ? 1 : -0.01, done: reachedGoal };
}

/**
 * Breadth-first search from start: can the agent reach the goal at all?
 * Neighbours come from step() itself, so "reachable" uses exactly the same
 * movement rules as the real environment (walls and edges block).
 *
 * @param {Grid} grid - The 6x6 grid (0 empty, 1 wall, 2 goal)
 * @param {Pos} start - The agent's starting position
 * @returns {boolean} true if some sequence of moves reaches the goal
 */
export function isSolvable(grid: Grid, start: Pos): boolean {
  const seen = new Set<number>([start.row * SIZE + start.col]);
  const queue: Pos[] = [start];

  while (queue.length > 0) {
    const pos = queue.shift()!;
    if (grid[pos.row][pos.col] === GOAL) return true;

    for (const action of ALL_ACTIONS) {
      const next = step(grid, pos, action);
      const key = next.row * SIZE + next.col;
      if (!seen.has(key)) {
        // blocked moves return pos itself, which is already in seen
        seen.add(key);
        queue.push(next);
      }
    }
  }
  return false; // explored every reachable cell, no goal
}

/**
 * Generates corresponding arrays of grid mazes and agent moves/results
 *
 * @param {number} numMazes - Total number of mazes to generate
 * @param {number} stepsPerMaze - The agent's current position, [x,y]
 * @returns {mazes} numMazes length array of 6x6 mazes (0 for empty, 1 for obstacle, 2 for goal) ~ does not contain agent pos
 * @returns {rows} Array containing [mazeId, row, col, action, nextRow, nextCol, reward, done] where action contains (0 = up, 1 = down, 2 = left, 3 = right)
 */
export function collectRaw(numMazes: number, stepsPerMaze: number): Dataset {
  const mazes: Grid[] = [];
  const moves: number[][] = [];

  for (let m = 0; m < numMazes; m++) {
    const { grid, empties } = randomMaze();
    mazes.push(grid);
    let pos = empties[randInt(empties.length)];

    for (let t = 0; t < stepsPerMaze; t++) {
      const a = randInt(4);
      const result = stepEnv(grid, pos, ALL_ACTIONS[a]);
      moves.push([
        m,
        pos.row,
        pos.col,
        a,
        result.pos.row,
        result.pos.col,
        result.reward,
        result.done ? 1 : 0,
      ]);
      pos = result.done ? empties[randInt(empties.length)] : result.pos;
    }
  }
  return { mazes, moves };
}

/**
 * Generates a random maze
 *
 * @param {number} numMazes - Total number of mazes to generate
 * @param {number} stepsPerMaze - The agent's current position, [x,y]
 * @returns {mazes} numMazes length array of 6x6 mazes (0 for empty, 1 for obstacle, 2 for goal) ~ does not contain agent pos
 * @returns {rows} Array containing [mazeId, row, col, action, nextRow, nextCol, reward, done] where action contains (0 = up, 1 = down, 2 = left, 3 = right)
 */
function randomMaze(wallProb = 0.2): { grid: Grid; empties: Pos[] } {
  while (true) {
    const grid: Grid = Array.from({ length: SIZE }, () =>
      Array(SIZE).fill(EMPTY),
    );
    const empties: Pos[] = [];
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (Math.random() < wallProb) grid[r][c] = WALL;
        else empties.push({ row: r, col: c });
      }
    }
    if (empties.length < 2) continue; // need room for a goal and an agent

    const g = empties.splice(randInt(empties.length), 1)[0];
    grid[g.row][g.col] = GOAL;
    return { grid, empties }; // empties = cells where the agent may start
  }
}

// used by train.ts: turn one saved row back into a model-ready sample
export function moveToSample(ds: Dataset, move: number[]): Sample {
  const [m, r, c, a, nr, nc, reward, done] = move;
  return {
    input: encodeInput(ds.mazes[m], { row: r, col: c }, ALL_ACTIONS[a]),
    target: encodeTarget({ row: nr, col: nc }),
    reward,
    done: done === 1,
  };
}
