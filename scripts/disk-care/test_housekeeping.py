import fcntl
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
import housekeeping as care


class CleanupTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.before = time.time() - 86400

    def age(self, path):
        for item in [*path.rglob('*'), path]:
            os.utime(item, (self.before - 60, self.before - 60), follow_symlinks=False)

    def make_profile(self, name):
        tree = self.root / name
        (tree / 'Default').mkdir(parents=True)
        (tree / 'Local State').touch()
        self.age(tree)
        return tree

    def test_profiles(self):
        old = self.make_profile('rts-client-perf-chrome-01ABcd')
        held = self.make_profile('rts-chrome-012345')
        keep = self.make_profile('rts-chrome-123456')
        (keep / '.rts-keep').touch()
        self.age(keep)
        live = self.make_profile('rts-tri-state-chrome-123456')
        (live / 'SingletonLock').symlink_to('missing')
        self.age(live)
        fresh = self.make_profile('rts-chrome-abcdef')
        (fresh / 'Default' / 'data').touch()
        other = self.make_profile('chrome-123456')
        (self.root / 'rts-chrome-ABc123').symlink_to(other)
        with patch.object(care, 'open_paths', return_value={str(held / 'file')}), \
                patch.object(care, 'targets', return_value=[]), \
                patch.object(tempfile, 'gettempdir', return_value=str(self.root)):
            self.assertEqual(care.sweep(self.root, False), 0)
            self.assertTrue(old.exists())
            self.assertEqual(care.sweep(self.root, True), 0)
        self.assertFalse(old.exists())
        self.assertTrue(all(p.exists() for p in (held, keep, live, fresh, other)))

    def test_incremental(self):
        base = self.root / 'debug'
        tree = base / 'incremental'
        tree.mkdir(parents=True)
        lock = base / '.cargo-lock'
        lock.touch()
        self.age(tree)
        def run(active=None):
            care.clean_cargo(self.root, self.before, active or set(), True)
        run()
        self.assertTrue(tree.exists())
        (self.root / 'CACHEDIR.TAG').write_bytes(care.CARGO_TAG)
        with lock.open('rb') as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            run()
            self.assertTrue(tree.exists())
        run({str(base / 'open')})
        self.assertTrue(tree.exists())
        run()
        self.assertFalse(tree.exists())
        self.assertTrue(lock.exists())


if __name__ == '__main__':
    unittest.main()
