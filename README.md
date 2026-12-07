# World Model: teaching a robot inside its own imagination

**By:** Caelan Gray

**Video:** - i had trouble uploading to youtube and have emailed the video separately.

You draw a small maze: a **portal** (the goal), a **robot** (the start) and **cubes** (walls). A robot then learns to reach the portal **without ever touching the real maze**. It practises only inside a _world model_, a neural network that has learned to predict "if the robot is here and moves this way, where does it end up?". Once it has learned, the robot is dropped into the real maze, and the two runs play **side by side: imagined vs real**.

The interesting part is when they disagree. You can swap in a deliberately _weak_ world model, one trained on less data. The robot then learns to "cheat": it plans routes through cubes that only exist as gaps in the model's imagination, succeeds in imagination, and gets stuck in reality. The app shows exactly where the model is wrong and where the robot exploits it.

It's for anyone curious about world models, the idea behind training robots and agents "in simulation" when the real world is slow or expensive. A 6×6 gridworld is small enough that every prediction can be checked against the true rules, square by square. Logged-out users can save mazes in their browser; logged-in users save mazes, settings and trained agents to their account.

---

## Requirements

| What                   | Version                         | Notes                                                                                                                                |
| ---------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Node.js**            | **24** (tested on 24.22.1)      | Node 20.9 or newer runs the website. The _optional_ training scripts were tested on Node 24.                                         |
| **npm**                | 11 (tested on 11.19.1)          | Comes with Node 24.                                                                                                                  |
| A modern browser       | Chrome, Edge, Firefox or Safari | All machine learning in the app runs in the browser.                                                                                 |
| A **Supabase** project | free tier is fine               | Required. Login and account saving use it, and the site won't start without its two keys (see [Configuration](#configuration)).      |
| Python 3 + Pillow      | _optional_                      | Only needed to regenerate the pixel-art sprites (`scripts/make_sprites.py`). The generated sprites are already in `public/sprites/`. |

It runs locally on macOS. It has **not** been tested in cs50.dev, though it should work in any environment with Node 20.9 or newer and a browser.

---

## Setup

Type these in a terminal, in order.

**1. Go into the project folder** (the one containing `package.json`):

```bash
cd world-model-test
```

**2. Install dependencies.** This takes a minute or two. It also downloads TensorFlow for Node (~100 MB), which only the optional training scripts use.

```bash
npm install
```

