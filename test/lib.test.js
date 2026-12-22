import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signSession, verifySession, seriesDates, cleanTraining, cleanProgram, diff, Invalid, SESSION_DAYS, canEdit, sameString } from '../src/lib.js';

test('session : signée, vérifiée, falsifiée, expirée', async () => {
  const tok = await signSession('secret', '123456789', 1000);
  assert.equal(await verifySession('secret', tok, 2000), '123456789');
  assert.equal(await verifySession('autre', tok, 2000), null);
  assert.equal(await verifySession('secret', tok.replace('123456789', '999999999'), 2000), null);
  assert.equal(await verifySession('secret', tok, 1000 + SESSION_DAYS * 864e5 + 1), null);
  assert.equal(await verifySession('secret', 'nimporte quoi', 2000), null);
  assert.equal(await verifySession('secret', undefined, 2000), null);
});

test('séries : bons jours, bornes incluses, limites', () => {
  // 4 janvier 2027 = lundi
  assert.deepEqual(seriesDates('2027-01-04', '2027-01-25', 1), ['2027-01-05', '2027-01-12', '2027-01-19']);
  assert.deepEqual(seriesDates('2027-01-04', '2027-01-25', 0), ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  assert.deepEqual(seriesDates('2027-01-10', '2027-01-10', 6), ['2027-01-10']);
  assert.throws(() => seriesDates('2027-02-01', '2027-01-01', 0), Invalid);
  assert.throws(() => seriesDates('2027-01-01', '2029-01-01', 0), Invalid);   // > 60 séances
  assert.throws(() => seriesDates('2027-01-01', '2027-02-01', 7), Invalid);
});

test('validation entraînement', () => {
  const ok = { title: ' Règles ', date: '2027-01-05', start_time: '19:30', end_time: '22:00', level: '3' };
  assert.equal(cleanTraining(ok).title, 'Règles');
  assert.equal(cleanTraining(ok).level, 3);
  assert.equal(cleanTraining({ ...ok, level: '' }).level, null);
  for (const bad of [{ title: '' }, { date: '05/01/2027' }, { end_time: '19:00' }, { start_time: '25:00' }, { level: 6 }])
    assert.throws(() => cleanTraining({ ...ok, ...bad }), Invalid);
});

test('programme nettoyé et diff', () => {
  assert.deepEqual(cleanProgram([{ minutes: '15', label: ' Échauffement ' }, { minutes: 5, label: '' }, { minutes: -3, label: 'X', note: 'n' }]),
    [{ minutes: 15, label: 'Échauffement', note: '', exercise_id: null }, { minutes: 0, label: 'X', note: 'n', exercise_id: null }]);
  assert.deepEqual(diff({ a: 1, b: null, c: 'x' }, { a: '1', b: '', c: 'y' }, ['a', 'b', 'c']), [['c', 'x', 'y']]);
});

test('droits : référent et admin modifient, membre et anonyme non', () => {
  assert.equal(canEdit({ role: 'referent' }), true);
  assert.equal(canEdit({ role: 'admin' }), true);
  assert.equal(canEdit({ role: 'member' }), false);
  assert.equal(canEdit({ role: 'Admin' }), false);
  assert.equal(canEdit({}), false);
  assert.equal(canEdit(null), false);
  assert.equal(canEdit(undefined), false);
});

test('comparaison à temps constant', () => {
  assert.equal(sameString('secret', 'secret'), true);
  assert.equal(sameString('secret', 'secreT'), false);
  assert.equal(sameString('secret', 'secret2'), false);
  assert.equal(sameString('', ''), true);
});
