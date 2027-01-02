import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers/api.js';
import { parisDate } from '../src/lib.js';

// Faux Discord et faux Google : chaque appel est noté ; down = true fait échouer Discord.
let api, calls = [], down = false, oauth = {}, signKey;
const ANA = '100000000000000001', BOB = '100000000000000002';   // ids Discord (les comptes « dev-… » n'en ont pas)
const hex = buf => Buffer.from(buf).toString('hex');
const discord = (method, path, body) => {
  if (down) return new Response('panne', { status: 500 });
  if (path === '/guilds/G/channels') return Response.json([
    { id: 'cat', type: 4, name: 'Asso', position: 0 }, { id: 'c1', type: 0, name: 'annonces', parent_id: 'cat', position: 1 },
    { id: 'c2', type: 0, name: 'général', parent_id: 'cat', position: 0 }, { id: 'v', type: 2, name: 'vocal', position: 0 }]);
  if (path === '/users/@me/channels') return Response.json({ id: 'dm-' + body.recipient_id });
  if (method === 'DELETE') return new Response(null, { status: 204 });
  return Response.json({ id: 'msg-' + calls.length });
};
const fake = async (url, init = {}) => {
  url = String(url);
  const method = init.method || 'GET';
  let body = init.body;
  try { body = JSON.parse(body); } catch {}
  calls.push({ method, url, body });
  if (url === 'https://discord.com/api/oauth2/token') return oauth.token ?? Response.json({ access_token: 'at' });
  if (url === 'https://discord.com/api/users/@me') return Response.json(oauth.user);
  if (url === 'https://discord.com/api/users/@me/guilds') return Response.json(oauth.guilds);
  if (url.startsWith('https://discord.com/api/v10')) return discord(method, url.slice(27), body);
  if (url.startsWith('https://oauth2.googleapis.com')) return Response.json({ access_token: 'g', expires_in: 3600 });
  if (url.startsWith('https://www.googleapis.com/calendar')) return down ? new Response('panne', { status: 500 }) : Response.json({});
  throw new Error('réseau interdit : ' + url);
};
const sent = (method, part) => calls.filter(c => c.method === method && c.url.includes(part));
const cron = () => api.call(null, 'POST', '/cron', {}, { headers: { 'x-cron-secret': 'cs' } });

before(async () => {
  const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  signKey = keys.privateKey;
  api = await startApi({ CRON_SECRET: 'cs', DISCORD_GUILD_ID: 'G', DISCORD_CLIENT_ID: 'cid', DISCORD_CLIENT_SECRET: 'cse', ADMIN_IDS: ` ${ANA} ,x`,
    DISCORD_PUBLIC_KEY: hex(await crypto.subtle.exportKey('raw', keys.publicKey)) });
  globalThis.fetch = fake;
  mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-08T12:00:00Z') });   // un vendredi : les annonces dépendent du jour de la semaine
  for (const [id, role] of [['admin', 'admin'], ['ref', 'referent']]) await api.user(id, role);
});
after(() => api?.stop());

