import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTelemetryLine } from '../src/utils/serialParser.js';

test('parses JSON telemetry lines', () => {
  assert.deepEqual(parseTelemetryLine('{"temp":28.4,"tds":340}'), {
    tempC: 28.4,
    tdsPpm: 340,
    format: 'json',
  });

  assert.deepEqual(parseTelemetryLine('  {"temperature": 26.15, "tds_ppm": 412}  '), {
    tempC: 26.15,
    tdsPpm: 412,
    format: 'json',
  });
});

test('parses key-value telemetry lines', () => {
  assert.deepEqual(parseTelemetryLine('temp:28.4,tds:340'), {
    tempC: 28.4,
    tdsPpm: 340,
    format: 'kv',
  });

  assert.deepEqual(parseTelemetryLine('TEMP=24.8; TDS=295.5'), {
    tempC: 24.8,
    tdsPpm: 295.5,
    format: 'kv',
  });
});

test('parses plain positional CSV lines', () => {
  assert.deepEqual(parseTelemetryLine('27.5, 310'), {
    tempC: 27.5,
    tdsPpm: 310,
    format: 'csv',
  });
});

test('ignores malformed, partial, boot, or out-of-range lines safely', () => {
  assert.equal(parseTelemetryLine(''), null);
  assert.equal(parseTelemetryLine('   '), null);
  assert.equal(parseTelemetryLine('[BOOT] AquaPulse Sensor Node Ready'), null);
  assert.equal(parseTelemetryLine('{"temp":28.4'), null);
  assert.equal(parseTelemetryLine('temp:28.4'), null);
  assert.equal(parseTelemetryLine('temp:NaN,tds:340'), null);
  assert.equal(parseTelemetryLine('{"temp":999,"tds":-50}'), null);
});
