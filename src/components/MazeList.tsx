"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Trash2, Upload } from "lucide-react";
import GridView from "@/components/GridView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  cloudStore,
  importLocalToCloud,
  isLoggedIn,
  localStore,
  type MazeStore,
} from "@/lib/mazeStore";
import type { SavedMaze } from "@/lib/savedMaze";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; store: MazeStore; mazes: SavedMaze[]; localCount: number };

// Lists saved mazes from the account (logged in) or this browser (logged out).
export default function MazeList() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    try {
      const loggedIn = await isLoggedIn();
      const store = loggedIn ? cloudStore : localStore;
      const mazes = await store.list();
      // Logged in with mazes still in this browser? Offer to import them.
      const localCount = loggedIn ? (await localStore.list()).length : 0;
      setState({ status: "ready", store, mazes, localCount });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "Couldn't load mazes." });
    }
  }

  useEffect(() => {
    // load() only sets state after awaiting, never synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  async function remove(store: MazeStore, id: string) {
    try {
      await store.remove(id);
      setConfirmDelete(null);
      await load();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Couldn't delete.");
    }
  }

  async function importAll() {
    const { imported, failed } = await importLocalToCloud();
    setNotice(
      `Imported ${imported} maze${imported === 1 ? "" : "s"} into your account` +
        (failed ? `; ${failed} couldn't be imported and are still in this browser.` : "."),
    );
    await load();
  }

  if (state.status === "loading") return <p className="text-muted-foreground">Loading saved mazes…</p>;
  if (state.status === "error") return <p className="text-destructive">{state.message}</p>;

  const { store, mazes, localCount } = state;

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">My mazes</h1>
          <p className="mt-1 text-muted-foreground">
            {store.kind === "cloud" ? (
              "Saved to your account."
            ) : (
              <>
                Saved in this browser only.{" "}
                <Link href="/login" className="underline underline-offset-4">
                  Log in
                </Link>{" "}
                to keep them in your account.
              </>
            )}
          </p>
        </div>
        <Button asChild>
          <Link href="/">
            <Plus /> New maze
          </Link>
        </Button>
      </div>

      {localCount > 0 && (
        <Card className="flex-row items-center justify-between gap-4 px-6 py-4">
          <p className="text-sm">
            {localCount} maze{localCount === 1 ? " is" : "s are"} saved in this browser but not in your
            account.
          </p>
          <Button variant="outline" size="sm" onClick={importAll}>
            <Upload /> Import to account
          </Button>
        </Card>
      )}

      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}

      {mazes.length === 0 ? (
        <Card className="items-center gap-3 py-12 text-center">
          <p className="text-muted-foreground">No saved mazes yet.</p>
          <Button asChild variant="outline">
            <Link href="/">Build a maze</Link>
          </Button>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {mazes.map((m) => (
            <Card key={m.id} className="gap-4">
              <CardHeader>
                <CardTitle className="truncate">{m.name}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Updated {new Date(m.updatedAt).toLocaleString()}
                </p>
              </CardHeader>
              <CardContent className="flex items-start gap-4">
                <GridView grid={m.grid} agent={m.start} compact />
                <div className="flex flex-col gap-1.5 text-xs">
                  <Badge variant="outline">
                    model {m.model.mazes} × {m.model.steps}
                  </Badge>
                  {m.agent ? (
                    <>
                      <Badge variant={m.agent.summary.imaginedReached ? "secondary" : "destructive"}>
                        imagined {m.agent.summary.imaginedReached ? "✓" : "✗"}
                      </Badge>
                      <Badge variant={m.agent.summary.realReached ? "secondary" : "destructive"}>
                        real {m.agent.summary.realReached ? "✓" : "✗"}
                      </Badge>
                    </>
                  ) : (
                    <Badge variant="outline" className="text-muted-foreground">
                      no agent
                    </Badge>
                  )}
                </div>
              </CardContent>
              <CardFooter className="mt-auto gap-2">
                <Button asChild size="sm">
                  <Link href={`/mazes/${m.id}`}>Open</Link>
                </Button>
                {confirmDelete === m.id ? (
                  <>
                    <Button size="sm" variant="destructive" onClick={() => remove(store, m.id)}>
                      Confirm delete
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(m.id)}>
                    <Trash2 /> Delete
                  </Button>
                )}
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
