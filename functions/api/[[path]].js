// API du site : toutes les routes /api/*.
// Variables d'environnement : DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_GUILD_ID,
// SESSION_SECRET, ADMIN_IDS (ids Discord séparés par des virgules), DEV_LOGIN (=1 en local seulement).
import { Invalid, ROLES, canEdit, signSession, verifySession, cleanTraining, cleanProgram, programText, diff, seriesDates } from '../../src/lib.js';

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
const fail = (status, error) => json({ error }, status);
class Denied extends Error {}

const getCookie = (req, name) =>
  (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1);
const cookie = (name, value, maxAge) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

const FIELDS = ['title', 'theme', 'date', 'start_time', 'end_time', 'place', 'level', 'gear', 'cancelled'];
const LABEL = { title: 'titre', theme: 'thématique', date: 'date', start_time: 'début', end_time: 'fin', place: 'lieu', level: 'niveau visé', gear: 'matériel', cancelled: 'annulé' };

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '');
  const method = request.method;
  try {
    if (path === '/auth/login') return login(url, env);
    if (path === '/auth/callback') return await callback(url, request, env);
    if (path === '/auth/dev') return await devLogin(url, env);

    // Les écritures exigent du JSON : un formulaire d'un autre site ne peut pas en envoyer sans contrôle CORS.
    if (method !== 'GET' && !(request.headers.get('content-type') || '').startsWith('application/json')) return fail(415, 'JSON attendu.');
    if (path === '/auth/logout' && method === 'POST') return json({ ok: true }, 200, { 'set-cookie': cookie('sid', '', 0) });

    const me = await currentUser(request, env);
    if (!me) return fail(401, 'Non connecté.');
    const body = method === 'GET' ? null : await request.json();
    for (const [m, re, fn] of ROUTES) {
      const match = m === method && path.match(re);
      if (match) return await fn({ env, me, url, body, params: match.slice(1) });
    }
    return fail(404, 'Introuvable.');
  } catch (e) {
    if (e instanceof Invalid) return fail(400, e.message);
    if (e instanceof Denied) return fail(403, e.message || 'Action réservée aux référents.');
    if (e instanceof SyntaxError) return fail(400, 'JSON invalide.');
    throw e;
  }
}

const requireEdit = me => { if (!canEdit(me)) throw new Denied(); };
const requireAdmin = me => { if (me.role !== 'admin') throw new Denied('Action réservée aux administrateurs.'); };

// ---------- authentification ----------
async function currentUser(request, env) {
  const uid = await verifySession(env.SESSION_SECRET, getCookie(request, 'sid'));
  return uid ? env.DB.prepare('SELECT id, name, avatar, role FROM users WHERE id = ?').bind(uid).first() : null;
}

function login(url, env) {
  const state = crypto.randomUUID();
  const q = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID, response_type: 'code', scope: 'identify guilds',
    redirect_uri: url.origin + '/api/auth/callback', state, prompt: 'none',
  });
  return new Response(null, { status: 302, headers: { location: 'https://discord.com/oauth2/authorize?' + q, 'set-cookie': cookie('oauth_state', state, 600) } });
}