**3. Create a Supabase project and the database table.** The full steps are in [Configuration](#configuration) below; do them now.

The trained world models are already included (`public/models/`), so **you don't need to train anything** to use the app.

---

## Configuration

The app needs two values from a Supabase project, for login and saving mazes to an account.

### 1. Create a Supabase project

1. Go to <https://supabase.com>, sign in, and click **New project**. Any name, password and region will do. Wait about a minute for it to be ready.
2. In the project, open **Project Settings → API** (or **Connect**). Copy:
   - the **Project URL** (looks like `https://abcdefgh.supabase.co`)
   - the **anon / public key** (a long string starting `eyJ…`, or `sb_publishable_…` on newer projects)

### 2. Put them in `.env.local`

In the project folder, create a file named **`.env.local`** containing exactly these two lines, with your values:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

The anon key is designed to be public (it ships to the browser). Security comes from the database rules created in step 3.

### 3. Create the `mazes` table

1. In Supabase, open **SQL Editor → New query**.
2. Open `supabase/migrations/20261205000000_mazes.sql` from this project, copy **all** of it, paste it in, and click **Run**. You should see "Success. No rows returned".

This creates the `mazes` table plus _Row Level Security_ rules, so each user can only ever see and change their own mazes.

If you use the Supabase CLI, `supabase link` followed by `supabase db push` does the same thing.

### 4. Make sign-up instant (recommended for testing)

In Supabase, open **Authentication → Sign In / Providers → Email**:

- make sure **Email** is enabled, and
- turn **off "Confirm email"**. Otherwise every new account must click a link in a confirmation email before it can log in.

---

## Running

```bash
npm run dev
```

Open **<http://localhost:3000>**. You should see a dark or light page (it follows your system setting) with a nav bar along the top: **World Model · Build & train · My mazes**, plus sound and theme buttons and **Log in / Sign up**. Below that is a 6×6 grid of metal floor tiles with the heading **"Place the portal"**.

For a production build instead (faster, and how it would be deployed):

```bash
npm run build
npm start
```

Then open <http://localhost:3000> as before.

---

## Using

### 1. Design a maze (steps 1–3)

A step indicator at the top shows **Portal → Robot → Cubes → Train**. The heading text slides left or right as you move between steps, and the maze stays in place.

1. **Portal:** click any square. The portal (the goal) appears there and you move straight on to the next step.
2. **Robot:** click any open square for the robot's starting position. Again, it moves on automatically.
   - The **Back** button returns to a previous step. **Keep this portal** / **Keep the robot here** let you continue without re-clicking.
3. **Cubes:** click squares to place or remove cubes (walls), or **click and drag** to paint several. Start a drag _on_ a cube to erase instead.
   - You can't put a cube on the portal or the robot.
   - If your cubes block every route from the robot to the portal, a red message appears and **Continue to training** is disabled until you open a path. Try it.
   - **Clear cubes** removes them all.

Sound effects play as you place things. Mute them with the speaker icon in the nav bar.

### 2. Train the robot (step 4)

Click **Continue to training**.

- **World model panel (right):** shows which world model is in use and how accurate it is, with two sliders. After a robot is trained, the panel collapses; **Show settings** opens it again.
  - **Training mazes:** 100, 500, 1000 or 2000
  - **Steps per maze:** 5, 10, 25 or 50

  These choose how much data the world model was trained on. Each combination is a separate pre-trained model, and each shows its accuracy measured on 500 mazes it never saw, overall and for "blocked" moves (walking into a cube). The panel also says how many mistakes that model makes **on your maze**.

- Click **Train agent.** Training takes about 10 seconds and runs **only on the world model's predictions**. While it runs you can watch:
  - an amber heatmap of where the robot explores (spread out at first, then narrowing to one route),
  - the latest episode's path,
  - a stats line: episode, exploration rate ε, % of recent episodes that reached the portal, and **% of moves that were "cheating"**.

  Once it finishes, this view folds away behind **Show training run**.

- **The result:** two grids play side by side, on a loop.
  - **Imagined (world model):** what the robot _believes_ will happen.
  - **Real maze:** the same robot following the same plan in the real rules.
  - **Stop loop** / **Replay** control the animation.

### 3. See the robot cheat (the point of the project)

With the default, strongest model (2000 × 50), the world model is essentially perfect, so imagined and real runs match. To see exploitation:

1. Set the sliders to **500 mazes × 10 steps** (or 1000 × 5). If the panel is collapsed, click **Show settings** first.
2. Click **Retrain**.
3. With **Show model mistakes** on, the grids mark where the model is wrong:
   - **red arrow:** the model lets the robot phase through a cube or off the edge;
   - **red bar:** the model sends the robot to the wrong square;
   - **violet ghost cube:** the model imagines a cube that isn't there.
4. Typically the **Imagined** run reaches the portal using "impossible moves" (outlined in red), while the **Real** run gets **stuck**, walking into the cube the model said was open. A red message explains this.

The **Live model calls** switch makes training ask the neural network on every step instead of using a cached table of its answers. Results are identical, just slower (see DESIGN.md).

### 4. Save, open, edit

- **Save** (on the training screen) stores the maze, the world-model choice and the trained robot, if you've trained one.
  - **Logged out:** saves go to **this browser** (localStorage).
  - **Logged in:** saves go to **your account**.
- **My mazes** (nav bar) lists saved mazes with a preview, the model used, and whether the robot reached the portal in imagination (✓/✗) and in reality (✓/✗). **Open** one and it lands on the training screen with the saved robot restored and replaying. **Delete** asks for confirmation.
- To edit an opened maze, click **Edit maze**, change the portal, robot or cubes (or change the world model in settings), then **Save → Save changes** to overwrite it or **Save as new** to keep both.
  - Editing the maze discards the old robot, because it learned _that_ layout. Retrain before saving if you want a robot included.
- **Sign up / Log in** (top right) with any email and a password of 6+ characters. If you saved mazes while logged out, **My mazes** offers **Import to account** to move them over.

### 5. Theme and sound

The **moon/sun** button switches dark and light mode and remembers your choice. The **speaker** button mutes sound effects.

---

## Optional: rebuild the machine-learning parts yourself

None of this is needed to run the app. It reproduces the files in `data/` and `public/`.

```bash
# 1. Simulate 2000 random mazes x 50 random moves -> data/transitions.json (~2.5 MB)
npx tsx scripts/generate-data.ts

# 2. Train the main world model on that data (20 epochs, ~20 s) -> public/model/
npx tsx scripts/train.ts

# 3. Train + evaluate every slider preset -> public/models/*/ and public/models/presets.json
#    (reuses models already on disk; add --retrain to rebuild all of them)
npx tsx scripts/train-presets.ts

# 4. Rebuild the pixel-art sprites (needs: pip install pillow)
python3 scripts/make_sprites.py
```

---

## Troubleshooting

| Symptom                                                                       | Fix                                                                                                                                                                  |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every page shows an error about Supabase "URL and Key are required"           | `.env.local` is missing or misnamed. It must be in the project folder (next to `package.json`), named exactly `.env.local`. Restart `npm run dev` after creating it. |
| Saving while logged in says "The mazes table doesn't exist yet"               | Run the SQL file (Configuration, step 3).                                                                                                                            |
| Sign-up says "Check your email to confirm your account"                       | Either click the link in that email, or turn off "Confirm email" (Configuration, step 4) and sign up again.                                                          |
| `npx tsx scripts/train.ts` crashes with `isNullOrUndefined is not a function` | Make sure the first line of the script is `import "./shim-node-util";` (see DESIGN.md, "A challenge I overcame"). The website itself is unaffected.                  |
| Port 3000 is already in use                                                   | `npm run dev -- -p 3001`, then open <http://localhost:3001>.                                                                                                         |
| No sound                                                                      | Browsers only allow sound after your first click, so click once. Also check the speaker icon isn't muted.                                                            |
