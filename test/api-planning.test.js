import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers/api.js';
import { parisDate, seriesDates } from '../src/lib.js';

let api, geo;
before(async () => {
  api = await startApi();
  // Seul le géocodage (Nominatim) sort sur le réseau ici ; geo règle sa réponse.
  globalThis.fetch = async url => {
    if (!String(url).startsWith('https://nominatim.openstreetmap.org/')) throw new Error('réseau interdit : ' + url);
    if (geo === 'panne') throw new Error('hors ligne');
    return Response.json(geo ? [geo] : []);
  };
  for (const [id, role] of [['admin', 'admin'], ['ref', 'referent'], ['ref2', 'referent'], ['ana', 'member'], ['leo', 'member']]) await api.user(id, role);
});
after(() => api?.stop());

const audit = (type, id) => api.all('SELECT actor_id, field, before, after FROM audit_log WHERE object_type = ? AND object_id = ? ORDER BY id', type, String(id));
const training = (date, extra = {}) => api.call('ref', 'POST', '/trainings', { title: 'Séance', date, start_time: '19:00', end_time: '21:00', ...extra }).then(r => r.data);

test('API lieux : géocodage, doublons, renommage suivi, verrou', async () => {
  assert.equal((await api.call('ana', 'POST', '/places', { name: 'Gymnase' })).status, 403);
  geo = { lat: '48.69', lon: '6.18' };
  const list = (await api.call('ref', 'POST', '/places', { name: 'Gymnase', address: '1 rue X, Nancy' })).data;
  const g = list.find(p => p.name === 'Gymnase');
  assert.deepEqual([g.lat, g.lon], [48.69, 6.18]);
  assert.match((await api.call('ref', 'POST', '/places', { name: 'Gymnase' })).data.error, /existe déjà/);
  geo = 'panne';   // géocodage en échec : lieu enregistré sans carte, jamais d'erreur
  const h = (await api.call('ref', 'POST', '/places', { name: 'Halle', address: 'Inconnue' })).data.find(p => p.name === 'Halle');
  assert.deepEqual([h.lat, h.lon], [null, null]);

  // Renommer suit les entraînements et GN qui désignent le lieu par son nom ; l'adresse inchangée ne re-géocode pas.
  const t = await training('2099-02-01', { place: 'Gymnase' });
  await api.call('ref', 'POST', '/larps', { name: 'GN', start_date: '2099-03-01', place: 'Gymnase' });
  assert.equal((await api.call('ref', 'PUT', `/places/${g.id}`, { name: 'Gymnase Nord', address: '1 rue X, Nancy' })).status, 409);
  const { data: { token } } = await api.call('ref', 'POST', `/locks/place/${g.id}`);
  const renamed = (await api.call('ref', 'PUT', `/places/${g.id}`, { name: 'Gymnase Nord', address: '1 rue X, Nancy', lock_token: token })).data.find(p => p.id === g.id);
  assert.deepEqual([renamed.name, renamed.lat], ['Gymnase Nord', 48.69]);
  assert.equal((await api.call('ref', 'GET', `/trainings/${t.id}`)).data.place, 'Gymnase Nord');
  assert.equal((await api.all('SELECT gcal_dirty FROM trainings WHERE id = ?', t.id))[0].gcal_dirty, 2);   // Google Agenda à mettre à jour
  assert.ok((await api.call('ref', 'GET', '/larps')).data.some(l => l.place === 'Gymnase Nord'));
  assert.deepEqual((await audit('lieu', g.id)).at(-1), { actor_id: 'ref', field: 'nom', before: 'Gymnase', after: 'Gymnase Nord' });

  const { data: { token: t2 } } = await api.call('ref2', 'POST', `/locks/place/${h.id}`);
  assert.equal((await api.call('ref', 'DELETE', `/places/${h.id}`)).status, 409);
  await api.call('ref2', 'DELETE', `/locks/place/${h.id}`, { token: t2 });
  assert.ok(!(await api.call('ref', 'DELETE', `/places/${h.id}`)).data.some(p => p.id === h.id));
});

