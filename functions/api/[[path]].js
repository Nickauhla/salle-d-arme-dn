// API du site : toutes les routes /api/*.
// Variables d'environnement : DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_GUILD_ID,
// SESSION_SECRET, ADMIN_IDS (ids Discord séparés par des virgules), DEV_LOGIN (=1 en local seulement).
// Bot (facultatif, désactivé si absent) : DISCORD_BOT_TOKEN, DISCORD_PUBLIC_KEY, CRON_SECRET,
// DISCORD_CHANNEL_ID (salon par défaut tant qu'aucun admin n'en a choisi un sur la page Administration).
// File des MP : DM_QUEUE (liaison de wrangler.toml), lue par le Worker de cron/.
// Google Agenda (facultatif) : GOOGLE_SERVICE_ACCOUNT, GOOGLE_CALENDAR_ID (voir src/gcal.js).
import { Invalid, ROLES, SESSION_DAYS, canEdit, signSession, verifySession, cleanTraining, cleanProgram, programText, diff, seriesDates,
  cleanExercise, cleanBlocks, blocksText, isDate, parisDate, announceUntil, frDate, trainingUrl, verifyDiscord, discordMessage, sameString,
  cleanLevel, cleanTier, cleanComment, cleanLarp, cleanCarpool, cleanGear, cleanPlace, LARP_STATUS, GROUP_MODES, cleanGroup,
  FEEDBACK_DAYS, cleanFeedback, feedbackOpen, feedbackTime, feedbackRequest, feedbackModal } from '../../src/lib.js';
import { gcalReady, pushEvent, dropEvent } from '../../src/gcal.js';
import { trainingAgenda, larpAgenda, googleLink, icsFile } from '../../src/agenda.js';
import { discordApi, sendDM } from '../../src/discord.js';

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
const fail = (status, error) => json({ error }, status);
// Lectures D1 : toutes les lignes, ou la première (null si aucune).
const all = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
const one = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();
class Denied extends Error {}
class Conflict extends Error {}

const getCookie = (req, name) =>
  (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1);
const cookie = (name, value, maxAge) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

const FIELDS = ['title', 'theme', 'description', 'date', 'start_time', 'end_time', 'place', 'level', 'gear', 'cancelled', 'larp_id'];
const LABEL = { title: 'titre', theme: 'thématique', description: 'description', date: 'date', start_time: 'début', end_time: 'fin', place: 'lieu', level: 'niveau visé', gear: 'matériel', cancelled: 'annulé', larp_id: 'GN lié' };
// Descriptions : le journal ne garde que leur longueur.
const logged = (field, v) => field === 'description' ? `${v.length} caractères` : v;

export async function onRequest({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '');
  const method = request.method;
  // Tâches Discord lancées après la réponse ; une erreur Discord ne fait jamais échouer l'action sur le site.
  const bg = p => waitUntil(p.catch(e => console.error('discord', e)));
  try {
    if (path === '/auth/login') return login(url, env);
    if (path === '/auth/callback') return await callback(url, request, env);
    if (path === '/auth/dev') return await devLogin(url, env);
    if (path === '/discord/interactions' && method === 'POST') return await interaction(request, env, url.origin, bg);
    if (path === '/cron' && method === 'POST') return await cron(request, env, url.origin);
    if (path === '/cron/feedback' && method === 'POST') return await cronFeedback(request, env, url.origin);

    // Les écritures exigent du JSON (ou une image brute) : un formulaire d'un autre site ne peut envoyer
    // ni l'un ni l'autre sans contrôle CORS.
    const upload = method === 'POST' && path === '/images';
    if (method !== 'GET' && !upload && !(request.headers.get('content-type') || '').startsWith('application/json')) return fail(415, 'JSON attendu.');
    if (path === '/auth/logout' && method === 'POST') return json({ ok: true }, 200, { 'set-cookie': cookie('sid', '', 0) });

    const me = await currentUser(request, env);
    if (!me) return fail(401, 'Non connecté.');
    if (upload) return await uploadImage(request, env, me);
    const body = method === 'GET' ? null : await request.json() ?? {};
    for (const [m, re, fn] of ROUTES) {
      const match = m === method && path.match(re);
      if (match) return await fn({ env, me, url, body, params: match.slice(1), bg });
    }
    return fail(404, 'Introuvable.');
  } catch (e) {
    if (e instanceof Invalid) return fail(400, e.message);
    if (e instanceof Denied) return fail(403, e.message || 'Action réservée aux référents.');
    if (e instanceof Conflict) return fail(409, e.message);
    if (e instanceof SyntaxError) return fail(400, 'JSON invalide.');
    throw e;
  }
}

const requireEdit = me => { if (!canEdit(me)) throw new Denied(); };
const requireAdmin = me => { if (me.role !== 'admin') throw new Denied('Action réservée aux administrateurs.'); };

// ---------- authentification ----------
async function currentUser(request, env) {
  const uid = await verifySession(env.SESSION_SECRET, getCookie(request, 'sid'));
  return uid ? one(env, 'SELECT id, name, avatar, role FROM users WHERE id = ?', uid) : null;
}

function login(url, env) {
  const state = crypto.randomUUID();
  const q = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID, response_type: 'code', scope: 'identify guilds',
    redirect_uri: url.origin + '/api/auth/callback', state, prompt: 'none',
  });
  return new Response(null, { status: 302, headers: { location: 'https://discord.com/oauth2/authorize?' + q, 'set-cookie': cookie('oauth_state', state, 600) } });
}

const DISCORD_INVITE = 'https://discord.gg/kdM9wzu4KS';   // serveur des Derniers Nés, n'expire pas

const page = (status, text, actions = '<a href="/">Retour</a>') => new Response(
  `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connexion · La Salle d’Armes</title>
<link rel="icon" href="/icon-192.png"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Alegreya+Sans:wght@400;700&family=Cormorant+Garamond:wght@700&display=swap"><link rel="stylesheet" href="/style.css">
<body style="display:flow-root"><main class="login">${text}${actions}</main></body></html>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8' } });

const notMember = () => page(403, `<h2>Rejoins d’abord les Derniers Nés</h2>
<p>La Salle d’Armes est réservée aux membres du Discord des Derniers Nés, et ton compte n’en fait pas encore partie. Rejoins le serveur, puis reviens te connecter.</p>`,
`<p><a class="discord" href="${DISCORD_INVITE}" target="_blank" rel="noopener">Rejoindre le Discord</a></p>
<a href="/api/auth/login">C’est fait, me connecter</a>`);

async function callback(url, request, env) {
  const code = url.searchParams.get('code'), state = url.searchParams.get('state');
  if (!code || !state || state !== getCookie(request, 'oauth_state')) return page(400, '<p>Connexion expirée ou refusée. Réessaie.</p>');

  const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: 'authorization_code', code, redirect_uri: url.origin + '/api/auth/callback',
    }),
  });
  if (!tokenRes.ok) return page(502, '<p>Discord a refusé la connexion. Réessaie.</p>');
  const { access_token } = await tokenRes.json();
  const auth = { authorization: 'Bearer ' + access_token };
  const [user, guilds] = await Promise.all([
    fetch('https://discord.com/api/users/@me', { headers: auth }).then(r => r.json()),
    fetch('https://discord.com/api/users/@me/guilds', { headers: auth }).then(r => r.json()),
  ]);
  if (!user?.id || !Array.isArray(guilds)) return page(502, '<p>Impossible de lire ton profil Discord.</p>');
  if (!guilds.some(g => g.id === env.DISCORD_GUILD_ID)) return notMember();

  await upsertUser(env, user);
  return signIn(env, user.id);
}

// Crée ou met à jour le compte d'un utilisateur Discord (connexion au site ou clic sur un bouton du bot).
function upsertUser(env, user) {
  const admins = (env.ADMIN_IDS || '').split(',').map(s => s.trim());
  return env.DB.prepare(`INSERT INTO users (id, name, avatar, role) VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar = excluded.avatar`)
    .bind(user.id, user.global_name || user.username, user.avatar ?? null, admins.includes(user.id) ? 'admin' : 'member').run();
}

async function signIn(env, uid) {
  const h = new Headers({ location: '/' });
  h.append('set-cookie', cookie('sid', await signSession(env.SESSION_SECRET, uid), SESSION_DAYS * 86400));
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
const txt = v => v == null ? null : String(v);
const auditStmt = (env, actor, type, id, field, before, after, comment = null) =>
  env.DB.prepare('INSERT INTO audit_log (actor_id, object_type, object_id, field, before, after, comment) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(actor, type, String(id), field, txt(before), txt(after), comment);
// Création : l'objet est la dernière ligne insérée dans table par le même batch (le batch D1 est une transaction).
const auditNew = (env, actor, type, table, text) =>
  env.DB.prepare(`INSERT INTO audit_log (actor_id, object_type, object_id, field, after) SELECT ?, ?, max(id), 'création', ? FROM ${table}`)
    .bind(actor, type, text);
const historyOf = (env, type, id) => all(env, `SELECT a.at, a.field, a.before, a.after, a.comment, u.name AS actor FROM audit_log a JOIN users u ON u.id = a.actor_id
  WHERE a.object_type = ? AND a.object_id = ? ORDER BY a.id DESC LIMIT 100`, type, String(id));

// ---------- verrous d'édition ----------
// Un entraînement ou un GN existant n'est modifiable que par le détenteur du verrou (jeton propre à l'onglet).
// Le verrou expire 15 min après la dernière activité ; un verrou expiré reste valable tant que personne ne l'a repris.
const LOCK_TABLE = { training: 'trainings', larp: 'larps', exercise: 'exercises', place: 'places' };
const LOCK_TTL = "datetime('now', '-15 minutes')";
const lockHolder = (env, type, id) => one(env, `SELECT l.token, l.user_id, l.at, l.at < ${LOCK_TTL} AS expired, u.name FROM edit_locks l JOIN users u ON u.id = l.user_id
   WHERE l.object_type = ? AND l.object_id = ?`, type, Number(id));
const unlockStmt = (env, type, id, token) =>
  env.DB.prepare('DELETE FROM edit_locks WHERE object_type = ? AND object_id = ? AND token = ?').bind(type, Number(id), String(token));
const lockedBy = h => new Conflict(`En cours de modification par ${h.name}. Réessaie plus tard (le verrou se libère au plus tard 15 minutes après sa dernière action).`);
const lockLost = () => new Conflict('Ton verrou de modification n’est plus valable (15 minutes sans action, ou fiche ouverte ailleurs) : recharge la fiche avant de modifier.');

// Prend le verrou (sans jeton) ou le prolonge (avec le jeton de l'onglet).
async function takeLock({ env, me, body, params: [type, id] }) {
  // Un exercice proposé est aussi modifiable par son auteur : mêmes droits que pour l'enregistrer.
  if (type !== 'exercise') requireEdit(me);
  const row = await one(env, `SELECT * FROM ${LOCK_TABLE[type]} WHERE id = ?`, id);
  if (!row || (type === 'exercise' && !canSee(me, row))) return fail(404, 'Introuvable.');
  if (type === 'exercise' && !canModify(me, row)) throw new Denied('Seul un référent peut modifier un exercice validé.');
  if (body.token) {
    const r = await env.DB.prepare("UPDATE edit_locks SET at = datetime('now') WHERE object_type = ? AND object_id = ? AND token = ?")
      .bind(type, Number(id), String(body.token)).run();
    if (!r.meta.changes) throw lockLost();
    return json({ token: body.token });
  }
  // Une seule requête : pas de fenêtre où deux personnes obtiendraient le même verrou.
  // Le même membre peut reprendre son propre verrou (onglet fermé, autre appareil) : l'ancien onglet perd la main.
  const token = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO edit_locks (object_type, object_id, user_id, token) VALUES (?, ?, ?, ?)
    ON CONFLICT(object_type, object_id) DO UPDATE SET user_id = excluded.user_id, token = excluded.token, at = excluded.at
    WHERE edit_locks.user_id = excluded.user_id OR edit_locks.at < ${LOCK_TTL}`).bind(type, Number(id), me.id, token).run();
  const h = await lockHolder(env, type, id);
  if (h.token !== token) throw lockedBy(h);
  return json({ token });
}

async function dropLock({ env, body, params: [type, id] }) {
  await unlockStmt(env, type, id, body.token).run();
  return json({ ok: true });
}

