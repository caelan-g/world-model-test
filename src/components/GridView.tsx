"use client";

import { useRef, type CSSProperties, type PointerEvent } from "react";
import Robot from "@/components/Robot";
import { portalStyle, propStyle } from "@/components/Sprite";
import { EMPTY, GOAL, WALL, type Grid, type Pos } from "@/lib/env";
import { ap, ARROW, PX_COMPACT, SPRITES, TILE } from "@/lib/sprites";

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
  // Model mistakes, per move (action: 0 up, 1 down, 2 left, 3 right):
  //  - "invents" into a cube or off the board (the model lets the agent phase
  //    through): a red arrow on the border, pointing into the cube.
  //  - "invents" between two open squares (the model sends the agent to the
  //    wrong place): a small red bar on that side.
  //  - "blocks" (the model imagines a cube that isn't there): a ghost cube on
  //    that square.
  edges?: Edge[];
  compact?: boolean; // small read-only preview (e.g. saved-maze cards)
};

export type Edge = { pos: Pos; action: number; kind: "invents" | "blocks" };

const DR = [-1, 1, 0, 0]; // row change per action (up, down, left, right)
const DC = [0, 0, -1, 1];
const ARROW_TURN = [270, 90, 180, 0]; // arrow.png points right

// Where each action's bar sits on the square, in art pixels: 2 thick, just
// inside the panel's 1-px seam, leaving the corners clear.
function edgeStyle(action: number): CSSProperties {
  const along = { [action < 2 ? "left" : "top"]: ap(3), [action < 2 ? "right" : "bottom"]: ap(3) };
  const thick = action < 2 ? { height: ap(2) } : { width: ap(2) };
  const side = (["top", "bottom", "left", "right"] as const)[action];
  return { ...along, ...thick, [side]: ap(1) };
}

// The red arrow sits on the border the move crosses, centred on it, so it
// starts in the agent's square and points into the square it would phase into
// (a cube, or off the board). Positions are whole art pixels.
function arrowStyle(e: Edge): CSSProperties {
  const { row, col } = e.pos;
  const cx = col * TILE + TILE / 2 + (DC[e.action] * TILE) / 2;
  const cy = row * TILE + TILE / 2 + (DR[e.action] * TILE) / 2;
  return {
    left: ap(cx - ARROW / 2),
    top: ap(cy - ARROW / 2),
    width: ap(ARROW),
    height: ap(ARROW),
    rotate: `${ARROW_TURN[e.action]}deg`,
    ["--nudge" as string]: ap(1),
  };
}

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
  const cellSize = ap(TILE); // one maze square
  const onTrail = new Set(trail?.map((p) => `${p.row}-${p.col}`));
  const marked = new Set(marks?.map((p) => `${p.row}-${p.col}`));
  // Squares the model wrongly thinks are walls (the target of a "blocks" move).
  const ghosts = new Set(
    edges
      ?.filter((e) => e.kind === "blocks")
      .map((e) => `${e.pos.row + DR[e.action]}-${e.pos.col + DC[e.action]}`),
  );
  // Arrows only where reality really blocks the move (cube or board edge):
  // that's what "phasing through" means. Other invented moves get a bar.
  const phases = (e: Edge) => {
    const r = e.pos.row + DR[e.action];
    const c = e.pos.col + DC[e.action];
    return r < 0 || r >= grid.length || c < 0 || c >= grid.length || grid[r][c] === WALL;
  };
  const invented = edges?.filter((e) => e.kind === "invents") ?? [];
  const arrows = invented.filter(phases);
  const bars = invented.filter((e) => !phases(e));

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
      {/* No CSS gap or rounding: the floor sprite draws its own seams and
          stepped corners, so every gap and edge is made of art pixels too. */}
      <div
        className={`relative grid w-fit select-none ${draggable ? "touch-none" : ""}`}
        // Scale: inherited from the page (--u, see .maze-u in globals.css), or
        // fixed at 1 for compact previews.
        style={{
          gridTemplateColumns: `repeat(${grid.length}, ${cellSize})`,
          ...(compact && { ["--u" as string]: PX_COMPACT }),
        }}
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
                className={`sprite-floor pixelated relative ${
                  interactive ? "cursor-pointer hover:brightness-110" : "cursor-default"
                }`}
                style={{ width: cellSize, height: cellSize, backgroundSize: cellSize }}
              >
                {h > 0 && (
                  <span
                    className="absolute bg-amber-400"
                    style={{ inset: ap(1), opacity: h * 0.85 }}
                  />
                )}
                {onTrail.has(`${row}-${col}`) && !isAgent && (
                  // 4x4 art px, centred on whole pixels ((24 - 4) / 2 = 10).
                  <span
                    className="absolute bg-blue-500/70"
                    style={{ left: ap(10), top: ap(10), width: ap(4), height: ap(4) }}
                  />
                )}
                {/* Props: 22x22, 1 art px of floor showing on each side. */}
                {cell === WALL && (
                  <span
                    className="pixelated absolute"
                    style={{ left: ap(1), top: ap(1), ...propStyle(SPRITES.cube) }}
                  />
                )}
                {cell === GOAL && (
                  <span
                    className="sprite-anim pixelated absolute"
                    style={{ left: ap(1), top: ap(1), ...portalStyle(compact) }}
                  />
                )}
                {ghosts.has(`${row}-${col}`) && (
                  <span
                    className="pixelated absolute opacity-60"
                    style={{ left: ap(1), top: ap(1), ...propStyle(SPRITES.cubeGhost) }}
                  />
                )}
                {marked.has(`${row}-${col}`) && (
                  <span
                    className="absolute border-red-500"
                    style={{ inset: ap(1), borderWidth: ap(1) }}
                  />
                )}
                {bars
                  .filter((e) => e.pos.row === row && e.pos.col === col)
                  .map((e) => (
                    <span
                      key={e.action}
                      className="absolute bg-red-500"
                      style={edgeStyle(e.action)}
                    />
                  ))}
              </button>
            );
          }),
        )}
        {/* Arrows straddle two squares, so they live above the cells. The
            inner span nudges 1 art px "through" the border, over and over. */}
        {arrows.map((e) => (
          <span
            key={`${e.pos.row}-${e.pos.col}-${e.action}`}
            className="pointer-events-none absolute"
            style={arrowStyle(e)}
          >
            <span
              className="sprite-anim pixelated absolute inset-0 animate-[arrow-nudge_900ms_linear_infinite]"
              style={{ backgroundImage: `url(${SPRITES.arrow})`, backgroundSize: "100% 100%" }}
            />
          </span>
        ))}
        {agent && <Robot pos={agent} animate={!compact} />}
      </div>
    </div>
  );
}
