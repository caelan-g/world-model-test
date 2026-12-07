# DESIGN.md: how and why it's built

This is a technical tour for someone who knows programming but has never seen this code. The README covers how to run and use it.

## Overview

### The idea, as a timeline

The project follows the same pipeline a "real" world-model project would, shrunk to a 6×6 grid:

1. **Real environment:** set up the "real world" environment with rules for how the player can actually move, the goal, and inputs and responses (`step`, `stepEnv`, the encoders in `src/lib/env.ts`).
2. **Collect data:** run a ton of simulations to gather training data and store it in JSON. These are kind of like "videos" of the world in motion (`scripts/generate-data.ts`).
3. **Train the world model** on that simulated data (`scripts/train.ts`, `scripts/train-presets.ts`).
4. **Measure world-model accuracy:** test the world model against the output of `step` on mazes and movements it has not seen before (`findMistakes()` in `src/lib/worldModel.ts`, used by `train-presets.ts`).
5. **Train an agent with the world model:** use the exported world model to train an agent to conquer a given maze, entirely in "imagination" (`src/lib/agent.ts`).
6. **Frontend:** build out a UI to visualise all of it (`src/components/`).

Steps 1–4 run **offline in Node**. Steps 5–6 run **live in the browser**.

### Main files and what each is responsible for

```
OFFLINE (Node, run once)                               ONLINE (browser, every visit)
─────────────────────────                              ──────────────────────────────
src/lib/env.ts  ← the "real environment" rules ─────── used by both sides
   │
scripts/generate-data.ts → data/transitions.json
   │
scripts/train.ts         → public/model/              src/lib/worldModel.ts  loads a model, asks it 144 questions
scripts/train-presets.ts → public/models/*/ +           │
                           public/models/presets.json  src/lib/agent.ts       DQN agent, trains on the answers
                                                         │
                                                       src/components/AgentTrainer.tsx  (train / show / save)
                                                       src/components/MazeEditor.tsx    (portal → robot → cubes → train)
                                                       src/components/GridView.tsx      (draws any grid + overlays)
                                                         │
                                                       src/lib/mazeStore.ts  → localStorage  or  Supabase `mazes` table
```

**Environment and data**

- **`src/lib/env.ts`** sets the ground rules for the environment. It's essentially "building" the environment, which would otherwise be the expensive, slow testing environment (for example, a real-world kitchen for a household robot).
  - `step(grid, pos, action)`: the true movement rule. Move one square, unless a cube or the edge blocks you, in which case you stay put.
  - `outcome(grid, pos)`: the reward rule. +1 and episode over on the portal, −0.01 otherwise.
  - `stepEnv(grid, pos, action)`: `step` + `outcome`, i.e. one real move with its reward.
  - `encodeInput(grid, pos, action)`: turns a situation into the world model's 76-number input (below).
  - `encodeTarget(nextPos)`: turns the answer into a 36-number one-hot target.
  - `randomMaze(wallProb = 0.2)` and `collectRaw(numMazes, stepsPerMaze)`: the simulator that generates training data from a random-walking agent.
  - `moveToSample(ds, move)`: rebuilds a model-ready (input, target) pair from one saved row.
  - `isSolvable(grid, start)`: checks all possible moves from the starting point, storing reachable squares in a set until every move is exhausted. If the goal never gets reached, the maze isn't solvable. It's a breadth-first search, and its neighbours come from `step()` itself, so "reachable" can never disagree with the real rules.
- **`scripts/generate-data.ts`**: `collectRaw(2000, 50)` writes 100,000 transitions to `data/transitions.json`. Each row is `[mazeId, row, col, action, nextRow, nextCol, reward, done]`. Mazes are stored once and referenced by id.

**World model**

