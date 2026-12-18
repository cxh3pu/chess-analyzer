"""Renders the opening lesson clips: GM Papi talks through each course's main line.

Run tools/clips/prep.mjs first, then with a Python that has kokoro, numpy,
soundfile and Pillow (and ffmpeg on the PATH):

    python tools/clips/make_clips.py              # every course
    python tools/clips/make_clips.py italian      # just one

Everything runs on this computer: Kokoro speaks, Pillow draws the board,
ffmpeg makes the MP4s in videos/. No accounts, keys or uploads.
"""
from __future__ import annotations

import json
import math
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
WORK = HERE / "work"
OUT = ROOT / "videos"

W, H, FPS = 1280, 720, 30
SQ = 80
BX, BY = 40, 40  # board's top-left
PANEL_X = BX + SQ * 8 + 40
VOICE = "bm_george"  # Kokoro's British male voice: GM Papi
SPEED = 0.95
RATE = 24_000
GAP = 0.45  # silence after each segment, seconds
SLIDE = 0.35  # piece slide, seconds

BG = (24, 26, 31)
PANEL = (33, 36, 43)
LIGHT = (222, 227, 230)
DARK = (140, 162, 173)
HL_LIGHT = (205, 210, 106)
HL_DARK = (170, 162, 58)
TEXT = (232, 234, 238)
MUTED = (150, 156, 168)
GOLD = (201, 162, 74)
RED = (179, 58, 58)

FONT_DIR = Path("C:/Windows/Fonts")


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    for f in (name, "arial.ttf"):
        try:
            return ImageFont.truetype(str(FONT_DIR / f), size)
        except OSError:
            continue
    return ImageFont.load_default()


F_TITLE = font("segoeuib.ttf", 34)
F_SUB = font("segoeui.ttf", 20)
F_NAME = font("segoeuib.ttf", 22)
F_CHIP = font("segoeuib.ttf", 15)
F_TEXT = font("segoeui.ttf", 27)
F_MOVES = font("consola.ttf", 19)
F_COORD = font("segoeuib.ttf", 14)
F_SAN = font("segoeuib.ttf", 46)
F_COUNT = font("segoeuib.ttf", 96)


# ---------------------------------------------------------------- assets

def load_sheet() -> tuple[dict[str, Image.Image], Image.Image]:
    sheet = Image.open(WORK / "sheet.png").convert("RGBA")
    names = ["wK", "wQ", "wR", "wB", "wN", "wP", "bK", "bQ", "bR", "bB", "bN", "bP"]
    pieces = {}
    for i, n in enumerate(names):
        img = sheet.crop((i * 200, 0, i * 200 + 200, 200))
        img = knock_out_white(img) if sheet.getextrema()[3][0] == 255 else img
        pieces[n] = img.resize((SQ, SQ), Image.LANCZOS)
    papi = sheet.crop((0, 200, 200, 400)).convert("RGB").resize((120, 120), Image.LANCZOS)
    return pieces, papi


def knock_out_white(img: Image.Image) -> Image.Image:
    """If the browser gave a white background, make the outside of the piece transparent (flood from the corners)."""
    rgb = img.convert("RGB")
    mask = Image.new("L", rgb.size, 255)
    seed = Image.new("RGB", rgb.size)
    seed.paste(rgb)
    for corner in ((0, 0), (199, 0), (0, 199), (199, 199)):
        ImageDraw.floodfill(seed, corner, (255, 0, 255), thresh=40)
    arr = np.array(seed)
    outside = (arr[:, :, 0] == 255) & (arr[:, :, 1] == 0) & (arr[:, :, 2] == 255)
    a = np.where(outside, 0, 255).astype("uint8")
    out = rgb.convert("RGBA")
    out.putalpha(Image.fromarray(a))
    return out


# ---------------------------------------------------------------- board

def parse_fen(fen: str) -> dict[str, str]:
    board = {}
    rows = fen.split()[0].split("/")
    for r, row in enumerate(rows):
        f = 0
        for ch in row:
            if ch.isdigit():
                f += int(ch)
                continue
            sq = "abcdefgh"[f] + str(8 - r)
            board[sq] = ("w" if ch.isupper() else "b") + ch.upper()
            f += 1
    return board


