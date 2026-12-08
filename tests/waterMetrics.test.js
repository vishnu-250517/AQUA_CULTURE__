import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CALIBRATION,
  calculateDerivedWaterMetrics,
  computeFreshwaterDoSaturation,
  evaluateMetricStatus,
} from '../src/utils/waterMetrics.js';

test('computeFreshwaterDoSaturation decreases as temperature rises', () => {
  const do15 = computeFreshwaterDoSaturation(15);
  const do25 = computeFreshwaterDoSaturation(25);
  const do35 = computeFreshwaterDoSaturation(35);

  assert.ok(do15 > do25, `expected 15°C DO (${do15}) > 25°C DO (${do25})`);
  assert.ok(do25 > do35, `expected 25°C DO (${do25}) > 35°C DO (${do35})`);
  // Known Benson-Krause freshwater saturation at 25°C is ~8.26 mg/L
  assert.ok(Math.abs(do25 - 8.26) < 0.08, `expected ~8.26 mg/L at 25°C, got ${do25}`);
});

test('calculateDerivedWaterMetrics models TDS salinity reduction and clamps non-negative DO', () => {
  const lowTds = calculateDerivedWaterMetrics(28, 200);
  const highTds = calculateDerivedWaterMetrics(28, 3000);

  assert.ok(
    lowTds.estimatedDoMgL > highTds.estimatedDoMgL,
    'higher TDS should reduce estimated DO'
  );

  // Extreme negative offset must clamp DO to >= 0
  const clampedLow = calculateDerivedWaterMetrics(35, 500, { doOffsetMgL: -25 });
  assert.equal(clampedLow.estimatedDoMgL, 0);

  // Extreme positive offset must clamp DO to <= doMaxMgL
  const clampedHigh = calculateDerivedWaterMetrics(10, 0, { doOffsetMgL: 50 });
  assert.equal(clampedHigh.estimatedDoMgL, DEFAULT_CALIBRATION.doMaxMgL);
});

test('calculateDerivedWaterMetrics applies pH calibration offsets and clamps [0, 14]', () => {
  const base = calculateDerivedWaterMetrics(25, 300);
  assert.equal(base.estimatedPh, DEFAULT_CALIBRATION.phBase);

  const shifted = calculateDerivedWaterMetrics(25, 300, { phOffset: 0.35 });
  assert.equal(shifted.estimatedPh, Number((DEFAULT_CALIBRATION.phBase + 0.35).toFixed(2)));

  const clampedMax = calculateDerivedWaterMetrics(25, 300, { phOffset: 12 });
  assert.equal(clampedMax.estimatedPh, 14);

  const clampedMin = calculateDerivedWaterMetrics(25, 300, { phOffset: -12 });
  assert.equal(clampedMin.estimatedPh, 0);
});

test('calculateDerivedWaterMetrics rejects non-finite inputs', () => {
  assert.throws(() => calculateDerivedWaterMetrics(NaN, 300), TypeError);
  assert.throws(() => calculateDerivedWaterMetrics(25, Infinity), TypeError);
});

test('evaluateMetricStatus maps null to idle and values to normal/caution/alert', () => {
  assert.deepEqual(evaluateMetricStatus('temp', null), { level: 'idle', label: 'Idle' });
  assert.deepEqual(evaluateMetricStatus('temp', 26), { level: 'normal', label: 'Normal' });
  assert.deepEqual(evaluateMetricStatus('temp', 32), { level: 'caution', label: 'Caution' });
  assert.deepEqual(evaluateMetricStatus('temp', 38), { level: 'alert', label: 'Alert' });
  assert.deepEqual(evaluateMetricStatus('do', 4.2), { level: 'caution', label: 'Caution' });
  assert.deepEqual(evaluateMetricStatus('do', 2.8), { level: 'alert', label: 'Alert' });
});
