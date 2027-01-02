// Fonctions pures partagées par l'API (testées dans test/lib.test.js).

export class Invalid extends Error {}

export const ROLES = ['member', 'referent', 'admin'];
export const canEdit = u => u?.role === 'referent' || u?.role === 'admin';

// ---------- session signée : "<uid>.<expiration ms>.<hmac>" ----------
const enc = new TextEncoder();
export const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

export function sameString(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

export const SESSION_DAYS = 30;

export async function signSession(secret, uid, now = Date.now()) {
  if (!secret) throw new Error('SESSION_SECRET manquant');
  const payload = `${uid}.${now + SESSION_DAYS * 864e5}`;
  return `${payload}.${await hmac(secret, payload)}`;
}

export async function verifySession(secret, token, now = Date.now()) {
  if (!secret || !token) return null;
  const i = token.lastIndexOf('.');
  const payload = token.slice(0, i), sig = token.slice(i + 1);
  const j = payload.lastIndexOf('.');
  const uid = payload.slice(0, j), exp = Number(payload.slice(j + 1));
  if (i < 0 || j < 1 || !(exp > now)) return null;
  return sameString(sig, await hmac(secret, payload)) ? uid : null;
}

// ---------- validation des saisies ----------
const str = (v, max) => String(v ?? '').trim().slice(0, max);
// 'AAAA-MM-JJ' d'un jour qui existe : Date.parse accepte le 31 février et le reporte en mars.
export const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function cleanTraining(b = {}) {
  const t = {
    title: str(b.title, 120),
    theme: str(b.theme, 80),
    description: str(b.description, 5000),
    date: str(b.date, 10),
    start_time: str(b.start_time, 5),
    end_time: str(b.end_time, 5),
    place: str(b.place, 160),
    level: cleanLevel(b.level),
    gear: str(b.gear, 1000),
    larp_id: posInt(b.larp_id),
    ...coords(b),
  };
  if (!t.title) throw new Invalid('Le titre est obligatoire.');
  if (!isDate(t.date)) throw new Invalid('Date invalide.');
  if (!TIME.test(t.start_time) || !TIME.test(t.end_time)) throw new Invalid('Heure invalide.');
  if (t.end_time <= t.start_time) throw new Invalid('La fin doit être après le début.');
  return t;
}

// Coordonnées d'un lieu : les deux valides, sinon aucune.
export function coords(b = {}) {
  const lat = b.lat === '' || b.lat == null ? NaN : Number(b.lat), lon = b.lon === '' || b.lon == null ? NaN : Number(b.lon);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : { lat: null, lon: null };
}
const posInt = v => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

export function cleanProgram(items) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 50)
    .map(i => ({
      minutes: Math.min(600, Math.max(0, Math.round(Number(i?.minutes) || 0))),
      label: str(i?.label, 200), note: str(i?.note, 500), exercise_id: posInt(i?.exercise_id),
    }))
    .filter(i => i.label);
}

// Texte lisible d'un programme, pour le journal.
export const programText = items => items
  .map(i => `${i.minutes} min ${i.label}${i.exercise_id ? ` [fiche ${i.exercise_id}]` : ''}${i.note ? ` (${i.note})` : ''}`).join(' · ');

// ---------- exercices ----------
const list = (v, max) => [...new Set(String(v ?? '').split(',').map(s => s.trim()).filter(Boolean))].join(', ').slice(0, max);

export const KINDS = ['exercise', 'game', 'reference'];

export function cleanExercise(b = {}) {
  const e = {
    kind: b.kind ?? 'exercise',
    title: str(b.title, 120),
    weapons: list(b.weapons, 200),
    level: cleanLevel(b.level),
    minutes: b.minutes === '' || b.minutes == null ? null : Number(b.minutes),
    participants: str(b.participants, 40),
    tags: list(b.tags, 200),
  };
  if (!KINDS.includes(e.kind)) throw new Invalid('Type de fiche inconnu.');
  if (!e.title) throw new Invalid('Le titre est obligatoire.');
  if (e.minutes !== null && !(Number.isInteger(e.minutes) && e.minutes >= 0 && e.minutes <= 600)) throw new Invalid('Durée invalide.');
  if (e.kind === 'reference') Object.assign(e, { minutes: null, participants: '' });   // sans objet pour une référence
  return e;
}