// Action sans formulaire (suppression, changement de statut) : refusée si un autre membre modifie la fiche.
// Renvoie l'ordre qui efface le verrou, à joindre au batch d'une suppression.
async function checkFree(env, me, type, id) {
  const h = await lockHolder(env, type, id);
  if (h && !h.expired && h.user_id !== me.id) throw lockedBy(h);
  return env.DB.prepare('DELETE FROM edit_locks WHERE object_type = ? AND object_id = ?').bind(type, Number(id));
}

// Avant d'enregistrer : le jeton doit être celui du verrou en place. Renvoie l'ordre qui libère le verrou.
async function checkLock(env, type, id, token) {
  const h = await lockHolder(env, type, id);
  if (!h || h.token !== String(token)) throw h && !h.expired ? lockedBy(h) : lockLost();
  return unlockStmt(env, type, id, h.token);
}

// ---------- notifications ----------
// Ordre d'insertion à glisser dans un batch. Personne n'est notifié de sa propre action.
const notify = (env, me, uid, text, link) => uid && uid !== me.id
  ? [env.DB.prepare('INSERT INTO notifications (user_id, text, link) VALUES (?, ?, ?)').bind(uid, text, link)] : [];
// À tous les référents et admins. newIn : table dont la dernière ligne insérée par le batch complète le lien.
const notifyEditors = (env, me, text, link, newIn = null) => env.DB.prepare(`INSERT INTO notifications (user_id, text, link)
  SELECT id, ?, ?${newIn ? ` || (SELECT max(id) FROM ${newIn})` : ''} FROM users WHERE role IN ('referent', 'admin') AND id <> ?`).bind(text, link, me.id);

async function listNotifications({ env, me }) {
  const results = await all(env, 'SELECT id, text, link, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30', me.id);
  const { n } = await one(env, 'SELECT count(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', me.id);
  return json({ unread: n, items: results });
}

// Sans id : tout marquer comme lu.
async function readNotifications({ env, me, params: [id] }) {
  await env.DB.prepare(`UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL${id ? ' AND id = ?' : ''}`)
    .bind(...(id ? [me.id, Number(id)] : [me.id])).run();
  return listNotifications({ env, me });
}

// Récapitulatif quotidien en MP : les notifications non lues pas encore signalées.
async function sendDigests(env, origin) {
  if (!env.DISCORD_BOT_TOKEN) return 0;
  const results = await all(env, 'SELECT id, user_id, text FROM notifications WHERE read_at IS NULL AND sent_at IS NULL ORDER BY id');
  const byUser = Map.groupBy(results, n => n.user_id);
  let sent = 0;
  for (const [uid, list] of byUser) {
    // 150 caractères par ligne : un message Discord est limité à 2000, au-delà il serait refusé et le récap perdu.
    const lines = list.slice(-10).map(n => `• ${n.text.length > 150 ? n.text.slice(0, 149) + '…' : n.text}`).join('\n'), s = list.length > 1 ? 's' : '';
    sent += await queueDMs(env, [{ id: uid }], {
      content: `${list.length} nouvelle${s} notification${s} sur La Salle d’Armes :\n${lines}${list.length > 10 ? '\n…' : ''}\n${origin}`,
    }, 'récap');
    await env.DB.prepare("UPDATE notifications SET sent_at = datetime('now') WHERE user_id = ? AND sent_at IS NULL AND id <= ?")
      .bind(uid, list.at(-1).id).run();
  }
  return sent;
}

// ---------- utilisateurs ----------
async function listUsers({ env }) {
  return json(await all(env, 'SELECT id, name, avatar, role, level FROM users ORDER BY name COLLATE NOCASE'));
}

// ---------- profils, niveaux, maîtrises ----------
// Fiche visible par tous les membres ; l'historique (commentaires des référents) reste entre l'intéressé et les référents.
async function getProfile({ env, me, params: [id] }) {
  const u = await one(env, 'SELECT id, name, avatar, role, level, created_at, feedback_dm FROM users WHERE id = ?', id);
  if (!u) return fail(404, 'Membre introuvable.');
  u.masteries = await all(env, 'SELECT w.id AS weapon_id, w.name, m.tier FROM user_masteries m JOIN weapons w ON w.id = m.weapon_id WHERE m.user_id = ? ORDER BY w.position, w.name', id);
  if (id === me.id || canEdit(me)) u.history = await historyOf(env, 'profil', id);
  if (id !== me.id) delete u.feedback_dm;
  u.trainings = await all(env, `SELECT t.id, t.title, t.date FROM registrations r JOIN trainings t ON t.id = r.training_id
     WHERE r.user_id = ? AND t.cancelled = 0 ORDER BY t.date DESC LIMIT 20`, id);
  return json(u);
}

// Un référent ne change pas son propre niveau ; un admin gère tout, lui compris.
const editTarget = async (env, me, id) => {
  requireEdit(me);
  if (id === me.id && me.role !== 'admin') throw new Denied('Un autre référent doit modifier ton niveau.');
  const u = await one(env, 'SELECT id, level FROM users WHERE id = ?', id);
  if (!u) throw new Invalid('Membre introuvable.');
  return u;
};

async function setLevel({ env, me, body, params: [id] }) {
  const u = await editTarget(env, me, id);
  const level = cleanLevel(body.level);
  if (u.level !== level) await env.DB.batch([
    env.DB.prepare('UPDATE users SET level = ? WHERE id = ?').bind(level, id),
    auditStmt(env, me.id, 'profil', id, 'niveau', u.level, level, cleanComment(body.comment)),
  ]);
  return json({ ok: true });
}

const TIER = ['aucune', 'initié', 'confirmé', 'maître'];
async function setMastery({ env, me, body, params: [id, wid] }) {
  const u = await editTarget(env, me, id);
  const w = await one(env, 'SELECT id, name FROM weapons WHERE id = ?', wid);
  if (!w) throw new Invalid('Arme inconnue.');
  const tier = cleanTier(body.tier, u.level);
  const old = (await one(env, 'SELECT tier FROM user_masteries WHERE user_id = ? AND weapon_id = ?', id, wid))?.tier || 0;
  if (old !== tier) await env.DB.batch([
    tier ? env.DB.prepare(`INSERT INTO user_masteries (user_id, weapon_id, tier) VALUES (?, ?, ?)
             ON CONFLICT(user_id, weapon_id) DO UPDATE SET tier = excluded.tier`).bind(id, wid, tier)
      : env.DB.prepare('DELETE FROM user_masteries WHERE user_id = ? AND weapon_id = ?').bind(id, wid),
    auditStmt(env, me.id, 'profil', id, `maîtrise ${w.name}`, TIER[old], TIER[tier], cleanComment(body.comment)),
  ]);
  return json({ ok: true });
}

// ---------- armes (liste configurable) ----------
async function listWeapons({ env }) {
  return json(await all(env, 'SELECT id, name FROM weapons ORDER BY position, name'));
}

// Nom d'arme saisi, obligatoire et unique (id : l'arme renommée).
async function weaponName(env, body, id = null) {
  const name = String(body.name ?? '').trim().slice(0, 60);
  if (!name) throw new Invalid('Nom d’arme obligatoire.');
  if (await one(env, 'SELECT 1 FROM weapons WHERE name = ? AND id IS NOT ?', name, id)) throw new Invalid('Cette arme existe déjà.');
  return name;
}

async function addWeapon({ env, me, body }) {
  requireAdmin(me);
  const name = await weaponName(env, body);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO weapons (name, position) VALUES (?, (SELECT coalesce(max(position), 0) + 1 FROM weapons))').bind(name),
    auditNew(env, me.id, 'arme', 'weapons', name),
  ]);
  return listWeapons({ env });
}

async function renameWeapon({ env, me, body, params: [id] }) {
  requireAdmin(me);
  const w = await one(env, 'SELECT name FROM weapons WHERE id = ?', id);
  if (!w) return fail(404, 'Arme introuvable.');
  const name = await weaponName(env, body, id);
  if (w.name !== name) await env.DB.batch([
    env.DB.prepare('UPDATE weapons SET name = ? WHERE id = ?').bind(name, id),
    // Les catégories des exercices sont stockées par nom : on suit le renommage.
    env.DB.prepare(`UPDATE exercises SET weapons = substr(replace(', ' || weapons || ', ', ', ' || ?1 || ', ', ', ' || ?2 || ', '), 3, length(weapons) - length(?1) + length(?2))
      WHERE instr(', ' || weapons || ', ', ', ' || ?1 || ', ') > 0`).bind(w.name, name),
    auditStmt(env, me.id, 'arme', id, 'nom', w.name, name),
  ]);
  return listWeapons({ env });
}

async function setRole({ env, me, body, params: [id] }) {
  requireAdmin(me);
  if (!ROLES.includes(body.role)) throw new Invalid('Rôle inconnu.');
  if (id === me.id) throw new Invalid('Tu ne peux pas changer ton propre rôle.');
  const user = await one(env, 'SELECT id, role FROM users WHERE id = ?', id);
  if (!user) return fail(404, 'Membre introuvable.');
  if (user.role !== body.role) await env.DB.batch([
    env.DB.prepare('UPDATE users SET role = ? WHERE id = ?').bind(body.role, id),
    auditStmt(env, me.id, 'profil', id, 'rôle', user.role, body.role),
  ]);
  return json({ ok: true });
}

// ---------- entraînements ----------
async function attachLeads(env, trainings) {
  // Ids en un seul paramètre JSON : D1 refuse plus de 100 paramètres par requête.
  const results = await all(env, `SELECT tl.training_id, u.id, u.name, u.avatar FROM training_leads tl JOIN users u ON u.id = tl.user_id
     WHERE tl.training_id IN (SELECT value FROM json_each(?)) ORDER BY u.name COLLATE NOCASE`, JSON.stringify(trainings.map(t => t.id)));
  for (const t of trainings) t.leads = results.filter(r => r.training_id === t.id).map(({ training_id, ...u }) => u);
  return trainings;
}

async function listTrainings({ env, me, url }) {
  const from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!isDate(from) || !isDate(to)) throw new Invalid('Paramètres from et to attendus (AAAA-MM-JJ).');
  const results = await all(env, `SELECT t.*, (SELECT name FROM larps WHERE id = t.larp_id) AS larp_name,
       (SELECT count(*) FROM registrations r WHERE r.training_id = t.id) AS reg_count,
       EXISTS (SELECT 1 FROM registrations r WHERE r.training_id = t.id AND r.user_id = ?) AS registered
     FROM trainings t WHERE t.date BETWEEN ? AND ? ORDER BY t.date, t.start_time, t.title`, me.id, from, to);
  return json(await attachLeads(env, results));
}

async function loadTraining(env, id) {
  const t = await one(env, 'SELECT t.*, (SELECT name FROM larps WHERE id = t.larp_id) AS larp_name FROM trainings t WHERE t.id = ?', id);
  if (!t) return null;
  t.program = await all(env, 'SELECT minutes, label, note, exercise_id FROM program_items WHERE training_id = ? ORDER BY position', id);
  t.registrants = await all(env, `SELECT u.id, u.name, u.avatar, u.level FROM registrations r JOIN users u ON u.id = r.user_id WHERE r.training_id = ? ORDER BY r.created_at, u.name`, id);
  await attachLeads(env, [t]);
  return t;
}

async function getTraining({ env, me, url, params: [id] }) {
  const t = await loadTraining(env, id);
  if (!t) return fail(404, 'Entraînement introuvable.');
  t.registered = t.registrants.some(r => r.id === me.id);
  t.open = isOpen(t);
  t.google_url = googleLink(trainingAgenda(t, url.origin, await placeAddress(env, t.place)));
  t.feedback = await trainingFeedback(env, me, id);
  t.feedback_open = t.registered && !t.cancelled && feedbackOpen(t.date);
  if (canEdit(me)) t.history = await historyOf(env, 'entraînement', id);
  return json(t);
}

// Référents choisis : uniquement des comptes référent ou admin.
async function validLeads(env, ids) {
  ids = [...new Set(Array.isArray(ids) ? ids.map(String) : [])].slice(0, 10);
  if (!ids.length) return [];
  const results = await all(env, `SELECT id, name FROM users WHERE role IN ('referent', 'admin') AND id IN (${ids.map(() => '?').join(',')}) ORDER BY name COLLATE NOCASE`, ...ids);
  if (results.length !== ids.length) throw new Invalid('Un des référents choisis n’est pas référent.');
  return results;
}
const names = leads => leads.map(l => l.name).sort((a, b) => a.localeCompare(b)).join(', ');

