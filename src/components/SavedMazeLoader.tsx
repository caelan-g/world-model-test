"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import MazeEditor from "@/components/MazeEditor";
import { Button } from "@/components/ui/button";
import { isLocalId, storeForId } from "@/lib/mazeStore";
import type { SavedMaze } from "@/lib/savedMaze";

type State =
  | { status: "loading" }
  | { status: "missing"; message: string }
  | { status: "ready"; maze: SavedMaze };

// Fetches a saved maze (browser or account, depending on its id) and opens it
// in the editor on the training screen.
export default function SavedMazeLoader({ id }: { id: string }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    storeForId(id)
      .get(id)
      .then((maze) => {
        if (cancelled) return;
        setState(
          maze
            ? { status: "ready", maze }
            : {
                status: "missing",
                message: isLocalId(id)
                  ? "This maze isn't saved in this browser."
                  : "Maze not found. It may have been deleted, or you need to log in to the account that saved it.",
              },
        );
      })
      .catch((e) => {
        if (!cancelled) setState({ status: "missing", message: e instanceof Error ? e.message : "Couldn't load." });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (state.status === "loading") return <p className="text-muted-foreground">Loading maze…</p>;
  if (state.status === "missing")
    return (
      <div className="flex flex-col items-center gap-4 text-center">
        <p className="text-muted-foreground">{state.message}</p>
        <Button asChild variant="outline">
          <Link href="/mazes">Back to my mazes</Link>
        </Button>
      </div>
    );
  return <MazeEditor initial={state.maze} />;
}
