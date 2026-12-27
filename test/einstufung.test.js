import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySeverity, matchBrand } from '../scripts/lib/taxonomy.js';

test('Ersticken, Ertrinken und Ausfall der Bremse sind akute Gefahr', () => {
  assert.equal(classifySeverity('Devices recalled, posing a drowning risk if they are under a waterfall'), 'high');
  assert.equal(classifySeverity('Backpacks Recalled Due to Suffocation Hazard'), 'high');
  assert.equal(classifySeverity('Recall: climbers risk rapid descent, with no braking capability'), 'high');
});
test('„die“ zählt als englisches Verb, nicht in „Birdie“ oder als deutscher Artikel', () => {
  assert.equal(classifySeverity('Birdie Belay Devices Recalled Due to Risk of Injury recall'), 'medium');
  assert.equal(classifySeverity('Rückruf: Petzl ruft die Klemme zurück'), 'medium');
  assert.equal(classifySeverity('Recall: the user can fall and could die'), 'high');
});
test('Leiterstand „Kong Maxx“ und Schaukelstuhl „Camp Rockers“ sind keine Bergsportmarken', () => {
  assert.notEqual(matchBrand('Kong Maxx Ladder Stands climbing harness fall arrest')?.key, 'kong');
  assert.notEqual(matchBrand('Folding Camp Rockers fall arrest')?.key, 'camp');
  assert.equal(matchBrand('KONG via ferrata lanyard')?.key, 'kong');
});
