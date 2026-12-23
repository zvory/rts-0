import { gameplaySourceFiles } from "./check-gameplay-asset-dependencies.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLiveFrameStrips } from "../client/src/renderer/rigs/frame_strip_routing.js";
import { createLivePngRigAtlases } from "../client/src/renderer/rigs/png_routing.js";
import { KIND } from "../client/src/protocol.js";
import { liveUnitIconMarkupFor } from "../client/src/renderer/rigs/unit_icon_sources.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_RUNTIME_RIG_TEXTURE_DIMENSION = 2048;

function read(relativePath) {
  return fs.readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function assertIncludes(text, needle, message) {
  if (!text.includes(needle)) {
    throw new Error(message);
  }
}

function assertMatches(text, pattern, message) {
  if (!pattern.test(text)) {
    throw new Error(message);
  }
}

function readPngHeader(filePath) {
  const buffer = Buffer.alloc(29);
  const fd = fs.openSync(filePath, "r");
  let bytesRead;
  try {
    bytesRead = fs.readSync(fd, buffer);
  } finally {
    fs.closeSync(fd);
  }
  const hasPngSignature = buffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
  const hasIhdr = bytesRead === buffer.length &&
    buffer.readUInt32BE(8) === 13 &&
    buffer.subarray(12, 16).toString("ascii") === "IHDR";
  if (!hasPngSignature || !hasIhdr) {
    throw new Error(`${path.relative(repoRoot, filePath)} must be a valid PNG runtime rig texture`);
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bitDepth: buffer[24],
  };
}

const dockerfile = read("Dockerfile");
const dockerignore = read(".dockerignore");
const cargoLock = read("server/Cargo.lock");
const rustToolchain = read("rust-toolchain.toml");
const mainTestWorkflow = read(".github/workflows/main-tests.yml");
const betaDeployWorkflow = read(".github/workflows/deploy-beta.yml");
const wasmBuildScript = read("scripts/build-sim-wasm.sh");
const wasmGitignore = read("client/vendor/sim-wasm/.gitignore");
const deployScript = read("deploy.sh");
const deployTimingsScript = read("scripts/deploy-timings.mjs");
const clientIndex = read("client/index.html");
const mainlineFlyConfig = read("fly.mainline.toml");
const betaFlyConfig = read("fly.beta.toml");
const serverMain = read("server/src/main.rs");
const wasmBindgenLockVersion = cargoLock.match(
  /\[\[package\]\]\nname = "wasm-bindgen"\nversion = "([^"]+)"/,
)?.[1];
const wasmBindgenDockerVersion = dockerfile.match(/ARG WASM_BINDGEN_CLI_VERSION=([^\s]+)/)?.[1];
const rustToolchainVersion = rustToolchain.match(/channel\s*=\s*"([^"]+)"/)?.[1];
const dockerRustVersion = dockerfile.match(/^FROM rust:([^-\s]+)-bookworm AS rust-base$/m)?.[1];
const dockerignoreEntries = new Set(
  dockerignore
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#")),
);

const stressTestRecording = "client/assets/snapshot-streams/fixed-roster-hellhole.rtsstream";
const dockerBuildRoots = new Set([
  ".dockerignore",
  "Dockerfile",
  "client",
  "docs",
  "scripts",
  "server",
]);
for (const entry of fs.readdirSync(repoRoot, { withFileTypes: true })) {
  if (
    entry.isDirectory() &&
    !dockerBuildRoots.has(entry.name) &&
    !dockerignoreEntries.has(entry.name)
  ) {
    throw new Error(`.dockerignore must exclude top-level non-build directory ${entry.name}`);
  }
}

