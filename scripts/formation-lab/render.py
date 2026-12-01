#!/usr/bin/env python3
"""Render an ai-formation-lab trace dir as a top-down WebM.

Usage: scripts/formation-lab/render.py <trace-dir> [--out video.webm] [--speed 8] [--fps 30]

Draws terrain (blocked dark), buildings, the leg goal and the enemy-facing arrow, every Tank as
an oriented hull with a front marker, and a line from each candidate Tank to its latest order:
solid white = move, dashed red = attack-move, dotted yellow = point, square = hold.
"""
import argparse, json, math, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

W, H = 1280, 720
OWNER = {1: (76, 201, 240), 2: (247, 37, 133)}
ORDER = {"move": (235, 235, 235), "attack_move": (255, 80, 60), "point": (255, 220, 60)}


def font(size):
    for path in ("/System/Library/Fonts/Menlo.ttc", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            pass
    return ImageFont.load_default()


def base_map(m, scale):
    t = m["tile"]
    img = Image.new("RGB", (m["width"] * scale, m["height"] * scale), (62, 92, 58))
    d = ImageDraw.Draw(img)
    for y, row in enumerate(m["rows"]):
        for x, c in enumerate(row):
            if c == "#":
                d.rectangle([x * scale, y * scale, x * scale + scale - 1, y * scale + scale - 1], fill=(28, 34, 48))
    for b in m["buildings"]:
        k = scale / t
        x0, y0 = (b["x"] - b["w"] / 2) * k, (b["y"] - b["h"] / 2) * k
        color = tuple(int(c * 0.55) for c in OWNER[b["owner"]])
        d.rectangle([x0, y0, x0 + b["w"] * k, y0 + b["h"] * k], fill=color, outline=(200, 200, 200))
    for r in m.get("resources", []):
        k = scale / t
        x, y = r["x"] * k, r["y"] * k
        d.rectangle([x - scale / 2, y - scale / 2, x + scale / 2, y + scale / 2], fill=(150, 140, 90))
    return img


def dashed(d, a, b, color, dash, gap, width=1):
    length = math.dist(a, b)
    if length < 1:
        return
    ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    s = 0.0
    while s < length:
        e = min(s + dash, length)
        d.line([(a[0] + ux * s, a[1] + uy * s), (a[0] + ux * e, a[1] + uy * e)], fill=color, width=width)
        s = e + gap


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dir")
    ap.add_argument("--out")
    ap.add_argument("--speed", type=int, default=8, help="game ticks per video frame (30 Hz game)")
    ap.add_argument("--fps", type=int, default=30)
    args = ap.parse_args()
    root = Path(args.dir)
    m = json.loads((root / "map.json").read_text())
    metrics = json.loads((root / "metrics.json").read_text()) if (root / "metrics.json").exists() else {}
    tile = m["tile"]
    scale = 8
    world = base_map(m, scale)
    out = args.out or str(root / f"{metrics.get('algo', root.name)}.webm")
    ff = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
         "-r", str(args.fps), "-i", "-", "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "34", "-row-mt", "1",
         "-deadline", "realtime", "-cpu-used", "8", "-pix_fmt", "yuv420p", out],
        stdin=subprocess.PIPE)
    big, small = font(20), font(15)
    last_order, cam, leg_seen = {}, None, None
    with open(root / "trace.jsonl") as f:
        for n, line in enumerate(f):
            fr = json.loads(line)
            if fr["leg"] != leg_seen:
                last_order, leg_seen = {}, fr["leg"]
            for o in fr["orders"]:
                for u in o.get("units", []):
                    last_order[u] = (o["kind"], o.get("x"), o.get("y"))
            if n % args.speed:
                continue
            alive = [t for t in fr["tanks"] if t["alive"]]
            own = [t for t in alive if t["owner"] == 1]
            pts = [(t["x"], t["y"]) for t in own] + [tuple(fr["goal"])]
            if fr["leg_name"] == "fight":
                pts += [(t["x"], t["y"]) for t in alive if t["owner"] == 2]
            xs, ys = [p[0] for p in pts], [p[1] for p in pts]
            pad = 8 * tile
            cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
            span = max((max(xs) - min(xs) + 2 * pad) / W, (max(ys) - min(ys) + 2 * pad) / H, 30 * tile / W)
            target = (cx, cy, span)
            cam = target if cam is None else tuple(c + (t - c) * 0.08 for c, t in zip(cam, target))
            ccx, ccy, wpp = cam  # world pixels per screen pixel

            def scr(x, y):
                return ((x - ccx) / wpp + W / 2, (y - ccy) / wpp + H / 2)

            k = scale / tile
            box = ((ccx - W / 2 * wpp) * k, (ccy - H / 2 * wpp) * k, (ccx + W / 2 * wpp) * k, (ccy + H / 2 * wpp) * k)
            frame = world.transform((W, H), Image.EXTENT, box, Image.BILINEAR, fillcolor=(20, 24, 34))
            d = ImageDraw.Draw(frame)
            gx, gy = scr(*fr["goal"])
            ex, ey = fr["enemy"]
            ang = math.atan2(ey - fr["goal"][1], ex - fr["goal"][0])
            d.ellipse([gx - 9, gy - 9, gx + 9, gy + 9], outline=(255, 255, 255), width=2)
            tip = (gx + math.cos(ang) * 70, gy + math.sin(ang) * 70)
            d.line([(gx, gy), tip], fill=(255, 140, 0), width=3)
            for s in (-0.5, 0.5):
                d.line([tip, (tip[0] - math.cos(ang + s) * 14, tip[1] - math.sin(ang + s) * 14)], fill=(255, 140, 0), width=3)
            for t in own:
                o = last_order.get(t["id"])
                if not o:
                    continue
                a = scr(t["x"], t["y"])
                if o[0] == "hold" or o[1] is None:
                    d.rectangle([a[0] - 6, a[1] - 6, a[0] + 6, a[1] + 6], outline=(180, 180, 255))
                    continue
                b = scr(o[1], o[2])
                if o[0] == "point":
                    dashed(d, a, b, ORDER["point"], 2, 5)
                elif o[0] == "attack_move":
                    dashed(d, a, b, ORDER["attack_move"], 8, 5)
                else:
                    d.line([a, b], fill=ORDER.get(o[0], (150, 150, 150)), width=1)
            hl, hw = 0.85 * tile / wpp, 0.55 * tile / wpp
            for t in fr["tanks"]:
                x, y = scr(t["x"], t["y"])
                if not t["alive"]:
                    d.line([(x - 5, y - 5), (x + 5, y + 5)], fill=(120, 120, 120), width=2)
                    d.line([(x - 5, y + 5), (x + 5, y - 5)], fill=(120, 120, 120), width=2)
                    continue
                c, s = math.cos(t["f"]), math.sin(t["f"])
                corners = [(x + c * l - s * w, y + s * l + c * w) for l, w in ((hl, hw), (hl, -hw), (-hl, -hw), (-hl, hw))]
                d.polygon(corners, fill=OWNER[t["owner"]], outline=(10, 10, 10))
                d.line([(x, y), (x + c * hl * 1.6, y + s * hl * 1.6)], fill=(255, 255, 255), width=3)
            d.rectangle([0, 0, W, 58], fill=(0, 0, 0))
            title = f"{metrics.get('algo', '?')}   leg {fr['leg'] + 1}: {fr['leg_name']}   phase: {fr['phase'] or '-'}"
            d.text((12, 6), title, font=big, fill=(255, 255, 255))
            live = "  ".join(f"{k}={v}" for k, v in fr["metrics"].items() if v is not None)
            d.text((12, 34), f"t={fr['tick'] / 30:6.1f}s ({args.speed * args.fps // 30}x)   {live}", font=small, fill=(200, 200, 200))
            d.rectangle([0, H - 24, W, H], fill=(0, 0, 0))
            d.text((12, H - 21), "orders: white=move  red dashed=attack-move  yellow dotted=point  []=hold"
                   "  |  orange arrow=enemy direction  circle=goal  tan=resources", font=small, fill=(170, 170, 170))
            ff.stdin.write(frame.tobytes())
    ff.stdin.close()
    sys.exit(ff.wait())


if __name__ == "__main__":
    main()