test('API armes : création, doublon, renommage suivi par les fiches', async () => {
  // Réservé aux admins, référents compris.
  for (const who of ['ana', 'ref']) assert.equal((await api.call(who, 'POST', '/weapons', { name: 'Fléau' })).status, 403);
  assert.equal((await api.call('ref', 'PUT', '/weapons/1', { name: 'X' })).status, 403);
  assert.match((await api.call('admin', 'POST', '/weapons', { name: 'Épée' })).data.error, /existe déjà/);
  const fleau = (await api.call('admin', 'POST', '/weapons', { name: 'Fléau' })).data.find(w => w.name === 'Fléau');
  const epee = (await api.call('ref', 'GET', '/weapons')).data.find(w => w.name === 'Épée');

  // Catégories stockées par nom : « Épée » renommée, « Épée et bouclier » intacte, à toute position dans la liste.
  const ex = async weapons => (await api.call('ref', 'POST', '/exercises', { title: 'Ex ' + weapons, weapons })).data.id;
  const ids = [await ex('Épée'), await ex('Arc, Épée'), await ex('Épée, Épée et bouclier, Arc'), await ex('Épée et bouclier')];
  assert.match((await api.call('admin', 'PUT', `/weapons/${epee.id}`, { name: 'Fléau' })).data.error, /existe déjà/);
  await api.call('admin', 'PUT', `/weapons/${epee.id}`, { name: 'Épée longue' });
  const got = [];
  for (const id of ids) got.push((await api.call('ref', 'GET', `/exercises/${id}`)).data.weapons);
  assert.deepEqual(got, ['Épée longue', 'Arc, Épée longue', 'Épée longue, Épée et bouclier, Arc', 'Épée et bouclier']);
  assert.deepEqual((await audit('arme', epee.id)).at(-1), { actor_id: 'admin', field: 'nom', before: 'Épée', after: 'Épée longue' });
  assert.ok(fleau.id);
});

test('API maîtrises : niveau 3 requis, retrait journalisé', async () => {
  const w = (await api.call('ref', 'GET', '/weapons')).data[0];
  const set = tier => api.call('ref', 'PUT', `/users/leo/masteries/${w.id}`, { tier });
  assert.match((await set(1)).data.error, /niveau 3/);
  await api.call('ref', 'PUT', '/users/leo/level', { level: 3 });
  assert.equal((await set(2)).status, 200);
  assert.equal((await api.call('ref', 'PUT', '/users/leo/masteries/9999', { tier: 1 })).status, 400);
  assert.equal((await api.call('ana', 'PUT', `/users/leo/masteries/${w.id}`, { tier: 3 })).status, 403);
  assert.deepEqual((await api.call('leo', 'GET', '/profiles/leo')).data.masteries.map(m => m.tier), [2]);
  await set(0);
  assert.deepEqual((await api.call('leo', 'GET', '/profiles/leo')).data.masteries, []);
  assert.deepEqual((await audit('profil', 'leo')).slice(-2).map(a => [a.before, a.after]), [['aucune', 'confirmé'], ['confirmé', 'aucune']]);
});

test('API séries et liste par période', async () => {
  assert.equal((await api.call('ana', 'POST', '/series', {})).status, 403);
  const body = { title: 'Mardi', start_time: '19:00', end_time: '21:00', from: '2099-06-01', to: '2099-06-30', weekday: 1 };
  const { status, data } = await api.call('ref', 'POST', '/series', body);
  assert.equal(status, 201);
  assert.deepEqual(data.dates, seriesDates('2099-06-01', '2099-06-30', 1));
  const listed = (await api.call('ana', 'GET', '/trainings?from=2099-06-01&to=2099-06-30')).data;
  assert.deepEqual(listed.map(t => t.date), data.dates);
  assert.equal(new Set(listed.map(t => t.series_id)).size, 1);
  for (const t of listed) assert.equal((await audit('entraînement', t.id))[0].after, `Mardi · ${t.date} 19:00–21:00 (série)`);
  assert.equal((await api.call('ref', 'POST', '/series', { ...body, to: '2099-06-01', weekday: 6 })).status, 400);   // aucune séance
  assert.equal((await api.call('ana', 'GET', '/trainings?from=2099-06-01')).status, 400);
});

