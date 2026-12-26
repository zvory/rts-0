"""Rebuild and verify selection masters offline, without modifying the archive."""

import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from slice_library import slice_take

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]


def verify(path, expected):
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f"Unexpected SHA-256 for {path}")


def source_for(master, record, expected_source):
    master_path = HERE / "masters" / Path(master).name
    generation = record["generation"]
    if (
        master != master_path.relative_to(ROOT).as_posix()
        or record["sources"] != [expected_source.relative_to(ROOT).as_posix()]
        or generation["raw"] != expected_source.name
    ):
        raise ValueError(f"Inconsistent source mapping for {master}")
    verify(expected_source, generation["sha256"])
    return master_path


def rebuild_legacy(records, work):
    scripts = {f"python3 {name}": HERE / name for name in ("review.py", "review_worker_rocket.py")}
    for master, record in records.items():
        verify(scripts[record["processing"]], record["script_sha256"])
        source = HERE / "raw" / Path(master).with_suffix(".mp3").name
        source_for(master, record, source)
        shutil.copyfile(source, work / source.name)
        (work / (source.name + ".json")).write_text(json.dumps(record["generation"]))

    for script in scripts.values():
        # Each archived script records its own hash under the original filename.
        shutil.copyfile(script, work / "review.py")
        subprocess.run([sys.executable, "review.py"], cwd=work, check=True)
    for master, record in records.items():
        verify(work / Path(master).name, record["sha256"])


def rebuild_library_take(master, record, work):
    verify(HERE / "slice_library.py", record["script_sha256"])
    source = HERE / "raw" / "library" / Path(record["generation"]["raw"]).name
    source_for(master, record, source)
    slice_take(source, work / Path(master).name, record["start_sample"], record["end_sample"])


def main():
    records = json.loads((HERE / "generation.json").read_text())
    superseded = json.loads((HERE / "superseded-generation.json").read_text())
    superseded_library = json.loads((HERE / "superseded-library-generation.json").read_text())
    legacy = {
        master: record for master, record in records.items()
        if record["processing"] != "slice_library.py"
    }

    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        rebuild_legacy({**legacy, **superseded}, work)
        for master, record in superseded_library.items():
            rebuild_library_take(master, record, work)
            verify(work / Path(master).name, record["sha256"])
        for master, record in records.items():
            if record["processing"] == "slice_library.py":
                rebuild_library_take(master, record, work)
            verify(ROOT / master, record["sha256"])
            verify(work / Path(master).name, record["sha256"])

    print(f"Verified {len(records)} selection masters and {len(superseded) + len(superseded_library)} superseded takes.")


if __name__ == "__main__":
    main()
