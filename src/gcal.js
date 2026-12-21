// Google Agenda de l'association : le site y pousse ses séances (sens unique, le site fait foi).
// Compte de service Google avec lequel l'agenda est partagé (« Modifier les événements »).
// Secrets : GOOGLE_SERVICE_ACCOUNT (fichier JSON de la clé, en entier), GOOGLE_CALENDAR_ID.

const b64url = s => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = buf => String.fromCharCode(...new Uint8Array(buf));

// Jeton d'accès OAuth du compte de service (JWT signé RS256), gardé tant qu'il est valable.
let cached = null;
export async function googleToken(serviceAccountJson, now = Date.now()) {
  if (cached?.json === serviceAccountJson && cached.exp > now + 60_000) return cached.token;
  const sa = JSON.parse(serviceAccountJson);
  const iat = Math.floor(now / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/calendar.events',
    aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600,
  }))}`;
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(bytes(sig))}` }),
  });
  if (!r.ok) throw new Error(`Google jeton : ${r.status} ${await r.text()}`);
  const { access_token, expires_in } = await r.json();
  cached = { json: serviceAccountJson, token: access_token, exp: now + expires_in * 1000 };
  return access_token;
}

// Id d'évènement Google fixe pour une séance (base32hex : 0-9 et a-v). Les ids de séance ne sont jamais réutilisés.
export const gcalId = id => `salledarmes${id}`;

export function gcalEvent(t, origin) {
  const url = `${origin}/#entrainement-${t.id}`;
  const lines = [t.theme, t.level && `Niveau ${t.level} conseillé`,
    `Référents : ${t.leads?.length ? t.leads.map(l => l.name).join(', ') : 'à définir'}`,
    t.larp_name && `Préparation de ${t.larp_name}`, `Fiche et inscription : ${url}`].filter(Boolean);
  return {
    summary: (t.cancelled ? 'ANNULÉ — ' : '') + t.title,
    description: lines.join('\n'),
    location: t.place || '',
    start: { dateTime: `${t.date}T${t.start_time}:00`, timeZone: 'Europe/Paris' },
    end: { dateTime: `${t.date}T${t.end_time}:00`, timeZone: 'Europe/Paris' },
    status: 'confirmed',   // rétablit un évènement supprimé à la main dans Google
    source: { title: 'La Salle d’Armes', url },
  };
}

const calUrl = env => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(env.GOOGLE_CALENDAR_ID)}/events`;
const call = async (env, method, path, body) => fetch(calUrl(env) + path, {
  method, headers: { authorization: 'Bearer ' + await googleToken(env.GOOGLE_SERVICE_ACCOUNT), 'content-type': 'application/json' },
  body: body && JSON.stringify(body),
});

// Crée ou met à jour l'évènement de la séance.
export async function pushEvent(env, t, origin) {
  const ev = gcalEvent(t, origin);
  let r = await call(env, 'PUT', '/' + gcalId(t.id), ev);
  if (r.status === 404) r = await call(env, 'POST', '', { id: gcalId(t.id), ...ev });
  if (!r.ok) throw new Error(`Google ${t.id} : ${r.status} ${await r.text()}`);
}

// Séance supprimée du site : l'évènement disparaît de l'agenda (déjà absent : rien à faire).
export async function dropEvent(env, id) {
  const r = await call(env, 'DELETE', '/' + gcalId(id));
  if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Google suppression ${id} : ${r.status} ${await r.text()}`);
}

export const gcalReady = env => !!(env.GOOGLE_SERVICE_ACCOUNT && env.GOOGLE_CALENDAR_ID);
