"""Extract one selection call from a continuous ElevenLabs audition."""

import subprocess

SAMPLE_RATE = 44_100
MIN_SAMPLES = SAMPLE_RATE // 2
FADE_IN_SAMPLES = 176
FADE_OUT_SAMPLES = 352


def slice_take(source, destination, start, end):
    if start < 0 or end - start < FADE_IN_SAMPLES + FADE_OUT_SAMPLES:
        raise ValueError(f"Invalid sample range for {source}: {start}–{end}")

    filters = ",".join([
        f"aresample={SAMPLE_RATE}",
        "aformat=channel_layouts=mono",
        f"atrim=start_sample={start}:end_sample={end}",
        "asetpts=PTS-STARTPTS",
        f"afade=t=in:ss=0:ns={FADE_IN_SAMPLES}",
        f"afade=t=out:ss={end - start - FADE_OUT_SAMPLES}:ns={FADE_OUT_SAMPLES}",
        f"apad=whole_len={MIN_SAMPLES}",
    ])
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-i", source, "-af", filters,
         "-c:a", "pcm_s16le", destination],
        check=True,
    )