test('connexion Discord : état, refus, serveur, rôle admin', async () => {
  const login = await api.call(null, 'GET', '/auth/login');
  const state = login.headers.get('set-cookie').match(/oauth_state=([^;]+)/)[1];
  assert.equal(new URL(login.headers.get('location')).searchParams.get('state'), state);
  const back = (s, cookie = state) => api.call(null, 'GET', `/auth/callback?code=c&state=${s}`, undefined, { headers: { cookie: 'oauth_state=' + cookie } });

  assert.equal((await back('autre')).status, 400);   // état falsifié
  oauth = { token: new Response('non', { status: 401 }) };
  assert.equal((await back(state)).status, 502);
  oauth = { user: { id: BOB, username: 'bob' }, guilds: [{ id: 'autre-serveur' }] };
  const refus = await back(state);
  assert.equal(refus.status, 403);
  assert.match(String(refus.data), /href="https:\/\/discord\.gg\//);   // invité à rejoindre le serveur
  assert.equal((await api.all('SELECT * FROM users WHERE id = ?', BOB)).length, 0);

  oauth.guilds = { message: 'rate limited' };   // panne Discord : pas pris pour un non-membre
  assert.equal((await back(state)).status, 502);

  oauth.guilds = [{ id: 'G' }];
  const ok = await back(state);
  assert.equal(ok.status, 302);
  const sid = ok.headers.get('set-cookie').match(/sid=([^;]+)/)[1];
  const me = await api.call(null, 'GET', '/me', undefined, { headers: { cookie: 'sid=' + sid } });
  assert.deepEqual([me.data.id, me.data.role], [BOB, 'member']);

  oauth = { user: { id: ANA, global_name: 'Ana' }, guilds: [{ id: 'G' }] };
  await back(state);
  assert.equal((await api.all('SELECT role FROM users WHERE id = ?', ANA))[0].role, 'admin');   // listé dans ADMIN_IDS
  // Reconnexion : le nom suit Discord, le rôle donné sur le site est conservé.
  await api.db.prepare("UPDATE users SET role = 'referent' WHERE id = ?").bind(BOB).run();
  oauth = { user: { id: BOB, global_name: 'Bob B.' }, guilds: [{ id: 'G' }] };
  await back(state);
  assert.deepEqual(await api.all('SELECT name, role FROM users WHERE id = ?', BOB), [{ name: 'Bob B.', role: 'referent' }]);
});

const click = async (custom_id, user = { id: ANA, username: 'ana' }, guild_id = 'G', type = 3) => {
  const body = JSON.stringify({ type, guild_id, data: { custom_id }, member: { user } }), ts = '1700000000';
  const sig = hex(await crypto.subtle.sign('Ed25519', signKey, new TextEncoder().encode(ts + body)));
  return api.call(null, 'POST', '/discord/interactions', undefined, { raw: body, headers: { 'x-signature-ed25519': sig, 'x-signature-timestamp': ts } });
};

test('bot : signature, inscription par bouton, serveur vérifié', async () => {
  const t = (await api.call('ref', 'POST', '/trainings', { title: 'Bouclier', date: parisDate(20), start_time: '14:00', end_time: '16:00' })).data;
  const forged = await api.call(null, 'POST', '/discord/interactions', undefined, { raw: '{"type":1}', headers: { 'x-signature-ed25519': '00', 'x-signature-timestamp': '1' } });
  assert.equal(forged.status, 401);
  assert.deepEqual((await click(null, undefined, 'G', 1)).data, { type: 1 });   // PING
  assert.match((await click('supprimer:1')).data.data.content, /Action inconnue/);
  assert.match((await click(`join:${t.id}`, undefined, 'autre')).data.data.content, /Réservé aux membres/);

  const r = await click(`join:${t.id}`, { id: '100000000000000003', username: 'cleo' });
  assert.equal(r.data.data.flags, 64);   // visible du seul cliqueur
  assert.match(r.data.data.content, /tu es inscrit à \*\*Bouclier\*\*/);
  assert.deepEqual((await api.call('ref', 'GET', `/trainings/${t.id}`)).data.registrants.map(u => u.name), ['cleo']);   // compte créé au clic
  assert.match((await click(`leave:${t.id}`, { id: '100000000000000003', username: 'cleo' })).data.data.content, /n’es plus inscrit/);
  assert.match((await click('join:99999')).data.data.content, /introuvable/);
});

test('bot : annonces du mercredi, mise à jour, annulation, rappels', async () => {
  api.env.DISCORD_BOT_TOKEN = 'bot';
  api.env.DISCORD_CHANNEL_ID = 'c1';
  calls = [];
  const mk = date => api.call('ref', 'POST', '/trainings', { title: 'Hast ' + date, date, start_time: '19:00', end_time: '21:00' }).then(r => r.data);
  const soon = await mk(parisDate(1)), later = await mk(parisDate(7));   // vendredi suivant : annoncé mercredi prochain seulement
  assert.deepEqual(sent('POST', '/channels/c1/messages').map(c => c.body.embeds[0].title), ['Hast ' + parisDate(1)]);   // publié à la création
  const [{ discord_message_id: mid }] = await api.all('SELECT discord_message_id FROM trainings WHERE id = ?', soon.id);
  assert.ok(mid);
  // Inscription : le message existant est modifié, pas republié.
  calls = [];
  await click(`join:${soon.id}`);
  await click(`join:${soon.id}`, { id: BOB, username: 'bob' });
  assert.equal(sent('PATCH', `/messages/${mid}`).length, 2);
  assert.equal(sent('POST', '/messages').length, 0);

  // Cron : rien à republier (l'autre est trop loin) ; rappel de la veille, un MP par inscrit, une seule fois.
  calls = [];
  const c = (await cron()).data;
  assert.deepEqual([c.published, c.reminders], [0, 2]);
  assert.equal((await api.all('SELECT discord_message_id FROM trainings WHERE id = ?', later.id))[0].discord_message_id, null);
  assert.deepEqual(sent('POST', '/users/@me/channels').map(x => x.body.recipient_id).sort(), [ANA, BOB]);
  assert.match(sent('POST', `/channels/dm-${ANA}/messages`)[0].body.content, /Rappel : \*\*Hast .*\*\* demain/);
  assert.equal((await cron()).data.reminders, 0);

  // Annulation : message passé en « ANNULÉ » et inscrits mentionnés dans le salon.
  calls = [];
  const { data: { token } } = await api.call('ref', 'POST', `/locks/training/${soon.id}`);
  await api.call('ref', 'PUT', `/trainings/${soon.id}`, { ...soon, cancelled: true, lock_token: token });
  assert.match(sent('PATCH', `/messages/${mid}`)[0].body.embeds[0].title, /^ANNULÉ/);
  const notice = sent('POST', '/channels/c1/messages').find(x => x.body.content?.startsWith('Séance annulée'));
  assert.deepEqual(notice.body.allowed_mentions.users.sort(), [ANA, BOB]);

  // Suppression : l'annonce disparaît de Discord.
  calls = [];
  await api.call('ref', 'DELETE', `/trainings/${soon.id}`);
  assert.equal(sent('DELETE', `/channels/c1/messages/${mid}`).length, 1);
});

test('bot : une panne Discord ne bloque jamais le site, les annonces reprennent ensuite', async () => {
  down = true;
  try {
    const t = await api.call('ref', 'POST', '/trainings', { title: 'Panne', date: parisDate(2), start_time: '10:00', end_time: '11:00' });
    assert.equal(t.status, 201);
    const r = await click(`join:${t.data.id}`);
    assert.match(r.data.data.content, /tu es inscrit/);
    // Le cron va au bout (rappels, récap, Google) malgré l'annonce en échec.
    const c = await cron();
    assert.equal(c.status, 200);
    assert.equal(c.data.published, 0);
    assert.equal((await api.call('admin', 'GET', '/discord/channel')).status, 400);
  } finally { down = false; }
  assert.equal((await cron()).data.published, 1);   // Discord revenu : l'annonce part au passage suivant
});

test('cron : la file en panne n’arrête pas la suite, le récap repart au passage suivant', async () => {
  const queue = api.env.DM_QUEUE;
  await api.db.prepare("INSERT INTO notifications (user_id, text, link) VALUES (?, 'en attente', 'x')").bind(ANA).run();
  api.env.DM_QUEUE = { sendBatch: async () => { throw new Error('file en panne'); } };
  try {
    const c = await cron();
    assert.deepEqual([c.status, c.data.digests, c.data.calendar], [200, -1, 0]);
  } finally { api.env.DM_QUEUE = queue; }
  assert.ok((await cron()).data.digests >= 1);
});

test('récapitulatif quotidien : non lues, une fois, seulement aux comptes Discord', async () => {
  await api.db.prepare('UPDATE notifications SET sent_at = datetime(\'now\')').run();
  for (const [uid, text] of [[ANA, 'un'], [ANA, 'deux'], ['ref', 'sans Discord']]) await api.db.prepare('INSERT INTO notifications (user_id, text, link) VALUES (?, ?, ?)').bind(uid, text, 'x').run();
  await api.db.prepare("INSERT INTO notifications (user_id, text, link, read_at) VALUES (?, 'déjà lue', 'x', datetime('now'))").bind(BOB).run();
  calls = [];
  assert.equal((await cron()).data.digests, 1);
  const dm = sent('POST', `/channels/dm-${ANA}/messages`)[0].body.content;
  assert.match(dm, /^2 nouvelles notifications/);
  assert.match(dm, /• un\n• deux/);
  assert.equal((await api.all('SELECT count(*) AS n FROM notifications WHERE sent_at IS NULL'))[0].n, 1);   // « déjà lue » seulement
  calls = [];
  assert.equal((await cron()).data.digests, 0);
});

test('récapitulatif : de longues notifications tiennent dans un message Discord', async () => {
  await api.db.batch(Array.from({ length: 12 }, () => api.db.prepare('INSERT INTO notifications (user_id, text, link) VALUES (?, ?, ?)').bind(BOB, 'x'.repeat(600), 'gn-1')));
  calls = [];
  await cron();
  const { content } = sent('POST', `/channels/dm-${BOB}/messages`)[0].body;
  assert.ok(content.length <= 2000, `${content.length} caractères`);
  assert.match(content, /^12 nouvelles notifications.*https:\/\/site\.test$/s);
});

test('salon des annonces : admin seulement, salons texte rangés, journalisé', async () => {
  assert.equal((await api.call('ref', 'GET', '/discord/channel')).status, 403);
  const { data } = await api.call('admin', 'GET', '/discord/channel');
  assert.deepEqual(data, { current: 'c1', channels: [{ id: 'c2', name: 'général', category: 'Asso' }, { id: 'c1', name: 'annonces', category: 'Asso' }] });
  assert.equal((await api.call('admin', 'PUT', '/discord/channel', { channel: 'v' })).status, 400);   // vocal
  assert.equal((await api.call('admin', 'PUT', '/discord/channel', { channel: 'c2' })).data.current, 'c2');
  assert.deepEqual((await api.all("SELECT field, before, after FROM audit_log WHERE object_type = 'réglage'")).at(-1),
    { field: 'salon des annonces', before: 'annonces', after: 'général' });
});

test('Google Agenda : synchronisation par lots, admin, erreurs', async () => {
  assert.equal((await api.call('ref', 'POST', '/calendar/sync')).status, 403);
  assert.match((await api.call('admin', 'POST', '/calendar/sync')).data.error, /non configuré/);
  const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
  api.env.GOOGLE_CALENDAR_ID = 'cal';
  api.env.GOOGLE_SERVICE_ACCOUNT = JSON.stringify({ client_email: 'x', private_key: Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64') });
  const pending = await api.all('SELECT count(*) AS n FROM trainings WHERE gcal_dirty > 0');
  assert.equal((await api.call('admin', 'GET', '/calendar')).data.pending, pending[0].n);
  assert.ok(pending[0].n > 0);

  down = true;
  try {
    assert.match((await api.call('admin', 'POST', '/calendar/sync')).data.error, /Google refuse/);
    assert.equal((await cron()).data.calendar, -1);   // le cron continue
  } finally { down = false; }
  let left = Infinity;
  for (let i = 0; i < 5 && left; i++) left = (await api.call('admin', 'POST', '/calendar/sync')).data.pending;   // la page rappelle tant qu'il en reste
  assert.equal(left, 0);
  assert.ok(calls.some(c => c.method === 'PUT' && c.url.includes('/events/salledarmes')));
});
