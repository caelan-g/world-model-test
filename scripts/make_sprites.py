"""
One-off sprite builder: turns the source art in assets/source/ into small
pixel-art PNGs in public/sprites/, all on the same art-pixel grid.

Every sprite is written at its *native* art resolution (one PNG pixel = one art
pixel). The app scales them all by the same whole number with
`image-rendering: pixelated`, so a cube pixel, a portal pixel and a robot pixel
are always the same size on screen.

    python3 scripts/make_sprites.py            # writes public/sprites/*.png
    python3 scripts/make_sprites.py --preview  # also writes assets/preview.png

Needs Pillow (pip install pillow). Outputs are committed; the app doesn't need
Python at runtime.
"""

import math
import sys
from collections import Counter
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "source"
OUT = ROOT / "public" / "sprites"

TILE = 24  # art pixels per maze cell (must match src/lib/sprites.ts)
PROP = 22  # cube / portal size: 1 art pixel of floor showing on each side
OUTLINE = (24, 20, 22, 255)  # the robot's dark outline colour, reused for cohesion


# --- helpers -----------------------------------------------------------------

def dist(a, b):
    return sum(abs(p - q) for p, q in zip(a[:3], b[:3]))


def hard_alpha(img, cut=128):
    """No semi-transparent pixels: each one is fully on or fully off."""
    px = img.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = px[x, y]
            px[x, y] = (r, g, b, 255) if a >= cut else (0, 0, 0, 0)
    return img


def quantize(img, colors):
    """Limit an RGBA image to a small palette (the '16-bit' look)."""
    alpha = img.getchannel("A")
    rgb = img.convert("RGB").quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    out = rgb.convert("RGBA")
    out.putalpha(alpha)
    return out


def add_outline(img, color=OUTLINE):
    """1-art-pixel outline around the opaque shape (4-neighbour)."""
    src = img.load()
    out = img.copy()
    dst = out.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            if src[x, y][3]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and src[nx, ny][3]:
                    dst[x, y] = color
                    break
    return out


def shrink_prop(img, inner):
    """Box-downsample to `inner` px, hard alpha, then pad by 1 for the outline."""
    small = img.resize((inner, inner), Image.Resampling.BOX)
    small = hard_alpha(small)
    canvas = Image.new("RGBA", (inner + 2, inner + 2), (0, 0, 0, 0))
    canvas.paste(small, (1, 1))
    return canvas


# --- cube --------------------------------------------------------------------

def make_cube():
    img = Image.open(SRC / "cube(obstacle).png").convert("RGBA")
    img = img.crop(img.getbbox())
    cube = shrink_prop(img, PROP - 2)
    cube = quantize(cube, 12)
    return add_outline(cube)


# --- portal ------------------------------------------------------------------

