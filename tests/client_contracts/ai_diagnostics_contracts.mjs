import assert from 'node:assert/strict';
import {
  createAiDiagnosticsPreferences,
  indexRecordedDiagnostics,
  recordedSectionsForPlayer,
} from '../../client/src/ai_diagnostics_panel.js';

const artifact = 'recorded-test';
const data = indexRecordedDiagnostics({
  schemaVersion: 1, replayArtifact: artifact, finalTick: 100,
  profiles: [{ playerId: 1, profileId: 'eco_ai', sections: [{kind: 'rule-tree', nodes: [{id:'posts'},{id:'reform'}]}] }],
  timeline: [
    {tick: 9, playerId: 1, activeNodes: ['posts'], phase: 'Posts'},
    {tick: 45, playerId: 1, activeNodes: ['reform'], phase: 'Reforming'},
  ],
}, artifact);
const state = (tick) => recordedSectionsForPlayer(data, 1, tick)[0];
assert.deepEqual(state(8).activeNodes, [], 'before first decision has no guessed highlight');
assert.deepEqual(state(9).activeNodes, ['posts']);
assert.deepEqual(state(44).activeNodes, ['posts']);
assert.deepEqual(state(45).activeNodes, ['reform']);
assert.equal(state(100).decisionTick, 45, 'paused/end playback holds actual last decision');
assert.deepEqual(state(10).activeNodes, ['posts'], 'backwards seek restores earlier recorded rule');
assert.deepEqual(state(0).activeNodes, [], 'backwards seek before first sample clears highlight');
assert.deepEqual(recordedSectionsForPlayer(data, 2, 100), [], 'AI without diagnostics remains empty');
assert.throws(() => indexRecordedDiagnostics({schemaVersion:1,replayArtifact:'other',profiles:[],timeline:[]},artifact));
console.log('Recorded diagnostics playback contracts passed');

const stored = new Map();
const storage = { getItem: (key) => stored.get(key), setItem: (key, value) => stored.set(key, value) };
const preferences = createAiDiagnosticsPreferences(storage);
assert.equal(preferences.collapsed, false);
preferences.position = {left: 500, top: 120};
preferences.collapsed = true;
const restored = createAiDiagnosticsPreferences(storage);
assert.equal(restored.collapsed, true, 'reload retains collapsed state');
assert.deepEqual(restored.position, {left:500, top:120}, 'reload retains independent panel position');
restored.clearPosition();
assert.equal(createAiDiagnosticsPreferences(storage).position, null, 'Home reset persists default positioning');
assert.equal(createAiDiagnosticsPreferences(storage).collapsed, true, 'position reset does not reopen panel');
console.log('AI diagnostics panel preference contracts passed');
