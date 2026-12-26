import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

script = Path(__file__).with_name('share-worktree-assets.py')
spec = importlib.util.spec_from_file_location('sharing', script)
sharing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sharing)


@unittest.skipUnless(sys.platform == 'darwin', 'APFS integration')
class ShareAssetsTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.main = self.base / 'main'
        self.tasks = self.base / 'tasks'
        self.task = self.tasks / 'test'
        self.asset = Path('client/assets/test file.png')
        self.data = os.urandom(128 * 1024)
        (self.main / self.asset).parent.mkdir(parents=True)
        (self.main / self.asset).write_bytes(self.data)
        for folder, file in [('hooks', script.parent.parent / 'hooks/post-checkout'), ('scripts', script)]:
            (self.main / folder).mkdir()
            shutil.copy2(file, self.main / folder)
        self.env = patch.dict(os.environ, RTS_WORKTREE_ROOT=str(self.tasks))
        self.env.start()
        self.addCleanup(self.env.stop)
        self.git('init', '-b', 'main')
        self.git('config', 'user.email', 'test@example.com')
        self.git('config', 'user.name', 'Test')
        self.git('config', 'core.hooksPath', 'hooks')
        self.git('add', '.')
        self.git('commit', '-m', 'test')
        self.git('worktree', 'add', '-b', 'zvorygin/test', str(self.task))
        self.src = self.main / self.asset
        self.dst = self.task / self.asset

    def git(self, *args):
        return subprocess.check_output(['git', '-C', self.main, *args])

    def test_new_worktree_shares_and_edits_are_private(self):
        with self.src.open('rb') as src, self.dst.open('rb') as dst:
            self.assertNotEqual(sharing.clone_id(src.fileno()), 0)
            self.assertEqual(sharing.clone_id(src.fileno()), sharing.clone_id(dst.fileno()))
            self.assertNotEqual(self.src.stat().st_ino, self.dst.stat().st_ino)
        self.assertEqual(sharing.share(self.src, self.dst, True), 0)
        self.dst.write_bytes(b'x' * len(self.data))
        self.assertEqual(self.src.read_bytes(), self.data)
        self.assertEqual(sharing.share(self.src, self.dst, True), 0)
        self.assertEqual(self.dst.read_bytes(), b'x' * len(self.data))
        self.assertEqual(list(self.dst.parent.glob('.rts-clone-*')), [])

    def test_dry_run_metadata_and_aliases(self):
        self.dst.unlink()
        self.dst.write_bytes(self.data)
        self.dst.chmod(0o640)
        before = self.dst.stat()
        self.assertEqual(sharing.share(self.src, self.dst, False), len(self.data))
        self.assertEqual(before.st_ino, self.dst.stat().st_ino)
        self.assertEqual(sharing.share(self.src, self.dst, True), len(self.data))
        self.assertEqual(before.st_mode, self.dst.stat().st_mode)
        self.assertEqual(before.st_mtime_ns, self.dst.stat().st_mtime_ns)
        self.dst.unlink()
        self.dst.symlink_to(self.src)
        with self.assertRaises(OSError):
            sharing.share(self.src, self.dst, True)
        self.dst.unlink()
        os.link(self.src, self.dst)
        self.assertEqual(sharing.share(self.src, self.dst, True), 0)

    def test_batch_defers_active_and_locked_worktrees(self):
        def targets():
            return list(sharing.candidates(self.main, self.main, True))

        with patch.object(sharing, 'open_paths', return_value=set()):
            self.assertEqual(targets(), [])
            with patch.object(sharing.time, 'time', return_value=time.time() + 7200):
                self.assertEqual(targets(), [self.task])
                with patch.object(sharing, 'open_paths', return_value={str(self.dst)}):
                    self.assertEqual(targets(), [])
                self.git('worktree', 'lock', str(self.task))
                self.assertEqual(targets(), [])


if __name__ == '__main__':
    unittest.main()
