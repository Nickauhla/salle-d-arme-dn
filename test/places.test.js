import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPlace, Invalid } from '../src/lib.js';

test('lieu : nom obligatoire, champs nettoyés', () => {
  assert.deepEqual(cleanPlace({ name: ' Gymnase ', address: ' 1 rue X, Lyon ' }), { name: 'Gymnase', address: '1 rue X, Lyon', info: '' });
  assert.throws(() => cleanPlace({ name: '  ', address: 'x' }), Invalid);
});
