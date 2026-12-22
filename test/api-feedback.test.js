import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers/api.js';
import { parisDate } from '../src/lib.js';

// Faux Discord : chaque appel est noté.
let api, calls = [], signKey;
const ANA = '100000000000000001', BOB = '100000000000000002', LEAD = '100000000000000003', REF = '100000000000000004';
const hex = buf => Buffer.from(buf).toString('hex');
const fake = async (url, init = {}) => {
  url = String(url);
  let body = init.body;
  try { body = JSON.parse(body); } catch {}
  calls.push({ method: init.method || 'GET', url, body });
  if (url.endsWith('/users/@me/channels')) return Response.json({ id: 'dm-' + body.recipient_id });
  if (url.startsWith('https://discord.com/api/v10')) return Response.json({ id: 'msg' });
  throw new Error('réseau interdit : ' + url);
};
const dms = uid => calls.filter(c => c.url.endsWith(`/channels/dm-${uid}/messages`)).map(c => c.body);
const cron = () => api.call(null, 'POST', '/cron/feedback', {}, { headers: { 'x-cron-secret': 'cs' } });
// Interaction Discord en MP : pas de guild_id ni de member, l'utilisateur est dans « user ».
const interact = async (uid, type, custom_id, value) => {
  const body = JSON.stringify({ type, user: { id: uid }, data: { custom_id, components: value === undefined ? undefined : [{ type: 1, components: [{ type: 4, custom_id: 'text', value }] }] } });
  const ts = '1700000000', sig = hex(await crypto.subtle.sign('Ed25519', signKey, new TextEncoder().encode(ts + body)));
  return (await api.call(null, 'POST', '/discord/interactions', undefined, { raw: body, headers: { 'x-signature-ed25519': sig, 'x-signature-timestamp': ts } })).data;
};

let t;
before(async () => {
  const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  signKey = keys.privateKey;
  api = await startApi({ CRON_SECRET: 'cs', DISCORD_BOT_TOKEN: 'bot', DISCORD_GUILD_ID: 'G',
    DISCORD_PUBLIC_KEY: hex(await crypto.subtle.exportKey('raw', keys.publicKey)) });
  globalThis.fetch = fake;
  await api.user(ANA); await api.user(BOB); await api.user(LEAD, 'referent'); await api.user(REF, 'referent'); await api.user('admin', 'admin');
  t = (await api.call(LEAD, 'POST', '/trainings', { title: 'Bouclier', date: parisDate(), start_time: '19:00', end_time: '21:00', leads: [LEAD] })).data;
  for (const u of [ANA, BOB, LEAD]) await api.call(u, 'POST', `/trainings/${t.id}/registration`, { going: true });
});
after(() => { mock.timers.reset(); return api?.stop(); });

test('demande d’avis du soir : après 21 h, inscrits hors référents et refus, une seule fois', async () => {
  await api.call(BOB, 'PUT', `/users/${BOB}/feedback-dm`, { on: false });
  assert.equal((await api.call(ANA, 'PUT', `/users/${BOB}/feedback-dm`, { on: true })).status, 403);   // réglage personnel
  const today = parisDate();
  mock.timers.enable({ apis: ['Date'], now: new Date(today + 'T17:00:00Z') });   // 18 h ou 19 h à Paris : trop tôt
  calls = [];
  assert.equal((await cron()).data.feedback, 0);
  mock.timers.setTime(new Date(today + 'T20:30:00Z').getTime());
  assert.equal((await cron()).data.feedback, 1);
  assert.equal((await cron()).data.feedback, 0);   // passage suivant (22 h en été) : déjà envoyé
  mock.timers.reset();
  assert.deepEqual(calls.filter(c => c.url.endsWith('/users/@me/channels')).map(c => c.body.recipient_id), [ANA]);
  assert.match(dms(ANA)[0].content, /Merci de ta présence/);
  assert.equal(dms(ANA)[0].components[0].components[0].custom_id, `fb:${t.id}`);
  assert.equal((await api.call(null, 'POST', '/cron/feedback', {})).status, 403);
});

