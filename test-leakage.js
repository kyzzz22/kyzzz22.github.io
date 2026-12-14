'use strict';

const { runLeakageSimulation } = require('./main.js');

function fail(message) {
  console.error('FAIL:', message);
  process.exit(1);
}

if (typeof runLeakageSimulation !== 'function') {
  fail('runLeakageSimulation is not exported from main.js');
}

// Run at default settings (numClips=12, numSubjects=10, numFeatures=18, noiseLevel=0.8, numRuns=20, seed=101)
const res = runLeakageSimulation();

if (
  !Number.isFinite(res.leakyMean) ||
  !Number.isFinite(res.heldOutMean) ||
  res.leakyMean < 0 ||
  res.leakyMean > 1 ||
  res.heldOutMean < 0 ||
  res.heldOutMean > 1
) {
  fail(`Invalid accuracy outputs: leakyMean=${res.leakyMean}, heldOutMean=${res.heldOutMean}`);
}

const heldOutDev = Math.abs(res.heldOutMean - 0.5);
const gap = res.leakyMean - res.heldOutMean;

// Verify zero clip overlap in held-out sample grid
const clipSplitState = new Map();
for (const cell of res.sampleGrid.cells) {
  if (!clipSplitState.has(cell.clip)) {
    clipSplitState.set(cell.clip, cell.inTestHeldOut);
  } else if (clipSplitState.get(cell.clip) !== cell.inTestHeldOut) {
    fail(`Clip ${cell.clip} appeared in both train and test in held-out split`);
  }
}

// Verify determinism for default seed
const resRepeat = runLeakageSimulation();
if (resRepeat.leakyMean !== res.leakyMean || resRepeat.heldOutMean !== res.heldOutMean) {
  fail('Default-seed simulation is not deterministic across repeated calls');
}

console.log(
  `Default settings (clips=${res.numClips}, subjects=${res.numSubjects}, features=${res.numFeatures}, noise=${res.noiseLevel}, runs=${res.numRuns}):`
);
console.log(`  leakyMean   = ${res.leakyMean.toFixed(4)}`);
console.log(`  heldOutMean = ${res.heldOutMean.toFixed(4)} (|diff from 0.5| = ${heldOutDev.toFixed(4)}, limit <= 0.0800)`);
console.log(`  gap         = ${gap.toFixed(4)} (leaky - heldOut, limit >= 0.1000)`);

if (heldOutDev > 0.08) {
  fail(`Held-out accuracy ${res.heldOutMean.toFixed(4)} deviates by ${heldOutDev.toFixed(4)} (> 0.08) from 0.5`);
}

if (res.leakyMean < res.heldOutMean + 0.1) {
  fail(
    `Leaky accuracy ${res.leakyMean.toFixed(4)} is less than held-out + 0.1 (${(res.heldOutMean + 0.1).toFixed(4)})`
  );
}

console.log('PASS: Demo A leakage simulation self-test succeeded.');
