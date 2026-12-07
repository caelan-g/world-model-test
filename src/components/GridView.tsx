"use client";

import { useRef, type PointerEvent } from "react";
import { EMPTY, GOAL, WALL, type Grid, type Pos } from "@/lib/env";

type Props = {
  grid: Grid; // 0 empty, 1 wall, 2 goal
  agent?: Pos; // drawn on top of the grid; not stored in it
  onCellClick?: (row: number, col: number) => void; // omit for read-only views
  // Optional drag support (e.g. painting walls). GridView only reports which
  // cell the pointer is on; the parent decides what that means.
  onDragStart?: (row: number, col: number) => void;
  onDragOver?: (row: number, col: number) => void; // fires once per new cell entered
  label?: string; // e.g. "Real" / "Predicted"
  // Optional overlays (e.g. training exploration):
  heat?: number[]; // per square (row*6+col), 0..1: tinted by visit frequency
  trail?: Pos[]; // squares on a path, marked with small dots
  marks?: Pos[]; // squares outlined in red (e.g. reached by an impossible move)
  // Bars on a square's side, in the direction of a move (0 up, 1 down, 2 left,
  // 3 right). Red = model invents the move; violet = model wrongly blocks it.
  edges?: Edge[];
  compact?: boolean; // small read-only preview (e.g. saved-maze cards)
};

export type Edge = { pos: Pos; action: number; kind: "invents" | "blocks" };

// Where each action's bar sits on the square.
const EDGE_SIDE = [
  "top-0 inset-x-1 h-1", // up
  "bottom-0 inset-x-1 h-1", // down
  "left-0 inset-y-1 w-1", // left
  "right-0 inset-y-1 w-1", // right
];

// Display + pointer reporting only; no grid state. Reused for the editor and
// for the real-vs-predicted grids later.
export default function GridView({
  grid,
  agent,
  onCellClick,
  onDragStart,
  onDragOver,
  label,
  heat,
  trail,
  marks,
  edges,
  compact = false,
}: Props) {
  const dragging = useRef(false);
  const lastCell = useRef<string | null>(null);
  const draggable = Boolean(onDragStart);
  const interactive = Boolean(onCellClick || onDragStart);
  const onTrail = new Set(trail?.map((p) => `${p.row}-${p.col}`));
  const marked = new Set(marks?.map((p) => `${p.row}-${p.col}`));

  // Which cell is under the pointer? elementFromPoint works for mouse and
  // touch alike (with touch, events keep going to the starting element).
  function cellAt(e: PointerEvent): Pos | null {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-row]");
    if (!el) return null;
    return { row: Number(el.dataset.row), col: Number(el.dataset.col) };
  }

  function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!onDragStart || e.button !== 0) return;
    const cell = cellAt(e);
    if (!cell) return;
    e.preventDefault(); // no text selection / native drag while painting
    dragging.current = true;
    lastCell.current = `${cell.row}-${cell.col}`;
    onDragStart(cell.row, cell.col);
  }

  function handlePointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    // Button released somewhere we didn't see the pointerup (e.g. outside the window).
    if ((e.buttons & 1) === 0) return endDrag();
    // Touch pointers are implicitly captured, so pointerleave won't fire until
    // the finger lifts; check bounds instead.
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
      return endDrag();
    }
    const cell = cellAt(e);
    if (!cell) return;
    const key = `${cell.row}-${cell.col}`;
    if (key === lastCell.current) return; // still on the same cell
    lastCell.current = key;
    onDragOver?.(cell.row, cell.col);
  }

  function endDrag() {
    dragging.current = false;
    lastCell.current = null;
  }

  return (
    <div className="flex flex-col gap-2">
      {label && <h2 className="text-sm font-medium text-muted-foreground">{label}</h2>}
      <div
        className={`grid w-fit grid-cols-6 select-none ${compact ? "gap-0.5" : "gap-1"} ${draggable ? "touch-none" : ""}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={endDrag}
      >
        {grid.map((rowCells, row) =>
          rowCells.map((cell, col) => {
            const isAgent = agent?.row === row && agent?.col === col;
            // No heat tint on walls or the goal (amber over green looks like a different colour).
            const h = cell === EMPTY ? (heat?.[row * grid.length + col] ?? 0) : 0;
            return (
              <button
                key={`${row}-${col}`}
                type="button"
                data-row={row}
                data-col={col}
                onClick={(e) => {
                  // With drag enabled, mouse/touch are handled by the pointer
                  // events above; click then only serves keyboard (detail === 0).
                  if (draggable && e.detail !== 0) return;
                  onCellClick?.(row, col);
                }}
                disabled={!interactive}
                aria-label={`row ${row}, col ${col}`}
                className={`relative flex items-center justify-center transition-colors ${
                  compact ? "size-5 rounded-sm" : "size-12 rounded-md"
                } ${cellColor(cell)} ${
                  interactive ? "cursor-pointer hover:opacity-80" : "cursor-default"
                }`}
              >
                {h > 0 && (
                  <span
                    className="absolute inset-0 rounded bg-amber-400"
                    style={{ opacity: h * 0.85 }}
                  />
                )}
                {marked.has(`${row}-${col}`) && (
                  <span className="absolute inset-0 rounded ring-3 ring-red-500 ring-inset" />
                )}
                {edges
                  ?.filter((e) => e.pos.row === row && e.pos.col === col)
                  .map((e) => (
                    <span
                      key={e.action}
                      className={`absolute rounded-full ${EDGE_SIDE[e.action]} ${
                        e.kind === "invents" ? "bg-red-500" : "bg-violet-400"
                      }`}
                    />
                  ))}
                {isAgent ? (
                  <span className={`relative rounded-full bg-blue-500 ${compact ? "size-2.5" : "size-6"}`} />
                ) : (
                  onTrail.has(`${row}-${col}`) && (
                    <span className="relative size-2 rounded-full bg-blue-500/70" />
                  )
                )}
              </button>
            );
          }),
        )}
      </div>
    </div>
  );
}

function cellColor(cell: number): string {
  // Explicit greys, not shadcn's `muted` (#f5f5f5): that's almost the page
  // background, so empty squares disappeared.
  if (cell === WALL) return "bg-neutral-800 dark:bg-neutral-300";
  if (cell === GOAL) return "bg-green-500";
  return "bg-neutral-200 dark:bg-neutral-800";
}