def sq_xy(sq: str, flip: bool) -> tuple[int, int]:
    f = "abcdefgh".index(sq[0])
    r = int(sq[1])
    if flip:
        return BX + (7 - f) * SQ, BY + (r - 1) * SQ
    return BX + f * SQ, BY + (8 - r) * SQ


def draw_board(img: Image.Image, flip: bool, last: tuple[str, str] | None) -> None:
    d = ImageDraw.Draw(img)
    for f in range(8):
        for r in range(1, 9):
            sq = "abcdefgh"[f] + str(r)
            x, y = sq_xy(sq, flip)
            light = (f + r) % 2 == 0  # a1 (0 + 1) is dark, h1 (7 + 1) is light
            col = LIGHT if light else DARK
            if last and sq in last:
                col = HL_LIGHT if light else HL_DARK
            d.rectangle([x, y, x + SQ - 1, y + SQ - 1], fill=col)


def draw_arrows(img: Image.Image, arrows, flip: bool) -> None:
    """Translucent arrows from square centre to square centre, like the app's."""
    if not arrows:
        return
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    col = (232, 140, 40, 190)
    for frm, to in arrows:
        x0, y0 = sq_xy(frm, flip)
        x1, y1 = sq_xy(to, flip)
        x0, y0, x1, y1 = x0 + SQ / 2, y0 + SQ / 2, x1 + SQ / 2, y1 + SQ / 2
        ang = math.atan2(y1 - y0, x1 - x0)
        head = SQ * 0.42
        ex, ey = x1 - math.cos(ang) * head * 0.9, y1 - math.sin(ang) * head * 0.9
        d.line([x0, y0, ex, ey], fill=col, width=int(SQ * 0.16))
        left = (x1 - math.cos(ang - 0.5) * head, y1 - math.sin(ang - 0.5) * head)
        right = (x1 - math.cos(ang + 0.5) * head, y1 - math.sin(ang + 0.5) * head)
        d.polygon([(x1, y1), left, right], fill=col)
    base = img.convert("RGBA")
    base.alpha_composite(layer)
    img.paste(base.convert("RGB"))


def draw_coords(img: Image.Image, flip: bool) -> None:
    d = ImageDraw.Draw(img)
    for i in range(8):
        file = "abcdefgh"[7 - i if flip else i]
        rank = str(i + 1 if flip else 8 - i)
        d.text((BX + i * SQ + SQ - 13, BY + 8 * SQ - 19), file, font=F_COORD, fill=LIGHT if i % 2 == 0 else DARK)
        d.text((BX + 4, BY + i * SQ + 3), rank, font=F_COORD, fill=DARK if i % 2 == 0 else LIGHT)


def draw_pieces(img: Image.Image, pieces, board: dict[str, str], flip: bool, moving: tuple[str, str, float] | None = None) -> None:
    for sq, p in board.items():
        if moving and sq == moving[1]:
            continue
        x, y = sq_xy(sq, flip)
        img.alpha_composite(pieces[p], (x, y)) if img.mode == "RGBA" else img.paste(pieces[p], (x, y), pieces[p])
    if moving:
        frm, to, t = moving
        p = board.get(to)
        if p:
            x0, y0 = sq_xy(frm, flip)
            x1, y1 = sq_xy(to, flip)
            e = 1 - (1 - t) ** 3  # ease out
            x, y = round(x0 + (x1 - x0) * e), round(y0 + (y1 - y0) * e)
            img.paste(pieces[p], (x, y), pieces[p])


# ---------------------------------------------------------------- panel

def wrap(text: str, f: ImageFont.FreeTypeFont, width: int) -> list[str]:
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = f"{cur} {w}".strip()
        if f.getlength(t) <= width:
            cur = t
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def moves_text(sans: list[str], upto: int) -> str:
    out = []
    for i, s in enumerate(sans[:upto]):
        out.append(f"{i // 2 + 1}.{s}" if i % 2 == 0 else s)
    return " ".join(out)


