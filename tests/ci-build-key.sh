#!/usr/bin/env bash
set -euo pipefail

key="$(cd "$(dirname "$0")/../scripts" && pwd)/ci-build-key.sh"
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
cd "$fixture"
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR
git init -q
git config user.name CI
git config user.email ci@example.invalid
git config commit.gpgsign false
git config core.hooksPath /dev/null

commit_fixture() {
  git add -f -- .
  git commit -qm fixture
}

mkdir -p server/src server/assets .cargo .config scripts tests .github/workflows client
echo initial > server/src/main.rs
commit_fixture
previous=$("$key")
[[ "$previous" =~ ^[a-f0-9]{64}$ ]]

echo ui > client/renderer.js
echo docs > README.md
commit_fixture
[[ "$("$key")" == "$previous" ]]

for path in server/src/main.rs server/assets/map.json server/Cargo.lock \
  .cargo/config.toml rust-toolchain.toml .github/workflows/main-tests.yml \
  scripts/build-sim-wasm.sh scripts/ci-build-key.sh scripts/cargo-shared-target.sh \
  .config/nextest.toml tests/run-all.sh tests/nextest_archive.mjs; do
  echo change >> "$path"
  commit_fixture
  current=$("$key")
  if [[ "$current" == "$previous" ]]; then
    echo "CI build key missed $path" >&2
    exit 1
  fi
  previous=$current
done

git mv server/assets/map.json "server/assets/new map.json"
commit_fixture
[[ "$("$key")" != "$previous" ]]

echo dirty >> server/src/main.rs
if "$key" >/dev/null 2>&1; then
  echo "CI build key accepted a dirty checkout" >&2
  exit 1
fi
echo "CI build key tests passed"