// Exercices liés au programme : validés (ou déjà liés avant, s'ils ont été refusés depuis).
async function checkExercises(env, program, previous = []) {
  const kept = new Set(previous.map(p => p.exercise_id));
  const ids = [...new Set(program.map(p => p.exercise_id).filter(id => id && !kept.has(id)))];
  if (!ids.length) return;
  const results = await all(env, `SELECT id FROM exercises WHERE status = 'validated' AND id IN (${ids.map(() => '?').join(',')})`, ...ids);
  if (results.length !== ids.length) throw new Invalid('Un exercice lié n’existe pas ou n’est pas validé.');
}
// Référents et programme d'une séance ; id null : celle que le même batch vient d'insérer.
const TRAINING_ID = 'coalesce(?, (SELECT max(id) FROM trainings))';
const leadStmts = (env, leads, id = null) => leads.map(l =>
  env.DB.prepare(`INSERT INTO training_leads (training_id, user_id) VALUES (${TRAINING_ID}, ?)`).bind(id, l.id));
const programStmts = (env, program, id = null) => program.map((p, i) =>
  env.DB.prepare(`INSERT INTO program_items (training_id, position, minutes, label, note, exercise_id) VALUES (${TRAINING_ID}, ?, ?, ?, ?, ?)`)
    .bind(id, i, p.minutes, p.label, p.note, p.exercise_id));

// Saisie du formulaire, nettoyée et vérifiée. previous : programme déjà enregistré.
async function readTraining(env, body, previous) {
  const t = cleanTraining(body), program = cleanProgram(body.program), leads = await validLeads(env, body.leads);
  await checkExercises(env, program, previous);
  await checkLarp(env, t.larp_id);
  return { t, program, leads };
}

const insertTrainingStmts = (env, me, t, program, leads, seriesSql = null) => [
  env.DB.prepare(`INSERT INTO trainings (title, theme, description, date, start_time, end_time, place, level, gear, larp_id, lat, lon, series_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${seriesSql || 'NULL'}) RETURNING id`)
    .bind(t.title, t.theme, t.description, t.date, t.start_time, t.end_time, t.place, t.level, t.gear, t.larp_id, t.lat, t.lon),
  ...leadStmts(env, leads),
  ...programStmts(env, program),
  auditNew(env, me.id, 'entraînement', 'trainings', `${t.title} · ${t.date} ${t.start_time}–${t.end_time}${seriesSql ? ' (série)' : ''}`),
];

async function createTraining({ env, me, body, url, bg }) {
  requireEdit(me);
  const { t, program, leads } = await readTraining(env, body);
  // L'id vient de RETURNING : un max(id) relu après le batch pourrait être celui d'une création simultanée.
  const [{ results: [{ id }] }] = await env.DB.batch(insertTrainingStmts(env, me, t, program, leads));
  bg(publishPending(env, url.origin));
  bgCal(bg, env, url.origin);
  return json(await loadTraining(env, id), 201);
}

async function createSeries({ env, me, body, url, bg }) {
  requireEdit(me);
  const dates = seriesDates(String(body.from || ''), String(body.to || ''), Number(body.weekday));
  if (!dates.length) throw new Invalid('Aucune séance dans cette période.');
  const { t: base, program, leads } = await readTraining(env, { ...body, date: dates[0] });
  const st = [env.DB.prepare('INSERT INTO training_series (weekday, start_date, end_date, created_by) VALUES (?, ?, ?, ?)')
    .bind(Number(body.weekday), body.from, body.to, me.id)];
  for (const date of dates) st.push(...insertTrainingStmts(env, me, { ...base, date }, program, leads, '(SELECT max(id) FROM training_series)'));
  await env.DB.batch(st);
  bg(publishPending(env, url.origin));
  bgCal(bg, env, url.origin);
  return json({ created: dates.length, dates }, 201);
}

// « Appliquer à la série » : reporte les champs communs modifiés sur les autres séances à venir.
// La date, le programme et l'annulation restent propres à chaque séance.
const SERIES_FIELDS = ['title', 'theme', 'description', 'start_time', 'end_time', 'place', 'level', 'gear', 'larp_id'];
async function seriesStmts(env, me, old, t, leads) {
  const changed = new Set(diff(old, t, SERIES_FIELDS).map(([f]) => f));
  // Début et fin vont ensemble : sinon une séance aux horaires différents pourrait finir avant de commencer.
  if (changed.has('start_time') || changed.has('end_time')) changed.add('start_time').add('end_time');
  const newLeads = names(leads), leadsChanged = names(old.leads) !== newLeads;
  if (!old.series_id || (!changed.size && !leadsChanged)) return { st: [], updated: [] };

  const others = 't.series_id = ? AND t.id <> ? AND t.date >= ?', args = [old.series_id, old.id, parisDate()];
  const busy = await one(env, `SELECT u.name, t.date FROM edit_locks l JOIN trainings t ON t.id = l.object_id JOIN users u ON u.id = l.user_id
    WHERE l.object_type = 'training' AND ${others} AND l.user_id <> ? AND l.at >= ${LOCK_TTL}`, ...args, me.id);
  if (busy) throw new Conflict(`La séance du ${busy.date.split('-').reverse().join('/')} est en cours de modification par ${busy.name} : rien n’a été enregistré. Réessaie plus tard, ou décoche l’application à la série.`);

  const siblings = await attachLeads(env, await all(env, `SELECT t.*, (SELECT name FROM larps WHERE id = t.larp_id) AS larp_name FROM trainings t WHERE ${others}`, ...args));
  const newLarp = changed.has('larp_id') && t.larp_id ? await larpName(env, t.larp_id) : null;
  const st = [], updated = [];
  for (const s of siblings) {
    const log = (field, before, after) => st.push(auditStmt(env, me.id, 'entraînement', s.id, field, before, after));
    const fields = diff(s, t, [...changed]), oldLeads = names(s.leads), swapLeads = leadsChanged && oldLeads !== newLeads;
    if (!fields.length && !swapLeads) continue;
    for (const [f, b, a] of fields) f === 'larp_id' ? log(LABEL[f], s.larp_name, newLarp) : log(LABEL[f], logged(f, b), logged(f, a));
    if (swapLeads) {
      log('référents', oldLeads, newLeads);
      st.push(env.DB.prepare('DELETE FROM training_leads WHERE training_id = ?').bind(s.id), ...leadStmts(env, leads, s.id));
    }
    // Les coordonnées suivent le lieu. Noms de colonnes : uniquement ceux de SERIES_FIELDS.
    const set = fields.map(([f]) => [f, t[f]]);
    if (changed.has('place')) set.push(['lat', t.lat], ['lon', t.lon]);
    st.push(env.DB.prepare(`UPDATE trainings SET ${set.map(([f]) => `${f} = ?, `).join('')}gcal_dirty = gcal_dirty + 1 WHERE id = ?`).bind(...set.map(([, v]) => v), s.id),
      // Son propre verrou, ouvert dans un autre onglet, saute : cet onglet écraserait la modification.
      env.DB.prepare("DELETE FROM edit_locks WHERE object_type = 'training' AND object_id = ?").bind(s.id));
    updated.push(s);
  }
  return { st, updated };
}

async function updateTraining({ env, me, body, params: [id], url, bg }) {
  requireEdit(me);
  const old = await loadTraining(env, id);
  if (!old) return fail(404, 'Entraînement introuvable.');
  const unlock = await checkLock(env, 'training', id, body.lock_token);
  const { t, program, leads } = await readTraining(env, body, old.program);
  t.cancelled = body.cancelled ? 1 : 0;
  const series = body.apply_series ? await seriesStmts(env, me, old, t, leads) : { st: [], updated: [] };

  const st = [], log = (field, before, after) => st.push(auditStmt(env, me.id, 'entraînement', id, field, before, after));
  const shown = async (f, v) => f === 'cancelled' ? (v ? 'oui' : 'non')
    : f === 'larp_id' ? (v ? await larpName(env, v) : null) : logged(f, v);
  for (const [f, b, a] of diff(old, t, FIELDS)) log(LABEL[f], await shown(f, b), await shown(f, a));
  const oldLeads = names(old.leads), newLeads = names(leads);
  if (oldLeads !== newLeads) {
    log('référents', oldLeads, newLeads);
    st.push(env.DB.prepare('DELETE FROM training_leads WHERE training_id = ?').bind(id),
      ...leadStmts(env, leads, id));
  }
  const oldProg = programText(old.program), newProg = programText(program);
  if (oldProg !== newProg) {
    log('programme', oldProg, newProg);
    st.push(env.DB.prepare('DELETE FROM program_items WHERE training_id = ?').bind(id),
      ...programStmts(env, program, id));
  }
  // Les coordonnées suivent le lieu : pas d'entrée de journal à part.
  if (st.length || old.lat !== t.lat || old.lon !== t.lon) {
    st.unshift(env.DB.prepare(`UPDATE trainings SET title = ?, theme = ?, description = ?, date = ?, start_time = ?, end_time = ?, place = ?, level = ?, gear = ?, cancelled = ?, larp_id = ?, lat = ?, lon = ?,
        gcal_dirty = gcal_dirty + 1 WHERE id = ?`)
      .bind(t.title, t.theme, t.description, t.date, t.start_time, t.end_time, t.place, t.level, t.gear, t.cancelled, t.larp_id, t.lat, t.lon, id));
    await env.DB.batch([...st, ...series.st, unlock]);
    bg((async () => {
      for (const i of [id, ...series.updated.filter(s => s.discord_message_id).map(s => s.id)]) await syncTraining(env, url.origin, i);
      await publishPending(env, url.origin);
    })());
    bgCal(bg, env, url.origin);
    if (t.cancelled && !old.cancelled && old.registrants.length) bg(notifyCancel(env, old));
  } else await unlock.run();
  return json({ ...await loadTraining(env, id), series_updated: series.updated.length });
}

// Suppression définitive, réservée aux séances annulées. Le journal garde la trace (titre et date).
async function deleteTraining({ env, me, params: [id], bg }) {
  requireEdit(me);
  const t = await one(env, 'SELECT title, date, start_time, cancelled, discord_message_id, discord_channel_id FROM trainings WHERE id = ?', id);
  if (!t) return fail(404, 'Entraînement introuvable.');
  if (!t.cancelled) throw new Invalid('Annule la séance avant de la supprimer.');
  const unlock = await checkFree(env, me, 'training', id);
  await env.DB.batch([
    ...['registrations', 'training_leads', 'program_items', 'feedback'].map(tb => env.DB.prepare(`DELETE FROM ${tb} WHERE training_id = ?`).bind(id)),
    unlock,
    env.DB.prepare('DELETE FROM trainings WHERE id = ?').bind(id),
    auditStmt(env, me.id, 'entraînement', id, 'suppression', `${t.title} · ${t.date} ${t.start_time}`, null),
  ]);
  // L'annonce Discord disparaît avec la séance (son bouton « Voir la fiche » mènerait à une page vide).
  if (t.discord_message_id) bg(announceChannel(env).then(c => c &&
    discordApi(env, `/channels/${t.discord_channel_id || c}/messages/${t.discord_message_id}`, 'DELETE')));
  if (gcalReady(env)) bg(dropEvent(env, id));
  return json({ ok: true });
}

// ---------- agenda personnel (« Ajouter à mon agenda ») ----------
const placeAddress = async (env, name) => name ? (await one(env, 'SELECT address FROM places WHERE name = ?', name))?.address : '';

