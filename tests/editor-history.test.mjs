import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEditorHistory } from '../src/editor/editorHistory.js';

const baseline = { html: 'base' };
const edit = html => ({ html, exportHtml: html });

test('groups text changes by scope and time and discards no-op transactions', () => {
  let time = 0;
  const history = createEditorHistory({ now: () => time, mergeWindow: 900 });
  history.initialize(0, baseline);
  history.record(0, edit('draft'), { group: 'inspector:1' });
  time = 300;
  history.record(0, edit('draft two'), { group: 'inspector:1' });
  assert.equal(history.record(0, edit('draft two'), { group: 'inspector:1' }), false);
  history.record(0, edit('base'), { group: 'inspector:1' });
  assert.equal(history.hasChanges(), false);
  assert.deepEqual(history.availability(0), { canUndo: false, canRedo: false });

  history.record(0, edit('one'), { group: 'canvas:1' });
  time = 1300;
  history.record(0, edit('two'), { group: 'canvas:1' });
  history.endGroup(0);
  history.record(0, edit('three'), { group: 'canvas:1' });
  assert.equal(history.move(0, -1), true);
  assert.equal(history.current(0).html, 'two');
  assert.equal(history.move(0, -1), true);
  assert.equal(history.current(0).html, 'one');
});

test('preserves independent redo branches and invalidates only on a meaningful new edit', () => {
  const history = createEditorHistory();
  for (const page of [0, 1]) {
    history.initialize(page, baseline);
    history.record(page, edit('edit-' + page));
    history.move(page, -1);
  }
  assert.equal(history.record(0, baseline), false);
  assert.equal(history.availability(0).canRedo, true);
  history.record(0, edit('branch'));
  assert.equal(history.availability(0).canRedo, false);
  assert.equal(history.availability(1).canRedo, true);
  history.move(1, 1);
  assert.equal(history.current(1).exportHtml, 'edit-1');
});

test('bounds steps per page and evicts older inactive snapshots across a shared byte budget', () => {
  const limited = createEditorHistory({ maxSteps: 2 });
  limited.initialize(0, baseline);
  for (const value of ['one', 'two', 'three', 'four']) limited.record(0, edit(value));
  assert.equal(limited.move(0, -1), true);
  assert.equal(limited.move(0, -1), true);
  assert.equal(limited.move(0, -1), false);
  assert.equal(limited.current(0).html, 'two');

  const budget = createEditorHistory({ historyBytes: 12 });
  budget.initialize(0, baseline);
  budget.record(0, edit('one'));
  budget.initialize(1, baseline);
  budget.record(1, edit('two'));
  assert.equal(budget.availability(0).canUndo, false);
  assert.equal(budget.availability(1).canUndo, true);
  assert.equal(budget.current(0).html, 'one');
  assert.equal(budget.move(1, -1), true);
  assert.equal(budget.current(1).html, 'base');
  assert.equal(budget.availability(1).canRedo, true);
});