- **`scripts/train.ts`**: trains the main model (76 → 128 → 128 → 36) with TensorFlow.js in Node, and saves it to `public/model/`.
- **`scripts/train-presets.ts`**: trains 16 models from weak to strong (100/500/1000/2000 mazes × 5/10/25/50 steps per maze). It measures each one on 500 fresh mazes and writes `public/models/presets.json`, which the sliders read.
- **`scripts/shim-node-util.ts`**: a 3-line Node 24 compatibility fix (see "A challenge I overcame").
- **`src/lib/worldModel.ts`** (browser and Node):
  - `loadWorldModel(url)` loads TF.js and a model once per URL.
  - `predictTransitions()` asks the model about all 144 (square × move) combinations in one batch.
  - `predictNext()` is the one-move "live" version.
  - `findMistakes()` compares a model's answers against `step()` and labels each mistake `invents` (the model moves you where reality wouldn't, e.g. through a cube) or `blocks` (it imagines a wall that isn't there).

**Agent**

- **`src/lib/agent.ts`**:
  - `DQNAgent` (Q-network 36 → 64 → 4, replay buffer, target network, ε-greedy).
  - The `StepFn` interface the agent learns through, and its two implementations: `realStep(grid)` and `imaginedStep(grid, next)`.
  - `runGreedy()` replays a trained agent.
  - `exportWeights()` / `importWeights()` handle saving.

**UI** (Next.js App Router, React, Tailwind, shadcn/ui)

- **`src/components/MazeEditor.tsx`**: the 4-stage flow. It owns the grid, the robot start and the stage, auto-advances after placing the portal or robot, and blocks "Continue" until `isSolvable`.
- **`src/components/GridView.tsx`**: draws _any_ grid, editable or read-only. It's used for the editor, the training view, the imagined run, the real run, and the saved-maze previews. Optional overlays: heatmap, trail, red rings, and mistake markers (red arrows, red bars, violet ghost cubes).
- **`src/components/AgentTrainer.tsx`**:
  - world-model sliders;
  - training with live stats;
  - working out where the robot cheated (`cheatSteps()`) and where it got stuck in reality (`blockedAttempts()`);
  - the looping imagined/real playback;
  - restoring a saved agent;
  - the Save button.
- **`src/components/Robot.tsx`, `Sprite.tsx`, `src/lib/sprites.ts`**: pixel-art rendering. **`src/lib/sound.ts`, `ButtonSounds.tsx`, `SoundToggle.tsx`**: sound effects. **`ThemeToggle.tsx`, `src/lib/theme.ts`**: dark and light mode.

**Saving and accounts**

- **`src/lib/savedMaze.ts`**: the saved shape (`SavedMaze`, `SavedAgent`) and `parseDraft()` / `parseSavedMaze()` validation.
- **`src/lib/mazeStore.ts`**: one `MazeStore` interface with two backends, `localStore` (localStorage) and `cloudStore` (Supabase). Also `importLocalToCloud()`.
- **`supabase/migrations/20261205000000_mazes.sql`**: the `mazes` table and its Row Level Security policies.
- **Routes:**
  - `/`: the editor
  - `/mazes`: list (`MazeList.tsx`)
  - `/mazes/[id]`: open one (`SavedMazeLoader.tsx`)
  - `/login`, `/signup`: `AuthForm.tsx` + server actions in `src/app/login/actions.ts`
  - `/account`
  - `/auth/signout`
- **`src/proxy.ts`**: refreshes the Supabase session cookie on every request. In Next 16, "middleware" is renamed "proxy".

### The environment, encoded

Here's an example maze:

```
A . . . . .        A: agent (robot)
. # # . . .        G: goal (portal)
. . . . # .        #: obstacle (cube)
. # . . # G
. . . . . .
. . . . . .
```

The four actions are one-hot vectors:

```
up    = [1, 0, 0, 0]
down  = [0, 1, 0, 0]
left  = [0, 0, 1, 0]
right = [0, 0, 0, 1]
```

The grid is split into channels, flattened row by row, with the action appended:

```
walls          agent
0 0 0 0 0 0    1 0 0 0 0 0
0 1 1 0 0 0    0 0 0 0 0 0
0 0 0 0 1 0    0 0 0 0 0 0
0 1 0 0 1 0    0 0 0 0 0 0
0 0 0 0 0 0    0 0 0 0 0 0
0 0 0 0 0 0    0 0 0 0 0 0

walls  (0-35):   000000 011000 000010 010010 000000 000000
agent  (36-71):  100000 000000 000000 000000 000000 000000
action (72-75):  0001    ← right
```

The output is a 6×6 grid flattened to 36 numbers. It only shows the agent: a probability for each square, and the highest one wins. The correct outcome here:

```
agent location:  010000 000000 000000 000000 000000 000000
```

The first version also had a **goal channel**, giving a 112-number input. Removing it is decision 2 below.

### The world model itself

The world model I'm creating doesn't use the typical "compression" step. In a large world model (robots, video, biophysics), the raw data has too many variables to simulate cheaply. So a learned **encoder** first compresses it into a smaller _latent space_, a **dynamics model** predicts the next latent state, and a **decoder** turns latents back into real space (images, etc.). Here, the grid is already tiny and every variable is meaningful, so all the data already lives in what would be the "latent space". The project is therefore just the **dynamics model**.

- **Input:** 76 numbers. **Output:** 36 numbers (softmax over squares).
- **Hidden layers:** two dense layers of 128 with ReLU. That's matrix multiplications with **31,012** learned weights and biases (35,620 in the original 112-input version), optimised through a loss function and backpropagation.
- **Loss:** categorical cross-entropy over 36 categories, one per possible agent position.
- **Training:** it trains on slices of the data. The full 100,000×76 inputs and 100,000×36 targets are fed in batches of 256×76 and 256×36, comparing predicted and true outputs batch by batch, for 20 epochs.

### The agent

The agent only takes **its position on the map** (36 one-hot numbers). It doesn't see the cubes or the portal:

- It trains on one fixed maze, so the cubes and portal never change. They'd be identical inputs in every situation, carrying no information. The agent only needs to adjust its weights to a single maze, so it can just **memorise the layout** instead of reading cube inputs.
- It still learns where the cubes are, from **feedback from the world model**: a move into a cube is predicted to leave you in place, which costs a step. It learns where the portal is from the **reward** (`outcome()`).

**Caching.** There's an initial "feeling out" of the maze. Every position and every move from it (36 × 4 = 144) is put to the world model in **one batch**, and the answers are stored as a table (`predictTransitions()` + `fromTable()`). The agent then references the table instead of querying the world-model network on every move.

For example, if the agent is at (0,3), the table already says what left, right, up and down do from there. The agent doesn't technically need to query the model, even though all the answers come from the world model. Because the walls are fixed and the model is deterministic (we take its top guess), this gives **identical** results to calling the model live. **Live model calls** in the UI switches to `predictNext()` to prove it, and the result is the same, just slower.

This doesn't work with lots of data. Pixels, robot joint angles or fluids have far too many possible states to list, and those cases need live calls.

---

## Key design decisions

### 1. Predict only the robot's next square, not the whole grid

**Chose:** the model outputs a 36-way probability distribution: "which square is the robot on next?".
**Alternatives:**

- predicting the full next grid (3 × 36 numbers);
- predicting a movement delta (up/down/left/right/stay);
- a learned latent space (encoder → dynamics → decoder), as in large world models.

**Why:** cubes never move, so predicting them again would make the model spend capacity learning "copy the input". A delta output would bake in the assumption that moves are only ever one square; a full 36-square output lets the model make _any_ mistake, including "teleporting", which is more honest for an experiment about whether it learned the rules. A latent space only pays off when the raw state is too big to simulate (see "The world model itself" above).
**Tradeoff:** this only works because the world is a grid where "the state" is one position. It wouldn't scale to worlds where many things move.

### 2. Removing the goal from the world model (112 → 76 inputs)

**Chose:** `encodeInput()` encodes cubes + agent + action only. The reward ("did you land on the portal?") is computed by hand in `outcome()` from the model's _predicted_ position.
**Alternative:** my first version included a goal channel (112 inputs), on the intuition that the model should "know what happens when the agent hits the goal".
**Why:** two different things happen at the goal.

- The **physics** is identical to an empty square: you move onto it. The model already predicts that without seeing the goal.
- The **scoring rule** ("+1, episode over") is a one-line check I can compute exactly. Learning it would add a second thing the model could get wrong and the agent could exploit.

Keeping the goal out also makes the experiment cleaner. The question is whether the model learns the general rule "cubes block you", and a goal channel is an extra input it could latch onto instead. `transitions.json` stores raw mazes and moves, not encoded vectors, so this change only needed a retrain, not new data.
**Tradeoff:** large real-world world models (Dreamer, MuZero) _do_ learn reward, because nobody can hand-code reward for pixels. My design relies on the reward being trivially known.

### 3. TensorFlow.js everywhere, a small DQN, and the CPU backend

**Chose:**

- TF.js for **both** offline training (Node, `@tensorflow/tfjs-node`) and the in-browser agent (`@tensorflow/tfjs`). Models are saved with `model.save()` and loaded in the browser with `tf.loadLayersModel()`.
- A **DQN** for the agent.
- Forcing the **CPU backend** (`tf.setBackend("cpu")` in `loadWorldModel`).

**Alternatives:**

- PyTorch for training, exported to the browser (a format-conversion step plus a second language);
- tabular Q-learning (trivially solves a 36-state maze, but isn't a neural agent);
- REINFORCE (simpler, but noisier with a reward that only comes at the goal);
- the default WebGL backend.

**Why:**

- One language and one library means the _same_ `encodeInput()` runs at training time and in the browser. A mismatch between how data is encoded for training and for use is the classic bug in this kind of project, and sharing the function rules it out.
- DQN is the standard first deep-RL algorithm for a handful of discrete actions. The replay buffer (`remember()` / `learn()`) and the target network (`syncTarget()`) keep it stable.
- These networks are tiny, so the GPU spends longer copying data to the graphics card and back than computing, and every read stalls.

**Tradeoffs:**

- TF.js trains slower than PyTorch.
- `tfjs-node` is unmaintained and needed a compatibility shim.
- A DQN is overkill for 144 cached transitions: value iteration would solve the maze exactly in microseconds. The point is to demonstrate the technique.

### 4. Weak models are pre-trained presets, not trained in the browser

**Chose:** `scripts/train-presets.ts` trains 16 models offline. The sliders snap between them, and each one's accuracy is measured on 500 unseen mazes.
**Alternative:** let the sliders take any value and train the world model live in the browser.
**Why:** I measured it. At the maximum setting (2000 mazes × 50 steps), one epoch takes ~20 s in browser-speed TF.js, so about **7 minutes** for 20 epochs. Presets load instantly, and the "expected accuracy" shown is real rather than estimated.

Measured results:

| model (mazes × steps) | accuracy | blocked moves only | agents reaching the goal: imagined / real |
| --------------------- | -------- | ------------------ | ----------------------------------------- |
| 100 × 50              | 82%      | 58%                | 4/4 / 2/4                                 |
| 500 × 10              | 85%      | 63%                | 4/4 / **1/4**                             |
| 2000 × 5              | 93%      | 81%                | 4/4 / 3/4                                 |
| 2000 × 50             | 100%     | 100%               | 4/4 / 4/4                                 |

**Tradeoffs:**

- Only 16 combinations, and about 2 MB of model files in `public/models/`.
- "Weak" partly means _under-trained_, not only "less data": with epochs fixed at 20, small datasets get fewer weight updates.
- I dropped the 5- and 20-maze presets: under 10% accurate, they made the imagined world nonsense rather than "slightly wrong".

### 5. Saving: one interface, two stores, and save weights rather than results

**Chose:**

- `MazeStore` in `src/lib/mazeStore.ts`, with the same methods (`list`, `get`, `create`, `update`, `remove`) for `localStore` (logged out) and `cloudStore` (logged in).
- Local ids are prefixed `local-`, so `storeForId()` knows where any maze lives.
- In Supabase, one row per maze in the `mazes` table. The agent is a nullable `jsonb` column holding **only the Q-network weights** (~2,600 numbers, ~50 KB), the final heatmap and a summary.
- The imagined/real runs are **recomputed on load** (`rebuildAgent()` → `runGreedy()`), not stored.

**Alternatives:**

- login-required saving;
- a separate `agents` table;
- storing model files in Supabase Storage;
- storing the runs.

**Why:**

- One interface keeps the UI (`SaveMazeDialog`, `MazeList`) unaware of where data lives.
- One maze has at most one agent, so a column is simpler than a joined table.
- Runs are deterministic given the weights and the world model, so storing them would only risk them going stale.
- The browser talks to Supabase directly with the public key. The **Row Level Security** policies (`auth.uid() = user_id` on select/insert/update/delete) are what keep each user to their own rows.
- `parseDraft()` validates everything read from localStorage, since it can be edited by hand.

**Tradeoff:** two code paths to test, plus an explicit **Import to account** step (`importLocalToCloud()`) to merge them after login.

---

## A challenge I overcame

**Symptom:** `npx tsx scripts/train.ts` crashed on the first tensor operation:

```
TypeError: (0 , util_1.isNullOrUndefined) is not a function
    at createTensorsTypeOpAttr (.../@tensorflow/tfjs-node/dist/nodejs_kernel_backend.js:675)
```

This was confusing, because a quick check after installing (`require("@tensorflow/tfjs-node")`) had passed. Data generation worked too, which made it look like a problem with my code.

**Finding the cause:**

- The stack trace pointed _inside_ tfjs-node, at `util_1.isNullOrUndefined`, so I checked that function directly: `node -e "console.log(typeof require('util').isNullOrUndefined)"` printed `undefined`.
- Old helpers like `util.isNullOrUndefined` were deprecated for years and **removed in Node 23**. I'm on Node 24.
- tfjs-node 4.22.0, the latest release, still calls it 8 times, but only when it actually runs an operation. That's why loading the library succeeded and the first `slice` crashed.
- `generate-data.ts` never imports TensorFlow, which is why it worked.

**Options:**

1. Switch to Node 22. I checked the official Node release schedule: 22 only gets security fixes until April 2027, while 24 is supported until April 2028.
2. Drop tfjs-node and train with pure-JS TF.js (slower, and `model.save("file://…")` doesn't work there).
3. Put the missing function back.

**Fix:** option 3. `scripts/shim-node-util.ts` restores `util.isNullOrUndefined` (and `util.isArray`) _only if they're missing_, and `train.ts` / `train-presets.ts` import it on their first line. JS modules evaluate in import order, so the shim runs before tfjs-node loads. I verified it by running the exact `slice` operation that crashed, then a full training run. If tfjs-node ever fixes this, the shim does nothing and can be deleted.

**A second, smaller one: "the mistakes don't show".** After switching the UI to shadcn, empty maze squares became almost invisible and the training overlays seemed missing. I drove the real app in headless Chrome (`puppeteer-core`) and took screenshots at each step. They showed three separate causes:

- shadcn's `muted` colour (`#f5f5f5`) is nearly the page background;
- a red ring was painted over the red bar that showed _which_ wall the robot was stuck on;
- the default world model is perfect, so there were genuinely no mistakes to draw.

Fixes: explicit floor colours, dropping the ring on the Real grid, and a hint to lower the sliders when the model can't be cheated.

---

## Looking back

**What I'd do differently**

- **Report blocked-move accuracy from the start.** Overall accuracy reached 100% early and hid the question that matters, "does it learn that cubes block you?", because most moves aren't blocked. `train-presets.ts` reports it separately; `train.ts` should too.
- **Train presets for a fixed number of weight updates rather than epochs,** so the sliders measure _data_ only, not data mixed with under-training.
- **Plan saving before building the trainer.** I had to lift the world-model choice out of `AgentTrainer` into `MazeEditor` afterwards so a saved agent could be matched to its exact maze and model.
- **Add automated tests early.** Most checks were throwaway Node scripts and screenshot walkthroughs. They'd be worth keeping as real tests, especially for `isSolvable`, `findMistakes` and save/load.

**What I'd add with more time**

- **"Play it yourself" mode with a ghost preview:** hold an arrow key and a ghost robot shows where the world model thinks you'll land; Esc cancels; a tap moves for real.
- **Policy arrow field:** an arrow on every square showing the agent's preferred move, organising into a flow toward the portal as it trains.
- **Imagined vs real success chart over training.** The gap between the two lines is the exploitation metric.
- **Multi-step "dream" rollouts:** feed the model its own predictions for N steps and chart how far the imagined path stays correct.
- Keep an _unsaved_ trained agent when you go to "Edit maze" and come back without changes.
- A deliberately stochastic world model (sampling from its probabilities), which would make caching impossible and show why live calls matter.

---

## AI disclosure

**Tools:**

- **Claude Code** (Anthropic's coding assistant, running Claude in my terminal) and **Cursor's agent** (an AI assistant in the Cursor editor) for code and docs;
- **ElevenLabs** for the sound effects.

I used the coding assistants for:

- setting up the boilerplate (Next.js + Supabase auth + TypeScript);
- explaining concepts when I tested my intuitions (world models, DQN, caching);
- debugging (the tfjs-node crash, UI bugs);
- writing a large share of the browser-side features;
- drafting this documentation from my own notes.

**Representative examples**

1. **"Shouldn't the world model see the goal?"**
   - _Asked:_ I pushed back on dropping the goal channel. Shouldn't the model know what happens at the goal, and shouldn't the agent be optimising to reach it fast?
   - _Got back:_ an explanation separating the _physics_ (identical to an empty square) from the _scoring rule_ (computable by hand). It also said I was right that the _agent_ needs to optimise for the goal, through the reward and discount, and noted that large world models like Dreamer do learn reward.
   - _Did:_ accepted it. The goal was removed from `encodeInput` (112 → 76), the data regenerated and the model retrained. It became decision 2.

2. **The tfjs-node crash on Node 24.**
   - _Asked:_ to fix the crash.
   - _Got back:_ the diagnosis above, with Node 22 as the recommended fix. I asked whether older Node versions have known vulnerabilities. It checked the official release schedule, found Node 22's support ends a year before Node 24's, and **changed its recommendation** to the shim.
   - _Did:_ used the shim. Questioning the first answer changed the outcome.

3. **Weak-model sliders.**
   - _Asked:_ for sliders to train weaker world models up to 2000 mazes × 50 steps, with a predicted accuracy.
   - _Got back:_ a timing measurement (~7 minutes per max-size training in the browser) and a proposal to pre-train presets offline with measured accuracy.
   - _Did:_ accepted, then **modified** it. I had it remove every option below 100 mazes (mostly noise) and add 1000.
   - _Also elsewhere:_ I found that drag-to-paint in `GridView.tsx` kept painting after the mouse left the grid, even with the button released, and asked for it to stop. Cursor's agent made the fix: it removed pointer capture and added bounds and button checks.

**Substantially AI-generated** (written by Claude Code or Cursor's agent from my descriptions, then reviewed, tested and in places modified by me). Mostly the frontend UI:

- the Next.js/Supabase/shadcn setup;
- `scripts/train-presets.ts` and `scripts/shim-node-util.ts`;
- `MazeEditor.tsx`, `GridView.tsx`, `AgentTrainer.tsx`;
- the saving system (`savedMaze.ts`, `mazeStore.ts`, `SaveMazeDialog.tsx`, `MazeList.tsx`, `SavedMazeLoader.tsx`, the SQL migration);
- dark mode (`theme.ts`, `ThemeToggle.tsx`);
- the first drafts of README.md and DESIGN.md;
- the pixel-art sprites (`scripts/make_sprites.py`, `src/lib/sprites.ts`, `Robot.tsx`, `Sprite.tsx`);
- the sound effects in `public/sounds/` (generated with ElevenLabs).

**Mine:**

- the project design and the timeline above;
- the environment and data pipeline in `src/lib/env.ts` (`step`, `encodeInput`, `encodeTarget`, `stepEnv`, `collectRaw`, `randomMaze`, `moveToSample`), `scripts/generate-data.ts` and `scripts/train.ts`;
- the world model and agent: `src/lib/worldModel.ts`, `src/lib/agent.ts` (the DQN), and `isSolvable()` and `outcome()` in `env.ts`;
- the design decisions and feature direction throughout.