def draw_panel(img: Image.Image, papi: Image.Image, clip: dict, seg: dict, brand: dict) -> None:
    d = ImageDraw.Draw(img)
    x = PANEL_X
    pw = W - x - 40
    d.rounded_rectangle([x, BY, W - 40, BY + 8 * SQ], radius=14, fill=PANEL)
    # header: Papi
    img.paste(papi, (x + 20, BY + 20))
    d.rounded_rectangle([x + 156, BY + 26, x + 192, BY + 48], radius=4, fill=RED)
    d.text((x + 162, BY + 27), "GM", font=F_CHIP, fill=(255, 255, 255))
    d.text((x + 200, BY + 22), "Papi", font=F_NAME, fill=TEXT)
    d.text((x + 156, BY + 58), clip["name"], font=F_TITLE, fill=TEXT)
    kind = {"tactic": "Tactics lesson", "endgame": "Endgame lesson", "strategy": "Strategy lesson", "attack": "Attacking lesson", "rush": "Puzzle rush", "trap": "Opening trap", "mate": "Mating pattern"}.get(clip.get("kind"), "Opening lesson")
    side = seg.get("side") or clip["side"]
    d.text((x + 156, BY + 100), f"{kind} · {'White' if side == 'w' else 'Black'} to move" if clip.get("kind") in ("rush", "mate") else f"{kind} · you play {'White' if side == 'w' else 'Black'}", font=F_SUB, fill=MUTED)
    # the move just played
    y = BY + 160
    if seg.get("san"):
        num = (seg["ply"] + 1) // 2
        label = f"{num}.{seg['san']}" if seg["ply"] % 2 == 1 else f"{num}…{seg['san']}"
        d.text((x + 20, y), label, font=F_SAN, fill=GOLD)
        y += 66
    elif seg.get("head") or seg["kind"] in ("head", "outro", "intro"):
        head = seg.get("head") or {"head": "Remember", "outro": "Your turn", "intro": "Welcome"}[seg["kind"]]
        if d.textlength(head, font=F_SAN) <= pw - 40:
            d.text((x + 20, y), head, font=F_SAN, fill=GOLD)
            y += 66
        else:  # a long line name: smaller, wrapped
            for line in wrap(head, F_TITLE, pw - 40)[:2]:
                d.text((x + 20, y), line, font=F_TITLE, fill=GOLD)
                y += 40
            y += 14
    # what Papi is saying
    for line in wrap(seg["show"], F_TEXT, pw - 40)[:9]:
        d.text((x + 20, y), line, font=F_TEXT, fill=TEXT)
        y += 37
    # moves so far, at the bottom
    sans = seg.get("moves") or []
    if sans:
        lines = wrap(moves_text(sans, len(sans)), F_MOVES, pw - 40)[-3:]
        yy = BY + 8 * SQ - 20 - 26 * len(lines)
        d.line([x + 20, yy - 12, W - 60, yy - 12], fill=(60, 64, 74), width=1)
        for line in lines:
            d.text((x + 20, yy), line, font=F_MOVES, fill=MUTED)
            yy += 26
    d.text((BX, H - 28), brand["foot"], font=F_COORD, fill=MUTED)


def draw_count(img: Image.Image, left: int) -> None:
    """The puzzle rush countdown, big, in the panel."""
    d = ImageDraw.Draw(img)
    cx, cy, r = PANEL_X + (W - 40 - PANEL_X) // 2, BY + 8 * SQ - 150, 90
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=GOLD, width=8)
    d.text((cx, cy), str(left), font=F_COUNT, fill=GOLD, anchor="mm")


# ---------------------------------------------------------------- voice

_pipe = None


