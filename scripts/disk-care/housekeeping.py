"""Bounded local maintenance for RTS-generated data. Never remove a worktree."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time

GIB = 1024 ** 3
PROFILE = re.compile(r'rts-(?:client-perf-|tri-state-)?chrome-[a-zA-Z0-9]{6}')
CARGO_TAG = b'Signature: 8a477f597d28d172789f06886806bc55'
TASKS = Path('/private/tmp/rts-worktrees')
CARGO = Path('/private/tmp/rts-cargo-target')


def owned_dir(path):
    try:
        info = path.lstat()
        return (stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid()
                and path.resolve() == path and not info.st_mode & stat.S_IWOTH)
    except OSError:
        return False


def open_paths():
    data = subprocess.check_output(['/usr/sbin/lsof', '-nP', '-u', str(os.getuid()), '-Fn0'], timeout=60)
    paths = {os.fsdecode(s[1:]) for s in data.split(b'\0') if s.startswith(b'n/')}
    if str(Path.cwd()) not in paths:
        raise RuntimeError('Incomplete open-file inventory')
    return paths


def busy(root, active):
    return any(p == str(root) or p.startswith(str(root) + '/') for p in active)


def old_tree(path, before):
    def fail(error):
        raise error
    for directory, dirs, files in os.walk(path, onerror=fail):
        if '.git' in dirs + files or '.rts-keep' in files:
            return False
        for name in ['.'] + dirs + files:
            info = os.lstat(os.path.join(directory, name))
            if info.st_uid != os.getuid() or info.st_mtime > before:
                return False
    return True


def profile(path):
    return (PROFILE.fullmatch(path.name) and owned_dir(path)
            and (path / 'Local State').is_file() and (path / 'Default').is_dir()
            and not os.path.lexists(path / 'SingletonLock'))


def targets(repo, active):
    """Limit cache cleanup to tagged Cargo roots. Exclude locked and live checkouts."""
    records = subprocess.check_output(['git', '--no-optional-locks', '-C', repo, 'worktree',
                                       'list', '--porcelain', '-z']).split(b'\0\0')
    protected = set()
    for record in records:
        fields = dict(os.fsdecode(f).partition(' ')[::2] for f in record.split(b'\0') if f)
        if 'worktree' not in fields:
            continue
        path = Path(fields['worktree'])
        if path.parent != TASKS:
            continue
        branch = fields.get('branch', '').removeprefix('refs/heads/')
        if ('locked' in fields or 'prunable' in fields or busy(path, active)
                or (TASKS / 'phase-runner-active' / branch.replace('/', '__')).exists()):
            protected.add(path.name)
            continue
        if owned_dir(path) and (path / '.git').is_file():
            yield path / 'target/interact/lab/cargo'
            yield path / 'server/target'
    if owned_dir(CARGO):
        for path in CARGO.glob('*-server'):
            if not any(path.name.startswith(name + '-') for name in protected):
                yield path


def remove(path, apply, kind):
    if apply:
        shutil.rmtree(path)
    print(json.dumps(dict(action='removed' if apply else 'would remove', kind=kind, path=str(path))))


def clean_cargo(target, before, active, apply):
    if not owned_dir(target) or busy(target, active) or (target / '.rts-keep').exists():
        return
    tag = target / 'CACHEDIR.TAG'
    if not tag.is_file() or tag.is_symlink() or not tag.read_bytes().startswith(CARGO_TAG):
        return
    for mode in ('debug', 'release'):
        base = target / mode
        path = base / 'incremental'
        lock = base / '.cargo-lock'
        if not owned_dir(path) or not lock.is_file() or lock.is_symlink():
            continue
        with lock.open('rb') as handle:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                continue
            if old_tree(path, before) and owned_dir(path):
                remove(path, apply, 'cargo-incremental')


def thresholds(free):
    # Hours. Pressure only shortens the age floor for disposable caches.
    if free < 50:
        return 2, 6
    if free < 100:
        return 6, 12
    if free < 150:
        return 12, 24
    return 24, 24


def sweep(repo, apply):
    now = time.time()
    free = shutil.disk_usage(repo).free / GIB
    profile_hours, cargo_hours = thresholds(free)
    active = open_paths()
    tmp = Path(tempfile.gettempdir()).resolve()
    if not owned_dir(tmp) or not shutil.rmtree.avoids_symlink_attacks:
        raise RuntimeError('Unsafe temp directory or unsupported rmtree')
    errors = 0
    for path in tmp.glob('rts-*chrome-*'):
        try:
            if (profile(path) and not busy(path, active)
                    and old_tree(path, now - profile_hours * 3600) and profile(path)):
                remove(path, apply, 'chrome')
        except OSError as error:
            print(error, file=sys.stderr)
            errors += 1
    for target in targets(repo, active):
        try:
            clean_cargo(target, now - cargo_hours * 3600, active, apply)
        except OSError as error:
            print(error, file=sys.stderr)
            errors += 1
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo', required=True, type=Path)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--media-since', help='UTC installation time, protects older media')
    parser.add_argument('--log', action='store_true', help='log to the private installation directory')
    args = parser.parse_args()
    if args.log:
        path = Path(__file__).resolve().parent / 'maintenance.log'
        if path.exists() and path.stat().st_size > 2 * 1024 ** 2:
            path.replace(path.with_suffix('.previous'))
        with path.open('a') as log:
            os.dup2(log.fileno(), 1)
            os.dup2(log.fileno(), 2)
    print(time.strftime('%Y-%m-%d %H:%M:%S'), 'apply' if args.apply else 'dry-run', flush=True)
    errors = sweep(args.repo, args.apply)
    registry = Path(tempfile.gettempdir()).resolve() / f'rts-interact-media-{os.getuid()}'
    if args.media_since and busy(registry, open_paths()):
        print('Skipping media while the registry is in use')
    elif args.media_since:
        cli = Path(__file__).resolve().parent / 'media_retention.ts'
        process = subprocess.run(['node', cli, '--apply' if args.apply else '--dry-run',
                                  '--since', args.media_since], timeout=600)
        errors += int(process.returncode != 0)
    free = shutil.disk_usage(args.repo).free / GIB
    print(f'free={free:.1f} GiB errors={errors}', flush=True)
    if args.apply and sys.platform == 'darwin' and free < 100:
        level = 'Critical' if free < 50 else 'Low'
        note = f'display notification "{free:.0f} GiB free after maintenance" with title "{level} disk space"'
        subprocess.run(['/usr/bin/osascript', '-e', note], timeout=15)
    return int(errors > 0)


if __name__ == '__main__':
    sys.exit(main())
