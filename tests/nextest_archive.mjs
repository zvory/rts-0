// Build once per exact input key. Only publish after comparing the unpartitioned
// inventory with the ordinary Cargo path. Both shards consume the same archive.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const workspace = join(root, "server");
const config = ["--config-file", join(root, ".config/nextest.toml"), "--profile", "default"];
const manifest = ["--manifest-path", join(workspace, "Cargo.toml"), "--locked"];

function inventory(source) {
  const json = execFileSync("cargo", ["nextest", "list", ...config, ...source, "--message-format", "json"], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  });
  const tests = [];
  for (const [binary, suite] of Object.entries(JSON.parse(json)["rust-suites"])) {
    for (const [name, test] of Object.entries(suite.testcases)) {
      tests.push(JSON.stringify([binary, name, test.kind, test.ignored, test["filter-match"].status]));
    }
  }
  if (!tests.length) throw new Error("empty nextest inventory");
  return tests.sort();
}

const archive = resolve(process.argv[2]);
mkdirSync(dirname(archive), { recursive: true });
const temp = mkdtempSync(join(dirname(archive), "nextest-build-"));
try {
  const candidate = join(temp, "tests.tar.zst");
  execFileSync("cargo", ["nextest", "archive", ...config, ...manifest, "--archive-file", candidate], {
    stdio: "inherit",
  });
  const direct = inventory(manifest);
  const archived = inventory(["--archive-file", candidate, "--workspace-remap", workspace]);
  const mismatch = direct.findIndex((test, index) => test !== archived[index]);
  if (mismatch !== -1 || direct.length !== archived.length) {
    const i = mismatch === -1 ? direct.length : mismatch;
    throw new Error(`nextest inventory mismatch at ${i}: direct=${direct[i]} archive=${archived[i]}`);
  }
  renameSync(candidate, archive);
  console.log(`Nextest archive matched all ${direct.length} test entries including ignored cases.`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