async function getIcs({ env, url, params: [type, id] }) {
  const [ev, build] = type === 'trainings' ? [await loadTraining(env, id), trainingAgenda] : [await one(env, 'SELECT * FROM larps WHERE id = ?', id), larpAgenda];
  if (!ev) return fail(404, 'Évènement introuvable.');
  const e = build(ev, url.origin, await placeAddress(env, ev.place));
  return new Response(icsFile(e, url.host), { headers: {
    'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `attachment; filename="${e.uid}.ics"`, 'cache-control': 'no-store' } });
}

// ---------- Google Agenda ----------
// gcal_dirty compte les changements non poussés : remis à 0 seulement s'il n'a pas bougé pendant l'envoi.
// Au plus `limit` séances par appel (limite de sous-requêtes Cloudflare) ; le reste part au prochain appel.
async function syncCalendar(env, origin, limit = 15) {
  if (!gcalReady(env)) return 0;
  const results = await all(env, 'SELECT id, gcal_dirty FROM trainings WHERE gcal_dirty > 0 ORDER BY date < ?, date LIMIT ?', parisDate(), limit);
  for (const { id, gcal_dirty } of results) {
    await pushEvent(env, await loadTraining(env, id), origin);
    await env.DB.prepare('UPDATE trainings SET gcal_dirty = 0 WHERE id = ? AND gcal_dirty = ?').bind(id, gcal_dirty).run();
  }
  return results.length;
}
const bgCal = (bg, env, origin) => gcalReady(env) && bg(syncCalendar(env, origin));
const calPending = async env => (await one(env, 'SELECT count(*) AS n FROM trainings WHERE gcal_dirty > 0')).n;

async function getCalendar({ env, me }) {
  requireAdmin(me);
  return json({ ready: gcalReady(env), pending: await calPending(env) });
}

// Bouton « Synchroniser » de la page Administration : un lot par appel, la page rappelle tant qu'il en reste.
async function runCalendarSync({ env, me, url }) {
  requireAdmin(me);
  if (!gcalReady(env)) throw new Invalid('Google Agenda non configuré : secrets GOOGLE_SERVICE_ACCOUNT et GOOGLE_CALENDAR_ID.');
  try { await syncCalendar(env, url.origin); }
  catch (e) { console.error('gcal', e); throw new Invalid('Google refuse la synchronisation : ' + e.message.slice(0, 300)); }
  return json({ ready: true, pending: await calPending(env) });
}

// ---------- inscriptions ----------
// Ouvert aux inscriptions : non annulé et pas encore passé (heure de Paris).
const isOpen = t => !t.cancelled && t.date >= parisDate();

// Inscrit ou désinscrit un membre, avec trace dans le journal. Renvoie un message d'erreur, ou null.
async function setRegistration(env, user, id, going) {
  const t = await one(env, 'SELECT id, title, date, cancelled FROM trainings WHERE id = ?', id);
  if (!t) return 'Entraînement introuvable.';
  if (!isOpen(t)) return t.cancelled ? 'Cette séance est annulée.' : 'Cette séance est passée.';
  const was = await one(env, 'SELECT 1 FROM registrations WHERE training_id = ? AND user_id = ?', id, user.id);
  if (!!was === going) return null;
  await env.DB.batch([
    going ? env.DB.prepare('INSERT INTO registrations (training_id, user_id) VALUES (?, ?)').bind(id, user.id)
      : env.DB.prepare('DELETE FROM registrations WHERE training_id = ? AND user_id = ?').bind(id, user.id),
    auditStmt(env, user.id, 'entraînement', id, going ? 'inscription' : 'désinscription', null, user.name),
  ]);
  return null;
}

async function register({ env, me, body, params: [id], url, bg }) {
  const error = await setRegistration(env, me, Number(id), !!body.going);
  if (error) throw new Invalid(error);
  bg(syncTraining(env, url.origin, id));
  return json(await loadTraining(env, id));
}

// ---------- bot Discord ----------
// Salon des annonces : choisi par un admin sur la page Administration, sinon le secret DISCORD_CHANNEL_ID.
// Renvoie null si le bot n'est pas configuré.
async function announceChannel(env) {
  if (!env.DISCORD_BOT_TOKEN) return null;
  const s = await one(env, "SELECT value FROM settings WHERE key = 'discord_channel'");
  return s?.value || env.DISCORD_CHANNEL_ID || null;
}

// Met à jour le message Discord d'un entraînement, ou le publie si le mercredi soir qui le précède est passé.
async function syncTraining(env, origin, id) {
  const channel = await announceChannel(env);
  if (!channel) return;
  const t = await loadTraining(env, id);
  if (!t) return;
  const msg = discordMessage(t, t.registrants, origin);
  // Une annonce déjà publiée est modifiée dans son salon d'origine (antérieure au choix du salon : salon actuel).
  if (t.discord_message_id) return discordApi(env, `/channels/${t.discord_channel_id || channel}/messages/${t.discord_message_id}`, 'PATCH', msg);
  if (t.cancelled || t.date < parisDate() || t.date > announceUntil()) return;
  const sent = await discordApi(env, `/channels/${channel}/messages`, 'POST', msg);
  await env.DB.prepare('UPDATE trainings SET discord_message_id = ?, discord_channel_id = ? WHERE id = ?').bind(sent.id, channel, id).run();
}

// Publie les entraînements pas encore annoncés jusqu'au mercredi suivant (pas de rafale pour une série entière).
async function publishPending(env, origin) {
  if (!await announceChannel(env)) return 0;
  const results = await all(env, `SELECT id FROM trainings WHERE discord_message_id IS NULL AND cancelled = 0 AND date BETWEEN ? AND ? ORDER BY date, start_time`, parisDate(), announceUntil());
  // Une annonce en échec (Discord en panne) ne bloque ni les suivantes ni le reste du cron : reprise au prochain passage.
  let published = 0;
  for (const { id } of results) {
    try { await syncTraining(env, origin, id); published++; }
    catch (e) { console.error('annonce', id, e.message); }
  }
  return published;
}

const discordIds = users => users.map(u => u.id).filter(id => /^\d{17,20}$/.test(id));

// Même MP à plusieurs membres, mis en file : le Worker planifié (cron/) les envoie et relance les échecs.
// Renvoie le nombre de MP en file.
async function queueDMs(env, users, msg, what) {
  const messages = discordIds(users).map(to => ({ body: { to, msg, what } }));
  for (let i = 0; i < messages.length; i += 100) await env.DM_QUEUE.sendBatch(messages.slice(i, i + 100));   // 100 : maximum par envoi
  return messages.length;
}

// Salons texte et annonces du serveur, rangés comme dans Discord (catégorie, puis position).
async function guildTextChannels(env) {
  if (!env.DISCORD_BOT_TOKEN) throw new Invalid('Bot non configuré : le secret DISCORD_BOT_TOKEN manque.');
  let all;
  try { all = await discordApi(env, `/guilds/${env.DISCORD_GUILD_ID}/channels`); }
  catch (e) {
    console.error('discord', e);
    throw new Invalid('Discord refuse la liste des salons : le bot est-il bien invité sur le serveur ?');
  }
  const cat = Object.fromEntries(all.filter(c => c.type === 4).map(c => [c.id, c]));
  const rank = c => [cat[c.parent_id]?.position ?? -1, c.position];
  return all.filter(c => c.type === 0 || c.type === 5)
    .sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1])
    .map(c => ({ id: c.id, name: c.name, category: cat[c.parent_id]?.name || '' }));
}

async function getDiscordChannel({ env, me }) {
  requireAdmin(me);
  return json({ current: await announceChannel(env), channels: await guildTextChannels(env) });
}

async function setDiscordChannel({ env, me, body }) {
  requireAdmin(me);
  const channels = await guildTextChannels(env);
  const c = channels.find(c => c.id === body.channel);
  if (!c) throw new Invalid('Salon introuvable sur le serveur.');
  const before = await announceChannel(env);
  if (before !== c.id) await env.DB.batch([
    env.DB.prepare("INSERT INTO settings (key, value) VALUES ('discord_channel', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(c.id),
    auditStmt(env, me.id, 'réglage', 0, 'salon des annonces', channels.find(x => x.id === before)?.name ?? before, c.name),
  ]);
  return json({ current: c.id, channels });
}

async function notifyCancel(env, t) {
  const channel = await announceChannel(env);
  if (!channel) return;
  const ids = discordIds(t.registrants);
  if (!ids.length) return;
  await discordApi(env, `/channels/${channel}/messages`, 'POST', {
    content: `Séance annulée : **${t.title}**, ${frDate(t.date)} à ${t.start_time}. ${ids.map(id => `<@${id}>`).join(' ')}`,
    allowed_mentions: { users: ids },
  });
}

// Rappel en message privé, la veille, à chaque inscrit.
async function sendReminders(env, origin) {
  if (!env.DISCORD_BOT_TOKEN) return 0;
  const results = await all(env, 'SELECT id FROM trainings WHERE date = ? AND cancelled = 0 AND reminded_at IS NULL', parisDate(1));
  let sent = 0;
  for (const { id } of results) {
    const t = await loadTraining(env, id);
    sent += await queueDMs(env, t.registrants, {
      content: `Rappel : **${t.title}** demain, ${frDate(t.date)}, ${t.start_time} – ${t.end_time}${t.place ? `, ${t.place}` : ''}.\n${trainingUrl(origin, t.id)}`,
    }, 'rappel');
    await env.DB.prepare("UPDATE trainings SET reminded_at = datetime('now') WHERE id = ?").bind(id).run();
  }
  return sent;
}

// Appelé chaque jour par le Worker planifié (dossier cron/).
const cronAllowed = (request, env) => env.CRON_SECRET && sameString(request.headers.get('x-cron-secret') || '', env.CRON_SECRET);
async function cron(request, env, origin) {
  if (!cronAllowed(request, env)) return fail(403, 'Refusé.');
  // Une étape en échec (-1) n'arrête pas les suivantes.
  const step = (name, p) => p.catch(e => (console.error(name, e), -1));
  return json({ published: await publishPending(env, origin), reminders: await step('rappel', sendReminders(env, origin)),
    digests: await step('récap', sendDigests(env, origin)), calendar: await step('gcal', syncCalendar(env, origin)) });
}

// Clics sur les boutons du bot. Discord signe chaque requête (Ed25519).
async function interaction(request, env, origin, bg) {
  const body = await request.text();
  const ok = await verifyDiscord(env.DISCORD_PUBLIC_KEY, request.headers.get('x-signature-ed25519'), request.headers.get('x-signature-timestamp'), body);
  if (!ok) return new Response('Signature invalide.', { status: 401 });
  const i = JSON.parse(body);
  if (i.type === 1) return json({ type: 1 });   // PING de vérification
  const reply = content => json({ type: 4, data: { content, flags: 64 } });   // réponse visible du seul cliqueur
  const fb = (i.type === 3 || i.type === 5) && String(i.data?.custom_id).match(/^fbm?:(\d+)$/);
  if (fb) return await feedbackInteraction(env, i, Number(fb[1]), reply, origin, bg);
  const m = i.type === 3 && String(i.data?.custom_id).match(/^(join|leave):(\d+)$/);
  if (!m) return reply('Action inconnue.');
  if (i.guild_id !== env.DISCORD_GUILD_ID || !i.member?.user) return reply('Réservé aux membres du serveur de l’association.');
  const user = i.member.user;
  await upsertUser(env, user);
  const me = await one(env, 'SELECT id, name FROM users WHERE id = ?', user.id);
  const id = Number(m[2]), going = m[1] === 'join';
  const error = await setRegistration(env, me, id, going);
  if (error) return reply(error);
  bg(syncTraining(env, origin, id));
  const t = await one(env, 'SELECT title, date FROM trainings WHERE id = ?', id);
  return reply(going ? `C’est noté : tu es inscrit à **${t.title}** (${frDate(t.date)}).` : `C’est noté : tu n’es plus inscrit à **${t.title}**.`);
}

// ---------- avis sur un entraînement ----------
// Un fil par (séance, membre) : le membre et les référents y écrivent ; seuls eux le voient.
async function trainingFeedback(env, me, id) {
  return await all(env, `SELECT f.id, f.member_id, m.name AS member, f.author_id, a.name AS author, f.text, f.created_at, f.edited_at
     FROM feedback f JOIN users m ON m.id = f.member_id JOIN users a ON a.id = f.author_id
     WHERE f.training_id = ?1 AND (?2 OR f.member_id = ?3) ORDER BY m.name COLLATE NOCASE, f.member_id, f.id`, Number(id), canEdit(me) ? 1 : 0, me.id);
}

// Peut-on écrire dans le fil de memberId ? Renvoie la séance et l'état du fil, ou un message d'erreur.
async function feedbackAccess(env, me, id, memberId) {
  const t = await one(env, 'SELECT id, title, date, cancelled FROM trainings WHERE id = ?', id);
  if (!t) return { error: 'Entraînement introuvable.' };
  const own = memberId === me.id;
  if (!own && !canEdit(me)) return { error: 'Ce fil ne te concerne pas.' };
  const started = !!await one(env, 'SELECT 1 FROM feedback WHERE training_id = ? AND member_id = ?', id, memberId);
  if (started) return { t, own, started };
  if (!own) return { error: 'Ce membre n’a pas donné d’avis.' };
  if (t.cancelled) return { error: 'Cette séance est annulée.' };
  if (!await one(env, 'SELECT 1 FROM registrations WHERE training_id = ? AND user_id = ?', id, me.id))
    return { error: 'Seuls les inscrits donnent leur avis sur une séance.' };
  if (!feedbackOpen(t.date)) return { error: t.date > parisDate() ? 'La séance n’a pas encore eu lieu.' : `Les avis se donnent jusqu’à ${FEEDBACK_DAYS} jours après la séance.` };
  return { t, own, started };
}

// Ajoute un message au fil. Le membre notifie les référents ; un référent notifie le membre et lui écrit en MP
// (avec le bouton « Répondre ») : la notification est alors marquée comme déjà signalée, pas de doublon dans le récap.
async function addFeedback(env, me, id, memberId, raw, origin, bg) {
  const { t, own, started, error } = await feedbackAccess(env, me, id, memberId);
  if (error) return error;
  const text = cleanFeedback(raw);
  const label = `« ${t.title} » (${frDate(t.date)})`, link = 'entrainement-' + id;
  const dm = !own && !!env.DISCORD_BOT_TOKEN && discordIds([{ id: memberId }]).length > 0;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO feedback (training_id, member_id, author_id, text) VALUES (?, ?, ?, ?)').bind(id, memberId, me.id, text),
    auditStmt(env, me.id, 'avis', id, own ? (started ? 'avis complété' : 'avis') : 'réponse à un avis', null, text),
    own ? notifyEditors(env, me, `${me.name} a ${started ? 'complété son' : 'donné son'} avis sur ${label}`, link)
      : env.DB.prepare(`INSERT INTO notifications (user_id, text, link, sent_at) VALUES (?, ?, ?, ${dm ? "datetime('now')" : 'NULL'})`)
        .bind(memberId, `${me.name} a répondu à ton avis sur ${label}`, link),
  ]);
  if (dm) bg(sendDM(env, memberId, {
    content: `**${me.name}** a répondu à ton avis sur **${t.title}** (${frDate(t.date)}) :\n> ${(text.length > 1500 ? text.slice(0, 1500) + '…' : text).replace(/\n/g, '\n> ')}\n${trainingUrl(origin, id)}`,
    components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Répondre', custom_id: `fb:${id}` }] }],
    allowed_mentions: { parse: [] },
  }));
  return null;
}