for (const excludedPath of [
  ".git",
  ".docdrift",
  "artifacts",
  "desktop",
  "node_modules",
  "plans",
  "target",
  "tests",
  "server/target",
  "docs/*",
  "scripts/*",
  "client/vendor/sim-wasm/rts_sim_wasm.js",
  "client/vendor/sim-wasm/rts_sim_wasm_bg.wasm",
  "client/assets/rigs/**/*.*",
  "client/assets/entrenchments/**/*.*",
]) {
  if (!dockerignoreEntries.has(excludedPath)) {
    throw new Error(`.dockerignore must exclude deploy-irrelevant path ${excludedPath}`);
  }
}
for (const buildInput of [`!${stressTestRecording}`, "!docs/context", "!docs/design", "!scripts/build-sim-wasm.sh"]) {
  if (!dockerignoreEntries.has(buildInput)) {
    throw new Error(`.dockerignore must retain Docker build input ${buildInput}`);
  }
}

if (!wasmBindgenLockVersion) {
  throw new Error("server/Cargo.lock must include a wasm-bindgen package entry");
}
if (wasmBindgenDockerVersion !== wasmBindgenLockVersion) {
  throw new Error(
    `Dockerfile WASM_BINDGEN_CLI_VERSION=${wasmBindgenDockerVersion || "<missing>"} must match Cargo.lock wasm-bindgen ${wasmBindgenLockVersion}`,
  );
}
if (!rustToolchainVersion || dockerRustVersion !== rustToolchainVersion) {
  throw new Error(
    `Dockerfile Rust ${dockerRustVersion || "<missing>"} must match rust-toolchain.toml ${rustToolchainVersion || "<missing>"}`,
  );
}

assertIncludes(
  wasmGitignore,
  "*",
  "client/vendor/sim-wasm keeps generated assets ignored, so Docker must build them",
);
assertIncludes(
  dockerfile,
  "rustup target add wasm32-unknown-unknown",
  "Dockerfile must install the wasm32 target before building prediction WASM assets",
);
assertMatches(
  dockerfile,
  /cargo install wasm-bindgen-cli --version "\$\{WASM_BINDGEN_CLI_VERSION\}" --locked/,
  "Dockerfile must install the pinned wasm-bindgen CLI with --locked",
);
assertIncludes(
  dockerfile,
  "COPY scripts/build-sim-wasm.sh ./scripts/build-sim-wasm.sh",
  "Dockerfile must copy the WASM build script into the build context",
);
assertMatches(
  dockerfile,
  /RUN [^\n]*\.\/scripts\/build-sim-wasm\.sh/,
  "Dockerfile must generate browser-loadable prediction WASM assets during the image build",
);
assertIncludes(
  dockerfile,
  "RTS_SIM_WASM_OUT_DIR=/app/sim-wasm-out",
  "Dockerfile must keep generated WASM outside the runtime client source tree",
);
assertIncludes(
  dockerfile,
  "RUN cargo build --release --locked -p rts-server --bin rts-server",
  "Dockerfile must build only the deployed native server binary",
);
const nativeBuildIndex = dockerfile.indexOf("RUN cargo build --release --locked -p rts-server --bin rts-server");
const wasmBuildIndex = dockerfile.indexOf("RTS_SIM_WASM_OUT_DIR=/app/sim-wasm-out");
const clientCopyIndex = dockerfile.indexOf("COPY client ./client");
if (clientCopyIndex < nativeBuildIndex || clientCopyIndex < wasmBuildIndex) {
  throw new Error("Dockerfile must copy runtime client files only after both Rust builds");
}
const generatedWasmAssets = [
  "./client/vendor/sim-wasm/rts_sim_wasm.js",
  "./client/vendor/sim-wasm/rts_sim_wasm_bg.wasm",
];
for (const asset of generatedWasmAssets) {
  assertIncludes(
    dockerfile,
    `test -s ${asset}`,
    `Dockerfile must fail the image build when ${asset} is missing or empty`,
  );
}

