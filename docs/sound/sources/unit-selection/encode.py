"""Encode approved takes for the existing Voices bus, measuring decoded MP3s."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = ROOT / "client/assets/sound/units"
COMMAND = "python3 docs/sound/sources/unit-selection/encode.py"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def measure(path):
    report = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"],
        check=True, capture_output=True, text=True,
    ).stderr.split("Summary:")[-1]
    return tuple(float(re.search(pattern, report)[1]) for pattern in
                 (r"I:\s+(-?[\d.]+) LUFS", r"Peak:\s+(-?[\d.]+) dBFS"))


def encode(source, dest, target):
    gain = target - measure(source)[0]
    limit = 0.86
    for _ in range(6):
        filters = f"volume={gain:.2f}dB,alimiter=limit={limit:.4f}:level=false:latency=true"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", source, "-af", filters,
                        "-ar", "44100", "-ac", "1", "-b:a", "128k", "-codec:a", "libmp3lame", dest],
                       check=True)
        loudness, peak = measure(dest)
        if abs(loudness - target) <= 0.2 and peak <= -1:
            return dict(filters=filters, lufs=loudness, dbtp=peak, sha256=digest(dest))
        gain += target - loudness
        if peak > -1:
            limit *= 0.94
    raise ValueError(f"Mix outside target for {dest}")


references = sorted(OUT.glob("units_breakthrough_*.mp3"))
target = sum(measure(path)[0] for path in references) / len(references)
manifest = {}
for name, take in json.loads((HERE / "generation.json").read_text()).items():
    source = ROOT / name
    if digest(source) != take["sha256"]:
        raise ValueError(f"Unexpected master {source}")
    dest = OUT / f"select-{source.stem}.mp3"
    manifest[dest.relative_to(ROOT).as_posix()] = dict(
        source=name, source_sha256=take["sha256"], invocation=COMMAND,
        target_lufs=target, **encode(source, dest, target))
(HERE / "playback.json").write_text(json.dumps(manifest, indent=2) + "\n")