async function postFeedback({ env, me, body, params: [id], url, bg }) {
  const error = await addFeedback(env, me, Number(id), String(body.member || me.id), body.text, url.origin, bg);
  if (error) throw new Invalid(error);
  return json(await trainingFeedback(env, me, id));
}

// Chacun modifie ses propres messages, sur le site seulement.
async function editFeedback({ env, me, body, params: [id] }) {
  const f = await one(env, 'SELECT training_id, author_id, text FROM feedback WHERE id = ?', id);
  if (!f || f.author_id !== me.id) throw new Denied('Tu ne peux modifier que tes propres messages.');
  const text = cleanFeedback(body.text);
  if (text !== f.text) await env.DB.batch([
    env.DB.prepare("UPDATE feedback SET text = ?, edited_at = datetime('now') WHERE id = ?").bind(text, id),
    auditStmt(env, me.id, 'avis', f.training_id, 'message modifié', f.text, text),
  ]);
  return json(await trainingFeedback(env, me, f.training_id));
}

async function setFeedbackDm({ env, me, body, params: [id] }) {
  if (id !== me.id) throw new Denied('Ce réglage est personnel.');
  const on = body.on ? 1 : 0;
  const { feedback_dm } = await one(env, 'SELECT feedback_dm FROM users WHERE id = ?', id);
  if (feedback_dm !== on) await env.DB.batch([
    env.DB.prepare('UPDATE users SET feedback_dm = ? WHERE id = ?').bind(on, id),
    auditStmt(env, me.id, 'profil', id, 'demandes d’avis par Discord', feedback_dm ? 'oui' : 'non', on ? 'oui' : 'non'),
  ]);
  return json({ ok: true });
}

// Bouton « Donner mon avis » / « Répondre » (MP du bot) : ouvre le formulaire ; envoi du formulaire : message ajouté au fil.
async function feedbackInteraction(env, i, id, reply, origin, bg) {
  const uid = (i.member?.user || i.user)?.id;
  const me = uid && await one(env, 'SELECT id, name, role FROM users WHERE id = ?', uid);
  if (!me) return reply('Connecte-toi d’abord une fois au site de l’association.');
  if (i.type === 3) {
    const { t, started, error } = await feedbackAccess(env, me, id, me.id);
    return error ? reply(error) : json(feedbackModal(t, started));
  }
  const text = i.data.components?.[0]?.components?.[0]?.value;
  let error;
  try { error = await addFeedback(env, me, id, me.id, text, origin, bg); }
  catch (e) { if (!(e instanceof Invalid)) throw e; error = e.message; }
  return reply(error || 'Merci, c’est transmis aux référents. Leur réponse arrivera ici et sur la fiche de l’entraînement.');
}

// Demandes d'avis du soir, en MP, aux inscrits de la séance du jour (sauf ses référents et ceux qui les refusent).
async function cronFeedback(request, env, origin) {
  if (!cronAllowed(request, env)) return fail(403, 'Refusé.');
  if (!env.DISCORD_BOT_TOKEN || !feedbackTime()) return json({ feedback: 0 });
  const results = await all(env, 'SELECT id, title, date FROM trainings WHERE date = ? AND cancelled = 0 AND feedback_asked_at IS NULL', parisDate());
  let sent = 0;
  for (const t of results) {
    const users = await all(env, `SELECT u.id FROM registrations r JOIN users u ON u.id = r.user_id
       WHERE r.training_id = ?1 AND u.feedback_dm = 1 AND u.id NOT IN (SELECT user_id FROM training_leads WHERE training_id = ?1)`, t.id);
    sent += await queueDMs(env, users, feedbackRequest(t, origin), 'avis');
    await env.DB.prepare("UPDATE trainings SET feedback_asked_at = datetime('now') WHERE id = ?").bind(t.id).run();
  }
  return json({ feedback: sent });
}

// ---------- images (stockées dans D1, par morceaux) ----------
const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const CHUNK = 90_000, MAX_IMAGE = 3_000_000;

async function uploadImage(request, env, me) {
  const type = (request.headers.get('content-type') || '').split(';')[0].trim();
  if (!IMG_TYPES.includes(type)) return fail(415, 'Format d’image non pris en charge (JPEG, PNG, WebP, GIF).');
  const buf = await request.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > MAX_IMAGE) return fail(413, 'Image trop lourde (3 Mo maximum).');
  const id = crypto.randomUUID();
  const st = [env.DB.prepare('INSERT INTO images (id, mime, size, uploader_id) VALUES (?, ?, ?, ?)').bind(id, type, buf.byteLength, me.id)];
  for (let i = 0, n = 0; i < buf.byteLength; i += CHUNK, n++)
    st.push(env.DB.prepare('INSERT INTO image_chunks (image_id, n, data) VALUES (?, ?, ?)').bind(id, n, buf.slice(i, i + CHUNK)));
  await env.DB.batch(st);
  return json({ id }, 201);
}