const clientRuntimeSourceFiles = [
  path.join(repoRoot, "client/index.html"),
  path.join(repoRoot, "client/manifest.webmanifest"),
  path.join(repoRoot, "client/styles.css"),
  ...gameplaySourceFiles,
];
const runtimeSpriteAssets = new Set();
for (const sourceFile of clientRuntimeSourceFiles) {
  const source = fs.readFileSync(sourceFile, "utf8");
  for (const match of source.matchAll(/["'`(](\/assets\/(?:rigs|entrenchments)\/[^"'`)\s?#]+)/g)) {
    if (match[1].endsWith("/")) continue;
    runtimeSpriteAssets.add(`./client${match[1]}`);
  }
}
const liveStripPages = [...createLiveFrameStrips().values()].flatMap(strip => strip.directionalStrips || [strip]);
const separatedStripLayers = new Map();
for (const page of liveStripPages) {
  for (const url of [page.image, page.teamPaint?.baseImage, page.teamPaint?.paintImage]) {
    if (!url) continue;
    const asset = `./client${new URL(url, "http://localhost").pathname}`;
    runtimeSpriteAssets.add(asset);
    if (page.teamPaint?.baseImage) separatedStripLayers.set(asset, page);
  }
}
for (const kind of Object.values(KIND)) {
  const iconMarkup = liveUnitIconMarkupFor(kind);
  for (const match of iconMarkup.matchAll(/<image href="([^"]+)/g)) {
    const pathname = new URL(match[1], "http://localhost").pathname;
    if (!pathname.startsWith("/assets/rigs/")) {
      throw new Error(`${kind} unit icon must use a deployed /assets/rigs/ image URL, got ${match[1]}`);
    }
    runtimeSpriteAssets.add(`./client${pathname}`);
  }
}
// Stacked authoring rows are decoded on the CPU; separate fixed/paint images
// are ordinary bounded runtime textures and do not have extra authoring rows.
const paintSources = new Map([...liveStripPages, ...createLivePngRigAtlases().values()]
  .filter(asset => asset.teamPaint && !asset.teamPaint.baseImage).map(asset => [`./client${new URL(asset.image, "http://localhost").pathname}`, asset]));
const checkedInRuntimeAssets = [
  `./${stressTestRecording}`,
  ...Array.from(runtimeSpriteAssets).sort(),
];
for (const asset of checkedInRuntimeAssets) {
  const localAsset = path.join(repoRoot, asset);
  const assetStat = fs.statSync(localAsset);
  if (!assetStat.isFile() || assetStat.size === 0) {
    throw new Error(`${asset} must be a non-empty checked-in runtime asset`);
  }
  assertIncludes(
    dockerfile,
    `test -s ${asset}`,
    `Dockerfile must fail the image build when ${asset} is absent from the filtered context`,
  );
  if (asset.includes("/assets/rigs/") || asset.includes("/assets/entrenchments/")) {
    const png = readPngHeader(localAsset);
    const separatedPage = separatedStripLayers.get(asset);
    if (separatedPage) {
      const columns = separatedPage.frameColumns || separatedPage.frameCount;
      const width = separatedPage.frameWidth * columns;
      const height = separatedPage.frameHeight * Math.ceil(separatedPage.frameCount / columns);
      if (png.width !== width || png.height !== height) {
        throw new Error(`${asset} must match its frame strip layout of ${width}x${height}`);
      }
    }
    const paintSource = paintSources.get(asset);
    const renderedHeight = paintSource
      ? png.height / paintSource.sheetRows * (paintSource.teamPaint.renderRows ?? 2)
      : png.height;
    if (paintSource) {
      const width = paintSource.grid?.width ?? paintSource.frameWidth * paintSource.frameCount;
      const height = paintSource.grid?.height ?? paintSource.frameHeight;
      if (png.width !== width || png.height !== height * paintSource.sheetRows || png.height > 8192) {
        throw new Error(`${asset} does not match its bounded shared team-paint source dimensions`);
      }
    }
    if (png.width > MAX_RUNTIME_RIG_TEXTURE_DIMENSION || renderedHeight > MAX_RUNTIME_RIG_TEXTURE_DIMENSION) {
      throw new Error(
        `${asset} renders ${png.width}x${renderedHeight}; runtime rig textures must fit within ` +
          `${MAX_RUNTIME_RIG_TEXTURE_DIMENSION}x${MAX_RUNTIME_RIG_TEXTURE_DIMENSION}`,
      );
    }
    if (png.bitDepth !== 8) {
      throw new Error(
        `${asset} uses ${png.bitDepth}-bit PNG channels; runtime rig textures must use 8-bit channels`,
      );
    }
    const allowlistEntry = `!${asset.slice(2)}`;
    if (!dockerignoreEntries.has(allowlistEntry)) {
      throw new Error(`.dockerignore must retain runtime sprite texture ${allowlistEntry}`);
    }
  }
}
assertMatches(
  wasmBuildScript,
  /cargo build [^\n]*-p rts-sim-wasm[^\n]*--locked/,
  "scripts/build-sim-wasm.sh must use Cargo.lock when generating deploy assets",
);
assertIncludes(
  mainTestWorkflow,
  "name: rts-sim-wasm-assets",
  "main test workflow must publish prediction WASM assets for split browser jobs",
);
assertIncludes(
  mainTestWorkflow,
  "run: scripts/build-sim-wasm.sh",
  "main test workflow must generate prediction WASM assets before browser suites",
);
assertIncludes(
  mainTestWorkflow,
  "path: client/vendor/sim-wasm",
  "browser job must download prediction WASM assets into the served client tree",
);

