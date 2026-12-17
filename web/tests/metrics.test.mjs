import assert from 'node:assert/strict';
import { test } from 'node:test';

import { average, evaluateVerdict, formatDuration, percentile } from '../src/metrics.mjs';

test('percentile e average', () => {
  assert.equal(percentile([], 95), null);
  assert.equal(percentile([10, 20, 30, 40], 50), 20);
  assert.equal(percentile([10, 20, 30, 40], 95), 40);
  assert.equal(average([10, 20, 30]), 20);
  assert.equal(average([]), null);
});

test('veredito exige amostra mínima', () => {
  const verdict = evaluateVerdict({
    durationSeconds: 10,
    frames: 300,
    sustainedFps: 30,
    p95Ms: 30,
    wristVisiblePercent: 99,
  });
  assert.equal(verdict.status, 'medindo');
});

test('veredito aprovado e ideal pelos critérios do estudo', () => {
  const approved = evaluateVerdict({
    durationSeconds: 180,
    frames: 4500,
    sustainedFps: 25,
    p95Ms: 48,
    wristVisiblePercent: 92,
  });
  assert.equal(approved.status, 'aprovado');

  const ideal = evaluateVerdict({
    durationSeconds: 180,
    frames: 5400,
    sustainedFps: 30,
    p95Ms: 33,
    wristVisiblePercent: 98,
  });
  assert.match(ideal.label, /ideal/);
});

test('veredito reprova fps baixo, p95 alto ou punhos sumindo', () => {
  for (const input of [
    { sustainedFps: 18, p95Ms: 40, wristVisiblePercent: 95 },
    { sustainedFps: 28, p95Ms: 70, wristVisiblePercent: 95 },
    { sustainedFps: 28, p95Ms: 40, wristVisiblePercent: 70 },
  ]) {
    const verdict = evaluateVerdict({ durationSeconds: 60, frames: 1500, ...input });
    assert.equal(verdict.status, 'reprovado');
  }
});

test('formatDuration', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(180), '3:00');
});