test('API modification appliquée à la série', async () => {
  // Série à cheval sur aujourd'hui : la première séance est passée.
  const from = parisDate(-7), weekday = (new Date(from + 'T12:00Z').getUTCDay() + 6) % 7;
  await api.call('ref', 'POST', '/series', { title: 'Groupe Pieter', start_time: '19:00', end_time: '21:00', gear: 'Gants', leads: ['ref'], from, to: parisDate(14), weekday });
  const { series_id } = (await api.all('SELECT max(series_id) AS series_id FROM trainings'))[0];
  const rows = () => api.all('SELECT * FROM trainings WHERE series_id = ? ORDER BY date', series_id);
  const [past, a, b, c] = await rows();
  const put = async (id, extra) => {
    const { data: { token } } = await api.call('ref', 'POST', `/locks/training/${id}`);
    const cur = (await api.call('ref', 'GET', `/trainings/${id}`)).data;
    return api.call('ref', 'PUT', `/trainings/${id}`, { ...cur, leads: cur.leads.map(l => l.id), ...extra, lock_token: token });
  };
  // b a son propre matériel et ses horaires : sans la case, rien ne déborde.
  assert.equal((await put(b.id, { gear: 'Lances', start_time: '14:00', end_time: '16:00' })).data.series_updated, 0);

  // Séance voisine en cours de modification par quelqu'un d'autre : tout est refusé.
  const { data: { token } } = await api.call('ref2', 'POST', `/locks/training/${c.id}`);
  assert.equal((await put(a.id, { title: 'X', apply_series: 'on' })).status, 409);
  assert.ok((await rows()).every(t => t.title === 'Groupe Pieter'));
  await api.call('ref2', 'DELETE', `/locks/training/${c.id}`, { token });

  const r = await put(a.id, { title: 'Les Fondamentaux', description: 'Bases **du duel**', leads: ['ref2'], program: [{ minutes: 10, label: 'Jeu' }], apply_series: 'on' });
  assert.equal(r.data.series_updated, 2);
  let now = await rows();
  assert.deepEqual(now.map(t => t.title), ['Groupe Pieter', ...Array(3).fill('Les Fondamentaux')]);
  assert.deepEqual(now.map(t => t.description), ['', ...Array(3).fill('Bases **du duel**')]);
  assert.deepEqual(now.map(t => t.date), [past, a, b, c].map(t => t.date));
  assert.deepEqual([now[2].gear, now[2].start_time], ['Lances', '14:00']);   // champ non modifié : conservé
  const other = (await api.call('ref', 'GET', `/trainings/${c.id}`)).data;
  assert.deepEqual([other.leads.map(l => l.id), other.program], [['ref2'], []]);
  assert.deepEqual((await audit('entraînement', c.id)).slice(-3).map(x => x.field), ['titre', 'description', 'référents']);

  // Le début seul change après la fin de b : les deux heures sont reprises ensemble.
  await put(a.id, { start_time: '18:00', apply_series: 'on' });
  now = await rows();
  assert.deepEqual([now[2].start_time, now[2].end_time, now[0].start_time], ['18:00', '21:00', '19:00']);
});

test('API inscriptions : ouvertes, passées, annulées', async () => {
  const t = await training(parisDate(3));
  const reg = going => api.call('ana', 'POST', `/trainings/${t.id}/registration`, { going });
  assert.deepEqual((await reg(true)).data.registrants.map(r => r.id), ['ana']);
  await reg(true);   // déjà inscrite : rien ne change
  assert.deepEqual((await audit('entraînement', t.id)).filter(a => a.actor_id === 'ana').map(a => a.field), ['inscription']);
  assert.equal((await reg(false)).data.registrants.length, 0);
  assert.equal((await api.call('ana', 'GET', `/profiles/ana`)).data.trainings.length, 0);

  const past = await training(parisDate(-1));
  assert.match((await api.call('ana', 'POST', `/trainings/${past.id}/registration`, { going: true })).data.error, /passée/);
  const { data: { token } } = await api.call('ref', 'POST', `/locks/training/${t.id}`);
  await api.call('ref', 'PUT', `/trainings/${t.id}`, { ...t, cancelled: true, lock_token: token });
  assert.match((await reg(true)).data.error, /annulée/);
  assert.equal((await api.call('ana', 'POST', '/trainings/99999/registration', { going: true })).status, 400);
});

test('API images : formats, taille, relecture par morceaux', async () => {
  const up = (as, bytes, type) => api.call(as, 'POST', '/images', undefined, { raw: bytes, headers: { 'content-type': type } });
  assert.equal((await up(null, new Uint8Array([1]), 'image/png')).status, 401);
  assert.equal((await up('ana', new Uint8Array([1]), 'image/svg+xml')).status, 415);   // SVG refusé (scripts)
  assert.equal((await up('ana', new Uint8Array(0), 'image/png')).status, 413);
  assert.equal((await up('ana', new Uint8Array(3_000_001), 'image/png')).status, 413);
  const big = Uint8Array.from({ length: 200_000 }, (_, i) => i * 7 % 256);   // 3 morceaux
  const { status, data: { id } } = await up('ana', big, 'image/webp');
  assert.equal(status, 201);
  const got = await api.call('leo', 'GET', `/images/${id}`);
  assert.equal(got.headers.get('content-type'), 'image/webp');
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(got.bytes, big);
  assert.equal((await api.call('leo', 'GET', '/images/00000000-0000-0000-0000-000000000000')).status, 404);
});