assertIncludes(deployScript, 'config_file="fly.mainline.toml"', "mainline deploys must select the mainline config");
assertIncludes(deployScript, 'config_file="fly.beta.toml"', "beta deploys must select the beta config");
assertIncludes(
  betaDeployWorkflow,
  "./deploy.sh beta",
  "beta workflow must select the beta deployment channel",
);
assertIncludes(
  deployScript,
  "scripts/deploy-timings.mjs",
  "deploy.sh must capture flyctl output for the GitHub step summary",
);
assertIncludes(
  deployScript,
  "GITHUB_STEP_SUMMARY",
  "deploy.sh must publish deploy timings in the GitHub step summary",
);
assertIncludes(
  deployTimingsScript,
  'phaseRow("Prediction WASM"',
  "deploy timing summary must report prediction WASM duration",
);
assertIncludes(
  deployTimingsScript,
  'phaseRow("Native rts-server"',
  "deploy timing summary must report native server duration",
);
assertMatches(mainlineFlyConfig, /^app\s*=\s*"rts-0-zvorygin"/m, "mainline must target the canonical-domain app");
assertMatches(betaFlyConfig, /^app\s*=\s*"rts-0-zvorygin-beta"/m, "beta must target the beta app");
assertMatches(mainlineFlyConfig, /auto_stop_machines\s*=\s*"stop"/, "mainline must stop rather than suspend when idle");
assertMatches(mainlineFlyConfig, /min_machines_running\s*=\s*0/, "mainline must allow zero running Machines");
assertMatches(mainlineFlyConfig, /cpu_kind\s*=\s*"performance"/, "mainline must use performance CPU kind");
assertMatches(mainlineFlyConfig, /cpus\s*=\s*1/, "mainline must use one performance CPU");
assertMatches(mainlineFlyConfig, /memory\s*=\s*"2gb"/, "mainline must use 2 GB memory");
assertMatches(betaFlyConfig, /auto_stop_machines\s*=\s*"stop"/, "beta must stop rather than suspend when idle");
assertMatches(betaFlyConfig, /min_machines_running\s*=\s*0/, "beta must allow zero running Machines");
assertMatches(betaFlyConfig, /cpu_kind\s*=\s*"performance"/, "beta must use performance CPU kind");
assertMatches(betaFlyConfig, /cpus\s*=\s*1/, "beta must use one performance CPU");
assertMatches(betaFlyConfig, /memory\s*=\s*"2gb"/, "beta must use 2 GB memory");
assertIncludes(
  clientIndex,
  'href="https://rts-0-zvorygin-beta.fly.dev/"',
  "the game client beta shortcut must target the beta app",
);
assertIncludes(
  serverMain,
  '[(header::LOCATION, "https://rts-0-zvorygin-beta.fly.dev/")]',
  "the game server beta shortcut must target the beta app",
);

console.log("deploy asset contract: ok");
