import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers/api.js';

let api;
before(async () => {
  api = await startApi({ CRON_SECRET: 'cron-secret' });
  // Aucun appel réseau sortant (Discord, Google) ne doit partir sans configuration.
  globalThis.fetch = async url => { throw new Error('réseau interdit : ' + url); };
  await api.user('admin', 'admin');
  await api.user('ref1', 'referent');
  await api.user('ref2', 'referent');
  await api.user('alice');
  await api.user('bob');
  // Comptes propres aux tests GN : leurs notifications ne se mêlent pas à celles des tests précédents.
  for (const [id, role] of [['orga', 'referent'], ['chef', 'member'], ['gus', 'member'], ['zoe', 'member']]) await api.user(id, role);
});
after(() => api?.stop());

const training = { title: 'Épée', date: '2099-01-10', start_time: '14:00', end_time: '16:00', place: 'Gymnase', description: 'Séance **libre**' };
const audit = (type, id) => api.all('SELECT actor_id, field, before, after, comment FROM audit_log WHERE object_type = ? AND object_id = ? ORDER BY id', type, String(id));
const notes = uid => api.all('SELECT text, link FROM notifications WHERE user_id = ? ORDER BY id', uid);

test('API : session, format et accès techniques', async () => {
  assert.equal((await api.call(null, 'GET', '/me')).status, 401);
  assert.equal((await api.call(null, 'GET', '/me', undefined, { headers: { cookie: 'sid=alice.9999999999999.faux' } })).status, 401);
  assert.equal((await api.call('inconnu', 'GET', '/me')).status, 401);   // session valide, compte absent
  assert.equal((await api.call('alice', 'GET', '/me')).data.role, 'member');
  // Écriture sans JSON : refusée avant même la session (formulaire d'un autre site).
  assert.equal((await api.call('admin', 'POST', '/trainings', training, { headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await api.call('admin', 'GET', '/nulle-part')).status, 404);
  // Connexion de test : jamais sans DEV_LOGIN=1, jamais hors localhost.
  assert.equal((await api.call(null, 'GET', '/auth/dev?as=X&role=admin', undefined, { host: 'http://localhost:8788' })).status, 404);
  api.env.DEV_LOGIN = '1';
  try {
    assert.equal((await api.call(null, 'GET', '/auth/dev?as=X&role=admin')).status, 404);
    assert.equal((await api.call(null, 'GET', '/auth/dev?as=X&role=admin', undefined, { host: 'http://localhost:8788' })).status, 302);
  } finally { delete api.env.DEV_LOGIN; }
  // Cron : secret obligatoire.
  assert.equal((await api.call(null, 'POST', '/cron')).status, 403);
  assert.equal((await api.call(null, 'POST', '/cron', undefined, { headers: { 'x-cron-secret': 'cron-secreT' } })).status, 403);
  assert.equal((await api.call(null, 'POST', '/cron', undefined, { headers: { 'x-cron-secret': 'cron-secret' } })).status, 200);
});

test('API : rôles et profils', async () => {
  assert.equal((await api.call('alice', 'POST', '/trainings', training)).status, 403);
  // Liste et fiches ouvertes à tous ; l'historique du profil reste entre l'intéressé et les référents.
  assert.ok((await api.call('alice', 'GET', '/users')).data.some(u => u.id === 'bob'));
  const bob = await api.call('alice', 'GET', '/profiles/bob');
  assert.equal(bob.status, 200);
  assert.ok(!('history' in bob.data) && !('feedback_dm' in bob.data));
  assert.ok((await api.call('alice', 'GET', '/profiles/alice')).data.history);
  assert.ok((await api.call('ref1', 'GET', '/profiles/bob')).data.history);
  assert.equal((await api.call('alice', 'PUT', '/users/bob/level', { level: 2 })).status, 403);

  assert.equal((await api.call('ref1', 'PUT', '/users/bob/role', { role: 'admin' })).status, 403);
  assert.equal((await api.call('admin', 'PUT', '/users/admin/role', { role: 'member' })).status, 400);
  assert.equal((await api.call('admin', 'PUT', '/users/bob/role', { role: 'chef' })).status, 400);
  assert.equal((await api.call('admin', 'PUT', '/users/bob/role', { role: 'referent' })).status, 200);
  assert.equal((await api.call('bob', 'GET', '/me')).data.role, 'referent');
  assert.equal((await api.call('admin', 'PUT', '/users/bob/role', { role: 'member' })).status, 200);
  assert.deepEqual((await audit('profil', 'bob')).map(a => [a.actor_id, a.field, a.before, a.after]),
    [['admin', 'rôle', 'member', 'referent'], ['admin', 'rôle', 'referent', 'member']]);

  // Niveau : un référent ne change pas le sien, celui des autres oui (journalisé avec le commentaire).
  assert.equal((await api.call('ref1', 'PUT', '/users/ref1/level', { level: 5 })).status, 403);
  assert.equal((await api.call('ref1', 'PUT', '/users/alice/level', { level: 2, comment: 'bonne garde' })).status, 200);
  assert.deepEqual((await audit('profil', 'alice')).at(-1), { actor_id: 'ref1', field: 'niveau', before: null, after: '2', comment: 'bonne garde' });
});

test('API : journal en ajout seul', async () => {
  await assert.rejects(api.db.prepare("UPDATE audit_log SET field = 'x'").run(), /ajout seul/);
  await assert.rejects(api.db.prepare('DELETE FROM audit_log').run(), /ajout seul/);
});

test('API : entraînement modifié sous verrou, avec journal', async () => {
  const { status, data: t } = await api.call('ref1', 'POST', '/trainings', training);
  assert.equal(status, 201);
  assert.deepEqual((await audit('entraînement', t.id)).map(a => [a.actor_id, a.field]), [['ref1', 'création']]);

  const edit = { ...training, title: 'Épée longue' };
  assert.equal(t.description, training.description);
  assert.equal((await api.call('ref1', 'PUT', `/trainings/${t.id}`, edit)).status, 409);   // sans verrou
  assert.equal((await api.call('alice', 'POST', `/locks/training/${t.id}`)).status, 403);

  const { data: { token } } = await api.call('ref1', 'POST', `/locks/training/${t.id}`);
  const taken = await api.call('ref2', 'POST', `/locks/training/${t.id}`);
  assert.equal(taken.status, 409);
  assert.match(taken.data.error, /par ref1/);
  assert.equal((await api.call('ref2', 'PUT', `/trainings/${t.id}`, { ...edit, lock_token: 'vol' })).status, 409);
  assert.equal((await api.call('ref1', 'POST', `/locks/training/${t.id}`, { token })).status, 200);   // prolongé

  const saved = await api.call('ref1', 'PUT', `/trainings/${t.id}`, { ...edit, lock_token: token });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.title, 'Épée longue');
  assert.deepEqual((await audit('entraînement', t.id)).at(-1), { actor_id: 'ref1', field: 'titre', before: 'Épée', after: 'Épée longue', comment: null });
  assert.equal((await api.all('SELECT * FROM edit_locks')).length, 0);   // libéré avec l'enregistrement
  assert.equal((await api.call('ref1', 'PUT', `/trainings/${t.id}`, { ...edit, lock_token: token })).status, 409);   // jeton consommé

  // Verrou expiré : un autre référent le reprend, l'ancien onglet perd la main.
  const { data: { token: old } } = await api.call('ref1', 'POST', `/locks/training/${t.id}`);
  await api.db.prepare("UPDATE edit_locks SET at = datetime('now', '-16 minutes')").run();
  const { status: s2, data: { token: t2 } } = await api.call('ref2', 'POST', `/locks/training/${t.id}`);
  assert.equal(s2, 200);
  assert.equal((await api.call('ref1', 'PUT', `/trainings/${t.id}`, { ...edit, lock_token: old })).status, 409);

  // Suppression : seulement une séance annulée, et pas pendant que quelqu'un d'autre la modifie.
  assert.equal((await api.call('ref1', 'DELETE', `/trainings/${t.id}`)).status, 400);
  assert.equal((await api.call('ref2', 'PUT', `/trainings/${t.id}`, { ...edit, cancelled: true, lock_token: t2 })).status, 200);
  const { data: { token: t3 } } = await api.call('ref2', 'POST', `/locks/training/${t.id}`);
  assert.equal((await api.call('ref1', 'DELETE', `/trainings/${t.id}`)).status, 409);
  await api.call('ref2', 'DELETE', `/locks/training/${t.id}`, { token: t3 });
  assert.equal((await api.call('ref1', 'DELETE', `/trainings/${t.id}`)).status, 200);
  assert.equal((await api.call('ref1', 'GET', `/trainings/${t.id}`)).status, 404);
  assert.deepEqual((await audit('entraînement', t.id)).at(-1).field, 'suppression');
});

test('API : fiche proposée, refusée, corrigée, validée', async () => {
  const ex = { title: 'Mur de boucliers', kind: 'exercise', blocks: [{ type: 'text', content: 'En ligne.' }] };
  const { status, data: e } = await api.call('alice', 'POST', '/exercises', ex);
  assert.equal(status, 201);
  assert.equal(e.status, 'proposed');
  // Les relecteurs sont prévenus, pas l'auteur.
  for (const r of ['admin', 'ref1', 'ref2']) assert.match((await notes(r)).at(-1).text, /alice propose un exercice à valider : Mur de boucliers/);
  assert.equal((await notes('alice')).length, 0);

  // Invisible pour les autres membres tant qu'elle n'est pas validée.
  assert.equal((await api.call('bob', 'GET', `/exercises/${e.id}`)).status, 404);
  assert.ok(!(await api.call('bob', 'GET', '/exercises')).data.some(x => x.id === e.id));
  assert.equal((await api.call('bob', 'POST', `/locks/exercise/${e.id}`)).status, 404);
  assert.equal((await api.call('alice', 'POST', `/exercises/${e.id}/status`, { status: 'validated' })).status, 403);

  // Refus : motif obligatoire, l'auteur est prévenu avec le motif.
  assert.equal((await api.call('ref1', 'POST', `/exercises/${e.id}/status`, { status: 'rejected' })).status, 400);
  assert.equal((await api.call('ref1', 'POST', `/exercises/${e.id}/status`, { status: 'rejected', comment: 'Préciser la distance.' })).status, 200);
  assert.match((await notes('alice')).at(-1).text, /ref1 a refusé ta proposition Mur de boucliers : Préciser la distance\./);

  // L'auteur corrige : la fiche repart en validation.
  const { data: { token } } = await api.call('alice', 'POST', `/locks/exercise/${e.id}`);
  const fixed = await api.call('alice', 'PUT', `/exercises/${e.id}`, { ...ex, blocks: [{ type: 'text', content: 'En ligne, à deux mètres.' }], lock_token: token });
  assert.equal(fixed.data.status, 'proposed');
  assert.match((await notes('ref2')).at(-1).text, /alice a corrigé sa proposition refusée/);
  assert.deepEqual((await audit('exercice', e.id)).slice(-2).map(a => a.field), ['contenu', 'statut']);

  assert.equal((await api.call('ref1', 'POST', `/exercises/${e.id}/status`, { status: 'validated' })).status, 200);
  assert.equal((await api.call('bob', 'GET', `/exercises/${e.id}`)).status, 200);
  // Validée : l'auteur ne peut plus ni la modifier ni la supprimer.
  assert.equal((await api.call('alice', 'POST', `/locks/exercise/${e.id}`)).status, 403);
  assert.equal((await api.call('alice', 'DELETE', `/exercises/${e.id}`)).status, 403);

  // Supprimée, son id n'est jamais réattribué (liens et journal).
  assert.equal((await api.call('ref1', 'DELETE', `/exercises/${e.id}`)).status, 200);
  const next = await api.call('ref1', 'POST', '/exercises', { ...ex, title: 'Autre' });
  assert.equal(next.data.status, 'validated');   // créée par un référent : validée d'office
  assert.ok(next.data.id > e.id);
});

const larp = { name: 'Les Brumes', start_date: '2099-05-01', end_date: '2099-05-03', place: 'Forêt' };
const newLarp = async () => (await api.call('orga', 'POST', '/larps', larp)).data.id;

test('API GN : création et modification sous verrou', async () => {
  assert.equal((await api.call('gus', 'POST', '/larps', larp)).status, 403);
  const { status, data: l } = await api.call('orga', 'POST', '/larps', larp);
  assert.equal(status, 201);
  assert.match((await notes('gus')).at(-1).text, /Nouveau GN : Les Brumes/);   // tout le monde prévenu…
  assert.ok(!(await notes('orga')).some(n => /Nouveau GN/.test(n.text)));      // …sauf l'auteur

  assert.equal((await api.call('orga', 'PUT', `/larps/${l.id}`, { ...larp, place: 'Château' })).status, 409);
  const { data: { token } } = await api.call('orga', 'POST', `/locks/larp/${l.id}`);
  assert.equal((await api.call('ref1', 'POST', `/locks/larp/${l.id}`)).status, 409);
  const saved = await api.call('orga', 'PUT', `/larps/${l.id}`, { ...larp, place: 'Château', description: 'Trois jours.', lock_token: token });
  assert.equal(saved.data.place, 'Château');
  assert.deepEqual((await audit('gn', l.id)).slice(-2).map(a => [a.field, a.before, a.after]),
    [['lieu', 'Forêt', 'Château'], ['description', '0 caractères', '12 caractères']]);
  // L'historique n'est montré qu'aux référents.
  assert.ok((await api.call('orga', 'GET', `/larps/${l.id}`)).data.history.length);
  assert.equal((await api.call('gus', 'GET', `/larps/${l.id}`)).data.history, undefined);
});

test('API GN : participation, covoiturage, matériel', async () => {
  const id = await newLarp();
  assert.equal((await api.call('gus', 'PUT', `/larps/${id}/participation`, { status: 'roi' })).status, 400);
  const p = await api.call('gus', 'PUT', `/larps/${id}/participation`, { status: 'interested' });
  assert.equal(p.data.participants.find(x => x.id === 'gus').status, 'interested');
  assert.match((await notes('orga')).at(-1).text, /gus participe à Les Brumes \(intéressé\)/);
  await api.call('gus', 'PUT', `/larps/${id}/participation`, { status: null });
  assert.equal((await api.call('gus', 'GET', `/larps/${id}`)).data.my_status, null);
  assert.deepEqual((await audit('gn', id)).at(-1).after, 'non');

  // Covoiturage : places limitées, pas de passager conducteur, retrait par le conducteur ou un référent.
  assert.equal((await api.call('gus', 'POST', `/larps/${id}/carpools`, { from_city: 'Nancy', seats: 9 })).status, 400);
  const car = (await api.call('gus', 'POST', `/larps/${id}/carpools`, { from_city: 'Nancy', seats: 1 })).data.carpools[0];
  assert.equal((await api.call('gus', 'POST', `/carpools/${car.id}/seat`, { going: true })).status, 400);
  assert.equal((await api.call('zoe', 'POST', `/carpools/${car.id}/seat`, { going: true })).data.carpools[0].passengers.length, 1);
  assert.match((await api.call('chef', 'POST', `/carpools/${car.id}/seat`, { going: true })).data.error, /Plus de place/);
  assert.equal((await api.call('zoe', 'POST', `/carpools/${car.id}/seat`, { going: false })).data.carpools[0].passengers.length, 0);
  assert.equal((await api.call('zoe', 'DELETE', `/carpools/${car.id}`)).status, 403);
  assert.equal((await api.call('orga', 'DELETE', `/carpools/${car.id}`)).data.carpools.length, 0);

  // Matériel : même règle de retrait.
  assert.equal((await api.call('zoe', 'POST', `/larps/${id}/gear`, { kind: 'vendre', description: 'Épée' })).status, 400);
  const g = (await api.call('zoe', 'POST', `/larps/${id}/gear`, { kind: 'lend', description: 'Bouclier rond' })).data.gear[0];
  assert.equal((await api.call('gus', 'DELETE', `/gear/${g.id}`)).status, 403);
  assert.equal((await api.call('zoe', 'DELETE', `/gear/${g.id}`)).data.gear.length, 0);

  // Tout est journalisé, y compris le retrait par un autre que le conducteur ; une action sans effet ne l'est pas.
  await api.call('zoe', 'POST', `/larps/${id}/gear`, { kind: 'need', description: 'Cape' });
  assert.deepEqual((await audit('gn', id)).filter(a => /voitur|matériel/.test(a.field)).map(a => [a.actor_id, a.field, a.before, a.after]), [
    ['gus', 'covoiturage de gus', null, 'Nancy, 1 place'],
    ['zoe', 'passagers de gus (covoiturage)', null, 'zoe'],
    ['zoe', 'passagers de gus (covoiturage)', 'zoe', null],
    ['orga', 'covoiturage de gus', 'Nancy, 1 place', null],
    ['zoe', 'matériel prêté par zoe', null, 'Bouclier rond'],
    ['zoe', 'matériel prêté par zoe', 'Bouclier rond', null],
    ['zoe', 'matériel recherché par zoe', null, 'Cape'],
  ]);
});

test('API GN : chef et description d’un groupe journalisés', async () => {
  const id = await newLarp();
  await api.call('orga', 'POST', `/larps/${id}/groups`, { name: 'Loups', leader_id: 'chef' });
  const [{ id: gid }] = (await api.call('orga', 'GET', `/larps/${id}`)).data.groups;
  const put = body => api.call('orga', 'PUT', `/larps/${id}/groups/${gid}`, body);
  await put({ name: 'Loups', leader_name: 'Martin', description: 'Rôdeurs' });
  await put({ name: 'Loups', leader_name: 'Martin', description: 'Rôdeurs' });   // rien de changé : rien au journal
  await put({ name: 'Ours' });
  assert.deepEqual((await audit('gn', id)).filter(a => /groupe/.test(a.field)).map(a => [a.field, a.before, a.after]), [
    ['groupe créé', null, 'Loups'],
    ['chef du groupe Loups', null, 'chef'],
    ['chef du groupe Loups', 'chef', 'Martin'],
    ['description du groupe Loups', null, 'Rôdeurs'],
    ['groupe renommé', 'Loups', 'Ours'],
    ['chef du groupe Ours', 'Martin', null],
    ['description du groupe Ours', 'Rôdeurs', null],
  ]);
});

test('API GN : groupes selon le mode', async () => {
  const id = await newLarp();
  const groups = async () => (await api.call('orga', 'GET', `/larps/${id}`)).data.groups;
  const place = (as, user_id, group_id) => api.call(as, 'PUT', `/larps/${id}/placement`, { user_id, group_id });

  // Mode par défaut « chacun choisit » : seuls les référents créent les groupes.
  assert.equal((await api.call('gus', 'POST', `/larps/${id}/groups`, { name: 'Loups' })).status, 403);
  await api.call('chef', 'PUT', `/larps/${id}/participation`, { status: 'confirmed' });
  assert.equal((await api.call('orga', 'POST', `/larps/${id}/groups`, { name: 'Loups', leader_id: 'chef' })).status, 201);
  const [loups] = await groups();
  assert.equal(loups.leader_in, 1);
  assert.deepEqual(loups.members.map(m => m.id), ['chef']);   // chef confirmé : placé d'office
  assert.match((await notes('chef')).at(-1).text, /orga t’a nommé chef du groupe Loups/);

  // Non confirmé : ne peut pas rejoindre. Confirmé : rejoint seul, pas les autres.
  assert.match((await place('gus', 'gus', loups.id)).data.error, /Confirme ta présence/);
  await api.call('gus', 'PUT', `/larps/${id}/participation`, { status: 'confirmed' });
  assert.equal((await place('gus', 'gus', loups.id)).status, 200);
  assert.match((await notes('chef')).at(-1).text, /gus a rejoint ton groupe Loups/);
  await api.call('zoe', 'PUT', `/larps/${id}/participation`, { status: 'confirmed' });
  assert.equal((await place('gus', 'zoe', loups.id)).status, 403);
  assert.equal((await place('orga', 'ref1', loups.id)).status, 400);   // ref1 n'a pas confirmé

  // Quitter « confirmé » fait sortir du groupe, chef prévenu.
  await api.call('gus', 'PUT', `/larps/${id}/participation`, { status: 'registered' });
  assert.deepEqual((await groups())[0].members.map(m => m.id), ['chef']);
  assert.match((await notes('chef')).at(-1).text, /gus a quitté ton groupe Loups/);

  // Mode « référents seulement » : plus personne ne se place seul ; réservé aux référents.
  assert.equal((await api.call('gus', 'PUT', `/larps/${id}/group-mode`, { mode: 'open' })).status, 403);
  assert.equal((await api.call('orga', 'PUT', `/larps/${id}/group-mode`, { mode: 'referent' })).status, 200);
  assert.match((await place('zoe', 'zoe', loups.id)).data.error, /attribués par les référents/);
  assert.equal((await place('orga', 'zoe', loups.id)).status, 200);

  // Mode « ouvert » : un confirmé gère les groupes, un non-confirmé non.
  await api.call('orga', 'PUT', `/larps/${id}/group-mode`, { mode: 'open' });
  assert.equal((await api.call('zoe', 'POST', `/larps/${id}/groups`, { name: 'Ours', leader_name: 'Martin' })).status, 201);
  assert.equal((await api.call('gus', 'POST', `/larps/${id}/groups`, { name: 'Cerfs' })).status, 403);
  const ours = (await groups()).find(g => g.name === 'Ours');
  assert.equal((await api.call('zoe', 'POST', `/larps/${id}/groups/${ours.id}/people`, { name: 'Invité' })).status, 201);
  assert.equal((await api.call('orga', 'POST', `/larps/${id}/groups/${ours.id}/people`, { name: ' ' })).status, 400);

  // Suppression : membres et chef prévenus, sauf l'auteur.
  assert.equal((await api.call('zoe', 'DELETE', `/larps/${id}/groups/${loups.id}`)).status, 200);
  assert.match((await notes('chef')).at(-1).text, /zoe a supprimé le groupe Loups/);
  assert.ok(!(await notes('zoe')).some(n => /a supprimé le groupe/.test(n.text)));
  assert.deepEqual((await groups()).map(g => g.name), ['Ours']);
  assert.deepEqual((await audit('gn', id)).filter(a => a.field.startsWith('groupe ')).map(a => a.field),
    ['groupe créé', 'groupe de gus', 'groupe de zoe', 'groupe créé', 'groupe de Invité', 'groupe supprimé']);
});
