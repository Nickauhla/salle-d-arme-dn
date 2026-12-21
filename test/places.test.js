import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPlace, coords, cleanTraining, Invalid } from '../src/lib.js';

test('lieu : nom obligatoire, champs nettoyés', () => {
  assert.deepEqual(cleanPlace({ name: ' Gymnase ', address: ' 1 rue X, Lyon ' }), { name: 'Gymnase', address: '1 rue X, Lyon', info: '' });
  assert.throws(() => cleanPlace({ name: '  ', address: 'x' }), Invalid);
});

test('coordonnées : les deux valides ou aucune', () => {
  assert.deepEqual(coords({ lat: '48.81', lon: '2.36' }), { lat: 48.81, lon: 2.36 });
  for (const bad of [{}, { lat: '', lon: '' }, { lat: '48.8' }, { lat: '91', lon: '2' }, { lat: 'x', lon: '2' }])
    assert.deepEqual(coords(bad), { lat: null, lon: null });
  const t = cleanTraining({ title: 'x', date: '2027-01-05', start_time: '19:00', end_time: '21:00', lat: 1, lon: 2 });
  assert.equal(t.lat, 1);
});