const page = (status, text) => new Response(
  `<!DOCTYPE html><meta charset="utf-8"><title>Connexion</title><p style="font:18px sans-serif;padding:40px">${text}</p><p style="font:16px sans-serif;padding:0 40px"><a href="/">Retour</a></p>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8' } });

async function callback(url, request, env) {
  const code = url.searchParams.get('code'), state = url.searchParams.get('state');
  if (!code || !state || state !== getCookie(request, 'oauth_state')) return page(400, 'Connexion expirée ou refusée. Réessaie.');

  const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: 'authorization_code', code, redirect_uri: url.origin + '/api/auth/callback',
    }),
  });
  if (!tokenRes.ok) return page(502, 'Discord a refusé la connexion. Réessaie.');
  const { access_token } = await tokenRes.json();
  const auth = { authorization: 'Bearer ' + access_token };
  const [user, guilds] = await Promise.all([
    fetch('https://discord.com/api/users/@me', { headers: auth }).then(r => r.json()),
    fetch('https://discord.com/api/users/@me/guilds', { headers: auth }).then(r => r.json()),
  ]);
  if (!user?.id) return page(502, 'Impossible de lire ton profil Discord.');
  if (!Array.isArray(guilds) || !guilds.some(g => g.id === env.DISCORD_GUILD_ID)) return page(403, 'Ce site est réservé aux membres du serveur Discord de l’association.');

  const admins = (env.ADMIN_IDS || '').split(',').map(s => s.trim());
  await env.DB.prepare(`INSERT INTO users (id, name, avatar, role) VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar = excluded.avatar`)
    .bind(user.id, user.global_name || user.username, user.avatar, admins.includes(user.id) ? 'admin' : 'member').run();
  return signIn(env, user.id);
}

async function signIn(env, uid) {
  const h = new Headers({ location: '/' });
  h.append('set-cookie', cookie('sid', await signSession(env.SESSION_SECRET, uid), 30 * 86400));
  h.append('set-cookie', cookie('oauth_state', '', 0));
  return new Response(null, { status: 302, headers: h });
}

// Connexion de test sans Discord : seulement si DEV_LOGIN=1 ET sur localhost.
async function devLogin(url, env) {
  if (env.DEV_LOGIN !== '1' || !['localhost', '127.0.0.1'].includes(url.hostname)) return fail(404, 'Introuvable.');
  const name = (url.searchParams.get('as') || 'Testeur').slice(0, 40);
  const role = ROLES.includes(url.searchParams.get('role')) ? url.searchParams.get('role') : 'member';
  const id = 'dev-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  await env.DB.prepare(`INSERT INTO users (id, name, role) VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, role = excluded.role`).bind(id, name, role).run();
  return signIn(env, id);
}

// ---------- journal ----------
// Dans un batch qui vient d'insérer un entraînement, NEW_ID le désigne (le batch D1 est une transaction).
const NEW_ID = '(SELECT max(id) FROM trainings)';
const txt = v => v == null ? null : String(v);
const auditStmt = (env, actor, type, id, field, before, after) => id === NEW_ID
  ? env.DB.prepare(`INSERT INTO audit_log (actor_id, object_type, object_id, field, before, after) VALUES (?, ?, ${NEW_ID}, ?, ?, ?)`)
    .bind(actor, type, field, txt(before), txt(after))
  : env.DB.prepare('INSERT INTO audit_log (actor_id, object_type, object_id, field, before, after) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(actor, type, String(id), field, txt(before), txt(after));

// ---------- utilisateurs ----------
async function listUsers({ env, me }) {
  requireEdit(me);
  const { results } = await env.DB.prepare('SELECT id, name, avatar, role FROM users ORDER BY name COLLATE NOCASE').all();
  return json(results);
}

async function setRole({ env, me, body, params: [id] }) {
  requireAdmin(me);
  if (!ROLES.includes(body?.role)) throw new Invalid('Rôle inconnu.');
  if (id === me.id) throw new Invalid('Tu ne peux pas changer ton propre rôle.');
  const user = await env.DB.prepare('SELECT id, role FROM users WHERE id = ?').bind(id).first();
  if (!user) return fail(404, 'Membre introuvable.');
  if (user.role !== body.role) await env.DB.batch([
    env.DB.prepare('UPDATE users SET role = ? WHERE id = ?').bind(body.role, id),
    auditStmt(env, me.id, 'profil', id, 'rôle', user.role, body.role),
  ]);
  return json({ ok: true });
}

// ---------- entraînements ----------
async function attachLeads(env, trainings) {
  if (!trainings.length) return trainings;
  const ids = trainings.map(t => t.id);
  const { results } = await env.DB.prepare(
    `SELECT tl.training_id, u.id, u.name, u.avatar FROM training_leads tl JOIN users u ON u.id = tl.user_id
     WHERE tl.training_id IN (${ids.map(() => '?').join(',')}) ORDER BY u.name COLLATE NOCASE`).bind(...ids).all();
  for (const t of trainings) t.leads = results.filter(r => r.training_id === t.id).map(({ training_id, ...u }) => u);
  return trainings;
}

async function listTrainings({ env, url }) {
  const from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '')) throw new Invalid('Paramètres from et to attendus (AAAA-MM-JJ).');
  const { results } = await env.DB.prepare('SELECT * FROM trainings WHERE date BETWEEN ? AND ? ORDER BY date, start_time, title')
    .bind(from, to).all();
  return json(await attachLeads(env, results));
}

async function loadTraining(env, id) {
  const t = await env.DB.prepare('SELECT * FROM trainings WHERE id = ?').bind(id).first();
  if (!t) return null;
  const { results } = await env.DB.prepare('SELECT minutes, label, note FROM program_items WHERE training_id = ? ORDER BY position').bind(id).all();
  t.program = results;
  await attachLeads(env, [t]);
  return t;
}

async function getTraining({ env, me, params: [id] }) {
  const t = await loadTraining(env, id);
  if (!t) return fail(404, 'Entraînement introuvable.');
  if (canEdit(me)) {
    const { results } = await env.DB.prepare(
      `SELECT a.at, a.field, a.before, a.after, u.name AS actor FROM audit_log a JOIN users u ON u.id = a.actor_id
       WHERE a.object_type = 'entraînement' AND a.object_id = ? ORDER BY a.id DESC LIMIT 100`).bind(String(id)).all();
    t.history = results;
  }
  return json(t);
}

// Référents choisis : uniquement des comptes référent ou admin.
async function validLeads(env, ids) {
  ids = [...new Set(Array.isArray(ids) ? ids.map(String) : [])].slice(0, 10);
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT id, name FROM users WHERE role IN ('referent', 'admin') AND id IN (${ids.map(() => '?').join(',')}) ORDER BY name COLLATE NOCASE`).bind(...ids).all();
  if (results.length !== ids.length) throw new Invalid('Un des référents choisis n’est pas référent.');
  return results;
}
const names = leads => leads.map(l => l.name).sort((a, b) => a.localeCompare(b)).join(', ');

