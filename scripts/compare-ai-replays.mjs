#!/usr/bin/env node
// Compare freshly generated AI decisions, not playback of a pre-existing command stream.
// Usage: node scripts/compare-ai-replays.mjs <before-dir> <after-dir> [case ...]
// Each case is an ai-matchup --save-replay <case> directory beneath --replay-dir.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const [before, after, ...requested] = process.argv.slice(2);
if (!before || !after) {
  console.error('Usage: node scripts/compare-ai-replays.mjs <before-dir> <after-dir> [case ...]');
  process.exit(2);
}
// The checkpoint is serialized JSON inside the replay. Its compatibility metadata also
// records the creating checkout, independently of the top-level replay build stamp.
function semanticReplay(replay) {
  const { serverBuildSha: _buildSha, ...rest } = replay;
  const checkpoint = JSON.parse(replay.startState.checkpointPayload);
  const { serverBuildSha: _checkpointSha, ...compatibility } = checkpoint.compatibility;
  return {
    ...rest,
    startState: {
      ...replay.startState,
      checkpointPayload: { ...checkpoint, compatibility },
    },
  };
}

const cases = requested.length ? requested : ['classic', 'crossroads', 'river', 'schone-tage'];
let failed = false;
for (const name of cases) {
  try {
    const load = (dir) => JSON.parse(readFileSync(path.join(dir, name, 'replay.json'), 'utf8'));
    const a = load(before);
    const b = load(after);
    // Build SHA is expected to differ across the refactor. Everything describing the
    // starting game, emitted orders and final authoritative state must remain identical.
    const beforeReplay = semanticReplay(a);
    const afterReplay = semanticReplay(b);
    if (!isDeepStrictEqual(beforeReplay, afterReplay)) {
      failed = true;
      const fields = [...new Set([...Object.keys(beforeReplay), ...Object.keys(afterReplay)])]
        .filter((key) => !isDeepStrictEqual(beforeReplay[key], afterReplay[key]));
      console.error(`${name}: DIFFERENT ${fields.join(', ')}`);
      if (fields.includes('commandLog')) {
        const count = Math.max(a.commandLog.length, b.commandLog.length);
        for (let i = 0; i < count; i++) {
          if (!isDeepStrictEqual(a.commandLog[i], b.commandLog[i])) {
            console.error(`  first differing command ${i}:`);
            console.error(`  before: ${JSON.stringify(a.commandLog[i])}`);
            console.error(`  after:  ${JSON.stringify(b.commandLog[i])}`);
            break;
          }
        }
      }
    } else {
      console.log(`${name}: identical (${a.durationTicks} ticks, ${a.commandLog.length} commands, end hash ${JSON.stringify(a.endStateHash)})`);
    }
  } catch (error) {
    failed = true;
    console.error(`${name}: ${error.message}`);
  }
}
process.exitCode = failed ? 1 : 0;