async function getImage({ env, params: [id] }) {
  const img = await one(env, 'SELECT mime FROM images WHERE id = ?', id);
  if (!img) return fail(404, 'Image introuvable.');
  const results = await all(env, 'SELECT data FROM image_chunks WHERE image_id = ? ORDER BY n', id);
  return new Response(new Blob(results.map(r => new Uint8Array(r.data)), { type: img.mime }), {
    headers: { 'content-type': img.mime, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
}

// ---------- exercices ----------
const EX_FIELDS = ['kind', 'title', 'weapons', 'level', 'minutes', 'participants', 'tags'];
const EX_LABEL = { kind: 'type', title: 'titre', weapons: 'armes', level: 'niveau conseillé', minutes: 'durée', participants: 'participants', tags: 'mots-clés' };
const KIND_LABEL = { exercise: 'un exercice', game: 'un jeu', reference: 'une référence' };
const STATUS_LABEL = { proposed: 'proposé', validated: 'validé', rejected: 'refusé' };

async function listExercises({ env, me }) {
  return json(await all(env, `SELECT e.id, e.kind, e.title, e.weapons, e.level, e.minutes, e.participants, e.tags, e.status, e.author_id, u.name AS author,
       (SELECT group_concat(DISTINCT type) FROM exercise_blocks b WHERE b.exercise_id = e.id) AS kinds
     FROM exercises e JOIN users u ON u.id = e.author_id
     WHERE e.status = 'validated' OR ?1 OR e.author_id = ?2
     ORDER BY e.title COLLATE NOCASE`, canEdit(me) ? 1 : 0, me.id));
}

async function loadExercise(env, id) {
  const e = await one(env, 'SELECT e.*, u.name AS author FROM exercises e JOIN users u ON u.id = e.author_id WHERE e.id = ?', id);
  if (!e) return null;
  e.blocks = await all(env, 'SELECT type, content FROM exercise_blocks WHERE exercise_id = ? ORDER BY position', id);
  return e;
}
const canSee = (me, e) => e.status === 'validated' || canEdit(me) || e.author_id === me.id;
// L'auteur garde la main sur sa proposition tant qu'elle n'est pas validée (refusée : il la corrige et la renvoie).
const canModify = (me, e) => canEdit(me) || (e.author_id === me.id && e.status !== 'validated');

async function getExercise({ env, me, params: [id] }) {
  const e = await loadExercise(env, id);
  if (!e || !canSee(me, e)) return fail(404, 'Exercice introuvable.');
  e.used_in = await all(env, `SELECT DISTINCT t.id, t.title, t.date FROM program_items p JOIN trainings t ON t.id = p.training_id
     WHERE p.exercise_id = ? ORDER BY t.date DESC LIMIT 30`, id);
  if (canEdit(me)) e.history = await historyOf(env, 'exercice', id);
  e.can_modify = canModify(me, e);
  return json(e);
}

// id null : l'exercice que le même batch vient d'insérer.
const blockStmts = (env, blocks, id = null) => blocks.map((b, i) =>
  env.DB.prepare('INSERT INTO exercise_blocks (exercise_id, position, type, content) VALUES (coalesce(?, (SELECT max(id) FROM exercises)), ?, ?, ?)')
    .bind(id, i, b.type, b.content));
// Un exercice supprimé ne rend jamais son id (historique, liens) : on part au-delà de tout id paru dans le journal.
const NEXT_EX = `(SELECT max(coalesce((SELECT max(id) FROM exercises), 0),
  coalesce((SELECT max(CAST(object_id AS INTEGER)) FROM audit_log WHERE object_type = 'exercice'), 0)) + 1)`;

async function createExercise({ env, me, body }) {
  const e = cleanExercise(body), blocks = cleanBlocks(body.blocks);
  const status = canEdit(me) ? 'validated' : 'proposed';
  const [{ results: [{ id }] }] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO exercises (id, kind, title, weapons, level, minutes, participants, tags, status, author_id) VALUES (${NEXT_EX}, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
      .bind(e.kind, e.title, e.weapons, e.level, e.minutes, e.participants, e.tags, status, me.id),
    ...blockStmts(env, blocks),
    auditNew(env, me.id, 'exercice', 'exercises', `${e.title} (${STATUS_LABEL[status]})`),
    ...(status === 'proposed' ? [notifyEditors(env, me, `${me.name} propose ${KIND_LABEL[e.kind]} à valider : ${e.title}.`, 'exercice-', 'exercises')] : []),
  ]);
  return json(await loadExercise(env, id), 201);
}

async function updateExercise({ env, me, body, params: [id] }) {
  const old = await loadExercise(env, id);
  if (!old || !canSee(me, old)) return fail(404, 'Exercice introuvable.');
  if (!canModify(me, old)) throw new Denied('Seul un référent peut modifier un exercice validé.');
  const unlock = await checkLock(env, 'exercise', id, body.lock_token);
  const e = cleanExercise(body), blocks = cleanBlocks(body.blocks);
  const st = [], log = (f, b, a) => st.push(auditStmt(env, me.id, 'exercice', id, f, b, a));
  for (const [f, b, a] of diff(old, e, EX_FIELDS)) log(EX_LABEL[f], f === 'kind' ? KIND_LABEL[b] : b, f === 'kind' ? KIND_LABEL[a] : a);
  const oldB = blocksText(old.blocks), newB = blocksText(blocks);
  if (oldB !== newB || JSON.stringify(old.blocks) !== JSON.stringify(blocks)) {
    log('contenu', oldB, newB);
    st.push(env.DB.prepare('DELETE FROM exercise_blocks WHERE exercise_id = ?').bind(id), ...blockStmts(env, blocks, id));
  }
  // Proposition refusée corrigée par son auteur : elle repart en validation.
  if (st.length && old.status === 'rejected' && !canEdit(me)) {
    log('statut', STATUS_LABEL.rejected, STATUS_LABEL.proposed);
    st.push(env.DB.prepare("UPDATE exercises SET status = 'proposed' WHERE id = ?").bind(id),
      notifyEditors(env, me, `${me.name} a corrigé sa proposition refusée : ${e.title}.`, `exercice-${id}`));
  }
  if (st.length) {
    st.unshift(env.DB.prepare('UPDATE exercises SET kind = ?, title = ?, weapons = ?, level = ?, minutes = ?, participants = ?, tags = ? WHERE id = ?')
      .bind(e.kind, e.title, e.weapons, e.level, e.minutes, e.participants, e.tags, id));
    await env.DB.batch([...st, unlock]);
  } else await unlock.run();
  return json(await loadExercise(env, id));
}

// Refus : motif obligatoire, montré à l'auteur qui peut corriger et renvoyer. L'auteur est prévenu dans les deux cas.
async function setExerciseStatus({ env, me, body, params: [id] }) {
  requireEdit(me);
  if (!['validated', 'rejected'].includes(body.status)) throw new Invalid('Statut inconnu.');
  const comment = cleanComment(body.comment);
  if (body.status === 'rejected' && !comment) throw new Invalid('Indique le motif du refus : l’auteur le verra pour corriger sa proposition.');
  const old = await one(env, 'SELECT status, title, author_id FROM exercises WHERE id = ?', id);
  if (!old) return fail(404, 'Exercice introuvable.');
  await checkFree(env, me, 'exercise', id);
  if (old.status !== body.status) await env.DB.batch([
    env.DB.prepare('UPDATE exercises SET status = ?, review_comment = ? WHERE id = ?').bind(body.status, body.status === 'rejected' ? comment : null, id),
    auditStmt(env, me.id, 'exercice', id, 'statut', STATUS_LABEL[old.status], STATUS_LABEL[body.status], comment),
    ...notify(env, me, old.author_id, body.status === 'rejected'
      ? `${me.name} a refusé ta proposition ${old.title} : ${comment}` : `${me.name} a validé ta proposition ${old.title}.`, `exercice-${id}`),
  ]);
  return json({ ok: true });
}

// Suppression définitive : référent, ou auteur d'une proposition (mêmes droits que la modification).
// Les programmes gardent le libellé, sans lien vers la fiche ; le journal garde la trace (titre).
async function deleteExercise({ env, me, params: [id] }) {
  const e = await one(env, 'SELECT title, status, author_id FROM exercises WHERE id = ?', id);
  if (!e || !canSee(me, e)) return fail(404, 'Exercice introuvable.');
  if (!canModify(me, e)) throw new Denied('Seul un référent peut supprimer un exercice validé.');
  const unlock = await checkFree(env, me, 'exercise', id);
  await env.DB.batch([
    env.DB.prepare('UPDATE program_items SET exercise_id = NULL WHERE exercise_id = ?').bind(id),
    env.DB.prepare('DELETE FROM exercise_blocks WHERE exercise_id = ?').bind(id),
    unlock,
    env.DB.prepare('DELETE FROM exercises WHERE id = ?').bind(id),
    auditStmt(env, me.id, 'exercice', id, 'suppression', e.title, null),
  ]);
  return json({ ok: true });
}

// ---------- mots-clés ----------
// Suggestions communes à tous : union des mots-clés déjà utilisés sur les GN et les exercices.
async function listTags({ env }) {
  const results = await all(env, "SELECT tags FROM larps WHERE tags != '' UNION ALL SELECT tags FROM exercises WHERE tags != ''");
  const seen = new Map();
  for (const t of results.flatMap(r => r.tags.split(', '))) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  return json([...seen.values()].sort((a, b) => a.localeCompare(b, 'fr')));
}

// ---------- GN ----------
const LARP_FIELDS = ['name', 'start_date', 'end_date', 'place', 'url', 'description', 'tags'];
const LARP_LABEL = { name: 'nom', start_date: 'début', end_date: 'fin', place: 'lieu', url: 'lien', description: 'description', tags: 'mots-clés' };
const LARP_STATUS_LABEL = { interested: 'intéressé', registered: 'inscrit auprès de l’orga', confirmed: 'confirmé' };

async function checkLarp(env, id) {
  if (id && !(await one(env, 'SELECT 1 FROM larps WHERE id = ?', id))) throw new Invalid('GN inconnu.');
}

async function listLarps({ env, me }) {
  return json(await all(env, `SELECT l.id, l.name, l.start_date, l.end_date, l.place, l.tags,
       (SELECT count(*) FROM larp_participants p WHERE p.larp_id = l.id) AS participants,
       (SELECT count(*) FROM larp_participants p WHERE p.larp_id = l.id AND p.status = 'confirmed') AS confirmed,
       (SELECT status FROM larp_participants p WHERE p.larp_id = l.id AND p.user_id = ?) AS my_status,
       (SELECT count(*) FROM trainings t WHERE t.larp_id = l.id AND t.cancelled = 0) AS trainings
     FROM larps l ORDER BY l.start_date`, me.id));
}

async function loadLarp(env, id) {
  const l = await one(env, 'SELECT * FROM larps WHERE id = ?', id);
  if (!l) return null;
  const rows = sql => all(env, sql, id);
  l.participants = await rows(`SELECT u.id, u.name, u.avatar, u.level, p.status FROM larp_participants p JOIN users u ON u.id = p.user_id
    WHERE p.larp_id = ? ORDER BY u.name COLLATE NOCASE`);
  l.trainings = await rows('SELECT id, title, date, start_time, end_time, cancelled FROM trainings WHERE larp_id = ? ORDER BY date, start_time');
  l.carpools = await rows(`SELECT c.id, c.from_city, c.seats, c.note, c.driver_id, u.name AS driver FROM carpools c JOIN users u ON u.id = c.driver_id
    WHERE c.larp_id = ? ORDER BY c.created_at`);
  const passengers = await rows(`SELECT cp.carpool_id, u.id, u.name FROM carpool_passengers cp JOIN carpools c ON c.id = cp.carpool_id
    JOIN users u ON u.id = cp.user_id WHERE c.larp_id = ?`);
  for (const c of l.carpools) c.passengers = passengers.filter(p => p.carpool_id === c.id).map(({ carpool_id, ...p }) => p);
  l.gear = await rows(`SELECT g.id, g.kind, g.description, g.user_id, u.name FROM gear_offers g JOIN users u ON u.id = g.user_id
    WHERE g.larp_id = ? ORDER BY g.created_at`);
  l.groups = await rows(`SELECT g.id, g.name, g.description, g.leader_id, g.leader_name, u.name AS leader, u.avatar AS leader_avatar,
      EXISTS (SELECT 1 FROM larp_participants p WHERE p.larp_id = g.larp_id AND p.user_id = g.leader_id AND p.status = 'confirmed') AS leader_in
    FROM larp_groups g LEFT JOIN users u ON u.id = g.leader_id WHERE g.larp_id = ? ORDER BY g.name COLLATE NOCASE`);
  const members = await rows(`SELECT m.id AS entry_id, m.group_id, m.user_id AS id, coalesce(u.name, m.name) AS name, u.avatar, u.level
    FROM larp_group_members m LEFT JOIN users u ON u.id = m.user_id WHERE m.larp_id = ? ORDER BY coalesce(u.name, m.name) COLLATE NOCASE`);
  for (const g of l.groups) g.members = members.filter(m => m.group_id === g.id);
  return l;
}

async function getLarp({ env, me, url, params: [id] }) {
  const l = await loadLarp(env, id);
  if (!l) return fail(404, 'GN introuvable.');
  l.my_status = l.participants.find(p => p.id === me.id)?.status || null;
  l.google_url = googleLink(larpAgenda(l, url.origin, await placeAddress(env, l.place)));
  Object.assign(l, await groupRights(env, me, id));
  // Choix du chef et des personnes d'un groupe parmi les membres du site.
  if (l.manage) l.users = await all(env, 'SELECT id, name, avatar, level FROM users ORDER BY name COLLATE NOCASE');
  if (canEdit(me)) l.history = await historyOf(env, 'gn', id);
  return json(l);
}

async function createLarp({ env, me, body }) {
  requireEdit(me);
  const l = cleanLarp(body);
  const [{ results: [{ id }] }] = await env.DB.batch([
    env.DB.prepare('INSERT INTO larps (name, start_date, end_date, place, url, description, tags, lat, lon, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(l.name, l.start_date, l.end_date, l.place, l.url, l.description, l.tags, l.lat, l.lon, me.id),
    auditNew(env, me.id, 'gn', 'larps', `${l.name} · ${l.start_date}`),
    env.DB.prepare(`INSERT INTO notifications (user_id, text, link) SELECT id, ?, 'gn-' || (SELECT max(id) FROM larps) FROM users WHERE id <> ?`)
      .bind(`Nouveau GN : ${l.name}, ${frDate(l.start_date)}.`, me.id),
  ]);
  return json(await loadLarp(env, id), 201);
}

async function updateLarp({ env, me, body, params: [id], url, bg }) {
  requireEdit(me);
  const old = await one(env, 'SELECT * FROM larps WHERE id = ?', id);
  if (!old) return fail(404, 'GN introuvable.');
  const unlock = await checkLock(env, 'larp', id, body.lock_token);
  const l = cleanLarp(body);
  const st = diff(old, l, LARP_FIELDS).map(([f, b, a]) => auditStmt(env, me.id, 'gn', id, LARP_LABEL[f], logged(f, b), logged(f, a)));
  if (st.length || old.lat !== l.lat || old.lon !== l.lon) await env.DB.batch([
    env.DB.prepare('UPDATE larps SET name = ?, start_date = ?, end_date = ?, place = ?, url = ?, description = ?, tags = ?, lat = ?, lon = ? WHERE id = ?')
      .bind(l.name, l.start_date, l.end_date, l.place, l.url, l.description, l.tags, l.lat, l.lon, id), ...st, unlock,
    // Le nom du GN figure dans les évènements Google de ses séances de préparation.
    ...(old.name !== l.name ? [env.DB.prepare('UPDATE trainings SET gcal_dirty = gcal_dirty + 1 WHERE larp_id = ?').bind(id)] : [])]);
  else await unlock.run();
  bgCal(bg, env, url.origin);
  return json(await loadLarp(env, id));
}

async function setParticipation({ env, me, body, params: [id] }) {
  const status = body.status || null;
  if (status && !LARP_STATUS.includes(status)) throw new Invalid('Statut inconnu.');
  const larp = await one(env, 'SELECT name, created_by FROM larps WHERE id = ?', id);
  if (!larp) throw new Invalid('GN inconnu.');
  const old = (await one(env, 'SELECT status FROM larp_participants WHERE larp_id = ? AND user_id = ?', id, me.id))?.status || null;
  // Groupes réservés aux confirmés : quitter « confirmé » fait sortir de son groupe (chef prévenu).
  const inGroup = status === 'confirmed';
  if (old !== status) await env.DB.batch([
    ...(inGroup ? [] : [env.DB.prepare(`INSERT INTO notifications (user_id, text, link)
      SELECT g.leader_id, ?3 || ' a quitté ton groupe ' || g.name || ' (' || ?4 || ').', 'gn-' || ?1
      FROM larp_group_members m JOIN larp_groups g ON g.id = m.group_id WHERE m.larp_id = ?1 AND m.user_id = ?2 AND g.leader_id <> ?2`)
      .bind(Number(id), me.id, me.name, larp.name)]),
    status ? env.DB.prepare(`INSERT INTO larp_participants (larp_id, user_id, status) VALUES (?, ?, ?)
               ON CONFLICT(larp_id, user_id) DO UPDATE SET status = excluded.status, updated_at = datetime('now')`).bind(id, me.id, status)
      : env.DB.prepare('DELETE FROM larp_participants WHERE larp_id = ? AND user_id = ?').bind(id, me.id),
    inGroup ? env.DB.prepare(`INSERT INTO larp_group_members (larp_id, group_id, user_id)
               SELECT larp_id, id, ?1 FROM larp_groups WHERE larp_id = ?2 AND leader_id = ?1 LIMIT 1 ON CONFLICT(larp_id, user_id) DO NOTHING`).bind(me.id, Number(id))
      : env.DB.prepare('DELETE FROM larp_group_members WHERE larp_id = ? AND user_id = ?').bind(id, me.id),
    auditStmt(env, me.id, 'gn', id, `participation de ${me.name}`, LARP_STATUS_LABEL[old] || 'non', LARP_STATUS_LABEL[status] || 'non'),
    ...notify(env, me, larp.created_by, status ? `${me.name} participe à ${larp.name} (${LARP_STATUS_LABEL[status]}).` : `${me.name} ne participe plus à ${larp.name}.`, `gn-${id}`),
  ]);
  return json(await loadLarp(env, id));
}

// Covoiturage et matériel : chacun gère ses propres annonces ; un référent peut retirer n'importe laquelle.
const carpoolText = c => `${c.from_city}, ${c.seats} place${c.seats > 1 ? 's' : ''}${c.note ? ` (${c.note})` : ''}`;
const gearField = (kind, name) => `matériel ${kind === 'lend' ? 'prêté' : 'recherché'} par ${name}`;

async function addCarpool({ env, me, body, params: [id] }) {
  await checkLarp(env, Number(id));
  const c = cleanCarpool(body);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO carpools (larp_id, driver_id, from_city, seats, note) VALUES (?, ?, ?, ?, ?)').bind(id, me.id, c.from_city, c.seats, c.note),
    auditStmt(env, me.id, 'gn', id, `covoiturage de ${me.name}`, null, carpoolText(c)),
  ]);
  return json(await loadLarp(env, id), 201);
}

async function deleteCarpool({ env, me, params: [cid] }) {
  const c = await one(env, 'SELECT c.*, u.name AS driver FROM carpools c JOIN users u ON u.id = c.driver_id WHERE c.id = ?', cid);
  if (!c) return fail(404, 'Covoiturage introuvable.');
  if (c.driver_id !== me.id && !canEdit(me)) throw new Denied('Seul le conducteur peut retirer ce covoiturage.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM carpool_passengers WHERE carpool_id = ?').bind(cid),
    env.DB.prepare('DELETE FROM carpools WHERE id = ?').bind(cid),
    auditStmt(env, me.id, 'gn', c.larp_id, `covoiturage de ${c.driver}`, carpoolText(c), null),
  ]);
  return json(await loadLarp(env, c.larp_id));
}

