"use client";

import { useState } from "react";
import Link from "next/link";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getMazeStore, storeForId, type MazeStore } from "@/lib/mazeStore";
import { MAX_NAME, type MazeDraft, type SavedMaze } from "@/lib/savedMaze";

export type Doc = { id: string; name: string }; // the saved maze currently open, if any

/**
 * Save the current maze + preset + agent. "Save changes" overwrites the maze
 * that was opened (in whichever store it came from); "Save as new" always
 * creates a fresh copy — in the account when logged in, else this browser.
 */
export default function SaveMazeDialog({
  doc,
  getDraft,
  hasAgent,
  disabled,
  onSaved,
}: {
  doc: Doc | null;
  getDraft: (name: string) => MazeDraft;
  hasAgent: boolean;
  disabled?: boolean;
  onSaved: (saved: SavedMaze) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(doc?.name ?? "Untitled maze");
  const [newStore, setNewStore] = useState<MazeStore | null>(null); // where "save as new" goes
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) return;
    setError(null);
    setName(doc?.name ?? "Untitled maze");
    setNewStore(await getMazeStore());
  }

  async function save(mode: "update" | "new") {
    setBusy(true);
    setError(null);
    try {
      const draft = getDraft(name);
      const saved =
        mode === "update" && doc
          ? await storeForId(doc.id).update(doc.id, draft)
          : await (newStore ?? (await getMazeStore())).create(draft);
      onSaved(saved);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  const updateTarget = doc ? storeForId(doc.id).kind : null;
  const where = (kind: "local" | "cloud" | undefined) =>
    kind === "cloud" ? "your account" : "this browser";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={disabled}>
          <Save /> Save
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{doc ? "Save maze" : "Save this maze"}</DialogTitle>
          <DialogDescription>
            Saves the maze, the world-model settings
            {hasAgent ? " and the trained agent" : " (no trained agent yet: train first to include it)"}.
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save(doc ? "update" : "new");
          }}
        >
          <Label htmlFor="maze-name">Name</Label>
          <Input
            id="maze-name"
            value={name}
            maxLength={MAX_NAME}
            onChange={(e) => setName(e.target.value)}
            // Select the prefilled name so typing replaces it instead of appending.
            onFocus={(e) => e.currentTarget.select()}
            autoFocus
          />
        </form>

        <p className="text-sm text-muted-foreground">
          {doc ? (
            <>
              &ldquo;Save changes&rdquo; updates it in {where(updateTarget ?? undefined)}. &ldquo;Save as
              new&rdquo; makes a copy in {where(newStore?.kind)}.
            </>
          ) : (
            <>Saves to {where(newStore?.kind)}.</>
          )}
          {newStore?.kind === "local" && (
            <>
              {" "}
              <Link href="/login" className="underline underline-offset-4">
                Log in
              </Link>{" "}
              to keep mazes in your account.
            </>
          )}
        </p>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <DialogFooter>
          {doc ? (
            <>
              <Button variant="outline" disabled={busy || !name.trim()} onClick={() => save("new")}>
                Save as new
              </Button>
              <Button disabled={busy || !name.trim()} onClick={() => save("update")}>
                Save changes
              </Button>
            </>
          ) : (
            <Button disabled={busy || !name.trim()} onClick={() => save("new")}>
              Save
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
