import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLarp, cleanCarpool, cleanGear, cleanTraining, Invalid } from '../src/lib.js';

test('GN : dates, lien, fin par défaut', () => {
  const l = cleanLarp({ name: ' Valmor ', start_date: '2027-05-14', end_date: '2027-05-16', url: 'https://valmor.fr' });
  assert.equal(l.name, 'Valmor');
  assert.equal(cleanLarp({ name: 'x', start_date: '2027-05-14', tags: ' Médiéval, ,Fantasy,Médiéval' }).tags, 'Médiéval, Fantasy');
  assert.equal(cleanLarp({ name: 'x', start_date: '2027-05-14' }).end_date, '2027-05-14');
  for (const bad of [{ name: '' }, { start_date: '14/05/2027' }, { end_date: '2027-05-13' }, { url: 'javascript:alert(1)' }, { url: 'valmor.fr' }])
    assert.throws(() => cleanLarp({ name: 'x', start_date: '2027-05-14', end_date: '2027-05-16', ...bad }), Invalid);
});

test('covoiturage et matériel', () => {
  assert.deepEqual(cleanCarpool({ from_city: ' Lyon ', seats: '3' }), { from_city: 'Lyon', seats: 3, note: '' });
  assert.throws(() => cleanCarpool({ from_city: 'Lyon', seats: 0 }), Invalid);
  assert.throws(() => cleanCarpool({ from_city: '', seats: 2 }), Invalid);
  assert.deepEqual(cleanGear({ kind: 'lend', description: 'Bouclier' }), { kind: 'lend', description: 'Bouclier' });
  assert.throws(() => cleanGear({ kind: 'give', description: 'x' }), Invalid);
});

test('entraînement : GN lié facultatif', () => {
  const base = { title: 'x', date: '2027-01-05', start_time: '19:00', end_time: '21:00' };
  assert.equal(cleanTraining({ ...base, larp_id: '4' }).larp_id, 4);
  assert.equal(cleanTraining({ ...base, larp_id: '' }).larp_id, null);
});

test('groupe : nom obligatoire, chef membre ou texte', async () => {
  const { cleanGroup } = await import('../src/lib.js');
  assert.deepEqual(cleanGroup({ name: ' Loups ', leader_name: ' Bob ' }), { name: 'Loups', description: '', leader_id: null, leader_name: 'Bob' });
  assert.equal(cleanGroup({ name: 'x', leader_id: '42', leader_name: 'Bob' }).leader_name, '');
  assert.throws(() => cleanGroup({ name: ' ' }), Invalid);
});