// Id d'une vidéo YouTube à partir d'un lien (watch, youtu.be, shorts, embed) ou de l'id seul.
export function youtubeId(url) {
  const s = String(url ?? '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  let u;
  try { u = new URL(s); } catch { return null; }
  const host = u.hostname.replace(/^(www|m)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com')
    id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/) || [])[1];
  return /^[\w-]{11}$/.test(id || '') ? id : null;
}

export const IMAGE_ID = /^[0-9a-f-]{36}$/;

export function cleanBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  return blocks.slice(0, 100).map(b => {
    if (b?.type === 'text') {
      const content = String(b.content ?? '').trim().slice(0, 20000);
      return content ? { type: 'text', content } : null;
    }
    if (b?.type === 'image') {
      if (!IMAGE_ID.test(String(b.content))) throw new Invalid('Image invalide.');
      return { type: 'image', content: String(b.content) };
    }
    if (b?.type === 'video') {
      const id = youtubeId(b.content);
      if (!id) throw new Invalid('Lien YouTube non reconnu.');
      return { type: 'video', content: id };
    }
    throw new Invalid('Type de bloc inconnu.');
  }).filter(Boolean);
}

// Résumé lisible du contenu d'une fiche, pour le journal.
export const blocksText = blocks => blocks.map(b =>
  b.type === 'text' ? `texte « ${b.content.replace(/\s+/g, ' ').slice(0, 60)}${b.content.length > 60 ? '…' : ''} »`
    : b.type === 'image' ? `image ${b.content.slice(0, 8)}` : `vidéo ${b.content}`).join(' · ');

// Champs modifiés entre deux versions : [[champ, avant, après], ...]
export function diff(before, after, fields) {
  return fields
    .filter(f => String(before?.[f] ?? '') !== String(after?.[f] ?? ''))
    .map(f => [f, before?.[f] ?? null, after?.[f] ?? null]);
}

// ---------- GN ----------
export const LARP_STATUS = ['interested', 'registered', 'confirmed'];

export function cleanLarp(b = {}) {
  const l = {
    name: str(b.name, 120),
    start_date: str(b.start_date, 10),
    end_date: str(b.end_date, 10) || str(b.start_date, 10),
    place: str(b.place, 160),
    url: str(b.url, 300),
    description: str(b.description, 5000),
    tags: list(b.tags, 200),
    ...coords(b),
  };
  if (!l.name) throw new Invalid('Le nom du GN est obligatoire.');
  if (!isDate(l.start_date) || !isDate(l.end_date)) throw new Invalid('Dates invalides.');
  if (l.end_date < l.start_date) throw new Invalid('La fin doit être après le début.');
  if (l.url && !/^https?:\/\/[^\s]+$/.test(l.url)) throw new Invalid('Le lien doit commencer par http:// ou https://.');
  return l;
}

export function cleanCarpool(b = {}) {
  const c = { from_city: str(b.from_city, 80), seats: Number(b.seats), note: str(b.note, 200) };
  if (!c.from_city) throw new Invalid('Ville de départ obligatoire.');
  if (!(Number.isInteger(c.seats) && c.seats >= 1 && c.seats <= 8)) throw new Invalid('Entre 1 et 8 places.');
  return c;
}

export function cleanGear(b = {}) {
  const g = { kind: b.kind, description: str(b.description, 200) };
  if (!['lend', 'need'].includes(g.kind)) throw new Invalid('Type inconnu.');
  if (!g.description) throw new Invalid('Décris le matériel.');
  return g;
}

export const GROUP_MODES = ['referent', 'join', 'open'];