test('avis par Discord : bouton → formulaire → fil, référents notifiés', async () => {
  const modal = await interact(ANA, 3, `fb:${t.id}`);
  assert.equal(modal.type, 9);
  assert.equal(modal.data.custom_id, `fbm:${t.id}`);
  assert.match((await interact(ANA, 5, `fbm:${t.id}`, '   ')).data.content, /vide/);
  assert.match((await interact(ANA, 5, `fbm:${t.id}`, 'Trop de théorie au début.')).data.content, /transmis aux référents/);
  assert.match((await interact('100000000000000099', 3, `fb:${t.id}`)).data.content, /Connecte-toi/);   // inconnu du site

  const notes = await api.all("SELECT user_id, text FROM notifications WHERE link = ? ORDER BY user_id", 'entrainement-' + t.id);
  assert.deepEqual(notes.map(n => n.user_id).sort(), [LEAD, REF, 'admin'].sort());
  assert.match(notes[0].text, /a donné son avis sur « Bouclier »/);
  assert.deepEqual((await api.all("SELECT field, after FROM audit_log WHERE object_type = 'avis'")), [{ field: 'avis', after: 'Trop de théorie au début.' }]);
});

test('visibilité : le membre voit son fil, un autre membre rien, les référents tout', async () => {
  const fb = async u => (await api.call(u, 'GET', `/trainings/${t.id}`)).data.feedback;
  assert.equal((await fb(ANA)).length, 1);
  assert.equal((await fb(BOB)).length, 0);
  assert.equal((await fb(REF))[0].text, 'Trop de théorie au début.');
  assert.equal((await api.call(BOB, 'GET', `/trainings/${t.id}`)).data.feedback_open, true);
  // Un membre n'écrit pas dans le fil d'un autre ; un référent n'ouvre pas de fil pour quelqu'un.
  assert.equal((await api.call(BOB, 'POST', `/trainings/${t.id}/feedback`, { member: ANA, text: 'x' })).status, 400);
  assert.match((await api.call(REF, 'POST', `/trainings/${t.id}/feedback`, { member: BOB, text: 'x' })).data.error, /n’a pas donné/);
});

test('réponse d’un référent : notification au membre, MP avec « Répondre », pas de doublon au récap', async () => {
  calls = [];
  const r = await api.call(REF, 'POST', `/trainings/${t.id}/feedback`, { member: ANA, text: 'Merci !\nOn raccourcit la théorie.' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.map(f => [f.author_id, f.member_id]), [[ANA, ANA], [REF, ANA]]);
  const dm = dms(ANA)[0];
  assert.match(dm.content, /a répondu à ton avis[\s\S]*> Merci !\n> On raccourcit/);
  assert.equal(dm.components[0].components[0].label, 'Répondre');
  const [note] = await api.all("SELECT text, sent_at FROM notifications WHERE user_id = ?", ANA);
  assert.match(note.text, /a répondu à ton avis/);
  assert.ok(note.sent_at);   // déjà signalée par le MP

  // Le membre complète depuis Discord : formulaire « Répondre », référents notifiés.
  assert.equal((await interact(ANA, 3, `fb:${t.id}`)).data.components[0].components[0].label, 'Ta réponse');
  await interact(ANA, 5, `fbm:${t.id}`, 'Super, merci.');
  assert.match((await api.all("SELECT text FROM notifications WHERE user_id = ? ORDER BY id DESC", REF))[0].text, /a complété son avis/);
});

test('modification : ses propres messages seulement, journalisée', async () => {
  const [first] = (await api.call(ANA, 'GET', `/trainings/${t.id}`)).data.feedback;
  assert.equal((await api.call(REF, 'PUT', `/feedback/${first.id}`, { text: 'piraté' })).status, 403);
  const r = await api.call(ANA, 'PUT', `/feedback/${first.id}`, { text: 'Un peu trop de théorie au début.' });
  assert.equal(r.data[0].text, 'Un peu trop de théorie au début.');
  assert.ok(r.data[0].edited_at);
  assert.equal((await api.all("SELECT count(*) AS n FROM audit_log WHERE object_type = 'avis' AND field = 'message modifié'"))[0].n, 1);
});

test('fenêtre de 7 jours : plus de nouvel avis, les fils ouverts continuent', async () => {
  await api.db.prepare('UPDATE trainings SET date = ? WHERE id = ?').bind(parisDate(-8), t.id).run();
  assert.match((await interact(BOB, 3, `fb:${t.id}`)).data.content, /jusqu’à 7 jours/);
  assert.equal((await api.call(BOB, 'GET', `/trainings/${t.id}`)).data.feedback_open, false);
  assert.equal((await api.call(ANA, 'POST', `/trainings/${t.id}/feedback`, { text: 'Encore une idée.' })).status, 200);
});