def make_portal():
    img = Image.open(SRC / "portal(goal).png").convert("RGB")
    w, h = img.size
    px = img.load()
    rgba = Image.new("RGBA", (w, h))
    out = rgba.load()
    xs, ys = [], []
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            # Alpha = how far from the white background. Grey pixels (low
            # saturation: the stock-photo watermark and ID text) drop out;
            # the dark-navy interior is saturated enough to stay.
            a = min(255, (255 - min(r, g, b)) * 2)
            if max(r, g, b) - min(r, g, b) < 25:
                a = 0
            out[x, y] = (r, g, b, a)
            if a > 128:
                xs.append(x)
                ys.append(y)
    # Square crop around the ring.
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    side = max(x1 - x0, y1 - y0)
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    rgba = rgba.crop((cx - side // 2, cy - side // 2, cx + side // 2, cy + side // 2))
    # Work at a medium size: big enough that the swirl warp stays smooth before
    # pixelation, small enough that pure-Python per-pixel warping is quick.
    rgba = rgba.resize((PORTAL_WORK, PORTAL_WORK), Image.Resampling.BOX)

    frames = [shrink_prop(swirl(rgba, i / PORTAL_FRAMES), PROP - 2) for i in range(PORTAL_FRAMES)]
    strip = Image.new("RGBA", (PROP * PORTAL_FRAMES, PROP), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        strip.paste(f, (i * PROP, 0))
    # One palette for the whole strip, so colours don't flicker between frames.
    strip = quantize(strip, 14)
    return add_outline(strip)


PORTAL_FRAMES = 8  # one full turn per loop (8 x 45 degrees)
PORTAL_WORK = 220  # px, size the warp is done at
PORTAL_TWIST = 2.2  # radians of extra twist at the centre vs the rim


def swirl(img, t):
    """Rotate by t of a full turn, plus a twist that grows toward the centre,
    so the stars inside spiral while the fire ring spins. t in [0, 1) loops."""
    w, h = img.size
    src = img.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dst = out.load()
    c = (w - 1) / 2
    R = w / 2
    turn = 2 * math.pi * t
    for y in range(h):
        for x in range(w):
            dx, dy = x - c, y - c
            r = math.hypot(dx, dy)
            if r >= R:
                continue
            a = math.atan2(dy, dx) - turn - PORTAL_TWIST * (1 - r / R) ** 2
            sx, sy = int(round(c + r * math.cos(a))), int(round(c + r * math.sin(a)))
            if 0 <= sx < w and 0 <= sy < h:
                dst[x, y] = src[sx, sy]
    return out


# --- robot -------------------------------------------------------------------

ROBOT_ART_PX = 8.4  # source px per art pixel (fitted from edge positions)
ROBOT_BG = (92, 102, 110)
ROBOT_MIN_USES = 14  # a shade used fewer times than this is watermark tint


def spans(flags):
    out, start = [], None
    for i, f in enumerate(flags):
        if f and start is None:
            start = i
        if not f and start is not None:
            out.append((start, i))
            start = None
    if start is not None:
        out.append((start, len(flags)))
    return out


def make_robot():
    """Returns (sheet, frame_w, frame_h). Sheet rows = facing, cols = walk frames."""
    img = Image.open(SRC / "robot(agent).png").convert("RGB")
    w, h = img.size
    px = img.load()
    S = ROBOT_ART_PX

    def is_bg(c):
        # Generous tolerance: also swallows the faint watermark over the background.
        return dist(c, ROBOT_BG) < 45

    cols = spans([any(not is_bg(px[x, y]) for y in range(0, h, 2)) for x in range(w)])
    rows = spans([any(not is_bg(px[x, y]) for x in range(0, w, 2)) for y in range(h)])
    assert len(cols) == 4 and len(rows) == 4, (cols, rows)

    frames = []
    for (y0, y1) in rows:
        for (x0, x1) in cols:
            frames.append(sample_frame(px, x0, x1, y0, y1, S, is_bg))

    # Palette: merge near-identical shades (resampling noise), then keep
    # shades used a fair amount. Rare leftovers are watermark-tinted blocks,
    # so they snap to the nearest real colour.
    counts = Counter(c for f in frames for row in f for c in row if c)
    palette = []
    for c, n in counts.most_common():
        if any(dist(c, p) <= 30 for p in palette):
            continue
        if n >= ROBOT_MIN_USES:
            palette.append(c)
    if "--debug" in sys.argv:
        print(palette)
    def snap(c):
        return min(palette, key=lambda p: dist(p, c))
    frames = [[[snap(c) if c else None for c in row] for row in f] for f in frames]

    fw = max(len(f[0]) for f in frames)
    fh = max(len(f) for f in frames)
    fw += fw % 2  # even width so it centres cleanly in the 24-px tile
    sheet = Image.new("RGBA", (fw * 4, fh * 4), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        r, c = divmod(i, 4)
        ox = c * fw + (fw - len(f[0])) // 2  # centred
        oy = r * fh + (fh - len(f))  # feet on the bottom row
        for y, row in enumerate(f):
            for x, col in enumerate(row):
                if col:
                    sheet.putpixel((ox + x, oy + y), col + (255,))
    print(f"robot frame: {fw}x{fh} art px, {len(palette)} colours")
    return sheet, fw, fh


def fit_offset(edges, S):
    """Grid offset (0..S) that puts the most colour edges on art-pixel lines."""
    def err(o):
        return sum(min((e - o) % S, S - (e - o) % S) for e in edges)
    return min((o / 10 for o in range(int(S * 10))), key=err)


def sample_frame(px, x0, x1, y0, y1, S, is_bg):
    """Sample one frame back down to 1 art pixel per pixel.

    The sheet is a non-integer upscale (~8.4 source px per art pixel) and each
    frame was pasted at its own offset, so fit the grid offset per frame from
    where the colour edges are. Each art pixel = the most common colour near
    its centre, which ignores the thin watermark strokes crossing it."""
    def d(a, b):
        return dist(a, b)
    ex = [x for y in range(y0, y1, 2) for x in range(x0 - 4, x1 + 4) if d(px[x - 1, y], px[x, y]) > 200]
    ey = [y for x in range(x0, x1, 2) for y in range(y0 - 4, y1 + 4) if d(px[x, y - 1], px[x, y]) > 200]
    ox, oy = fit_offset(ex, S), fit_offset(ey, S)
    # First grid line at or before the frame's edge.
    gx0 = ox + ((x0 - ox) // S) * S
    gy0 = oy + ((y0 - oy) // S) * S
    gw = int((x1 - gx0) // S) + 1
    gh = int((y1 - gy0) // S) + 1
    m = S * 0.25  # sample the middle half of each block
    out = []
    for gy in range(gh):
        row = []
        for gx in range(gw):
            bx, by = gx0 + gx * S, gy0 + gy * S
            block = Counter(
                px[xx, yy]
                for yy in range(int(by + m), int(by + S - m) + 1)
                for xx in range(int(bx + m), int(bx + S - m) + 1)
            )
            c = block.most_common(1)[0][0]
            row.append(None if is_bg(c) else c)
        out.append(row)
    # Trim empty edges.
    while out and not any(out[0]):
        out.pop(0)
    while out and not any(out[-1]):
        out.pop()
    while all(r[0] is None for r in out):
        out = [r[1:] for r in out]
    while all(r[-1] is None for r in out):
        out = [r[:-1] for r in out]
    return out


# --- robot idle --------------------------------------------------------------

EYE = (32, 214, 199)  # cyan eye pixels (front view only)
VISOR = (16, 79, 50)  # visor green, painted over the eyes for a blink
HEAD_ROWS = 10  # rows 0-9 are the head in every facing
# 8 frames per loop: n = normal, c = head bob, b = blink.
IDLE_SEQUENCE = "nnccnnbn"


def make_robot_idle(sheet, fw, fh):
    """The sheet has no idle frames, so build them from each facing's standing
    frame: a 1-px head bob and, facing the camera, a blink."""
    out = Image.new("RGBA", (fw * len(IDLE_SEQUENCE), fh * 4), (0, 0, 0, 0))
    for row in range(4):
        base = sheet.crop((0, row * fh, fw, (row + 1) * fh))
        # Bob: the head drops 1 px over the shoulders; body and legs stay put.
        crouch = base.copy()
        crouch.paste((0, 0, 0, 0), (0, 0, fw, 1))
        head = base.crop((0, 0, fw, HEAD_ROWS))
        crouch.alpha_composite(head, (0, 1))
        blink = base.copy()
        if row == 0:  # only the front view shows the eyes
            px = blink.load()
            for y in range(fh // 2):  # eyes only, not the chest light lower down
                for x in range(fw):
                    if px[x, y][:3] == EYE:
                        px[x, y] = VISOR + (255,)
        frames = {"n": base, "c": crouch, "b": blink}
        for i, k in enumerate(IDLE_SEQUENCE):
            out.paste(frames[k], (i * fw, row * fh))
    return out


# --- mistake markers ---------------------------------------------------------

ARROW_RED = (239, 68, 68)  # Tailwind red-500, same as the other cheat markers
GHOST_DARK = (46, 16, 101)  # violet-950
GHOST_LIGHT = (221, 214, 254)  # violet-200


def make_arrow():
    """8x8 red arrow pointing right, with the shared dark outline. 8x8 (even)
    so rotating it by 90 degrees around its centre stays on whole pixels."""
    img = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    p = img.load()
    for r in range(6):
        for c in range(6):
            shaft = 2 <= r <= 3 and c <= 2
            head = c >= 3 and abs(r - 2.5) <= (5 - c) + 0.5
            if shaft or head:
                p[c + 1, r + 1] = ARROW_RED + (255,)
    return add_outline(img)


def make_ghost_cube(cube):
    """The cube recoloured in violets: a wall the model imagines but isn't
    there. Drawn semi-transparent in the app."""
    out = cube.copy()
    p = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = p[x, y]
            if not a:
                continue
            t = (0.299 * r + 0.587 * g + 0.114 * b) / 255
            p[x, y] = tuple(round(d + (l - d) * t) for d, l in zip(GHOST_DARK, GHOST_LIGHT)) + (255,)
    return out


# --- floor -------------------------------------------------------------------

FLOOR_LIGHT = {
    "base": (214, 219, 224),
    "hi": (236, 240, 243),
    "lo": (176, 183, 191),
    "line": (196, 202, 208),
    "rivet": (140, 148, 158),
    "speck": (204, 209, 215),
}
FLOOR_DARK = {
    "base": (50, 56, 64),
    "hi": (68, 76, 86),
    "lo": (32, 36, 42),
    "line": (42, 48, 55),
    "rivet": (24, 27, 32),
    "speck": (45, 51, 58),
}


def make_floor(pal):
    """A lab floor panel. The outermost ring is transparent, so the page
    background shows through as a seam between cells (like the mockup's gaps),
    and that seam is itself made of art pixels."""
    n = TILE
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    p = img.load()
    a, b = 1, n - 2  # panel spans [1, 22]
    for y in range(a, b + 1):
        for x in range(a, b + 1):
            p[x, y] = pal["base"] + (255,)
    # Bevel: light top/left, dark bottom/right.
    for i in range(a, b + 1):
        p[i, a] = pal["hi"] + (255,)
        p[a, i] = pal["hi"] + (255,)
        p[i, b] = pal["lo"] + (255,)
        p[b, i] = pal["lo"] + (255,)
    # Stepped corners (pixel-art rounding).
    for x, y in ((a, a), (b, a), (a, b), (b, b)):
        p[x, y] = (0, 0, 0, 0)
    # Inset groove: a faint inner square, like a floor plate.
    g0, g1 = a + 4, b - 4
    for i in range(g0, g1 + 1):
        p[i, g0] = pal["line"] + (255,)
        p[g0, i] = pal["line"] + (255,)
        p[i, g1] = pal["hi"] + (255,)
        p[g1, i] = pal["hi"] + (255,)
    # Rivets in the four corners.
    for x, y in ((a + 2, a + 2), (b - 2, a + 2), (a + 2, b - 2), (b - 2, b - 2)):
        p[x, y] = pal["rivet"] + (255,)
    # A few fixed specks of wear (deterministic, so every tile is identical).
    for x, y in ((8, 14), (15, 9), (12, 16), (16, 15), (9, 8)):
        p[x, y] = pal["speck"] + (255,)
    return img


# --- preview -----------------------------------------------------------------

def preview(cube, portal, robot, fw, fh, floor, floor_dark, scale=3):
    """A 6x6 mock board in light and dark, plus the robot sheet, for review."""
    walls = {(0, 2), (1, 2), (2, 1), (2, 2)}
    goal, start = (5, 5), (0, 0)

    def board(fl, bg):
        im = Image.new("RGBA", (TILE * 6 + 8, TILE * 6 + 8), bg)
        for r in range(6):
            for c in range(6):
                ox, oy = 4 + c * TILE, 4 + r * TILE
                im.alpha_composite(fl, (ox, oy))
                if (r, c) in walls:
                    im.alpha_composite(cube, (ox + 1, oy + 1))
                if (r, c) == goal:
                    im.alpha_composite(portal.crop((0, 0, PROP, PROP)), (ox + 1, oy + 1))
                if (r, c) == start:
                    frame = robot.crop((0, 0, fw, fh))
                    im.alpha_composite(frame, (ox + (TILE - fw) // 2, oy + TILE - fh - 1))
        return im

    light = board(floor, (255, 255, 255, 255))
    dark = board(floor_dark, (10, 10, 10, 255))
    sheet_bg = Image.new("RGBA", robot.size, (92, 102, 110, 255))
    sheet_bg.alpha_composite(robot)
    W = light.width * 2 + 8 + sheet_bg.width + 8
    H = max(light.height, sheet_bg.height)
    out = Image.new("RGBA", (W, H), (128, 128, 128, 255))
    out.alpha_composite(light, (0, 0))
    out.alpha_composite(dark, (light.width + 4, 0))
    out.alpha_composite(sheet_bg, (light.width * 2 + 12, 0))
    return out.resize((W * scale, H * scale), Image.Resampling.NEAREST)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    cube = make_cube()
    portal = make_portal()
    robot, fw, fh = make_robot()
    floor = make_floor(FLOOR_LIGHT)
    floor_dark = make_floor(FLOOR_DARK)
    cube.save(OUT / "cube.png")
    make_ghost_cube(cube).save(OUT / "cube-ghost.png")
    make_arrow().save(OUT / "arrow.png")
    portal.save(OUT / "portal.png")
    robot.save(OUT / "robot.png")
    make_robot_idle(robot, fw, fh).save(OUT / "robot-idle.png")
    floor.save(OUT / "floor.png")
    floor_dark.save(OUT / "floor-dark.png")
    print(f"wrote {OUT.relative_to(ROOT)}/: cube, cube-ghost, arrow, portal, robot, robot-idle, floor, floor-dark")
    if "--preview" in sys.argv:
        path = ROOT / "assets" / "preview.png"
        preview(cube, portal, robot, fw, fh, floor, floor_dark).save(path)
        print(f"wrote {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