def say(text: str, dest: Path, pause: float = 0) -> float:
    global _pipe
    if not text:  # a silent pause (the puzzle rush's thinking time)
        audio = np.zeros(int(pause * RATE))
        pcm = audio.astype("<i2")
        with wave.open(str(dest), "wb") as f:
            f.setnchannels(1)
            f.setsampwidth(2)
            f.setframerate(RATE)
            f.writeframes(pcm.tobytes())
        return pause
    if _pipe is None:
        from kokoro import KPipeline

        _pipe = KPipeline(lang_code="b")
    parts = [np.asarray(r.audio) for r in _pipe(text, voice=VOICE, speed=SPEED, split_pattern=r"\n+")]
    audio = np.concatenate(parts) if parts else np.zeros(RATE // 2)
    audio = np.concatenate([audio, np.zeros(int(GAP * RATE))])
    pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2")
    with wave.open(str(dest), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(pcm.tobytes())
    return len(audio) / RATE


# ---------------------------------------------------------------- clip

def render(clip: dict, pieces, papi) -> Path:
    tmp = WORK / clip["id"]
    tmp.mkdir(parents=True, exist_ok=True)
    brand = {"foot": "Atlas Chess · " + {"tactic": "Puzzles", "rush": "Puzzles", "mate": "Puzzles", "endgame": "Learn → Endgames", "opening": "Learn → Openings", "trap": "Learn → Openings"}.get(clip.get("kind"), "Learn")}

    # narration first: it sets the timing
    durs, wavs = [], []
    for i, seg in enumerate(clip["segments"]):
        w = tmp / f"{i:03d}.wav"
        durs.append(say(seg["say"], w, seg.get("pause", 0)))
        wavs.append(w)
    audio = tmp / "voice.wav"
    with wave.open(str(audio), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        for w in wavs:
            with wave.open(str(w), "rb") as f:
                out.writeframes(f.readframes(f.getnframes()))

    OUT.mkdir(exist_ok=True)
    dest = OUT / f"{clip['id']}.mp4"
    ff = subprocess.Popen(
        [
            "ffmpeg", "-v", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
            "-i", str(audio),
            "-c:v", "libx264", "-preset", "medium", "-crf", "26", "-pix_fmt", "yuv420p", "-tune", "stillimage",
            "-c:a", "aac", "-b:a", "96k", "-ac", "1",
            "-movflags", "+faststart", "-shortest", str(dest),
        ],
        stdin=subprocess.PIPE,
    )
    for seg, dur in zip(clip["segments"], durs):
        n = max(1, math.ceil(dur * FPS))
        flip = (seg.get("side") or clip["side"]) == "b"
        base = Image.new("RGB", (W, H), BG)
        draw_panel(base, papi, clip, seg, brand)
        last = (seg["from"], seg["to"]) if seg.get("from") else None
        board = parse_fen(seg["fen"])
        slide = int(SLIDE * FPS) if seg["kind"] == "move" else 0
        still = None
        shown = None
        for k in range(n):
            if seg.get("count"):  # countdown: redraw once a second
                left = max(1, math.ceil(seg["count"] - k / FPS))
                if left != shown:
                    shown, still = left, None

            if k < slide:
                frame = base.copy()
                draw_board(frame, flip, last)
                draw_pieces(frame, pieces, board, flip, (seg["from"], seg["to"], (k + 1) / slide))
                draw_coords(frame, flip)
                ff.stdin.write(frame.tobytes())
                continue
            if still is None:
                frame = base.copy()
                draw_board(frame, flip, last)
                draw_pieces(frame, pieces, board, flip)
                draw_coords(frame, flip)
                draw_arrows(frame, seg.get("arrows"), flip)
                if seg.get("count"):
                    draw_count(frame, shown)
                still = frame.tobytes()
            ff.stdin.write(still)
    ff.stdin.close()
    if ff.wait() != 0:
        raise RuntimeError(f"ffmpeg failed for {clip['id']}")
    poster(dest)
    return dest


def poster(video: Path) -> None:
    """The still shown before the video plays: a frame from the intro."""
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1.5", "-i", str(video), "-frames:v", "1", "-q:v", "4", str(video.with_suffix(".jpg"))], check=True)


def main() -> None:
    clips = json.loads((WORK / "clips.json").read_text(encoding="utf-8"))
    want = set(sys.argv[1:])
    if want == {"--posters"}:
        for v in sorted(OUT.glob("*.mp4")):
            poster(v)
        return
    pieces, papi = load_sheet()
    for clip in clips:
        if want and clip["id"] not in want:
            continue
        dest = render(clip, pieces, papi)
        print(f"{clip['id']}: {dest.stat().st_size / 1e6:.1f} MB -> {dest}")


if __name__ == "__main__":
    main()
