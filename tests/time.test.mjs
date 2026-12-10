// Minute-interpolated overlay and ambient-light contracts.

import assert from 'node:assert/strict';
import { dayPhase } from '../src/systems/time.js';

const phaseAt = (minutes) => dayPhase({ time: { minutes } });
const near = (actual, expected, message) => {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: got ${actual}, expected ${expected}`);
};
const cases = [
  { hour: 6, name: 'Dawn', dusk: 0.14, night: 0, light: 0 },
  { hour: 8, name: 'Day', dusk: 0, night: 0, light: 0 },
  { hour: 17, name: 'Dusk', dusk: 0, night: 0, light: 0 },
  { hour: 19, name: 'Dusk', dusk: 0.20, night: 0, light: 0.5 },
  { hour: 20, name: 'Dusk', dusk: 0.10, night: 0.24, light: 0.84375 },
  { hour: 21, name: 'Night', dusk: 0, night: 0.48, light: 1 },
  { hour: 26, name: 'Night', dusk: 0, night: 0.48, light: 1 }
];
for (const expected of cases) {
  const phase = phaseAt(expected.hour * 60);
  assert.equal(phase.name, expected.name, `${expected.hour}:00 keeps its phase name`);
  near(phase.duskAlpha, expected.dusk, `${expected.hour}:00 dusk overlay`);
  near(phase.nightAlpha, expected.night, `${expected.hour}:00 night overlay`);
  near(phase.lightStrength, expected.light, `${expected.hour}:00 lightStrength`);
}

// No one-minute step within the full game clock (including 24:00–26:00)
// should cause a conspicuous overlay or ambient-light change.
for (let minute = 6 * 60; minute < 26 * 60; minute++) {
  const before = phaseAt(minute);
  const after = phaseAt(minute + 1);
  assert.ok(Math.abs(after.duskAlpha - before.duskAlpha) < 0.01,
    `dusk overlay is smooth from minute ${minute} to ${minute + 1}`);
  assert.ok(Math.abs(after.nightAlpha - before.nightAlpha) < 0.01,
    `night overlay is smooth from minute ${minute} to ${minute + 1}`);
  assert.ok(Math.abs(after.lightStrength - before.lightStrength) < 0.01,
    `window/firefly light is smooth from minute ${minute} to ${minute + 1}`);
}

assert.equal(phaseAt(7 * 60).lightStrength, 0, 'morning windows remain unlit');
assert.equal(phaseAt(2 * 60).nightAlpha, 0.48, '02:00 stays in full night');
assert.equal(phaseAt(26 * 60).nightAlpha, 0.48, '26:00 is not wrapped back to 02:00 lighting');
console.log('TIME: 7 exact-time cases and minute-smoothness checks passed\n');