async function setSeat({ env, me, body, params: [cid] }) {
  const c = await one(env, `SELECT c.larp_id, c.driver_id, c.seats, u.name AS driver, (SELECT count(*) FROM carpool_passengers p WHERE p.carpool_id = c.id) AS taken
    FROM carpools c JOIN users u ON u.id = c.driver_id WHERE c.id = ?`, cid);
  if (!c) return fail(404, 'Covoiturage introuvable.');
  if (c.driver_id === me.id) throw new Invalid('Tu conduis déjà cette voiture.');
  const field = `passagers de ${c.driver} (covoiturage)`;
  const inside = await one(env, 'SELECT 1 FROM carpool_passengers WHERE carpool_id = ? AND user_id = ?', cid, me.id);
  if (body.going && !inside) {
    if (c.taken >= c.seats) throw new Invalid('Plus de place dans cette voiture.');
    await env.DB.batch([env.DB.prepare('INSERT INTO carpool_passengers (carpool_id, user_id) VALUES (?, ?)').bind(cid, me.id),
      auditStmt(env, me.id, 'gn', c.larp_id, field, null, me.name)]);
  } else if (!body.going && inside) {
    await env.DB.batch([env.DB.prepare('DELETE FROM carpool_passengers WHERE carpool_id = ? AND user_id = ?').bind(cid, me.id),
      auditStmt(env, me.id, 'gn', c.larp_id, field, me.name, null)]);
  }
  return json(await loadLarp(env, c.larp_id));
}

async function addGear({ env, me, body, params: [id] }) {
  await checkLarp(env, Number(id));
  const g = cleanGear(body);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO gear_offers (larp_id, user_id, kind, description) VALUES (?, ?, ?, ?)').bind(id, me.id, g.kind, g.description),
    auditStmt(env, me.id, 'gn', id, gearField(g.kind, me.name), null, g.description),
  ]);
  return json(await loadLarp(env, id), 201);
}

async function deleteGear({ env, me, params: [gid] }) {
  const g = await one(env, 'SELECT g.*, u.name FROM gear_offers g JOIN users u ON u.id = g.user_id WHERE g.id = ?', gid);
  if (!g) return fail(404, 'Annonce introuvable.');
  if (g.user_id !== me.id && !canEdit(me)) throw new Denied('Seul son auteur peut retirer cette annonce.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM gear_offers WHERE id = ?').bind(gid),
    auditStmt(env, me.id, 'gn', g.larp_id, gearField(g.kind, g.name), g.description, null),
  ]);
  return json(await loadLarp(env, g.larp_id));
}

// ---------- groupes de GN ----------
// manage : créer, modifier, supprimer des groupes, placer n'importe qui ; join : choisir son propre groupe.
// Seuls les participants confirmés (et les noms saisis à la main) entrent dans un groupe.
// ponytail: pas de verrou d'édition sur les groupes, la dernière écriture gagne ; ajouter un verrou si des conflits apparaissent.
const GROUP_MODE_LABEL = { referent: 'référents seulement', join: 'chacun choisit son groupe', open: 'ouvert à tous' };

async function groupRights(env, me, larpId) {
  const l = await one(env, `SELECT group_mode, EXISTS (SELECT 1 FROM larp_participants WHERE larp_id = larps.id AND user_id = ? AND status = 'confirmed') AS mine
    FROM larps WHERE id = ?`, me.id, larpId);
  if (!l) throw new Invalid('GN inconnu.');
  return { manage: canEdit(me) || (l.group_mode === 'open' && !!l.mine), join: !!l.mine && l.group_mode !== 'referent', unconfirmed: !l.mine && l.group_mode !== 'referent' };
}
const requireManage = r => { if (!r.manage) throw new Denied('Seuls les référents peuvent organiser les groupes de ce GN.'); };
const groupOf = (env, larpId, gid) => one(env, 'SELECT g.*, coalesce(u.name, g.leader_name) AS leader FROM larp_groups g LEFT JOIN users u ON u.id = g.leader_id WHERE g.id = ? AND g.larp_id = ?', gid, larpId);
const isConfirmed = (env, larpId, uid) => one(env, "SELECT 1 FROM larp_participants WHERE larp_id = ? AND user_id = ? AND status = 'confirmed'", larpId, uid);
// Le chef membre du site est placé dans son groupe s'il a confirmé sa présence. Sans gid (création), le groupe est le dernier inséré.
const placeLeader = (env, larpId, gid, uid) => env.DB.prepare(`INSERT INTO larp_group_members (larp_id, group_id, user_id)
  SELECT ?1, coalesce(?2, (SELECT max(id) FROM larp_groups)), ?3 WHERE EXISTS (SELECT 1 FROM larp_participants WHERE larp_id = ?1 AND user_id = ?3 AND status = 'confirmed')
  ON CONFLICT(larp_id, user_id) DO UPDATE SET group_id = excluded.group_id`).bind(larpId, gid, uid);
const larpName = async (env, id) => (await one(env, 'SELECT name FROM larps WHERE id = ?', id))?.name;

async function setGroupMode({ env, me, body, params: [id] }) {
  requireEdit(me);
  if (!GROUP_MODES.includes(body.mode)) throw new Invalid('Mode inconnu.');
  const old = await one(env, 'SELECT group_mode FROM larps WHERE id = ?', id);
  if (!old) return fail(404, 'GN introuvable.');
  if (old.group_mode !== body.mode) await env.DB.batch([
    env.DB.prepare('UPDATE larps SET group_mode = ? WHERE id = ?').bind(body.mode, id),
    auditStmt(env, me.id, 'gn', id, 'groupes', GROUP_MODE_LABEL[old.group_mode], GROUP_MODE_LABEL[body.mode]),
  ]);
  return json({ ok: true });
}

async function saveGroup({ env, me, body, params: [id, gid] }) {
  const larpId = Number(id);
  requireManage(await groupRights(env, me, larpId));
  const g = cleanGroup(body);
  const user = g.leader_id && await one(env, 'SELECT name FROM users WHERE id = ?', g.leader_id);
  if (g.leader_id && !user) throw new Invalid('Chef de groupe inconnu.');
  const leader = user ? user.name : g.leader_name;
  const old = gid ? await groupOf(env, larpId, gid) : null;
  if (gid && !old) return fail(404, 'Groupe introuvable.');
  const st = old ? [
    env.DB.prepare('UPDATE larp_groups SET name = ?, description = ?, leader_id = ?, leader_name = ? WHERE id = ?').bind(g.name, g.description, g.leader_id, g.leader_name, gid),
    ...(old.name !== g.name ? [auditStmt(env, me.id, 'gn', larpId, 'groupe renommé', old.name, g.name)] : []),
  ] : [
    env.DB.prepare('INSERT INTO larp_groups (larp_id, name, description, leader_id, leader_name) VALUES (?, ?, ?, ?, ?)').bind(larpId, g.name, g.description, g.leader_id, g.leader_name),
    auditStmt(env, me.id, 'gn', larpId, 'groupe créé', null, g.name),
  ];
  for (const [label, before, after] of [['chef', old?.leader || null, leader || null], ['description', old?.description || null, g.description || null]])
    if (before !== after) st.push(auditStmt(env, me.id, 'gn', larpId, `${label} du groupe ${g.name}`, before, after));
  if (g.leader_id && g.leader_id !== old?.leader_id) st.push(placeLeader(env, larpId, gid ?? null, g.leader_id));
  if (g.leader_id !== (old?.leader_id ?? null)) {
    const ln = await larpName(env, larpId);
    st.push(...notify(env, me, g.leader_id, `${me.name} t’a nommé chef du groupe ${g.name} (${ln}).`, `gn-${larpId}`),
      ...notify(env, me, old?.leader_id, `${me.name} t’a retiré la direction du groupe ${old?.name} (${ln}).`, `gn-${larpId}`));
  }
  await env.DB.batch(st);
  return json({ ok: true }, gid ? 200 : 201);
}

async function deleteGroup({ env, me, params: [id, gid] }) {
  const larpId = Number(id);
  requireManage(await groupRights(env, me, larpId));
  const old = await groupOf(env, larpId, gid);
  if (!old) return fail(404, 'Groupe introuvable.');
  await env.DB.batch([
    // Membres et chef prévenus avant la suppression.
    env.DB.prepare(`INSERT INTO notifications (user_id, text, link)
      SELECT user_id, ?2, ?3 FROM larp_group_members WHERE group_id = ?1 AND user_id IS NOT NULL AND user_id <> ?4
      UNION SELECT leader_id, ?2, ?3 FROM larp_groups WHERE id = ?1 AND leader_id IS NOT NULL AND leader_id <> ?4`)
      .bind(Number(gid), `${me.name} a supprimé le groupe ${old.name} (${await larpName(env, larpId)}).`, `gn-${larpId}`, me.id),
    env.DB.prepare('DELETE FROM larp_group_members WHERE group_id = ?').bind(gid),
    env.DB.prepare('DELETE FROM larp_groups WHERE id = ?').bind(gid),
    auditStmt(env, me.id, 'gn', larpId, 'groupe supprimé', old.name, null),
  ]);
  return json({ ok: true });
}