function insertTrainingStmts(env, me, t, program, leads, seriesSql = null) {
  const st = [
    env.DB.prepare(`INSERT INTO trainings (title, theme, date, start_time, end_time, place, level, gear, series_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${seriesSql || 'NULL'})`)
      .bind(t.title, t.theme, t.date, t.start_time, t.end_time, t.place, t.level, t.gear),
    ...leads.map(l => env.DB.prepare(`INSERT INTO training_leads (training_id, user_id) VALUES (${NEW_ID}, ?)`).bind(l.id)),
    ...program.map((p, i) => env.DB.prepare(`INSERT INTO program_items (training_id, position, minutes, label, note) VALUES (${NEW_ID}, ?, ?, ?, ?)`)
      .bind(i, p.minutes, p.label, p.note)),
    auditStmt(env, me.id, 'entraînement', NEW_ID, 'création', null, `${t.title} · ${t.date} ${t.start_time}–${t.end_time}${seriesSql ? ' (série)' : ''}`),
  ];
  return st;
}

async function createTraining({ env, me, body }) {
  requireEdit(me);
  const t = cleanTraining(body), program = cleanProgram(body.program), leads = await validLeads(env, body.leads);
  // Le batch D1 est une transaction : max(id) y désigne l'entraînement inséré juste avant.
  await env.DB.batch(insertTrainingStmts(env, me, t, program, leads));
  const { id } = await env.DB.prepare('SELECT max(id) AS id FROM trainings').first();
  return json(await loadTraining(env, id), 201);
}

