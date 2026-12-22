import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('season follows Moscow calendar and updates on an open page', async () => {
  const source = await readFile(new URL('../web/data/season.js', import.meta.url), 'utf8');
  let now = '2027-02-28T20:59:59Z', update;
  const classes = new Set();
  class Clock extends Date { constructor() { super(now); } }
  vm.runInNewContext(source, { Date: Clock, Intl, document: { body: { classList: { toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) } } }, setInterval: fn => { update = fn; } });
  assert.deepEqual([...classes], ['season-winter']);
  for (const [time, season] of [['2027-02-28T21:00:00Z', 'spring'], ['2027-05-31T21:00:00Z', 'summer'], ['2027-08-31T21:00:00Z', 'autumn'], ['2027-11-30T21:00:00Z', 'winter']]) {
    now = time;
    update();
    assert.deepEqual([...classes], [`season-${season}`], time);
  }
});