// Place une personne (user_id) ou une saisie manuelle (entry_id) dans un groupe ; group_id vide = hors groupe.
async function placePerson({ env, me, body, params: [id] }) {
  const larpId = Number(id), r = await groupRights(env, me, larpId);
  const gid = body.group_id ? Number(body.group_id) : null;
  const to = gid ? await groupOf(env, larpId, gid) : null;
  if (gid && !to) throw new Invalid('Groupe inconnu.');
  if (body.entry_id) {
    requireManage(r);
    const e = await one(env, 'SELECT m.id, m.name, g.name AS grp FROM larp_group_members m JOIN larp_groups g ON g.id = m.group_id WHERE m.id = ? AND m.larp_id = ? AND m.user_id IS NULL', body.entry_id, larpId);
    if (!e) return fail(404, 'Personne introuvable.');
    await env.DB.batch([
      gid ? env.DB.prepare('UPDATE larp_group_members SET group_id = ? WHERE id = ?').bind(gid, e.id) : env.DB.prepare('DELETE FROM larp_group_members WHERE id = ?').bind(e.id),
      auditStmt(env, me.id, 'gn', larpId, `groupe de ${e.name}`, e.grp, to?.name ?? null),
    ]);
    return json({ ok: true });
  }
  const uid = String(body.user_id || '');
  if (uid === me.id ? !(r.join || r.manage) : !r.manage) throw new Denied(uid !== me.id ? 'Seuls les référents peuvent placer les autres participants.'
    : r.unconfirmed ? 'Confirme ta présence à ce GN pour rejoindre un groupe.' : 'Les groupes de ce GN sont attribués par les référents.');
  const u = await one(env, 'SELECT name FROM users WHERE id = ?', uid);
  if (!u || !(await isConfirmed(env, larpId, uid))) throw new Invalid('Seuls les participants qui ont confirmé leur présence peuvent être placés dans un groupe.');
  const from = await one(env, 'SELECT g.name, g.leader_id FROM larp_group_members m JOIN larp_groups g ON g.id = m.group_id WHERE m.larp_id = ? AND m.user_id = ?', larpId, uid);
  if ((from?.name ?? null) === (to?.name ?? null)) return json({ ok: true });
  const ln = await larpName(env, larpId), link = `gn-${larpId}`;
  await env.DB.batch([
    ...notify(env, me, uid, to ? `${me.name} t’a placé dans le groupe ${to.name} (${ln}).` : `${me.name} t’a retiré du groupe ${from.name} (${ln}).`, link),
    ...(to?.leader_id !== uid ? notify(env, me, to?.leader_id, `${u.name} a rejoint ton groupe ${to?.name} (${ln}).`, link) : []),
    ...(from?.leader_id !== uid ? notify(env, me, from?.leader_id, `${u.name} a quitté ton groupe ${from?.name} (${ln}).`, link) : []),
    gid ? env.DB.prepare(`INSERT INTO larp_group_members (larp_id, group_id, user_id) VALUES (?, ?, ?)
            ON CONFLICT(larp_id, user_id) DO UPDATE SET group_id = excluded.group_id`).bind(larpId, gid, uid)
      : env.DB.prepare('DELETE FROM larp_group_members WHERE larp_id = ? AND user_id = ?').bind(larpId, uid),
    auditStmt(env, me.id, 'gn', larpId, `groupe de ${u.name}`, from?.name ?? null, to?.name ?? null),
  ]);
  return json({ ok: true });
}

// Personne saisie à la main (hors site), directement dans un groupe.
async function addGroupPerson({ env, me, body, params: [id, gid] }) {
  const larpId = Number(id);
  requireManage(await groupRights(env, me, larpId));
  const g = await groupOf(env, larpId, gid);
  if (!g) return fail(404, 'Groupe introuvable.');
  const name = String(body.name ?? '').trim().slice(0, 80);
  if (!name) throw new Invalid('Indique un nom.');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO larp_group_members (larp_id, group_id, name) VALUES (?, ?, ?)').bind(larpId, gid, name),
    auditStmt(env, me.id, 'gn', larpId, `groupe de ${name}`, null, g.name),
  ]);
  return json({ ok: true }, 201);
}

// ---------- lieux ----------
// Géocodage par Nominatim (OpenStreetMap), une fois à l'enregistrement. Échec → lieu sans carte, jamais d'erreur.
async function geocode(address) {
  if (!address) return [null, null];
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(address),
      { headers: { 'user-agent': 'salle-d-armes/1.0 (association GN)', 'accept-language': 'fr' } });
    const [hit] = r.ok ? await r.json() : [];
    return hit ? [Number(hit.lat), Number(hit.lon)] : [null, null];
  } catch { return [null, null]; }
}

async function listPlaces({ env }) {
  return json(await all(env, 'SELECT id, name, address, info, lat, lon FROM places ORDER BY name'));
}

async function savePlace({ env, me, body, params: [id], url, bg }) {
  requireEdit(me);
  const p = cleanPlace(body);
  const old = id ? await one(env, 'SELECT * FROM places WHERE id = ?', id) : null;
  if (id && !old) return fail(404, 'Lieu introuvable.');
  const unlock = old && await checkLock(env, 'place', id, body.lock_token);
  if (await one(env, 'SELECT 1 FROM places WHERE name = ? AND id IS NOT ?', p.name, id ?? null)) throw new Invalid('Ce lieu existe déjà.');
  const [lat, lon] = old && old.address === p.address ? [old.lat, old.lon] : await geocode(p.address);
  const st = [];
  if (old) {
    st.push(env.DB.prepare('UPDATE places SET name = ?, address = ?, info = ?, lat = ?, lon = ? WHERE id = ?').bind(p.name, p.address, p.info, lat, lon, id));
    for (const [k, label] of [['name', 'nom'], ['address', 'adresse'], ['info', 'informations']])
      if (old[k] !== p[k]) st.push(auditStmt(env, me.id, 'lieu', id, label, old[k], p[k]));
    // Les évènements désignent le lieu par son nom : un renommage les suit.
    if (old.name !== p.name) st.push(
      env.DB.prepare('UPDATE trainings SET place = ?, gcal_dirty = gcal_dirty + 1 WHERE place = ?').bind(p.name, old.name),
      env.DB.prepare('UPDATE larps SET place = ? WHERE place = ?').bind(p.name, old.name));
    st.push(unlock);
  } else st.push(
    env.DB.prepare('INSERT INTO places (name, address, info, lat, lon) VALUES (?, ?, ?, ?, ?)').bind(p.name, p.address, p.info, lat, lon),
    auditNew(env, me.id, 'lieu', 'places', p.name));
  // Deux créations simultanées du même nom : la contrainte UNIQUE tranche, la seconde reçoit un message clair.
  await env.DB.batch(st).catch(e => { throw /UNIQUE/.test(e.message) ? new Invalid('Ce lieu existe déjà.') : e; });
  bgCal(bg, env, url.origin);
  return listPlaces({ env });
}

async function deletePlace({ env, me, params: [id] }) {
  requireEdit(me);
  const old = await one(env, 'SELECT name FROM places WHERE id = ?', id);
  if (!old) return fail(404, 'Lieu introuvable.');
  const unlock = await checkFree(env, me, 'place', id);
  await env.DB.batch([env.DB.prepare('DELETE FROM places WHERE id = ?').bind(id),
    unlock,
    auditStmt(env, me.id, 'lieu', id, 'suppression', old.name, null)]);
  return listPlaces({ env });
}

// ---------- journal global ----------
async function history({ env, me, url }) {
  requireEdit(me);
  const type = url.searchParams.get('type') || null;
  // Jours en heure locale du navigateur (décalage en minutes).
  // ponytail: décalage du jour consulté appliqué à toutes les dates, ±1 h sur les jours de l'autre saison (heure d'été/hiver) près de minuit.
  const tz = Math.max(-840, Math.min(840, Number(url.searchParams.get('tz')) || 0)) + ' minutes';
  const days = (await all(env, 'SELECT DISTINCT date(at, ?2) AS d FROM audit_log WHERE ?1 IS NULL OR object_type = ?1 ORDER BY d DESC', type, tz)).map(r => r.d);
  const day = days.includes(url.searchParams.get('day')) ? url.searchParams.get('day') : days[0] ?? null;
  const results = await all(env, `SELECT a.at, a.object_type, a.object_id, a.field, a.before, a.after, u.name AS actor,
       CASE WHEN a.object_type IN ('entraînement', 'avis') THEN (SELECT title || ' · ' || date FROM trainings WHERE id = a.object_id)
            WHEN a.object_type = 'profil' THEN (SELECT name FROM users WHERE id = a.object_id)
            WHEN a.object_type = 'exercice' THEN (SELECT title FROM exercises WHERE id = a.object_id)
            WHEN a.object_type = 'arme' THEN (SELECT name FROM weapons WHERE id = a.object_id)
            WHEN a.object_type = 'gn' THEN (SELECT name FROM larps WHERE id = a.object_id)
            -- L'id d'un lieu supprimé peut resservir : pas de nom sur les lignes antérieures à la suppression.
            WHEN a.object_type = 'lieu' THEN (SELECT name FROM places WHERE id = a.object_id AND NOT EXISTS (
              SELECT 1 FROM audit_log d WHERE d.object_type = 'lieu' AND d.object_id = a.object_id AND d.field = 'suppression' AND d.id >= a.id))
            WHEN a.object_type = 'réglage' THEN 'Bot Discord' END AS label, a.comment
     FROM audit_log a JOIN users u ON u.id = a.actor_id
     WHERE (?1 IS NULL OR a.object_type = ?1) AND date(a.at, ?2) = ?3 ORDER BY a.id DESC`, type, tz, day);
  return json({ days, day, rows: results });
}

const ROUTES = [
  ['GET', /^\/me$/, ({ me }) => json(me)],
  ['GET', /^\/notifications$/, listNotifications],
  ['POST', /^\/notifications(?:\/(\d+))?\/read$/, readNotifications],
  ['GET', /^\/users$/, listUsers],
  ['PUT', /^\/users\/([\w-]+)\/role$/, setRole],
  ['GET', /^\/discord\/channel$/, getDiscordChannel],
  ['PUT', /^\/discord\/channel$/, setDiscordChannel],
  ['GET', /^\/calendar$/, getCalendar],
  ['POST', /^\/calendar\/sync$/, runCalendarSync],
  ['GET', /^\/profiles\/([\w-]+)$/, getProfile],
  ['PUT', /^\/users\/([\w-]+)\/level$/, setLevel],
  ['PUT', /^\/users\/([\w-]+)\/masteries\/(\d+)$/, setMastery],
  ['GET', /^\/tags$/, listTags],
  ['POST', /^\/locks\/(training|larp|exercise|place)\/(\d+)$/, takeLock],
  ['DELETE', /^\/locks\/(training|larp|exercise|place)\/(\d+)$/, dropLock],
  ['GET', /^\/larps$/, listLarps],
  ['POST', /^\/larps$/, createLarp],
  ['GET', /^\/larps\/(\d+)$/, getLarp],
  ['PUT', /^\/larps\/(\d+)$/, updateLarp],
  ['PUT', /^\/larps\/(\d+)\/participation$/, setParticipation],
  ['POST', /^\/larps\/(\d+)\/carpools$/, addCarpool],
  ['DELETE', /^\/carpools\/(\d+)$/, deleteCarpool],
  ['POST', /^\/carpools\/(\d+)\/seat$/, setSeat],
  ['POST', /^\/larps\/(\d+)\/gear$/, addGear],
  ['DELETE', /^\/gear\/(\d+)$/, deleteGear],
  ['PUT', /^\/larps\/(\d+)\/group-mode$/, setGroupMode],
  ['POST', /^\/larps\/(\d+)\/groups$/, saveGroup],
  ['PUT', /^\/larps\/(\d+)\/groups\/(\d+)$/, saveGroup],
  ['DELETE', /^\/larps\/(\d+)\/groups\/(\d+)$/, deleteGroup],
  ['POST', /^\/larps\/(\d+)\/groups\/(\d+)\/people$/, addGroupPerson],
  ['PUT', /^\/larps\/(\d+)\/placement$/, placePerson],
  ['GET', /^\/places$/, listPlaces],
  ['POST', /^\/places$/, savePlace],
  ['PUT', /^\/places\/(\d+)$/, savePlace],
  ['DELETE', /^\/places\/(\d+)$/, deletePlace],
  ['GET', /^\/weapons$/, listWeapons],
  ['POST', /^\/weapons$/, addWeapon],
  ['PUT', /^\/weapons\/(\d+)$/, renameWeapon],
  ['GET', /^\/(trainings|larps)\/(\d+)\/ics$/, getIcs],
  ['GET', /^\/trainings$/, listTrainings],
  ['POST', /^\/trainings$/, createTraining],
  ['GET', /^\/trainings\/(\d+)$/, getTraining],
  ['PUT', /^\/trainings\/(\d+)$/, updateTraining],
  ['DELETE', /^\/trainings\/(\d+)$/, deleteTraining],
  ['POST', /^\/trainings\/(\d+)\/registration$/, register],
  ['POST', /^\/trainings\/(\d+)\/feedback$/, postFeedback],
  ['PUT', /^\/feedback\/(\d+)$/, editFeedback],
  ['PUT', /^\/users\/([\w-]+)\/feedback-dm$/, setFeedbackDm],
  ['POST', /^\/series$/, createSeries],
  ['GET', /^\/history$/, history],
  ['GET', /^\/images\/([0-9a-f-]{36})$/, getImage],
  ['GET', /^\/exercises$/, listExercises],
  ['POST', /^\/exercises$/, createExercise],
  ['GET', /^\/exercises\/(\d+)$/, getExercise],
  ['PUT', /^\/exercises\/(\d+)$/, updateExercise],
  ['DELETE', /^\/exercises\/(\d+)$/, deleteExercise],
  ['POST', /^\/exercises\/(\d+)\/status$/, setExerciseStatus],
];