async function createSeries({ env, me, body }) {
  requireEdit(me);
  const dates = seriesDates(String(body.from || ''), String(body.to || ''), Number(body.weekday));
  if (!dates.length) throw new Invalid('Aucune séance dans cette période.');
  const base = cleanTraining({ ...body, date: dates[0] });
  const program = cleanProgram(body.program), leads = await validLeads(env, body.leads);
  const st = [env.DB.prepare('INSERT INTO training_series (weekday, start_date, end_date, created_by) VALUES (?, ?, ?, ?)')
    .bind(Number(body.weekday), body.from, body.to, me.id)];
  for (const date of dates) st.push(...insertTrainingStmts(env, me, { ...base, date }, program, leads, '(SELECT max(id) FROM training_series)'));
  await env.DB.batch(st);
  return json({ created: dates.length, dates }, 201);
}

async function updateTraining({ env, me, body, params: [id] }) {
  requireEdit(me);
  const old = await loadTraining(env, id);
  if (!old) return fail(404, 'Entraînement introuvable.');
  const t = { ...cleanTraining(body), cancelled: body.cancelled ? 1 : 0 };
  const program = cleanProgram(body.program), leads = await validLeads(env, body.leads);

  const st = [], log = (field, before, after) => st.push(auditStmt(env, me.id, 'entraînement', id, field, before, after));
  for (const [f, b, a] of diff(old, t, FIELDS)) log(LABEL[f], f === 'cancelled' ? (b ? 'oui' : 'non') : b, f === 'cancelled' ? (a ? 'oui' : 'non') : a);
  const oldLeads = names(old.leads), newLeads = names(leads);
  if (oldLeads !== newLeads) {
    log('référents', oldLeads, newLeads);
    st.push(env.DB.prepare('DELETE FROM training_leads WHERE training_id = ?').bind(id),
      ...leads.map(l => env.DB.prepare('INSERT INTO training_leads (training_id, user_id) VALUES (?, ?)').bind(id, l.id)));
  }
  const oldProg = programText(old.program), newProg = programText(program);
  if (oldProg !== newProg) {
    log('programme', oldProg, newProg);
    st.push(env.DB.prepare('DELETE FROM program_items WHERE training_id = ?').bind(id),
      ...program.map((p, i) => env.DB.prepare('INSERT INTO program_items (training_id, position, minutes, label, note) VALUES (?, ?, ?, ?, ?)')
        .bind(id, i, p.minutes, p.label, p.note)));
  }
  if (st.length) {
    st.unshift(env.DB.prepare(`UPDATE trainings SET title = ?, theme = ?, date = ?, start_time = ?, end_time = ?, place = ?, level = ?, gear = ?, cancelled = ? WHERE id = ?`)
      .bind(t.title, t.theme, t.date, t.start_time, t.end_time, t.place, t.level, t.gear, t.cancelled, id));
    await env.DB.batch(st);
  }
  return json(await loadTraining(env, id));
}

// ---------- journal global ----------
async function history({ env, me, url }) {
  requireEdit(me);
  const type = url.searchParams.get('type');
  const { results } = await env.DB.prepare(
    `SELECT a.at, a.object_type, a.object_id, a.field, a.before, a.after, u.name AS actor,
       CASE WHEN a.object_type = 'entraînement' THEN (SELECT title || ' · ' || date FROM trainings WHERE id = a.object_id)
            WHEN a.object_type = 'profil' THEN (SELECT name FROM users WHERE id = a.object_id) END AS label
     FROM audit_log a JOIN users u ON u.id = a.actor_id
     WHERE ?1 IS NULL OR a.object_type = ?1 ORDER BY a.id DESC LIMIT 300`).bind(type || null).all();
  return json(results);
}

const ROUTES = [
  ['GET', /^\/me$/, ({ me }) => json(me)],
  ['GET', /^\/users$/, listUsers],
  ['PUT', /^\/users\/([\w-]+)\/role$/, setRole],
  ['GET', /^\/trainings$/, listTrainings],
  ['POST', /^\/trainings$/, createTraining],
  ['GET', /^\/trainings\/(\d+)$/, getTraining],
  ['PUT', /^\/trainings\/(\d+)$/, updateTraining],
  ['POST', /^\/series$/, createSeries],
  ['GET', /^\/history$/, history],
];
