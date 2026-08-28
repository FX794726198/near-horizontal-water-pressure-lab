import assert from 'node:assert/strict';

import {
  TABLE2_PRESET,
  buildKScenarios,
  combinedSweep,
  integrateProfile,
  manuscriptMetric,
} from '../lib/hydraulic-model.ts';

function close(actual: number, expected: number, tolerance: number, label: string) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected}, received ${actual}`,
  );
}

const baseline = integrateProfile(TABLE2_PRESET);
close(baseline.rearHeadM, 53.7150687858922, 1e-8, 'baseline H1');
close(baseline.confinedLengthM, 53.355293612905236, 5e-6, 'baseline L1');
close(baseline.headM.at(-1)!, TABLE2_PRESET.outletHeadM, 1e-12, 'outlet boundary');

const paper = manuscriptMetric(TABLE2_PRESET);
close(paper.rearHeadM, 55.26780307190147, 1e-10, 'paper H1');
close(paper.confinedLengthM, 106.17951137788793, 1e-10, 'paper L1');

const combined = combinedSweep(TABLE2_PRESET, [10], [20])[0];
assert.ok(combined.direct && combined.manuscript, 'combined sweep returned null');
close(combined.direct.rearHeadM, 161.16921988986945, 1e-8, 'combined direct H1');
close(combined.direct.confinedLengthM, 278.6098076398447, 5e-6, 'combined direct L1');

const expectedKx: Record<string, [number, number]> = {
  MMM: [53.7150687858922, 53.355293612905236],
  FMM: [65.28005904570303, 89.9885675358407],
  MFM: [64.363220286, 163.565633875],
  MMF: [61.950646268, 226.894097499],
  FMC: [62.69434091712627, 72.2714167590778],
  CMF: [56.123140440602654, 226.89409749860397],
  FFF: [85.260669578, 226.894097499],
};

for (const scenario of buildKScenarios(TABLE2_PRESET.referenceKMPerS, 0.5, 1, 2)) {
  const result = integrateProfile(TABLE2_PRESET, scenario.segmentKMPerS);
  const expected = expectedKx[scenario.key];
  close(result.rearHeadM, expected[0], 1e-7, `${scenario.key} H1`);
  close(result.confinedLengthM, expected[1], 5e-5, `${scenario.key} L1`);
}

const fullConfinedPaper = manuscriptMetric({
  ...TABLE2_PRESET,
  outletHeadM: 40,
  dischargeM2S: 5e-6,
});
assert.equal(fullConfinedPaper.regime, 'confined_full_length');
close(fullConfinedPaper.confinedLengthM, 300, 1e-12, 'full-confined paper L1');

const toeConfined = integrateProfile({
  ...TABLE2_PRESET,
  outletHeadM: 30,
  dischargeM2S: 1e-6,
});
close(toeConfined.confinedLengthM, 0, 1e-12, 'toe-confined rear L1');
assert.ok(toeConfined.totalConfinedLengthM > 0, 'toe-confined total length not detected');
assert.equal(toeConfined.regime, 'mixed_confined_unconfined');

console.log('Hydraulic model self-checks passed.');
