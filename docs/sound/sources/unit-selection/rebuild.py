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
    scripts = {f"python3 {name}": here / name for name in ("review.py", "review_worker_rocket.py")}
    for master, record in records.items():
        script = scripts[record["processing"]]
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

    for script in scripts.values():
        # Each archived script records its own hash under the original filename.
        shutil.copy(script, work / "review.py")
        subprocess.run([sys.executable, "review.py"], cwd=work, check=True)
    for master, record in records.items():
        verify(work / Path(master).name, record["sha256"])
    print(f"Verified {len(records)} selection masters against raw recordings.")
