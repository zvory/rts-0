"""Rebuild and verify selection masters offline, without modifying the archive."""

import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
root = here.parents[3]
records = json.loads((here / "generation.json").read_text())


def verify(path, expected):
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f"Unexpected SHA-256 for {path}")


with tempfile.TemporaryDirectory() as tmp:
    work = Path(tmp)
    script = here / "review.py"
    shutil.copy(script, work)
    for master, record in records.items():
        verify(script, record["script_sha256"])
        master_path = here / "masters" / Path(master).name
        source = here / "raw" / master_path.with_suffix(".mp3").name
        generation = record["generation"]
        # review.py pairs takes by basename, independently of the manifest.
        if (
            master != master_path.relative_to(root).as_posix()
            or record["sources"] != [source.relative_to(root).as_posix()]
            or generation["raw"] != source.name
        ):
            raise ValueError(f"Inconsistent source mapping for {master}")
        verify(master_path, record["sha256"])
        verify(source, generation["sha256"])
        shutil.copy(source, work)
        (work / (source.name + ".json")).write_text(json.dumps(generation))

    subprocess.run([sys.executable, script.name], cwd=work, check=True)
    for master, record in records.items():
        verify(work / Path(master).name, record["sha256"])
    print(f"Verified {len(records)} selection masters against raw recordings.")
