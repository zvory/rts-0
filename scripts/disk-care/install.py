"""Install or remove a per-user macOS LaunchAgent for this checkout."""
import argparse
from datetime import datetime, timezone
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile

LABEL = 'com.zvory.rts-disk-care'
HOME = Path.home()
BASE = HOME / 'Library/Application Support' / LABEL
PLIST = HOME / 'Library/LaunchAgents' / (LABEL + '.plist')
DOMAIN = f'gui/{os.getuid()}'
HERE = Path(__file__).resolve().parent


def configuration(repo, since, node):
    return dict(Label=LABEL, StartInterval=3600, RunAtLoad=True, ProcessType='Background',
                WorkingDirectory=str(BASE), LowPriorityIO=True, Nice=10,
                EnvironmentVariables={'PATH': f'{node.parent}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
                                      'TMPDIR': tempfile.gettempdir()},
                ProgramArguments=[sys.executable, '-I', '-u', str(BASE / 'housekeeping.py'),
                                  '--repo', str(repo), '--apply', '--media-since', since, '--log'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--uninstall', action='store_true')
    args = parser.parse_args()
    if sys.platform != 'darwin' or os.getuid() == 0:
        sys.exit('Run as your macOS login user')
    if PLIST.is_symlink() or BASE.is_symlink():
        sys.exit('Refusing symlinked installation')
    if not args.uninstall:
        node = Path(shutil.which('node') or '/missing/node')
        subprocess.run([node, '-e', 'if (!process.features.typescript) process.exit(1)'], check=True)
        repo = Path(subprocess.check_output(['git', '-C', HERE, 'rev-parse', '--path-format=absolute',
                                             '--git-common-dir'], text=True).strip()).parent
        BASE.mkdir(mode=0o700, parents=True, exist_ok=True)
        PLIST.parent.mkdir(parents=True, exist_ok=True)
        if BASE.stat().st_uid != os.getuid() or BASE.stat().st_mode & 0o077:
            sys.exit('Installation directory must be private')
        cutoff = BASE / 'installed-at'
        if not cutoff.exists():
            cutoff.write_text(datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'))
        job = configuration(repo, cutoff.read_text().strip(), node)
        sources = [HERE / 'housekeeping.py'] + [HERE.parent / 'interact' / (s + '.ts')
                     for s in ('media_retention', 'media_store', 'media_inputs', 'process_runner')]
        for src in sources:
            if not src.is_file():
                sys.exit(f'Missing {src}')
    service = DOMAIN + '/' + LABEL
    if subprocess.run(['launchctl', 'print', service], capture_output=True).returncode == 0:
        subprocess.run(['launchctl', 'bootout', service], check=True)
    if args.uninstall:
        PLIST.unlink(missing_ok=True)
        print(f'Stopped. Local audit log and installation retained in {BASE}')
        return
    # Launch only installed copies. Changing branches cannot change the scheduled code.
    for src in sources:
        with tempfile.NamedTemporaryFile(dir=BASE, delete=False) as new:
            new.write(src.read_bytes())
        os.replace(new.name, BASE / src.name)
    subprocess.run([node, BASE / 'media_retention.ts', '--dry-run', '--since', job['ProgramArguments'][-2]],
                   check=True, stdout=subprocess.DEVNULL)
    PLIST.write_bytes(plistlib.dumps(job))
    subprocess.run(['launchctl', 'bootstrap', DOMAIN, PLIST], check=True)
    print(f'Installed {PLIST}. Log in {BASE}/maintenance.log')


if __name__ == '__main__':
    main()
