import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLevel, cleanTier, cleanComment, Invalid } from '../src/lib.js';

test('niveau : 1 à 5 ou non évalué', () => {
  assert.equal(cleanLevel('3'), 3);
  assert.equal(cleanLevel(''), null);
  assert.equal(cleanLevel(null), null);
  for (const bad of [0, 6, '2.5', 'x']) assert.throws(() => cleanLevel(bad), Invalid);
});

test('maîtrise : débloquée au niveau 3, retirer reste possible', () => {
  assert.equal(cleanTier(2, 3), 2);
  assert.equal(cleanTier('3', 5), 3);
  assert.equal(cleanTier(0, 1), 0);          // retirer une maîtrise est toujours permis
  assert.throws(() => cleanTier(1, 2), Invalid);
  assert.throws(() => cleanTier(1, null), Invalid);
  assert.throws(() => cleanTier(4, 5), Invalid);
});

test('commentaire nettoyé', () => {
  assert.equal(cleanComment('  ok  '), 'ok');
  assert.equal(cleanComment('   '), null);
  assert.equal(cleanComment('x'.repeat(600)).length, 500);
});