test('API notifications : les siennes seulement, lues une par une ou toutes', async () => {
  await api.db.prepare("DELETE FROM notifications").run();   // celles des tests précédents
  for (const text of ['a', 'b', 'c']) await api.db.prepare('INSERT INTO notifications (user_id, text, link) VALUES (?, ?, ?)').bind('leo', text, 'x').run();
  await api.db.prepare("INSERT INTO notifications (user_id, text, link) VALUES ('ana', 'pour ana', 'x')").run();
  const mine = (await api.call('leo', 'GET', '/notifications')).data;
  assert.deepEqual([mine.unread, mine.items.map(n => n.text)], [3, ['c', 'b', 'a']]);
  const anaNote = (await api.call('ana', 'GET', '/notifications')).data.items[0].id;
  assert.equal((await api.call('leo', 'POST', `/notifications/${anaNote}/read`)).data.unread, 3);   // celle d'un autre : sans effet
  assert.equal((await api.call('ana', 'GET', '/notifications')).data.unread, 1);
  assert.equal((await api.call('leo', 'POST', `/notifications/${mine.items[0].id}/read`)).data.unread, 2);
  assert.equal((await api.call('leo', 'POST', '/notifications/read')).data.unread, 0);
});

test('API journal global : référents seulement, filtre par type, libellés', async () => {
  assert.equal((await api.call('ana', 'GET', '/history')).status, 403);
  const all = (await api.call('ref', 'GET', '/history')).data;
  assert.equal(all.day, all.days[0]);
  assert.ok(new Set(all.rows.map(a => a.object_type)).size > 3);
  const weapons = (await api.call('ref', 'GET', '/history?type=arme')).data.rows;
  assert.ok(weapons.length && weapons.every(a => a.object_type === 'arme'));
  assert.ok(weapons.some(a => a.label === 'Épée longue'));
  assert.ok((await api.call('ref', 'GET', '/history?type=profil')).data.rows.some(a => a.label === 'leo' && a.actor === 'ref'));
  // Une page par jour : un jour inconnu retombe sur le plus récent, le décalage horaire déplace la limite du jour.
  assert.equal((await api.call('ref', 'GET', '/history?day=1999-01-01')).data.day, all.day);
  const shifted = (await api.call('ref', 'GET', '/history?tz=-840')).data;
  assert.ok(shifted.rows.every(a => new Date(Date.parse(a.at.replace(' ', 'T') + 'Z') - 840 * 60000).toISOString().slice(0, 10) === shifted.day));
});

test('API : corps JSON vide ou nul refusé proprement, date impossible refusée', async () => {
  for (const path of ['/trainings', '/series', '/larps', '/exercises', '/places'])
    assert.equal((await api.call('ref', 'POST', path, undefined, { raw: 'null' })).status, 400, path);
  assert.match((await training('2099-02-31')).error, /Date invalide/);
});

test('API liste : plus de 100 séances sur la période (limite de paramètres D1)', async () => {
  const base = { title: 'S', start_time: '10:00', end_time: '11:00', leads: ['ref'] };
  for (const weekday of [0, 1]) assert.equal((await api.call('ref', 'POST', '/series', { ...base, weekday, from: '2095-01-01', to: '2096-02-15' })).status, 201);
  const list = await api.call('ana', 'GET', '/trainings?from=2095-01-01&to=2096-02-15');
  assert.equal(list.status, 200);
  assert.ok(list.data.length > 100 && list.data.every(t => t.leads[0].id === 'ref'));
});

test('API journal : un lieu y porte son nom, jamais celui d’un lieu créé après sa suppression', async () => {
  geo = null;
  const add = async name => (await api.call('ref', 'POST', '/places', { name })).data.find(p => p.name === name).id;
  const a = await add('Lieu A');
  const rows = async () => (await api.call('ref', 'GET', '/history?type=lieu')).data.rows.filter(r => r.object_id === String(a));
  assert.equal((await rows())[0].label, 'Lieu A');
  await api.call('ref', 'DELETE', `/places/${a}`);
  assert.equal(await add('Lieu B'), a);   // id rendu par SQLite
  assert.deepEqual((await rows()).slice(0, 3).map(r => r.label), ['Lieu B', null, null]);
});