// Chef : un membre du site (leader_id) ou un nom libre (leader_name), jamais les deux.
export function cleanGroup(b = {}) {
  const leader_id = str(b.leader_id, 40) || null;
  const g = { name: str(b.name, 80), description: str(b.description, 1000), leader_id, leader_name: leader_id ? '' : str(b.leader_name, 80) };
  if (!g.name) throw new Invalid('Le nom du groupe est obligatoire.');
  return g;
}

// ---------- lieux ----------
export function cleanPlace(b = {}) {
  const p = { name: str(b.name, 160), address: str(b.address, 300), info: str(b.info, 1000) };
  if (!p.name) throw new Invalid('Le nom du lieu est obligatoire.');
  return p;
}

// ---------- niveaux et maîtrises ----------
export const MASTERY_MIN_LEVEL = 3;

export function cleanLevel(v) {
  if (v === null || v === '' || v === undefined) return null;
  const n = Number(v);
  if (!(Number.isInteger(n) && n >= 1 && n <= 5)) throw new Invalid('Niveau entre 1 et 5.');
  return n;
}

// Palier de maîtrise : 0 (aucune) à 3 (maître). Une maîtrise exige le niveau global 3.
export function cleanTier(v, level) {
  const n = Number(v);
  if (!(Number.isInteger(n) && n >= 0 && n <= 3)) throw new Invalid('Palier de maîtrise invalide.');
  if (n > 0 && !(level >= MASTERY_MIN_LEVEL)) throw new Invalid(`Les maîtrises d’arme se débloquent au niveau ${MASTERY_MIN_LEVEL}.`);
  return n;
}

export const cleanComment = v => str(v, 500) || null;

// ---------- dates (heure de Paris) ----------
// Date du jour à Paris, décalée de offset jours : 'YYYY-MM-DD'.
export function parisDate(offset = 0, now = new Date()) {
  const d = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(now) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
// Dernière date à annoncer sur Discord : une séance est annoncée le mercredi soir qui la précède (toujours avant le jour même).
// 17 h UTC = passage du cron (cron/wrangler.toml). Renvoie le mercredi qui suit le dernier mercredi soir passé.
export function announceUntil(now = new Date()) {
  const d = new Date(now.getTime() - 17 * 3600e3);
  d.setUTCDate(d.getUTCDate() + 7 - (d.getUTCDay() + 4) % 7);
  return d.toISOString().slice(0, 10);
}
export const frDate = date =>
  new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));

// ---------- Discord ----------
const hexBytes = hex => new Uint8Array((String(hex).match(/../g) || []).map(h => parseInt(h, 16)));

// Vérifie la signature Ed25519 d'une requête d'interaction Discord.
export async function verifyDiscord(publicKeyHex, signatureHex, timestamp, body) {
  if (!publicKeyHex || !/^[0-9a-f]{128}$/i.test(signatureHex || '') || !timestamp) return false;
  try {
    const key = await crypto.subtle.importKey('raw', hexBytes(publicKeyHex), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, hexBytes(signatureHex), enc.encode(timestamp + body));
  } catch { return false; }
}

export const trainingUrl = (origin, id) => `${origin}/#entrainement-${id}`;
export const leadsLine = t => `Référents : ${t.leads?.length ? t.leads.map(l => l.name).join(', ') : 'à définir'}`;

