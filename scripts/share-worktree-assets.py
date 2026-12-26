#!/usr/bin/env python3
"""Share identical tracked game assets between the primary and linked checkouts on APFS."""
import argparse
import ctypes
import errno
import os
from pathlib import Path
import secrets
import stat
import struct
import subprocess
import sys
import time

LIB = ctypes.CDLL(None, use_errno=True)
# Darwin sys/attr.h, sys/fcntl.h and copyfile.h. Use no-follow on every path component.
NOFOLLOW = 0x20000000  # O_NOFOLLOW_ANY (missing in Apple's Python 3.9)
CLONE_ATTR = struct.pack('=HH5I', 5, 0, 0, 0, 0, 0, 0x100)  # ATTR_CMNEXT_CLONEID
COPYFILE_METADATA = 7  # ACL | STAT | XATTR
MIN_BYTES = 64 * 1024


def git(root, *args):
    return subprocess.check_output(['git', '--no-optional-locks', '-C', root, *args])


def assets(root):
    entries = git(root, 'ls-files', '--stage', '-z', '--', 'client/assets')
    result = {}
    for entry in entries.split(b'\0'):
        if entry.startswith(b'100644 '):
            info, name = entry.split(b'\t', 1)
            if info.endswith(b' 0'):
                result[os.fsdecode(name)] = info
    return result


def clone_id(fd):
    result = ctypes.create_string_buffer(12)
    if LIB.fgetattrlist(fd, CLONE_ATTR, result, len(result), 0x20) == 0:
        return struct.unpack('=IQ', result.raw)[1]
    return 0


def same_bytes(left, right):
    offset = 0
    while True:
        data = os.pread(left, 1024 * 1024, offset)
        if data != os.pread(right, 1024 * 1024, offset):
            return False
        if not data:
            return True
        offset += len(data)


def share(src, dst, apply):
    # Pin the directory so a concurrent rename cannot redirect replacement.
    directory = os.open(dst.parent, os.O_DIRECTORY | NOFOLLOW)
    try:
        with os.fdopen(os.open(src, os.O_NONBLOCK | NOFOLLOW), 'rb') as source, \
                os.fdopen(os.open(dst.name, os.O_NONBLOCK | NOFOLLOW, dir_fd=directory), 'rb') as target:
            return clone(directory, dst.name, source.fileno(), target.fileno(), apply)
    finally:
        os.close(directory)


def clone(directory, name, src, dst, apply):
    a, b = os.fstat(src), os.fstat(dst)
    if (b.st_size < MIN_BYTES or a.st_size != b.st_size or a.st_dev != b.st_dev
            or not stat.S_ISREG(a.st_mode) or not stat.S_ISREG(b.st_mode)
            or b.st_nlink != 1 or a.st_flags or b.st_flags or b.st_uid != os.getuid()
            or b.st_mode & 0o7000):
        return 0
    shared = clone_id(dst)
    if shared and shared == clone_id(src):
        return 0
    if not apply:
        return b.st_size if same_bytes(src, dst) else 0

    temp = '.rts-clone-' + secrets.token_hex(12)
    if LIB.fclonefileat(src, directory, os.fsencode(temp), 0):
        raise OSError(ctypes.get_errno(), 'fclonefileat')
    try:
        with os.fdopen(os.open(temp, os.O_RDWR | NOFOLLOW, dir_fd=directory), 'r+b') as file:
            fd = file.fileno()
            if LIB.fcopyfile(dst, fd, None, COPYFILE_METADATA):
                raise OSError(ctypes.get_errno(), 'fcopyfile')
            after = os.fstat(fd)
            if (after.st_uid, after.st_gid, after.st_mode, after.st_mtime_ns) != (
                    b.st_uid, b.st_gid, b.st_mode, b.st_mtime_ns):
                return 0
            # Compare the actual clone, since main may have changed during checkout.
            if not same_bytes(fd, dst):
                return 0
            current = os.stat(name, dir_fd=directory, follow_symlinks=False)
            if (current.st_ino, current.st_ctime_ns) != (b.st_ino, b.st_ctime_ns):
                return 0
            os.replace(temp, name, src_dir_fd=directory, dst_dir_fd=directory)
            temp = None
            return b.st_size
    finally:
        if temp:
            os.unlink(temp, dir_fd=directory)


def open_paths():
    output = subprocess.check_output(['/usr/sbin/lsof', '-nP', '-u', str(os.getuid()), '-Fn0'])
    return {os.fsdecode(s[1:]) for s in output.split(b'\0') if s.startswith(b'n/')}


def candidates(root, main, batch):
    tasks = Path(os.environ.get('RTS_WORKTREE_ROOT', '/tmp/rts-worktrees')).resolve()
    refreshed = None
    for record in git(root, 'worktree', 'list', '--porcelain', '-z').split(b'\0\0'):
        fields = dict(os.fsdecode(x).partition(' ')[::2] for x in record.split(b'\0') if x)
        if 'worktree' not in fields or 'prunable' in fields or 'locked' in fields:
            continue
        path = Path(fields['worktree'])
        if (path == main or path.parent != tasks or path.resolve() != path or
                not (path / '.git').is_file() or (path / '.git').is_symlink()):
            continue
        if not batch:
            if path == root:
                yield path
            continue
        branch = fields.get('branch', '').removeprefix('refs/heads/')
        if path == root or (branch and not branch.startswith('zvorygin/')):
            continue
        if (tasks / 'phase-runner-active' / branch.replace('/', '__')).exists():
            continue
        if refreshed is None or time.monotonic() - refreshed >= 10:
            active = open_paths()
            refreshed = time.monotonic()
        if any(p == str(path) or p.startswith(str(path) + '/') for p in active):
            continue
        admin = Path(os.fsdecode(git(path, 'rev-parse', '--absolute-git-dir')).strip())
        if admin.parent != main / '.git/worktrees' or any((admin / f).exists() for f in (
                'locked', 'index.lock', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD',
                'rebase-merge', 'rebase-apply', 'sequencer')):
            continue
        if max(p.stat().st_mtime for p in (path, admin / 'index', admin / 'HEAD')) > time.time() - 3600:
            continue
        yield path


def run(batch, apply):
    root = Path(os.fsdecode(git('.', 'rev-parse', '--show-toplevel')).strip()).resolve()
    main = Path(os.fsdecode(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir')).strip()).parent
    original = assets(main)
    for path in candidates(root, main, batch):
        amount = 0
        errors = 0
        for name, info in assets(path).items():
            if original.get(name) != info:
                continue
            try:
                amount += share(main / name, path / name, apply)
            except OSError as error:
                if error.errno in (errno.ENOTSUP, errno.ENOSPC):
                    raise
                errors += 1
        print(f'{path}: {"shared" if apply else "would share"} {amount / 2**20:.1f} MiB, {errors} inaccessible', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--new', action='store_true', help='only this newly checked out task worktree')
    mode.add_argument('--batch', action='store_true', help='other inactive registered task worktrees')
    parser.add_argument('--apply', action='store_true', help='replace identical files with independent APFS clones')
    options = parser.parse_args()
    if sys.platform == 'darwin':
        run(options.batch, options.apply)
