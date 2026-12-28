import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers/api.js';
import { trainingAgenda, larpAgenda, googleLink, icsFile } from '../src/agenda.js';

const unfold = s => s.replace(/\r\n /g, '');
const t = { id: 7, title: 'Épée, garde; parade', theme: 'Duel', date: '2027-01-10', start_time: '14:30', end_time: '18:00', place: 'Gymnase', leads: [{ name: 'Nico' }], cancelled: 0 };

test('agenda : séance en iCal et vers Google', () => {
  const raw = icsFile(trainingAgenda(t, 'https://s', '1 rue X, Nancy'), 's'), ics = unfold(raw);
  assert.match(ics, /\r\nDTSTART:20270110T133000Z\r\nDTEND:20270110T170000Z\r\n/);   // hiver : UTC+1
  assert.match(ics, /\r\nSUMMARY:Épée\\, garde\\; parade\r\n/);
  assert.match(ics, /\r\nLOCATION:Gymnase\\, 1 rue X\\, Nancy\r\n/);
  assert.match(ics, /DESCRIPTION:Duel\\nRéférents : Nico\\nFiche/);
  assert.ok(raw.split('\r\n').every(l => Buffer.byteLength(l) <= 75));
  assert.match(icsFile(trainingAgenda({ ...t, date: '2027-07-10' }, 'https://s'), 's'), /DTSTART:20270710T123000Z/);   // été : UTC+2

  const q = new URL(googleLink(trainingAgenda(t, 'https://s'))).searchParams;
  assert.deepEqual([q.get('text'), q.get('dates'), q.get('ctz')], [t.title, '20270110T143000/20270110T180000', 'Europe/Paris']);
});

test('agenda : GN en journées entières, fin exclue', () => {
  const e = larpAgenda({ id: 3, name: 'Brumes', start_date: '2027-03-26', end_date: '2027-03-31', place: '', url: '' }, 'https://s');
  assert.match(unfold(icsFile(e, 's')), /DTSTART;VALUE=DATE:20270326\r\nDTEND;VALUE=DATE:20270401\r\n/);
  assert.equal(new URL(googleLink(e)).searchParams.get('dates'), '20270326/20270401');
});

let api;
before(async () => { api = await startApi(); await api.user('ref', 'referent'); });
after(() => api?.stop());

test('API agenda : lien Google sur la fiche, 404 si absent', async () => {
  const { id } = (await api.call('ref', 'POST', '/trainings', { title: 'Séance', date: '2099-02-01', start_time: '19:00', end_time: '21:00' })).data;
  assert.match((await api.call('ref', 'GET', `/trainings/${id}`)).data.google_url, /dates=20990201T190000/);
  const gn = (await api.call('ref', 'POST', '/larps', { name: 'GN', start_date: '2099-03-01' })).data;
  assert.match((await api.call('ref', 'GET', `/larps/${gn.id}`)).data.google_url, /dates=20990301%2F20990302/);
  assert.equal((await api.call('ref', 'GET', `/trainings/${id}/ics`)).status, 200);
  assert.equal((await api.call('ref', 'GET', `/larps/${gn.id}/ics`)).status, 200);
  assert.equal((await api.call('ref', 'GET', '/trainings/9999/ics')).status, 404);
});