// Message du bot pour un entraînement : embed + boutons d'inscription.
export function discordMessage(t, registrants, origin) {
  const url = trainingUrl(origin, t.id);
  const lines = [`**${frDate(t.date)}**, ${t.start_time} – ${t.end_time}${t.place ? ` · ${t.place}` : ''}`];
  const sub = [t.theme, t.level && `niveau ${t.level} conseillé`].filter(Boolean).join(' · ');
  if (sub) lines.push(sub);
  lines.push(leadsLine(t));
  const names = registrants.map(r => r.name);
  let shown = names.slice(0, 40).join(', ') + (names.length > 40 ? ` et ${names.length - 40} autres` : '');
  if (shown.length > 1024) shown = shown.slice(0, 1020) + '…';
  return {
    content: '',
    embeds: [{
      title: ((t.cancelled ? 'ANNULÉ — ' : '') + t.title).slice(0, 256), url,
      color: t.cancelled ? 0x6b6257 : 0x23408e,
      description: lines.join('\n'),
      fields: [{ name: `Inscrits (${names.length})`, value: shown || 'Personne pour l’instant.' }],
    }],
    components: t.cancelled ? [] : [{
      type: 1, components: [
        { type: 2, style: 3, label: 'Je viens', custom_id: `join:${t.id}` },
        { type: 2, style: 2, label: 'Je ne viens plus', custom_id: `leave:${t.id}` },
        { type: 2, style: 5, label: 'Voir la fiche', url },
      ],
    }],
    allowed_mentions: { parse: [] },
  };
}

// ---------- avis sur un entraînement ----------
export const FEEDBACK_DAYS = 7, FEEDBACK_MAX = 2000, FEEDBACK_HOUR = 21;

export function cleanFeedback(v) {
  const s = str(v, FEEDBACK_MAX);
  if (!s) throw new Invalid('Ton message est vide.');
  return s;
}
// Un nouvel avis se donne du jour de la séance jusqu'à 7 jours après ; un fil ouvert reste ouvert ensuite.
export const feedbackOpen = (date, now = new Date()) => date <= parisDate(0, now) && date >= parisDate(-FEEDBACK_DAYS, now);
// Le cron passe à 19 h et 20 h UTC : seul le passage d'après 21 h à Paris envoie (heure d'été comme d'hiver).
export const feedbackTime = (now = new Date()) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(now)) >= FEEDBACK_HOUR;

// MP du soir : demande d'avis avec le bouton qui ouvre le formulaire Discord.
export const feedbackRequest = (t, origin) => ({
  content: `🗡️ **Merci de ta présence à l’entraînement d’aujourd’hui !**\n*${t.title} — ${frDate(t.date)}*\n\n`
    + 'Comment ça s’est passé pour toi ? Ce qui t’a plu, ce qui t’a manqué, un exercice trop dur ou trop facile, une idée pour la prochaine fois…\n'
    + `Ton retour n’est lu que par les référents. Tu as ${FEEDBACK_DAYS} jours pour le donner, ici ou sur la fiche : ${trainingUrl(origin, t.id)}`,
  components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Donner mon avis', custom_id: `fb:${t.id}` }] }],
  allowed_mentions: { parse: [] },
});

// Formulaire Discord (modal) de saisie d'un message du fil.
export const feedbackModal = (t, reply = false) => ({
  type: 9,
  data: {
    custom_id: `fbm:${t.id}`, title: ((reply ? 'Répondre' : 'Ton avis') + ' — ' + t.title).slice(0, 45),
    components: [{ type: 1, components: [{ type: 4, custom_id: 'text', style: 2, label: reply ? 'Ta réponse' : 'Ton retour sur l’entraînement',
      min_length: 1, max_length: FEEDBACK_MAX, required: true }] }],
  },
});

// ---------- séries ----------
export const MAX_SERIES = 60;

// Dates d'une série entre from et to inclus. weekday : 0 = lundi … 6 = dimanche.
export function seriesDates(from, to, weekday) {
  if (!isDate(from) || !isDate(to)) throw new Invalid('Dates de série invalides.');
  if (!(Number.isInteger(weekday) && weekday >= 0 && weekday <= 6)) throw new Invalid('Jour de la semaine invalide.');
  if (to < from) throw new Invalid('La date de fin doit être après la date de début.');
  const d = new Date(from + 'T00:00:00Z'), end = new Date(to + 'T00:00:00Z'), out = [];
  while (d <= end) {
    if ((d.getUTCDay() + 6) % 7 === weekday) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  if (out.length > MAX_SERIES) throw new Invalid(`Une série est limitée à ${MAX_SERIES} séances.`);
  return out;
}
