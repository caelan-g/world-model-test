import { createClient } from "@/lib/supabase/client";
import { parseDraft, parseSavedMaze, type MazeDraft, type SavedMaze } from "@/lib/savedMaze";

/**
 * One interface, two backends:
 *  - "local": this browser's localStorage (logged out)
 *  - "cloud": the Supabase `mazes` table (logged in; Row Level Security
 *    restricts every query to the user's own rows, so calling it from the
 *    browser is safe)
 */
export type MazeStore = {
  kind: "local" | "cloud";
  list(): Promise<SavedMaze[]>; // newest first
  get(id: string): Promise<SavedMaze | null>;
  create(draft: MazeDraft): Promise<SavedMaze>;
  update(id: string, draft: MazeDraft): Promise<SavedMaze>;
  remove(id: string): Promise<void>;
};

function validated(draft: MazeDraft): MazeDraft {
  const ok = parseDraft(draft);
  if (!ok) throw new Error("This maze isn't valid (needs a name, a goal, a start, and a path between them).");
  return ok;
}

// ---------------------------------------------------------------------------
// localStorage
// ---------------------------------------------------------------------------
const KEY = "wm:mazes";
export const isLocalId = (id: string) => id.startsWith("local-");

function readLocal(): SavedMaze[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    // Skip anything corrupt or hand-edited instead of crashing.
    return raw.map(parseSavedMaze).filter((m): m is SavedMaze => m !== null);
  } catch {
    return [];
  }
}

function writeLocal(mazes: SavedMaze[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(mazes));
  } catch {
    throw new Error("This browser's storage is full. Delete some saved mazes or log in to save to your account.");
  }
}

const byNewest = (a: SavedMaze, b: SavedMaze) => b.updatedAt.localeCompare(a.updatedAt);

export const localStore: MazeStore = {
  kind: "local",
  async list() {
    return readLocal().sort(byNewest);
  },
  async get(id) {
    return readLocal().find((m) => m.id === id) ?? null;
  },
  async create(draft) {
    const now = new Date().toISOString();
    const maze: SavedMaze = { ...validated(draft), id: `local-${crypto.randomUUID()}`, createdAt: now, updatedAt: now };
    writeLocal([maze, ...readLocal()]);
    return maze;
  },
  async update(id, draft) {
    const all = readLocal();
    const i = all.findIndex((m) => m.id === id);
    if (i < 0) throw new Error("That saved maze no longer exists.");
    const maze: SavedMaze = { ...all[i], ...validated(draft), updatedAt: new Date().toISOString() };
    all[i] = maze;
    writeLocal(all);
    return maze;
  },
  async remove(id) {
    writeLocal(readLocal().filter((m) => m.id !== id));
  },
};

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
type Row = {
  id: string;
  name: string;
  grid: unknown;
  start: unknown;
  model_mazes: number;
  model_steps: number;
  agent: unknown;
  created_at: string;
  updated_at: string;
};
const COLUMNS = "id, name, grid, start, model_mazes, model_steps, agent, created_at, updated_at";

const fromRow = (r: Row): SavedMaze | null =>
  parseSavedMaze({
    id: r.id,
    name: r.name,
    grid: r.grid,
    start: r.start,
    model: { mazes: r.model_mazes, steps: r.model_steps },
    agent: r.agent,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });

const toRow = (d: MazeDraft) => ({
  name: d.name,
  grid: d.grid,
  start: d.start,
  model_mazes: d.model.mazes,
  model_steps: d.model.steps,
  agent: d.agent,
});

function mustParse(r: Row | null): SavedMaze {
  const m = r && fromRow(r);
  if (!m) throw new Error("The saved maze came back in an unexpected format.");
  return m;
}

function friendly(error: { message: string; code?: string }): Error {
  // Table missing = the migration hasn't been run yet. PostgREST reports it as
  // PGRST205 ("not in the schema cache"); Postgres itself as 42P01.
  if (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    /mazes.*(does not exist|schema cache)/i.test(error.message)
  ) {
    return new Error("The mazes table doesn't exist yet. Run supabase/migrations/20261205000000_mazes.sql in Supabase.");
  }
  return new Error(error.message);
}

export const cloudStore: MazeStore = {
  kind: "cloud",
  async list() {
    const { data, error } = await createClient()
      .from("mazes")
      .select(COLUMNS)
      .order("updated_at", { ascending: false });
    if (error) throw friendly(error);
    return (data as Row[]).map(fromRow).filter((m): m is SavedMaze => m !== null);
  },
  async get(id) {
    const { data, error } = await createClient().from("mazes").select(COLUMNS).eq("id", id).maybeSingle();
    if (error) throw friendly(error);
    return data ? fromRow(data as Row) : null;
  },
  async create(draft) {
    const { data, error } = await createClient()
      .from("mazes")
      .insert(toRow(validated(draft)))
      .select(COLUMNS)
      .single();
    if (error) throw friendly(error);
    return mustParse(data as Row);
  },
  async update(id, draft) {
    const { data, error } = await createClient()
      .from("mazes")
      .update({ ...toRow(validated(draft)), updated_at: new Date().toISOString() })
      .eq("id", id)
      .select(COLUMNS)
      .single();
    if (error) throw friendly(error);
    return mustParse(data as Row);
  },
  async remove(id) {
    const { error } = await createClient().from("mazes").delete().eq("id", id);
    if (error) throw friendly(error);
  },
};

// ---------------------------------------------------------------------------
export async function isLoggedIn(): Promise<boolean> {
  const { data } = await createClient().auth.getUser();
  return Boolean(data.user);
}

/** Cloud when logged in, otherwise this browser. */
export async function getMazeStore(): Promise<MazeStore> {
  return (await isLoggedIn()) ? cloudStore : localStore;
}

/** Which store owns this id? Local ids are prefixed, everything else is cloud. */
export function storeForId(id: string): MazeStore {
  return isLocalId(id) ? localStore : cloudStore;
}

/**
 * Copy every browser-saved maze into the account. Each local copy is removed
 * only after its upload succeeds, so a failure part-way loses nothing.
 */
export async function importLocalToCloud(): Promise<{ imported: number; failed: number }> {
  let imported = 0;
  let failed = 0;
  for (const maze of await localStore.list()) {
    try {
      await cloudStore.create(maze);
      await localStore.remove(maze.id);
      imported++;
    } catch {
      failed++;
    }
  }
  return { imported, failed };
}
