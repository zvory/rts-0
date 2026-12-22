#!/usr/bin/env bash
# Run at the root of a fresh CI checkout. The workflow adds runner OS and arch.
set -euo pipefail

# Hash the tested tree (including merge results), independently of the PR diff.
# server/ includes embedded maps, test fixtures and the wiki build script's
# sources. The wiki's client mirror and docs are loaded at runtime.
inputs=(
  server/ .cargo/ Cargo.toml Cargo.lock rust-toolchain rust-toolchain.toml
  .gitattributes .config/nextest.toml .github/workflows/main-tests.yml
  'scripts/ci-*' scripts/build-sim-wasm.sh scripts/cargo-shared-target.sh
  tests/run-all.sh tests/nextest_archive.mjs
)
if [[ -n "$(git rev-parse --show-prefix)" ]] || ! git diff --quiet HEAD -- "${inputs[@]}"; then
  echo "CI build key requires clean tracked inputs at the repository root" >&2
  exit 1
fi

# CARGO_MANIFEST_DIR is embedded in binaries that read runtime files.
# The index records full blob IDs, paths and executable bits. NUL delimiters
# keep filenames unambiguous, including tabs and newlines.
digest=$({
  printf '%s\0' "$PWD"
  git ls-files --stage -z -- "${inputs[@]}"
} | shasum -a 256)
printf '%s\n' "${digest%% *}"
