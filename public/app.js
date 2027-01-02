// La Salle d'Armes — front sans framework.
// Vues : #planning, #entrainement-<id>, #exercices (bibliothèque), #exercice-<id>, #gn, #gn-<id>, #niveaux, #profil, #membres, #membre-<id>, #administration, #historique.
import { md, foldBlocks, esc } from './md.js';
const $ = s => document.querySelector(s);
const main = $('#main'), sheet = $('#sheet');

let me = null, users = null, cur = null, prog = [], histType = '', histDay = '';
let exercises = null, exFilter = { q: '', w: '', l: '', k: 'exercise' }, curEx = null, blocks = [], exCats = [];
let larps = [], curLarp = null, places = null;

// ---------- dates (heure locale) ----------
const DAY = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const MONTH = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const firstOfMonth = d => new Date(d.getFullYear(), d.getMonth(), 1);
const longDate = s => { const d = parse(s); return `${DAY[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTH[d.getMonth()]}`; };
function dateRange(a, b) {
  const x = parse(a), y = parse(b), ym = d => `${MONTH[d.getMonth()]} ${d.getFullYear()}`;
  if (a === b) return `${x.getDate()} ${ym(x)}`;
  return ym(x) === ym(y) ? `${x.getDate()}–${y.getDate()} ${ym(y)}` : `${x.getDate()} ${MONTH[x.getMonth()]} – ${y.getDate()} ${ym(y)}`;
}
const when = at => new Date(at.replace(' ', 'T') + 'Z').toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
let monthStart = firstOfMonth(new Date());

// ---------- outils ----------
// Écriture : toujours un corps JSON, exigé par le serveur.
async function api(path, method = 'GET', body = {}) {
  const r = await fetch('/api' + path, method === 'GET' ? {} : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/me') { me = null; renderLogin(); }
  if (!r.ok) throw new Error(data.error || 'Erreur ' + r.status);
  return data;
}
const canEdit = () => me?.role === 'referent' || me?.role === 'admin';
const isAdmin = () => me?.role === 'admin';
const initials = n => String(n).split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const avatar = u => u.avatar
  ? `<img class="av" src="https://cdn.discordapp.com/avatars/${esc(u.id)}/${esc(u.avatar)}.png?size=64" alt="">`
  : `<span class="av" aria-hidden="true">${esc(initials(u.name))}</span>`;
function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), Math.max(2500, text.length * 60));
}
// Action sans bouton à désactiver : le toast dit ce qui est fait, ou l'erreur. Renvoie false en cas d'erreur.
const attempt = (action, done) => action.then(() => { if (done) toast(done); return true; }, e => { toast(e.message); return false; });
const formData = form => Object.fromEntries(new FormData(form));
// Envoi d'un formulaire : bouton bloqué (un double clic créerait deux fois), rendu seulement en cas d'erreur
// puisque la page est redessinée après un succès. L'erreur s'affiche dans .err s'il existe, sinon en toast.
async function submitting(form, action) {
  const btn = form.querySelector('.btn:not([type=button])'), err = form.querySelector('.err');
  if (btn.disabled) return;
  btn.disabled = true;
  try { await action(form); }
  catch (e) { btn.disabled = false; if (err) err.textContent = e.message; else toast(e.message); }
}
const onSubmit = (form, action) => { if (form) form.onsubmit = e => { e.preventDefault(); submitting(form, action); }; };
// Remplace confirm() : <dialog> natif (Échap et Annuler renvoient false).
function ask(text, title = 'Confirmer la suppression') {
  const d = $('#ask'); d.querySelector('h3').textContent = title; d.querySelector('p').textContent = text;
  d.returnValue = ''; d.showModal();
  return new Promise(r => d.addEventListener('close', () => r(d.returnValue === 'ok'), { once: true }));
}

// ---------- verrous d'édition ----------
// Un entraînement ou un GN existant n'est modifié que par un onglet à la fois ; le serveur refuse les autres.
let lock = null;   // { path, token, at } : verrou détenu par cet onglet
async function takeLock(type, id) {
  releaseLock();
  const path = `/locks/${type}/${id}`;
  const { token } = await api(path, 'POST');
  lock = { path, token, at: Date.now() };
}
function releaseLock(keepalive = false) {
  if (!lock) return;
  fetch('/api' + lock.path, { method: 'DELETE', keepalive, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: lock.token }) }).catch(() => {});
  lock = null;
}
// Toute saisie prolonge le verrou (au plus une fois par minute) : il n'expire qu'après 15 minutes sans action.
document.addEventListener('input', () => {
  if (!lock || Date.now() - lock.at < 60_000) return;
  lock.at = Date.now();
  api(lock.path, 'POST', { token: lock.token }).catch(e => toast(e.message));
});
addEventListener('pagehide', () => releaseLock(true));
// Verrou d'abord, puis relecture : le formulaire part de la version à jour.
async function lockAndLoad(type, path, id) { await takeLock(type, id); return api(`${path}/${id}`); }

// ---------- morceaux de HTML partagés ----------
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
// <option> à partir de [[valeur, libellé], …].
const options = (pairs, selected) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(selected ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
const LEVELS = [1, 2, 3, 4, 5].map(n => [n, n]);
const segment = (pairs, on, attr) => pairs.map(([k, v]) => `<button class="${k === on ? 'on' : ''}" ${attr}="${k}" aria-pressed="${k === on}">${v}</button>`).join('');
const people = list => list.map(p => `<span>${avatar(p)}${esc(p.name)}${lvl(p.level)}</span>`).join('');
const trainingList = list => `<ul class="used">${list.map(t => `<li><a href="#entrainement-${t.id}">${esc(t.title)}</a> — ${longDate(t.date)}</li>`).join('')}</ul>`;
const change = (b, a) => `${b != null ? `<q>${esc(b)}</q> → ` : ''}<q>${esc(a ?? '—')}</q>`;
const historyList = (list, empty = 'Aucune modification.') => `<div class="hist">${list.map(h =>
  `<div>${when(h.at)} — <b>${esc(h.actor)}</b> · ${esc(h.field)} : ${change(h.before, h.after)}${h.comment ? ` — <i>${esc(h.comment)}</i>` : ''}</div>`).join('') || empty}</div>`;
const historySection = list => list ? `<h3>Historique</h3>${historyList(list)}` : '';
// Échange l'élément i avec son voisin (step : -1 ou 1), sans sortir de la liste.
function moveItem(list, i, step) { const j = i + step; if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]]; }

// ---------- navigation ----------
function nav(h) {
  const links = [['planning', 'Planning'], ['exercices', 'Bibliothèque'], ['gn', 'GN'], ...(isAdmin() ? [['niveaux', 'Niveaux']] : []), ['membres', 'Membres'], ['profil', 'Mon profil'],
    ...(canEdit() ? [['administration', 'Administration'], ['historique', 'Historique']] : [])];
  const on = h.startsWith('entrainement') ? 'planning' : h.startsWith('exercice') ? 'exercices' : h.startsWith('membre-') ? 'membres'
    : h.startsWith('gn') ? 'gn' : h;
  $('#nav').innerHTML = links.map(([k, l]) => `<a href="#${k}" class="${k === on ? 'on' : ''}">${l}</a>`).join('')
    + `<span class="notif"><button class="bell" id="bell" aria-haspopup="true" aria-expanded="false"></button><div class="notifs" id="notifs" hidden></div></span>`
    + `<span class="me">${avatar(me)}${esc(me.name)}<button class="btn alt small" id="logout">Déconnexion</button></span>`;
}

// ---------- notifications ----------
// Lues une par une (clic) ; rechargées à chaque navigation et toutes les 60 s quand l'onglet est visible.
let notifs = { unread: 0, items: [] };
const BELL = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6v-5a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-2 2v1h18v-1l-2-2Z"/></svg>';
function drawNotifs() {
  const b = $('#bell'), n = notifs.unread;
  if (!b) return;
  b.innerHTML = BELL + (n ? `<span class="badge">${n > 99 ? '99+' : n}</span>` : '');
  b.setAttribute('aria-label', n ? `Notifications : ${n} non lue${n > 1 ? 's' : ''}` : 'Notifications');
  $('#notifs').innerHTML = `<div class="nh"><b>Notifications</b>${n ? '<button class="linkbtn" data-readall>Tout marquer comme lu</button>' : ''}</div>`
    + (notifs.items.length ? notifs.items.map(x => `<a href="#${esc(x.link)}" class="${x.read_at ? '' : 'new'}" data-notif="${x.id}">${esc(x.text)}<small>${when(x.created_at)}</small></a>`).join('')
      : '<p class="muted">Aucune notification.</p>');
}
const loadNotifs = () => api('/notifications').then(d => { notifs = d; drawNotifs(); }).catch(() => {});
const readNotif = id => api(`/notifications${id ? '/' + id : ''}/read`, 'POST').then(d => { notifs = d; drawNotifs(); }).catch(e => toast(e.message));
function toggleNotifs(open) {
  const p = $('#notifs');
  if (!p) return;
  p.hidden = !open;
  $('#bell').setAttribute('aria-expanded', String(open));
}
setInterval(() => { if (me && document.visibilityState === 'visible') loadNotifs(); }, 60_000);
document.addEventListener('click', e => {
  if (e.target.closest('#bell')) return toggleNotifs($('#notifs').hidden);
  const n = e.target.closest('[data-notif]');
  if (n) { if (n.classList.contains('new')) readNotif(n.dataset.notif); return toggleNotifs(false); }
  if (e.target.closest('[data-readall]')) return readNotif();
  if (!e.target.closest('#notifs')) toggleNotifs(false);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#notifs')?.hidden) { toggleNotifs(false); $('#bell').focus(); } });

// Pages plein écran : [adresse, rendu, condition d'accès].
const PAGES = [
  [/^historique$/, () => renderHistory(), canEdit],
  [/^administration$/, () => renderAdmin(), canEdit],
  [/^membres$/, () => renderMembers()],
  [/^membre-([\w-]+)$/, id => renderProfile(id)],
  [/^profil$/, () => renderProfile(me.id)],
  [/^gn$/, () => renderLarps()],
  [/^gn-(\d+)$/, id => renderLarp(+id)],
  [/^niveaux$/, () => renderLevels(), isAdmin], // masquée tant que le contenu est provisoire
  [/^exercices$/, () => renderExercises()],
  [/^exercice-(\d+)$/, id => renderExercise(+id)],
];
async function route() {
  if (!me) return;
  const h = location.hash.slice(1) || 'planning';
  releaseLock();
  nav(h);
  drawNotifs();
  loadNotifs();
  try {
    for (const [re, render, allowed] of PAGES) {
      const m = (!allowed || allowed()) && h.match(re);
      if (m) { closeSheet(false); return await render(m[1]); }
    }
    // Le reste s'affiche sur le planning, la fiche d'un entraînement dans le panneau.
    if (main.dataset.view !== 'planning') await renderPlanning();
    const m = h.match(/^entrainement-(\d+)$/);
    if (m) await showTraining(+m[1]); else closeSheet(false);
  } catch (e) { if (me) toast(e.message); }
}

// Va à une page, ou la recharge si on y est déjà.
const go = h => location.hash === '#' + h ? route() : void (location.hash = h);

function renderLogin() {
  $('#nav').innerHTML = '';
  closeSheet(false);
  main.dataset.view = 'login';
  main.innerHTML = `<div class="login"><h2>Bienvenue à la salle d’armes</h2>
    <p>Planning et programme des entraînements d’escrime GN de l’association. Réservé aux membres du serveur Discord.</p>
    <a class="discord" href="/api/auth/login">Se connecter avec Discord</a></div>`;
}

// ---------- planning (au mois) ----------
// Une couleur par référent (ou thème, faute de référent), attribuée dans l'ordre alphabétique des clés affichées.
const PAL = ['#c2470b', '#23408e', '#3f6a35', '#6a3d7a', '#9b2d20', '#2f6f73'];
const leadNames = t => t.leads.map(l => l.name).join(', ');
const leadKey = t => leadNames(t) || t.theme || t.title;
const leadKeys = list => [...new Set(list.map(leadKey))].sort((a, b) => a.localeCompare(b));
const colorMap = list => new Map(leadKeys(list).map((k, i) => [k, PAL[i % PAL.length]]));
const isOpen = t => !t.cancelled && t.date >= iso(new Date());
const regButton = (t, registered, cls = 'btn small', offLabel = '✓ Inscrit') => isOpen(t)
  ? `<button class="${cls}${registered ? ' on' : ''}" data-reg="${t.id}" data-going="${registered ? '' : '1'}"${registered ? ' title="Clique pour te désinscrire"' : ''}>${registered ? offLabel : 'Je viens'}</button>` : '';
// Agenda personnel : évènements à venir seulement. path : 'trainings/12' ou 'larps/3'.
const calButton = (path, googleUrl) => `<button class="btn alt" data-cal="${path}" data-google="${esc(googleUrl)}">Ajouter à mon agenda</button>`;
const regCount = t => `${t.reg_count || 'aucun'} inscrit${t.reg_count > 1 ? 's' : ''}${t.registered ? ' · dont toi' : ''}`;
const placeShort = p => esc(String(p || '').split(',')[0]);
// Lieu enregistré dont le nom correspond au texte saisi sur l'évènement.
const placeOf = name => name && places?.find(p => p.name === name);
const loadPlaces = async () => (places = await api('/places'));
const osmFrame = (lat, lon, title) => {
  const dx = 0.008, dy = 0.004;
  return `<iframe class="osm" title="Plan : ${esc(title)}" loading="lazy"
    src="https://www.openstreetmap.org/export/embed.html?bbox=${[lon - dx, lat - dy, lon + dx, lat + dy].join(',')}&layer=mapnik&marker=${lat},${lon}"></iframe>`;
};
// Fiche : lieu enregistré (adresse, infos), sinon coordonnées de la suggestion choisie, sinon texte seul.
function placeCard(ev) {
  const name = ev.place;
  if (!name) return '';
  const p = placeOf(name) || { name, lat: ev.lat, lon: ev.lon };
  if (p.lat == null) return `<h3>Lieu</h3><p>${esc(name)} <a class="ext" href="https://www.openstreetmap.org/search?query=${encodeURIComponent(name)}" target="_blank" rel="noopener">Itinéraire ↗</a></p>`;
  return `<h3>Lieu</h3><div class="place"><b>${esc(p.name)}</b>${p.address ? `<span>${esc(p.address)}</span>` : ''}
      ${p.info ? `<p class="pre">${esc(p.info)}</p>` : ''}
      <a class="ext" href="https://www.openstreetmap.org/directions?route=%3B${p.lat}%2C${p.lon}" target="_blank" rel="noopener">Itinéraire ↗</a></div>
    ${osmFrame(p.lat, p.lon, p.name)}`;
}

// ---------- champ Lieu : lieux enregistrés + suggestions d'adresses (Photon, OpenStreetMap) ----------
const placeField = ev => `<div class="placepick">
    <label>Lieu<input name="place" maxlength="160" value="${esc(ev?.place)}" role="combobox" aria-autocomplete="list" aria-expanded="false"
      aria-controls="place-sugg" autocomplete="off" placeholder="Lieu enregistré, adresse ou nom d’un lieu"></label>
    <input type="hidden" name="lat" value="${ev?.lat ?? ''}"><input type="hidden" name="lon" value="${ev?.lon ?? ''}">
    <ul class="sugg" id="place-sugg" role="listbox" aria-label="Suggestions de lieux" hidden></ul>
    <div class="pprev"></div></div>`;

function drawPlacePreview(box) {
  const f = box.querySelector('[name=place]'), v = f.value.trim(), p = placeOf(v);
  const lat = p?.lat ?? (box.querySelector('[name=lat]').value || null), lon = p?.lon ?? (box.querySelector('[name=lon]').value || null);
  box.querySelector('.pprev').innerHTML = lat != null ? osmFrame(Number(lat), Number(lon), v)
    : v ? '<p class="muted">Choisis une suggestion pour placer le lieu sur le plan.</p>' : '';
}

const photonLabel = ({ name, housenumber, street, postcode, city, countrycode, country }) => [...new Set([name,
  [housenumber, street].filter(Boolean).join(' '), [postcode, city].filter(Boolean).join(' '), countrycode !== 'FR' && country].filter(Boolean))].join(', ');

let suggSeq = 0, suggTimer;
async function suggestPlaces(box) {
  const q = box.querySelector('[name=place]').value.trim(), seq = ++suggSeq, low = q.toLowerCase();
  const own = (places || []).filter(p => `${p.name} ${p.address}`.toLowerCase().includes(low))
    .map(p => ({ label: p.name, sub: p.address || 'Lieu enregistré', lat: p.lat, lon: p.lon, own: true }));
  let found = [];
  if (q.length >= 3) try {
    const near = places?.find(p => p.lat != null);
    const r = await fetch(`https://photon.komoot.io/api/?limit=6&lang=fr&q=${encodeURIComponent(q)}${near ? `&lat=${near.lat}&lon=${near.lon}` : ''}`);
    found = (await r.json()).features.map(f => ({ label: photonLabel(f.properties).slice(0, 160), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }));
  } catch { /* hors ligne ou service indisponible : on garde les lieux enregistrés */ }
  if (seq !== suggSeq) return;
  const list = box.querySelector('.sugg'), all = [...own, ...found.filter(f => !own.some(o => o.label === f.label))];
  list._items = all;
  list.innerHTML = all.map((o, i) => `<li role="option" id="ps-${i}" data-i="${i}"${o.own ? ' class="own"' : ''}>${esc(o.label)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</li>`).join('');
  list.hidden = !all.length || !q;
  box.querySelector('[name=place]').setAttribute('aria-expanded', String(!list.hidden));
}

function pickPlace(box, i) {
  const list = box.querySelector('.sugg'), o = list._items?.[i];
  if (o) {
    box.querySelector('[name=place]').value = o.label;
    box.querySelector('[name=lat]').value = o.lat ?? '';
    box.querySelector('[name=lon]').value = o.lon ?? '';
  }
  closeSugg(box);
  drawPlacePreview(box);
}
function closeSugg(box) {
  const list = box.querySelector('.sugg'), f = box.querySelector('[role=combobox]');
  list.hidden = true; f.setAttribute('aria-expanded', 'false'); f.removeAttribute('aria-activedescendant');
}

// Mêmes horaires et même lieu pour toutes les séances du jour : affichés une seule fois.
const slot = t => `${t.start_time}${t.end_time}${t.place}`;
const sameSlot = list => list.every(t => slot(t) === slot(list[0]));

// Une case de jour : un bandeau commun, une ligne par séance.
function dayTile(list, cmap, star) {
  const d = list[0].date, off = list.every(t => t.cancelled), past = d < iso(new Date());
  const common = sameSlot(list);
  return `<div class="dayt${d === star ? ' star' : ''}${past ? ' past' : ''}${off ? ' off' : ''}">
    <div class="band"><span class="flag">${parse(d).getDate()}</span>
      <small>${common ? `${esc(list[0].start_time)} – ${esc(list[0].end_time)}${list[0].place ? ' · ' + placeShort(list[0].place) : ''}` : ''}</small>
      ${off ? '<span class="tagc">Annulé</span>' : d === star ? '<span class="nx">Prochain</span>' : ''}</div>
    ${list.map(t => `<div class="sess${t.cancelled ? ' cancel' : ''}" style="--c:${cmap.get(leadKey(t))}">
      <button class="open" data-open="${t.id}"><b>${esc(t.title)}</b>
        ${t.level ? `<small class="lv">Niveau ${t.level} conseillé</small>` : ''}<span>${t.leads.length ? esc(leadNames(t)) : 'Référent à définir'}${common ? '' : ` · ${esc(t.start_time)}–${esc(t.end_time)}`} · ${t.cancelled ? 'annulé' : regCount(t)}</span></button>
      ${regButton(t, t.registered, 'go')}</div>`).join('')}</div>`;
}

// L'affiche du prochain jour d'entraînement, quel que soit le mois affiché.
function poster(list, cmap) {
  const t0 = list[0], d = parse(t0.date), common = sameSlot(list);
  return `<section class="poster" aria-label="Prochain entraînement"><div class="pl"><div class="kick">Prochain entraînement</div>
      <h3>${longDate(t0.date)}</h3>
      ${common ? `<div class="pmeta">${esc(t0.start_time)} – ${esc(t0.end_time)}${t0.place ? ' · ' + esc(t0.place) : ''}</div>` : ''}
      <div class="grps">${list.map(t => `<div class="pgrp" style="--c:${cmap.get(leadKey(t))}">
        <button class="open" data-open="${t.id}"><small>${t.leads.length ? esc(leadNames(t)) : esc(t.theme || 'Entraînement')}</small>
          <b>${esc(t.title)}</b>${common ? '' : `<em>${esc(t.start_time)} – ${esc(t.end_time)} · ${placeShort(t.place)}</em>`}
          ${t.theme && t.leads.length ? `<em>${esc(t.theme)}</em>` : ''}</button>
        <div class="gf"><span>${regCount(t)}</span>${regButton(t, t.registered, 'btn')}</div></div>`).join('')}</div></div>
    <div class="aside"><div class="big">${d.getDate()}</div><div class="mo">${MONTH[d.getMonth()]}</div></div></section>`;
}

async function renderPlanning() {
  const y = monthStart.getFullYear(), mo = monthStart.getMonth(), today = iso(new Date());
  const [list, ahead] = await Promise.all([
    api(`/trainings?from=${iso(monthStart)}&to=${iso(new Date(y, mo + 1, 0))}`),
    api(`/trainings?from=${today}&to=${iso(addDays(new Date(), 120))}`)]);
  const star = ahead.find(t => !t.cancelled)?.date, next = ahead.filter(t => t.date === star && !t.cancelled);
  const cmap = colorMap([...list, ...next]);
  const lead = (monthStart.getDay() + 6) % 7, len = new Date(y, mo + 1, 0).getDate();
  let cells = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dimanche'].map((d, i) => `<div class="wd${i === 6 ? ' sun' : ''}">${d}</div>`).join('');
  for (let i = 0; i < Math.ceil((lead + len) / 7) * 7; i++) {
    const n = i - lead + 1, k = `${y}-${pad(mo + 1)}-${pad(n)}`, day = list.filter(t => t.date === k);
    const inside = n >= 1 && n <= len, wide = i % 7 === 6;
    cells += `<div class="cell${inside ? '' : ' out'}${k === today ? ' today' : ''}${wide ? ' sun' : ''}${day.length ? ' has' : ''}">${!inside ? ''
      : day.length && wide ? dayTile(day, cmap, star)
      : `<span class="num">${n}</span>${day.map(t => `<button class="chip" data-open="${t.id}" style="--c:${cmap.get(leadKey(t))}">${esc(t.title)}${t.level ? `<small>Niveau ${t.level}</small>` : ''}</button>`).join('')}`}</div>`;
  }
  // Sur téléphone, les jours hors dimanche qui ont des séances passent aussi en case complète.
  const keys = [...new Set(list.map(t => t.date))];
  main.dataset.view = 'planning';
  main.innerHTML = `<div class="wrap">
    ${next.length ? poster(next, cmap) : ''}
    <div class="wk"><h2><small>Planning du mois</small>${MONTH[mo]} ${y}</h2>
      <div class="row">
        <button class="rnd" data-mo="-1" aria-label="Mois précédent">‹</button>
        <button class="btn alt" data-mo="0">Ce mois-ci</button>
        <button class="rnd" data-mo="1" aria-label="Mois suivant">›</button>
        ${canEdit() ? '<button class="btn" id="new-t">+ Entraînement</button><button class="btn alt" id="new-s">+ Série</button>' : ''}
      </div></div>
    ${list.length ? `<div class="cal">${cells}</div>
      <div class="mlist">${keys.map(k => dayTile(list.filter(t => t.date === k), cmap, star)).join('')}</div>
      <div class="legend">${leadKeys(list).map(k => `<span style="--c:${cmap.get(k)}"><i></i>${esc(k)}</span>`).join('')}</div>`
      : '<p class="empty">Aucun entraînement ce mois-ci.</p>'}
  </div>`;
}

// ---------- fiche ----------
function openSheet(html) {
  sheet.innerHTML = html;
  document.body.classList.add('open');
  sheet.scrollTop = 0;
  sheet.querySelector('h2')?.setAttribute('tabindex', '-1');
  sheet.querySelector('h2')?.focus({ preventScroll: true });
}
function closeSheet(updateHash = true) {
  releaseLock();
  document.body.classList.remove('open');
  cur = null;
  if (updateHash && location.hash.startsWith('#entrainement')) location.hash = 'planning';
}

async function showTraining(id) {
  releaseLock();
  const [t] = await Promise.all([api('/trainings/' + id), loadPlaces()]);
  cur = t;
  const total = t.program.reduce((a, p) => a + p.minutes, 0);
  const kicker = [t.theme, t.level && `niveau ${t.level} conseillé`].filter(Boolean).map(esc).join(' · ');
  openSheet(`<button class="icon x" data-close aria-label="Fermer">×</button>
    ${kicker ? `<div class="kicker">${kicker}</div>` : ''}
    <h2 id="sheet-title">${esc(t.title)}${t.cancelled ? ' <span class="tagc">Annulé</span>' : ''}</h2>
    <div class="facts"><span><b>${longDate(t.date)}</b>, ${esc(t.start_time)} – ${esc(t.end_time)}</span>
      ${t.place ? `<span>${placeShort(t.place)}</span>` : ''}${t.series_id ? '<span>Séance d’une série</span>' : ''}
      ${t.larp_id ? `<span>Préparation de <a href="#gn-${t.larp_id}">${esc(t.larp_name)}</a></span>` : ''}</div>
    <div class="acts">${t.open ? calButton('trainings/' + t.id, t.google_url) : ''}
      ${canEdit() ? `<button class="btn" id="edit">Modifier</button>
      <button class="btn warn" id="toggle-cancel">${t.cancelled ? 'Rétablir la séance' : 'Annuler la séance'}</button>
      ${t.cancelled ? '<button class="btn alt" id="del-t">Supprimer</button>' : ''}` : ''}</div>
    ${t.description ? `<div class="md exbody">${md(t.description)}</div>` : ''}
    ${placeCard(t)}
    <h3>Référents</h3>
    <div class="people">${people(t.leads) || '<span class="muted">À définir</span>'}</div>
    <h3>Inscrits · ${t.registrants.length}</h3>
    ${t.open ? `<div class="acts reg">${regButton(t, t.registered, 'btn', 'Je ne viens plus')}${t.registered ? '<span>Tu es inscrit.</span>' : ''}</div>` : ''}
    <div class="people">${people(t.registrants) || '<span class="muted">Personne pour l’instant.</span>'}</div>
    <h3>Programme${total ? ` · ${total} min` : ''}</h3>
    ${t.program.length ? `<ol class="prog">${t.program.map(p => `<li><span class="d">${p.minutes ? `${p.minutes}′` : '•'}</span>
      <div>${p.exercise_id ? `<a href="#exercice-${p.exercise_id}">${esc(p.label)}</a>` : esc(p.label)}${p.note ? `<small>${esc(p.note)}</small>` : ''}</div></li>`).join('')}</ol>` : '<p class="muted">Programme pas encore défini.</p>'}
    ${t.gear ? `<h3>Matériel à prévoir</h3><p class="pre">${esc(t.gear)}</p>` : ''}
    ${feedbackSection(t)}
    ${historySection(t.history)}`);
}

// ---------- avis ----------
// Un fil par membre. Le serveur ne renvoie que les fils visibles : le sien pour un membre, tous pour un référent.
function feedbackSection(t) {
  const threads = new Map();
  for (const f of t.feedback) threads.set(f.member_id, [...threads.get(f.member_id) || [], f]);
  const start = t.feedback_open && !threads.has(me.id);
  if (!threads.size && !start) return '';
  const form = (member, label, ph) => `<form class="fbf" data-member="${esc(member)}">
    <textarea name="text" maxlength="2000" required placeholder="${esc(ph)}" aria-label="${esc(label)}"></textarea>
    <div><button class="btn small">${label}</button></div></form>`;
  const msg = f => `<div class="fbm${f.author_id === f.member_id ? '' : ' ref'}">
    <div class="fbh"><b>${esc(f.author)}</b><span>${when(f.created_at)}${f.edited_at ? ' · modifié' : ''}</span>
      ${f.author_id === me.id ? `<button class="linkbtn" data-fbedit="${f.id}">Modifier</button>` : ''}</div>
    <p class="pre" data-fbtext="${f.id}">${esc(f.text)}</p></div>`;
  const thread = ([member, list]) => `<div class="fbt">${canEdit() ? `<h4>${esc(list[0].member)}</h4>` : ''}${list.map(msg).join('')}
    ${member === me.id ? form(member, 'Compléter', 'Ajouter quelque chose…') : form(member, 'Répondre', `Ta réponse à ${list[0].member}…`)}</div>`;
  return `<h3>${canEdit() ? `Avis des participants · ${threads.size}` : 'Ton avis'}</h3>
    <p class="muted fbnote">${canEdit() ? 'Chaque fil n’est visible que par son auteur et les référents.' : 'Lu seulement par les référents.'}</p>
    ${start ? `<div class="fbt">${form(me.id, 'Envoyer mon avis', 'Ce qui t’a plu, ce qui t’a manqué, un exercice trop dur ou trop facile, une idée pour la prochaine fois…')}</div>` : ''}
    ${[...threads].map(thread).join('')}`;
}
// Recharge la fiche sans perdre la position dans le panneau.
async function refreshTraining() { const y = sheet.scrollTop; await showTraining(cur.id); sheet.scrollTop = y; }

// ---------- formulaire entraînement / série ----------
async function editForm(t, series = false) {
  users ??= await loadUsers();
  [exercises, larps] = await Promise.all([api('/exercises'), api('/larps'), loadPlaces()]);
  const larpOptions = larps.filter(l => l.end_date >= iso(new Date()) || l.id === t?.larp_id);
  const leads = users.filter(u => u.role !== 'member'), sel = new Set((t?.leads || []).map(l => l.id));
  const defDate = iso(monthStart) <= iso(new Date()) && monthStart.getMonth() === new Date().getMonth() ? iso(new Date()) : iso(monthStart);
  openSheet(`<button class="icon x" data-close aria-label="Fermer">×</button>
    <h2 id="sheet-title">${series ? 'Nouvelle série' : t?.id ? 'Modifier l’entraînement' : 'Nouvel entraînement'}</h2>
    ${series ? '<p class="muted">Une séance est créée chaque semaine sur la période ; chacune reste modifiable ensuite.</p>' : ''}
    <form id="tf" novalidate>
      <label>Titre<input name="title" required maxlength="120" value="${esc(t?.title)}"></label>
      <label>Thématique<input name="theme" maxlength="80" value="${esc(t?.theme)}" placeholder="Épée et bouclier, préparation GN…"></label>
      <label>Description (titres #, listes -, **gras**)<textarea name="description" rows="5" maxlength="5000">${esc(t?.description)}</textarea></label>
      ${series
        ? `<div class="grid2"><label>Jour<select name="weekday">${options(DAY.map((d, i) => [i, d]))}</select></label>
           <label>Du<input type="date" name="from" required value="${defDate}"></label><label>Au<input type="date" name="to" required></label></div>`
        : `<label>Date<input type="date" name="date" required value="${esc(t?.date || defDate)}"></label>`}
      <div class="grid2">
        <label>Début<input type="time" name="start_time" required value="${esc(t?.start_time || '14:30')}"></label>
        <label>Fin<input type="time" name="end_time" required value="${esc(t?.end_time || '18:00')}"></label>
        <label>Niveau conseillé<select name="level"><option value="">Tous niveaux</option>
          ${options(LEVELS, t?.level)}</select></label>
      </div>
      ${placeField(t)}
      <label>Préparation d’un GN<select name="larp_id"><option value="">Aucun</option>
        ${options(larpOptions.map(l => [l.id, `${l.name} (${dateRange(l.start_date, l.end_date)})`]), t?.larp_id)}</select></label>
      <fieldset><legend>Référents</legend><div class="checks">${leads.map(u =>
        `<label><input type="checkbox" name="leads" value="${esc(u.id)}" ${sel.has(u.id) ? 'checked' : ''}>${esc(u.name)}</label>`).join('')
        || '<span class="muted">Aucun référent nommé pour l’instant.</span>'}</div></fieldset>
      <fieldset><legend>Programme</legend><div id="pl"></div><button type="button" class="btn alt small" id="padd">+ Ajouter un bloc</button></fieldset>
      <label>Matériel à prévoir<textarea name="gear" maxlength="1000">${esc(t?.gear)}</textarea></label>
      ${t?.series_id ? `<fieldset><legend>Série</legend><div class="checks"><label><input type="checkbox" name="apply_series">Appliquer aux autres séances à venir de la série</label></div>
        <p class="muted">Seuls les champs que tu modifies ici sont repris. La date et le programme restent propres à chaque séance.</p></fieldset>` : ''}
      <p class="err" id="ferr" role="alert"></p>
      <div class="acts"><button class="btn">${series ? 'Créer la série' : 'Enregistrer'}</button>
        <button type="button" class="btn alt" ${t?.id ? `data-back="${t.id}"` : 'data-close'}>Fermer sans enregistrer</button></div>
    </form>`);
  prog = (t?.program || []).map(p => ({ ...p }));
  drawProg();
  drawPlacePreview($('.placepick'));
  onSubmit($('#tf'), form => save(form, t, series));
}

function drawProg() {
  $('#pl').innerHTML = prog.map((p, i) => `<div class="pitem" data-i="${i}">
      <label>Minutes<input type="number" min="0" max="600" data-k="minutes" value="${p.minutes}"></label>
      <div class="f"><label>Bloc<input data-k="label" maxlength="200" value="${esc(p.label)}" placeholder="Échauffement, exercice, combat libre…"></label>
        <label>Fiche d’exercice<select data-k="exercise_id"><option value="">Aucune</option>
          ${options(exercises.filter(e => e.status === 'validated' || e.id === p.exercise_id).map(e => [e.id, e.title]), p.exercise_id)}</select></label>
        <label>Note<input data-k="note" maxlength="500" value="${esc(p.note)}"></label></div>
      <div class="b"><button type="button" class="icon" data-mv="-1" aria-label="Monter le bloc">↑</button>
        <button type="button" class="icon" data-mv="1" aria-label="Descendre le bloc">↓</button>
        <button type="button" class="icon" data-rm aria-label="Supprimer le bloc">×</button></div></div>`).join('')
    || '<p class="muted">Aucun bloc pour l’instant.</p>';
}

async function save(form, t, series) {
  const body = { ...formData(form), leads: new FormData(form).getAll('leads'), program: prog };
  if (series) {
    const r = await api('/series', 'POST', { ...body, weekday: Number(body.weekday) });
    monthStart = firstOfMonth(parse(r.dates[0]));
    closeSheet(); await renderPlanning();
    toast(`${r.created} séances créées`);
  } else if (t?.id) {
    const r = await api('/trainings/' + t.id, 'PUT', { ...body, cancelled: t.cancelled, lock_token: lock?.token });
    lock = null;   // libéré par le serveur
    await renderPlanning(); await showTraining(t.id);
    toast('Modifications enregistrées' + (r.series_updated ? ` · ${r.series_updated} autre${r.series_updated > 1 ? 's' : ''} séance${r.series_updated > 1 ? 's' : ''} de la série mise${r.series_updated > 1 ? 's' : ''} à jour` : ''));
  } else {
    const n = await api('/trainings', 'POST', body);
    monthStart = firstOfMonth(parse(n.date));
    await renderPlanning();
    location.hash = 'entrainement-' + n.id;
    toast('Entraînement créé');
  }
}

// ---------- bibliothèque : exercices, jeux, références ----------
const KIND = { text: 'Fiche', image: 'Schéma', video: 'Vidéo' };
const TYPE = { exercise: 'Exercice', game: 'Jeu', reference: 'Référence' };
const TYPES = { exercise: 'Exercices', game: 'Jeux', reference: 'Références' };
const STATUS = { proposed: 'À valider', validated: 'Validé', rejected: 'Refusé' };
const exMeta = e => [e.level && `niveau ${e.level} conseillé`, e.minutes && `${e.minutes} min`, e.participants && `${e.participants} participants`]
  .filter(Boolean).map(esc).join(' · ');
// Catégories : « Général » puis les armes de la page Administration, puis d'éventuels anciens libellés encore utilisés.
const catsOf = (list, extra = []) => [...new Set(['Général', ...exCats, ...[...list, ...extra].flatMap(e => e.weapons ? e.weapons.split(', ') : [])])];
const loadCats = async () => exCats = (await api('/weapons')).map(w => w.name);

async function renderExercises() {
  [exercises] = await Promise.all([api('/exercises'), loadCats()]);
  const weapons = catsOf(exercises);
  main.dataset.view = 'exercices';
  main.innerHTML = `<div class="wrap">
    <div class="wk"><h2>Bibliothèque</h2>
      <button class="btn small" id="new-ex">${canEdit() ? '+ Nouvelle fiche' : '+ Proposer une fiche'}</button></div>
    <div class="seg" id="extabs" role="group" aria-label="Type de fiche"></div>
    <div class="tools">
      <label>Rechercher<input type="search" id="exq" value="${esc(exFilter.q)}" placeholder="Titre, catégorie, mot-clé…"></label>
      <label>Catégorie<select id="exw"><option value="">Toutes</option>${options(weapons.map(w => [w, w]), exFilter.w)}</select></label>
      <label>Niveau<select id="exl"><option value="">Tous</option>${options(LEVELS, exFilter.l)}</select></label>
    </div>
    <div id="exlist"></div></div>`;
  drawExercises();
}

function drawExercises() {
  const q = exFilter.q.trim().toLowerCase();
  $('#extabs').innerHTML = Object.entries(TYPES).map(([k, v]) => {
    const n = exercises.filter(e => e.kind === k).length, wait = exercises.some(e => e.kind === k && e.status === 'proposed');
    return `<button class="${exFilter.k === k ? 'on' : ''}" data-ktab="${k}" aria-pressed="${exFilter.k === k}">${v}${n ? ` <small>${n}</small>` : ''}${wait
      ? '<i class="dot" title="Propositions à valider"></i>' : ''}</button>`;
  }).join('');
  const shown = exercises.filter(e => e.kind === exFilter.k &&
    (!q || `${e.title} ${e.weapons} ${e.tags}`.toLowerCase().includes(q)) &&
    (!exFilter.w || e.weapons.split(', ').includes(exFilter.w)) &&
    (!exFilter.l || String(e.level) === exFilter.l));
  const card = e => `<a class="excard" href="#exercice-${e.id}">
      ${e.status === 'proposed' ? '<span class="par">À valider</span>' : e.status === 'rejected' ? '<span class="par no">Refusée · à corriger</span>' : ''}
      <h3>${esc(e.title)}</h3>
      ${e.weapons ? `<div class="th">${esc(e.weapons)}</div>` : ''}
      ${exMeta(e) ? `<div class="meta">${exMeta(e)}</div>` : ''}
      <div class="kinds">${(e.kinds || '').split(',').filter(Boolean).map(k => `<span>${KIND[k]}</span>`).join('')}</div></a>`;
  const by = st => shown.filter(e => e.status === st);
  const section = (list, title) => list.length ? `<h3 class="sub">${title}</h3><div class="exgrid">${list.map(card).join('')}</div>` : '';
  const pending = by('proposed'), refused = by('rejected'), ok = by('validated');
  $('#exlist').innerHTML =
    section(pending, canEdit() ? 'Propositions à valider' : 'Mes propositions en attente')
    + section(refused, canEdit() ? 'Propositions refusées' : 'Mes propositions refusées')
    + (ok.length ? `${pending.length || refused.length ? `<h3 class="sub">${TYPES[exFilter.k]} validés</h3>` : ''}<div class="exgrid">${ok.map(card).join('')}</div>`
      : pending.length || refused.length ? '' : `<p class="empty">${exercises.some(e => e.kind === exFilter.k) ? 'Aucune fiche ne correspond.' : 'Aucune fiche de ce type pour l’instant.'}</p>`);
}

const blockHtml = b => b.type === 'text' ? `<div class="md">${md(b.content)}</div>`
  : b.type === 'image' ? `<figure><img src="/api/images/${esc(b.content)}" alt="" loading="lazy"></figure>`
  : `<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/${esc(b.content)}" title="Vidéo YouTube"
      allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>`;

async function renderExercise(id) {
  const e = curEx = await api('/exercises/' + id);
  const author = e.author_id === me.id, review = canEdit() && e.status !== 'validated';
  main.dataset.view = 'exercice';
  main.innerHTML = `<div class="wrap narrow">
    <a href="#exercices" class="back">← Toute la bibliothèque</a>
    <div class="kicker">${[TYPE[e.kind], e.weapons].filter(Boolean).map(esc).join(' · ')}</div>
    <h2 class="extitle">${esc(e.title)}${e.status !== 'validated' ? ` <span class="tagc">${STATUS[e.status]}</span>` : ''}</h2>
    <div class="facts">${exMeta(e) ? `<span>${exMeta(e)}</span>` : ''}<span>Proposé par <b>${esc(e.author)}</b></span>
      ${e.tags ? `<span>Mots-clés : ${esc(e.tags)}</span>` : ''}</div>
    ${e.review_comment && e.status !== 'validated' ? `<div class="review${e.status === 'rejected' ? ' no' : ''}">
      <b>${e.status === 'rejected' ? 'Proposition refusée' : 'Motif du refus précédent'}</b><p class="pre">${esc(e.review_comment)}</p>
      ${e.status === 'rejected' && author ? '<small>Corrige la fiche puis enregistre : elle repartira en validation.</small>' : ''}</div>` : ''}
    ${e.can_modify || review ? `<div class="acts">
      ${e.can_modify ? `<button class="btn" id="ex-edit">${author && e.status === 'rejected' && !canEdit() ? 'Corriger et renvoyer' : 'Modifier'}</button>` : ''}
      ${review ? '<button class="btn alt" data-status="validated">Valider</button>' : ''}
      ${canEdit() && e.status === 'proposed' ? '<button class="btn warn" id="ex-refuse">Refuser</button>' : ''}
      ${e.can_modify ? '<button class="btn alt" id="ex-del">Supprimer</button>' : ''}</div>` : ''}
    ${canEdit() && e.status === 'proposed' ? `<form id="rejf" class="gform" hidden><label>Motif du refus (obligatoire, visible par ${esc(e.author)})
        <textarea name="comment" rows="3" maxlength="500" required placeholder="Ce qu’il faut corriger pour que la fiche soit validée"></textarea></label>
      <div class="row"><button class="btn warn small">Confirmer le refus</button><button type="button" class="btn alt small" id="rejx">Annuler</button></div></form>` : ''}
    <article class="exbody">${foldBlocks(e.blocks, blockHtml) || '<p class="muted">Pas encore de contenu.</p>'}</article>
    <h3>Utilisé dans</h3>
    ${e.used_in.length ? trainingList(e.used_in)
      : '<p class="muted">Aucun entraînement pour l’instant.</p>'}
    ${historySection(e.history)}
  </div>`;
  onSubmit($('#rejf'), async f => {
    if (!f.comment.value.trim()) throw new Error('Indique le motif du refus.');
    await api(`/exercises/${e.id}/status`, 'POST', { status: 'rejected', comment: f.comment.value });
    toast('Proposition refusée, l’auteur est prévenu'); await renderExercise(e.id);
  });
}

function exerciseForm(e) {
  blocks = (e?.blocks || []).map(b => ({ ...b, content: b.type === 'video' ? `https://www.youtube.com/watch?v=${b.content}` : b.content }));
  const cats = catsOf([], e ? [e] : []), sel = new Set(e?.weapons ? e.weapons.split(', ') : []), kind = e?.kind || exFilter.k;
  api('/tags').then(t => tagPool = t, () => {});
  main.dataset.view = 'exercice-form';
  main.innerHTML = `<div class="wrap narrow">
    <button type="button" class="back" data-go="${e ? 'exercice-' + e.id : 'exercices'}">← Retour sans enregistrer</button>
    <h2 class="extitle">${e ? 'Modifier la fiche' : canEdit() ? 'Nouvelle fiche' : 'Proposer une fiche'}</h2>
    ${!e && !canEdit() ? '<p class="muted">Ta proposition sera visible par tous après validation par un référent.</p>' : ''}
    ${e?.status === 'rejected' && !canEdit() ? `<div class="review no"><b>Motif du refus</b><p class="pre">${esc(e.review_comment)}</p>
      <small>Une fois enregistrée, la fiche repart en validation.</small></div>` : ''}
    <form id="exf" novalidate data-kind="${kind}">
      <fieldset><legend>Type</legend><div class="checks">${Object.entries(TYPE).map(([k, v]) =>
        `<label><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}>${v}</label>`).join('')}</div></fieldset>
      <label>Titre<input name="title" required maxlength="120" value="${esc(e?.title)}"></label>
      <fieldset><legend>Catégories</legend><div class="checks">${cats.map(c =>
        `<label><input type="checkbox" name="weapons" value="${esc(c)}" ${sel.has(c) ? 'checked' : ''}>${esc(c)}</label>`).join('')}</div></fieldset>
      <div class="grid2">
        <label>Niveau conseillé<select name="level"><option value="">Tous niveaux</option>
          ${options(LEVELS, e?.level)}</select></label>
        <label class="notref">Durée (min)<input type="number" name="minutes" min="0" max="600" value="${esc(e?.minutes)}"></label>
        <label class="notref">Participants<input name="participants" maxlength="40" value="${esc(e?.participants)}" placeholder="2, 6 à 10…"></label>
      </div>
      ${tagsField('Mots-clés', e?.tags)}
      <fieldset><legend>Contenu</legend><div id="bl"></div>
        <div class="row"><button type="button" class="btn alt small" data-add="text">+ Texte</button>
          <button type="button" class="btn alt small" data-add="image">+ Image</button>
          <button type="button" class="btn alt small" data-add="video">+ Vidéo YouTube</button>
          <input type="file" id="imgfile" accept="image/jpeg,image/png,image/webp,image/gif" hidden></div></fieldset>
      <p class="err" id="exerr" role="alert"></p>
      <div class="acts"><button class="btn" id="ex-save">${e?.status === 'rejected' && !canEdit() ? 'Renvoyer pour validation' : e ? 'Enregistrer' : canEdit() ? 'Créer la fiche' : 'Envoyer la proposition'}</button></div>
    </form></div>`;
  drawBlocks();
  onSubmit($('#exf'), form => saveExercise(form, e));
}

function drawBlocks() {
  $('#bl').innerHTML = blocks.map((b, i) => `<div class="bitem" data-i="${i}">
      <div class="bhead"><b>${b.type === 'text' ? 'Texte' : b.type === 'image' ? 'Image' : 'Vidéo YouTube'}</b>
        <span class="b"><button type="button" class="icon" data-bmv="-1" aria-label="Monter">↑</button>
        <button type="button" class="icon" data-bmv="1" aria-label="Descendre">↓</button>
        <button type="button" class="icon" data-brm aria-label="Supprimer">×</button></span></div>
      ${b.type === 'text' ? `<textarea data-bk="1" rows="6" aria-label="Texte" placeholder="# Titre, - liste, **gras**, *italique*, +++ Partie repliable (fermée par +++)">${esc(b.content)}</textarea>`
        : b.type === 'image' ? `<img class="thumb" src="/api/images/${esc(b.content)}" alt="">`
        : `<input data-bk="1" aria-label="Lien YouTube" value="${esc(b.content)}" placeholder="https://www.youtube.com/watch?v=…">`}</div>`).join('')
    || '<p class="muted">Ajoute du texte, des images ou des vidéos.</p>';
}

// Réduit l'image (1600 px max, WebP) avant envoi. Les GIF sont envoyés tels quels pour garder l'animation.
async function shrink(file) {
  if (file.type === 'image/gif') return file;
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/webp', 0.85));
}

async function uploadImage(file) {
  $('#exerr').textContent = 'Envoi de l’image…';
  try {
    const blob = await shrink(file);
    const r = await fetch('/api/images', { method: 'POST', headers: { 'content-type': blob.type }, body: blob });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Envoi impossible.');
    blocks.push({ type: 'image', content: data.id });
    drawBlocks();
    $('#exerr').textContent = '';
  } catch (err) { $('#exerr').textContent = err.message; }
}

async function saveExercise(form, e) {
  const body = { ...formData(form), weapons: new FormData(form).getAll('weapons').join(', '), blocks, lock_token: lock?.token };
  const saved = await api(e ? '/exercises/' + e.id : '/exercises', e ? 'PUT' : 'POST', body);
  lock = null;   // libéré par le serveur
  toast(saved.status === 'proposed' && e?.status !== 'proposed' ? 'Proposition envoyée' : e ? 'Fiche enregistrée' : 'Fiche créée');
  await go('exercice-' + saved.id);
}

// ---------- GN ----------
const PART = { interested: 'Intéressé', registered: 'Inscrit auprès de l’orga', confirmed: 'Confirmé' };

let larpTag = '';
async function renderLarps() {
  larps = await api('/larps');
  const tags = [...new Set(larps.flatMap(l => l.tags ? l.tags.split(', ') : []))].sort((a, b) => a.localeCompare(b, 'fr'));
  if (!tags.includes(larpTag)) larpTag = '';
  main.dataset.view = 'gn';
  main.innerHTML = `<div class="wrap">
    <div class="wk"><h2>GN</h2>${canEdit() ? '<button class="btn small" id="new-gn">+ Nouveau GN</button>' : ''}</div>
    ${tags.length ? `<div class="tools"><label>Mot-clé<select id="gntag"><option value="">Tous</option>
      ${options(tags.map(t => [t, t]), larpTag)}</select></label></div>` : ''}
    <div id="gnlist"></div></div>`;
  drawLarps();
}

function drawLarps() {
  const shown = larps.filter(l => !larpTag || l.tags.split(', ').includes(larpTag));
  const today = iso(new Date()), next = shown.filter(l => l.end_date >= today), past = shown.filter(l => l.end_date < today).reverse();
  const card = l => `<a class="excard" href="#gn-${l.id}">
      ${l.my_status ? `<span class="par">${PART[l.my_status]}</span>` : ''}
      <div class="tm">${dateRange(l.start_date, l.end_date)}</div><h3>${esc(l.name)}</h3>
      ${l.place ? `<div class="th">${esc(l.place)}</div>` : ''}
      ${l.tags ? `<div class="kinds">${l.tags.split(', ').map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="meta">${plural(l.participants, 'participant')} · ${plural(l.confirmed, 'confirmé')}
        ${l.trainings ? ` · ${plural(l.trainings, 'entraînement')} de préparation` : ''}</div></a>`;
  $('#gnlist').innerHTML = `${next.length ? `<div class="exgrid">${next.map(card).join('')}</div>`
      : `<p class="empty">${larpTag ? 'Aucun GN à venir avec ce mot-clé.' : 'Aucun GN à venir pour l’instant.'}</p>`}
    ${past.length ? `<h3 class="sub">GN passés</h3><div class="exgrid">${past.map(card).join('')}</div>` : ''}`;
}

// Petit formulaire d'ajout de la fiche GN : envoie ses champs, puis recharge la fiche.
const addForm = (form, path) => onSubmit(form, async () => { await api(path, 'POST', formData(form)); toast('Ajouté'); await renderLarp(curLarp.id); });

async function renderLarp(id) {
  const [l] = await Promise.all([api('/larps/' + id), loadPlaces()]);
  curLarp = l;
  const group = s => l.participants.filter(p => p.status === s);
  const lend = l.gear.filter(g => g.kind === 'lend'), need = l.gear.filter(g => g.kind === 'need');
  const gearList = list => list.length ? `<ul class="gear">${list.map(g => `<li>${esc(g.description)} — <b>${esc(g.name)}</b>
      ${g.user_id === me.id || canEdit() ? `<button class="icon" data-delgear="${g.id}" aria-label="Retirer l’annonce">×</button>` : ''}</li>`).join('')}</ul>`
    : '<p class="muted">Rien pour l’instant.</p>';
  main.dataset.view = 'gn-page';
  main.innerHTML = `<div class="wrap narrow">
    <a href="#gn" class="back">← Tous les GN</a>
    <div class="kicker">${dateRange(l.start_date, l.end_date)}</div>
    <h2 class="extitle">${esc(l.name)}</h2>
    <div class="facts">${l.place ? `<span>${placeShort(l.place)}</span>` : ''}
      ${l.url ? `<span><a href="${esc(l.url)}" target="_blank" rel="noopener">Site de l’organisation</a></span>` : ''}
      ${l.tags ? `<span>Mots-clés : ${esc(l.tags)}</span>` : ''}</div>
    <div class="acts">${l.end_date >= iso(new Date()) ? calButton('larps/' + l.id, l.google_url) : ''}
      ${canEdit() ? '<button class="btn" id="gn-edit">Modifier</button><button class="btn alt" id="gn-train">+ Entraînement de préparation</button>' : ''}</div>
    <h3>Ma participation</h3>
    <div class="seg" role="group" aria-label="Ma participation">${segment([['', 'Pas concerné'], ...Object.entries(PART)], l.my_status || '', 'data-part')}</div>
    ${l.description ? `<div class="md exbody">${md(l.description)}</div>` : ''}
    ${placeCard(l)}
    <h3>Participants · ${l.participants.length}</h3>
    ${l.participants.length ? Object.entries(PART).reverse().map(([k, v]) => group(k).length
      ? `<p class="grp">${v} · ${group(k).length}</p><div class="people">${people(group(k))}</div>` : '').join('') : '<p class="muted">Personne pour l’instant.</p>'}
    ${groupsHtml(l)}
    <h3>Entraînements de préparation</h3>
    ${l.trainings.length ? `<ul class="used">${l.trainings.map(t => `<li${t.cancelled ? ' class="cancelled"' : ''}><a href="#entrainement-${t.id}">${esc(t.title)}</a> — ${longDate(t.date)}, ${t.start_time}${t.cancelled ? ' (annulé)' : ''}</li>`).join('')}</ul>`
      : '<p class="muted">Aucun pour l’instant.</p>'}
    <h3>Covoiturage</h3>
    ${l.carpools.map(c => {
      const free = c.seats - c.passengers.length, inside = c.passengers.some(p => p.id === me.id);
      return `<div class="car"><div><b>Départ de ${esc(c.from_city)}</b> · conduit par ${esc(c.driver)} · ${free > 0 ? `${free} place${free > 1 ? 's' : ''} libre${free > 1 ? 's' : ''}` : 'complet'}
          ${c.note ? `<small>${esc(c.note)}</small>` : ''}
          ${c.passengers.length ? `<small>Passagers : ${esc(c.passengers.map(p => p.name).join(', '))}</small>` : ''}</div>
        <div class="row">${c.driver_id !== me.id ? (inside ? `<button class="btn alt small" data-seat="${c.id}">Je descends</button>`
          : free > 0 ? `<button class="btn small" data-seat="${c.id}" data-going="1">Je monte</button>` : '') : ''}
          ${c.driver_id === me.id || canEdit() ? `<button class="icon" data-delcar="${c.id}" aria-label="Retirer le covoiturage">×</button>` : ''}</div></div>`;
    }).join('') || '<p class="muted">Aucune voiture proposée pour l’instant.</p>'}
    <form id="cf" class="inline-form"><label>Je propose une voiture depuis<input name="from_city" maxlength="80" required placeholder="Ville"></label>
      <label>Places<input type="number" name="seats" min="1" max="8" value="3" required></label>
      <label>Remarque<input name="note" maxlength="200" placeholder="Départ vendredi 18 h…"></label><button class="btn small">Proposer</button></form>
    <h3>Matériel</h3>
    <div class="grid2"><div><p class="grp">À prêter</p>${gearList(lend)}</div><div><p class="grp">Recherché</p>${gearList(need)}</div></div>
    <form id="gf" class="inline-form"><label>Je<select name="kind"><option value="lend">prête</option><option value="need">cherche</option></select></label>
      <label>Matériel<input name="description" maxlength="200" required placeholder="Bouclier rond, cape, épée longue…"></label><button class="btn small">Ajouter</button></form>
    ${historySection(l.history)}
  </div>`;
  addForm($('#cf'), `/larps/${id}/carpools`);
  addForm($('#gf'), `/larps/${id}/gear`);
  if (l.manage) bindGroupForms(l);
}

// ---------- groupes d'un GN ----------
const GMODE = { referent: 'Référents seulement', join: 'Chacun choisit son groupe', open: 'Tout le monde' };
const gcount = g => g.members.length + (g.leader_name ? 1 : 0);   // un chef saisi en texte compte comme une personne

function groupsHtml(l) {
  // Groupes réservés aux participants confirmés.
  const placed = new Set(l.groups.flatMap(g => g.members.map(m => m.id)));
  const loose = l.participants.filter(p => p.status === 'confirmed' && !placed.has(p.id));
  const confirmed = l.my_status === 'confirmed';
  const mine = l.groups.find(g => g.members.some(m => m.id === me.id));
  const moveTo = (p, gid) => `<select class="gmove" aria-label="Déplacer ${esc(p.name)} vers un groupe" ${p.id ? `data-user="${esc(p.id)}"` : `data-entry="${p.entry_id}"`}>
      <option value="">${p.id ? 'Sans groupe' : 'Retirer'}</option>${options(l.groups.map(g => [g.id, g.name]), gid)}</select>`;
  const chip = (p, g) => `<span class="gp" ${l.manage ? `draggable="true" ${p.id ? `data-user="${esc(p.id)}"` : `data-entry="${p.entry_id}"`}` : ''}>
      ${p.id ? avatar(p) : '<span class="av hand" aria-hidden="true">✎</span>'}<span class="gpn">${esc(p.name)}${p.id && p.id === g?.leader_id ? ' <b class="chief" title="Chef de groupe">chef</b>' : ''}${lvl(p.level)}</span>
      ${l.manage && l.groups.length ? moveTo(p, g?.id) : ''}</span>`;
  // Chef déjà dans le groupe : badge sur sa puce. Sinon (hors site, ou membre qui ne participe pas) : ligne en tête.
  const leader = g => g.members.some(m => m.id && m.id === g.leader_id) ? '' : g.leader_id ? `<div class="gleader${g.leader_in ? '' : ' alert'}">${avatar({ id: g.leader_id, name: g.leader, avatar: g.leader_avatar })}
        <span>Chef : <b>${esc(g.leader)}</b>${g.leader_in ? '' : '<small>n’a pas confirmé sa présence à ce GN</small>'}</span></div>`
    : g.leader_name ? `<div class="gleader"><span class="av hand" aria-hidden="true">✎</span><span>Chef : <b>${esc(g.leader_name)}</b><small>hors site</small></span></div>` : '';
  const card = g => `<section class="gcard" data-drop="${g.id}">
      <header><h4>${esc(g.name)}</h4><span class="gcount" aria-label="${plural(gcount(g), 'personne')}">${gcount(g)}</span>
        ${l.manage ? `<button class="icon" data-gedit="${g.id}" aria-label="Modifier le groupe ${esc(g.name)}">✎</button>
          <button class="icon" data-gdel="${g.id}" aria-label="Supprimer le groupe ${esc(g.name)}">×</button>` : ''}</header>
      ${leader(g)}
      ${g.description ? `<p class="gdesc">${esc(g.description)}</p>` : ''}
      ${g.members.length ? `<div class="gpeople">${g.members.map(m => chip(m, g)).join('')}</div>` : leader(g) ? '' : '<p class="muted">Personne pour l’instant.</p>'}
      ${confirmed && (l.join || l.manage) ? (mine?.id === g.id ? '<button class="btn alt small" data-gjoin="">Quitter ce groupe</button>'
        : `<button class="btn ${mine ? 'alt ' : ''}small" data-gjoin="${g.id}">${mine ? 'Changer pour ce groupe' : 'Rejoindre'}</button>`) : ''}
      ${l.manage ? `<form class="gadd" data-gadd="${g.id}"><input name="name" maxlength="80" required placeholder="Nom du membre" aria-label="Ajouter un membre au groupe ${esc(g.name)}"
          role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="gs-${g.id}" autocomplete="off">
        <button class="btn alt small">Ajouter</button><ul class="sugg" id="gs-${g.id}" role="listbox" aria-label="Membres du site" hidden></ul></form>` : ''}
    </section>`;
  const hint = !l.groups.length ? (l.manage ? 'Aucun groupe pour l’instant : crée le premier ci-dessous.' : 'Aucun groupe pour l’instant.')
    : confirmed && !l.join && !l.manage ? 'Les groupes de ce GN sont attribués par les référents.' : '';
  // Encart : on ne rejoint un groupe qu'après avoir confirmé sa présence.
  const ask = !confirmed && l.group_mode !== 'referent' ? `<div class="callout"><div><b>${l.my_status ? 'Tu n’as pas encore confirmé ta présence.' : 'Tu n’as pas indiqué ta participation.'}</b>
      Seuls les participants confirmés peuvent rejoindre un groupe.${l.my_status ? ` Ton statut actuel : ${PART[l.my_status].toLowerCase()}.` : ''}</div>
      <button class="btn small" data-part="confirmed">Confirmer ma présence</button></div>` : '';
  return `<h3>Groupes · ${l.groups.length}</h3>
    ${ask}
    ${canEdit() ? `<div class="seg gmode" role="group" aria-label="Qui organise les groupes">${segment(Object.entries(GMODE), l.group_mode, 'data-gmode')}</div>` : ''}
    ${hint ? `<p class="muted">${hint}</p>` : ''}
    ${l.groups.length ? `<div class="groups">${l.groups.map(card).join('')}</div>
      ${loose.length ? `<div class="gloose" data-drop=""><p class="grp">Sans groupe · ${loose.length}</p><div class="gpeople">${loose.map(p => chip(p, null)).join('')}</div></div>` : ''}` : ''}
    ${l.manage ? `<form id="grpf" class="gform"><input type="hidden" name="gid">
      <p class="grp" id="grpt">Nouveau groupe</p>
      <div class="grid2"><label>Nom<input name="name" maxlength="80" required></label>
        <label>Chef de groupe (facultatif)<input name="leader" maxlength="80" list="grp-users" autocomplete="off" placeholder="Membre du site ou nom libre"></label></div>
      <datalist id="grp-users">${l.users.map(u => `<option value="${esc(u.name)}">`).join('')}</datalist>
      <label>Description<textarea name="description" rows="2" maxlength="1000"></textarea></label>
      <div class="row"><button class="btn small">Créer le groupe</button><button type="button" class="btn alt small" id="grpx" hidden>Annuler</button></div></form>` : ''}`;
}

async function placeInGroup(key, gid) {
  await api(`/larps/${curLarp.id}/placement`, 'PUT', { ...key, group_id: gid || null });
  await renderLarp(curLarp.id);
}

function bindGroupForms(l) {
  const f = $('#grpf');
  onSubmit(f, async () => {
    const name = f.leader.value.trim(), u = name && l.users.find(x => x.name.toLowerCase() === name.toLowerCase());   // ponytail: homonymes → premier membre trouvé
    const body = { name: f.name.value, description: f.description.value, leader_id: u?.id || null, leader_name: u ? '' : name };
    await api(`/larps/${l.id}/groups${f.gid.value ? '/' + f.gid.value : ''}`, f.gid.value ? 'PUT' : 'POST', body);
    toast(f.gid.value ? 'Groupe enregistré' : 'Groupe créé'); await renderLarp(l.id);
  });
  $('#grpx').onclick = () => { f.reset(); f.gid.value = ''; $('#grpt').textContent = 'Nouveau groupe'; f.querySelector('.btn').textContent = 'Créer le groupe'; $('#grpx').hidden = true; };
  for (const a of document.querySelectorAll('.gadd')) onSubmit(a, () => {
    // Nom d'un membre tapé en entier : c'est lui, pas une personne hors site.
    const q = fold(a.name.value.trim()), same = l.users.filter(u => fold(u.name) === q);
    if (same.length > 1) throw new Error('Plusieurs membres portent ce nom : choisis dans la liste.');
    return same.length ? addMember(a, same[0]) : addOutsider(a);
  });
}

// ---------- ajout à un groupe : membres du site proposés pendant la saisie, sinon nom libre ----------
const groupOfUser = id => curLarp.groups.find(g => g.members.some(m => m.id === id));
const isGoing = id => curLarp.participants.some(p => p.id === id && p.status === 'confirmed');

async function addMember(form, u) {
  const gid = Number(form.dataset.gadd);
  if (!isGoing(u.id)) throw new Error(`${u.name} est membre du site mais n’a pas confirmé sa présence à ce GN.`);
  if (groupOfUser(u.id)?.id === gid) throw new Error(`${u.name} est déjà dans ce groupe.`);
  await placeInGroup({ user_id: u.id }, gid);
  toast(`${u.name} ajouté au groupe`);
}
async function addOutsider(form) {
  await api(`/larps/${curLarp.id}/groups/${form.dataset.gadd}/people`, 'POST', { name: form.name.value });
  toast('Personne hors site ajoutée'); await renderLarp(curLarp.id);
}

function suggestMembers(form) {
  const input = form.elements.name, list = form.querySelector('.sugg'), gid = Number(form.dataset.gadd), name = input.value.trim(), q = fold(name);
  const state = u => { const g = groupOfUser(u.id); return !isGoing(u.id) ? 'N’a pas confirmé sa présence' : !g ? 'Sans groupe' : g.id === gid ? 'Déjà dans ce groupe' : `Dans le groupe ${g.name} : sera déplacé`; };
  const can = u => isGoing(u.id) && groupOfUser(u.id)?.id !== gid;
  const rank = u => can(u) ? (groupOfUser(u.id) ? 1 : 2) : 0;   // sans groupe d'abord
  const found = q ? curLarp.users.filter(u => fold(u.name).includes(q)).sort((a, b) => rank(b) - rank(a)).slice(0, 8) : [];
  const exact = found.some(u => fold(u.name) === q);
  list._items = exact ? found : [...found, null];   // null : personne hors site
  list.innerHTML = list._items.map((u, i) => `<li role="option" id="gs-${gid}-${i}" data-i="${i}" aria-selected="${i === 0 && !!u && can(u)}"${u && !can(u) ? ' aria-disabled="true"' : ''}>${u
    ? `${avatar(u)}<span>${esc(u.name)}${lvl(u.level)}<small>${esc(state(u))}</small></span>`
    : `<span class="av hand" aria-hidden="true">✎</span><span>${esc(name)}<small>Ajouter comme personne hors site</small></span>`}</li>`).join('');
  list.hidden = !found.length;
  input.setAttribute('aria-expanded', String(!list.hidden));
  if (!list.hidden && can(found[0])) input.setAttribute('aria-activedescendant', `gs-${gid}-0`); else input.removeAttribute('aria-activedescendant');
}

async function pickMember(form, i) {
  const u = form.querySelector('.sugg')._items[i];
  if (!u || (isGoing(u.id) && groupOfUser(u.id)?.id !== Number(form.dataset.gadd))) closeSugg(form);
  await attempt(u ? addMember(form, u) : addOutsider(form));
}
const suggBox = el => el.closest('.placepick, .gadd');
const pickSugg = (box, i) => box.matches('.gadd') ? pickMember(box, i) : pickPlace(box, i);

function editGroup(gid) {
  const g = curLarp.groups.find(x => x.id === gid), f = $('#grpf');
  f.gid.value = g.id; f.name.value = g.name; f.leader.value = g.leader || g.leader_name; f.description.value = g.description;
  $('#grpt').textContent = `Modifier « ${g.name} »`; f.querySelector('.btn').textContent = 'Enregistrer le groupe'; $('#grpx').hidden = false;
  f.scrollIntoView({ behavior: 'smooth', block: 'center' }); f.name.focus({ preventScroll: true });
}

// Glisser-déposer (souris) ; le menu de chaque personne reste la voie au clavier et au doigt.
document.addEventListener('dragstart', e => {
  const p = e.target.closest?.('.gp[draggable]');
  if (!p) return;
  e.dataTransfer.setData('text/plain', JSON.stringify(p.dataset.user ? { user_id: p.dataset.user } : { entry_id: Number(p.dataset.entry) }));
  e.dataTransfer.effectAllowed = 'move'; p.classList.add('dragging');
});
document.addEventListener('dragend', e => e.target.classList?.remove('dragging'));
document.addEventListener('dragover', e => {
  const z = e.target.closest?.('[data-drop]');
  if (!z || !document.querySelector('.gp.dragging')) return;
  e.preventDefault();
  document.querySelectorAll('.over').forEach(x => x !== z && x.classList.remove('over')); z.classList.add('over');
});
document.addEventListener('dragleave', e => { const z = e.target.closest?.('[data-drop]'); if (z && !z.contains(e.relatedTarget)) z.classList.remove('over'); });
document.addEventListener('drop', async e => {
  const z = e.target.closest?.('[data-drop]');
  if (!z) return;
  e.preventDefault(); z.classList.remove('over');
  await attempt(placeInGroup(JSON.parse(e.dataTransfer.getData('text/plain')), z.dataset.drop));
});

async function larpForm(l) {
  api('/tags').then(t => tagPool = t, () => {});
  await loadPlaces();
  main.dataset.view = 'gn-form';
  main.innerHTML = `<div class="wrap narrow">
    <button type="button" class="back" data-go="${l ? 'gn-' + l.id : 'gn'}">← Retour sans enregistrer</button>
    <h2 class="extitle">${l ? 'Modifier le GN' : 'Nouveau GN'}</h2>
    <form id="lf2" novalidate>
      <label>Nom<input name="name" required maxlength="120" value="${esc(l?.name)}"></label>
      <div class="grid2"><label>Début<input type="date" name="start_date" required value="${esc(l?.start_date)}"></label>
        <label>Fin<input type="date" name="end_date" required value="${esc(l?.end_date)}"></label></div>
      ${placeField(l)}
      ${tagsField('Mots-clés', l?.tags)}
      <label>Site de l’organisation<input type="url" name="url" maxlength="300" value="${esc(l?.url)}" placeholder="https://…"></label>
      <label>Description (titres #, listes -, **gras**)<textarea name="description" rows="8" maxlength="5000">${esc(l?.description)}</textarea></label>
      <p class="err" id="lerr" role="alert"></p>
      <div class="acts"><button class="btn">${l ? 'Enregistrer' : 'Créer le GN'}</button></div>
    </form></div>`;
  drawPlacePreview($('.placepick'));
  onSubmit($('#lf2'), async form => {
    const saved = await api(l ? '/larps/' + l.id : '/larps', l ? 'PUT' : 'POST', { ...formData(form), lock_token: lock?.token });
    lock = null;   // libéré par le serveur
    toast(l ? 'GN enregistré' : 'GN créé');
    await go('gn-' + saved.id);
  });
}

// ---------- historique ----------
// Objets du journal qui ont une page : [adresse, nom par défaut].
const HIST_PAGE = { 'entraînement': ['entrainement', 'Entraînement'], avis: ['entrainement', 'Entraînement'], exercice: ['exercice', 'Exercice'], gn: ['gn', 'GN'] };
function histObject({ object_type, object_id, label }) {
  const [page, name] = HIST_PAGE[object_type] || [];
  return page ? `<a href="#${page}-${esc(object_id)}">${esc(label || `${name} ${object_id}`)}</a>` : esc(label || object_id);
}
async function renderHistory() {
  const q = new URLSearchParams({ tz: -new Date().getTimezoneOffset() });
  if (histType) q.set('type', histType);
  if (histDay) q.set('day', histDay);
  const { days, day, rows } = await api('/history?' + q);
  histDay = day;
  const i = days.indexOf(day);
  const dayName = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  main.dataset.view = 'historique';
  main.innerHTML = `<div class="wrap"><div class="wk"><h2 style="text-transform:none"><small>Historique des modifications</small>${day ? dayName(day).replace(/^./, c => c.toUpperCase()) : 'Historique'}</h2>
      ${days.length ? `<div class="row">
        <button class="rnd" data-hday="${esc(days[i + 1] || '')}" ${days[i + 1] ? '' : 'disabled'} aria-label="Jour précédent">‹</button>
        <button class="rnd" data-hday="${esc(days[i - 1] || '')}" ${i > 0 ? '' : 'disabled'} aria-label="Jour suivant">›</button>
      </div>` : ''}</div>
    <div class="tools"><label>Objet<select id="htype">${options([['', 'Tout'], ['entraînement', 'Entraînements'], ['exercice', 'Exercices'], ['profil', 'Profils'], ['gn', 'GN'], ['avis', 'Avis'], ['arme', 'Armes'], ['lieu', 'Lieux'], ['réglage', 'Réglages']], histType)}</select></label>
      ${days.length ? `<label>Jour<select id="hday">${options(days.map(d => [d, new Date(d + 'T12:00').toLocaleDateString('fr-FR')]), day)}</select></label>` : ''}</div>
    ${rows.length ? `<div class="scroll"><table><thead><tr><th>Date</th><th>Auteur</th><th>Objet</th><th>Champ</th><th>Changement</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${when(r.at)}</td><td>${esc(r.actor)}</td>
        <td>${histObject(r)}</td>
        <td>${esc(r.field)}</td><td class="chg">${change(r.before, r.after)}${r.comment ? `<br><i>${esc(r.comment)}</i>` : ''}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">Aucune modification enregistrée.</p>'}</div>`;
}

// ---------- membres ----------
const ROLE = { member: 'Membre', referent: 'Référent', admin: 'Administrateur' };
const LEVEL = [
  'Compréhension et maîtrise des règles de combat GN, communes à tous les équipements.',
  'Sécurité et contrôle : frappes retenues, zones autorisées, gestion de la distance.',
  'Combat autonome en mêlée. Débloque les maîtrises d’arme.',
  'Confirmé : combat de groupe, formations, peut assister un référent.',
  'Expert : peut encadrer un atelier.',
];
const TIER = ['Aucune', 'Initié', 'Confirmé', 'Maître'];
// Glyphes texte (pas d'emoji) : seuls affichables dans un <option>.
const TIER_ICON = ['–', '◆', '✦', '♛'];
const lvl = n => n ? `<span class="lvl" title="${esc(LEVEL[n - 1])}">N${n}</span>` : '';

// Recherche sans tenir compte des accents ni de la casse.
const fold = t => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
// SQLite range « É » après « Z ».
const loadUsers = async () => (await api('/users')).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
let memberQ = '';
async function renderMembers() {
  users = await loadUsers();
  main.dataset.view = 'membres';
  main.innerHTML = `<div class="wrap"><div class="wk"><h2>Membres</h2></div>
    <div class="tools"><label>Rechercher<input type="search" id="mbq" value="${esc(memberQ)}" placeholder="Nom du membre…"></label></div>
    <div id="mblist"></div></div>`;
  drawMembers();
}
function drawMembers() {
  const shown = users.filter(u => fold(u.name).includes(fold(memberQ.trim())));
  $('#mblist').innerHTML = shown.length ? `<div class="scroll"><table><thead><tr><th>Membre</th><th>Niveau</th><th>Rôle</th></tr></thead><tbody>
    ${shown.map(u => `<tr><td><a class="people" href="#membre-${esc(u.id)}"><span>${avatar(u)}${esc(u.name)}</span></a></td>
      <td>${u.level ? `Niveau ${u.level}` : '<span class="muted">Non évalué</span>'}</td><td>${ROLE[u.role]}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">Aucun membre ne correspond.</p>';
}

// ---------- administration (admins ; les référents n'y voient que les lieux) ----------
async function renderAdmin(editPlace = null) {
  if (editPlace == null) releaseLock();   // la liste redessinée ferme le lieu en cours de modification
  const admin = isAdmin();
  const [list, weapons] = await Promise.all([admin && loadUsers(), admin && api('/weapons'), loadPlaces()]);
  if (admin) users = list;
  main.dataset.view = 'administration';
  main.innerHTML = `<div class="wrap"><div class="wk"><h2>Administration</h2></div>
    ${admin ? `<h3>Rôles</h3>
    <p class="muted">Un compte est créé à la première connexion Discord ou au premier clic sur un bouton du bot.</p>
    <div class="scroll"><table><thead><tr><th>Membre</th><th>Rôle</th></tr></thead><tbody>
    ${users.map(u => `<tr><td><a class="people" href="#membre-${esc(u.id)}"><span>${avatar(u)}${esc(u.name)}</span></a></td>
      <td><select data-role="${esc(u.id)}" aria-label="Rôle de ${esc(u.name)}" ${u.id === me.id ? 'disabled' : ''}>
        ${options(Object.entries(ROLE), u.role)}</select></td></tr>`).join('')}
    </tbody></table></div>
    <h3>Bot Discord</h3>
    <p class="muted">Salon où le bot annonce les entraînements, le mercredi soir qui précède la séance. Les annonces déjà publiées restent dans leur salon.</p>
    <div id="botchan" class="muted">Chargement des salons…</div>
    <h3>Google Agenda</h3>
    <p class="muted">Les séances sont copiées dans l’agenda Google de l’association à chaque création, modification ou suppression, et chaque jour par la tâche planifiée.</p>
    <div id="gcal" class="muted">Chargement…</div>
    <h3>Armes</h3>
    <p class="muted">Liste des armes pour lesquelles on attribue une maîtrise. Modifier un nom le change partout.</p>
    <div class="weapons">${weapons.map(w => `<input data-weapon="${w.id}" value="${esc(w.name)}" aria-label="Nom de l’arme" maxlength="60">`).join('')}</div>
    <form id="wf" class="row"><input name="name" placeholder="Nouvelle arme" maxlength="60" aria-label="Nouvelle arme" style="max-width:260px"><button class="btn small">Ajouter</button></form>` : ''}
    <h3>Lieux</h3>
    <p class="muted">Proposés dans le champ « Lieu » des entraînements et des GN ; la fiche affiche alors l’adresse, les informations et le plan. Renommer un lieu met à jour les évènements qui l’utilisent.</p>
    <div class="places">${places.map(p => p.id === editPlace ? placeForm(p) : placeView(p)).join('')}${placeForm(null)}</div>
  </div>`;
  onSubmit($('#wf'), async form => { await api('/weapons', 'POST', formData(form)); toast('Arme ajoutée'); await renderAdmin(); });
  if (admin) { renderBotChannel(); renderCalendar(); }
}

const calState = c => !c.ready ? 'Non configuré : il manque les secrets GOOGLE_SERVICE_ACCOUNT et GOOGLE_CALENDAR_ID (voir le README).'
  : c.pending ? `${plural(c.pending, 'séance')} à copier dans l’agenda.` : 'Agenda à jour.';
async function renderCalendar(c) {
  const box = $('#gcal');
  try {
    c ??= await api('/calendar');
    box.className = 'row';
    box.innerHTML = `<span class="muted">${calState(c)}</span>${c.ready ? `<button class="btn alt small" id="gcal-sync"${c.pending ? '' : ' disabled'}>Synchroniser maintenant</button>` : ''}`;
  } catch (err) { box.textContent = err.message; }
}

// Chargé à part : une erreur Discord n'empêche pas d'afficher la page Administration.
async function renderBotChannel() {
  const box = $('#botchan');
  try {
    const { current, channels } = await api('/discord/channel');
    box.className = '';
    box.innerHTML = `<label>Salon des annonces<select id="botchansel" style="max-width:360px">
      ${current && !channels.some(c => c.id === current) ? '<option value="" selected disabled>Salon actuel introuvable : choisis-en un</option>' : ''}
      ${!current ? '<option value="" selected disabled>Aucun salon choisi</option>' : ''}
      ${options(channels.map(c => [c.id, `#${c.name}${c.category ? ` · ${c.category}` : ''}`]), current)}
    </select></label>`;
  } catch (err) { box.textContent = err.message; }
}

const placeStatus = p => `<small class="muted">${p.lat != null ? 'Localisé sur le plan' : p.address ? 'Adresse introuvable sur le plan : précise-la' : 'Sans adresse'}</small>`;
const placeView = p => `<div class="placef"><div class="place"><b>${esc(p.name)}</b>${p.address ? `<span>${esc(p.address)}</span>` : ''}
    ${p.info ? `<p class="pre">${esc(p.info)}</p>` : ''}</div>
  <div class="row">${placeStatus(p)}<button type="button" class="btn small" data-editplace="${p.id}">Modifier</button>
    <button type="button" class="btn alt small" data-delplace="${p.id}">Supprimer</button></div></div>`;
function placeForm(p) {
  return `<form class="placef" data-place="${p?.id || ''}">
    <div class="grid2"><label>Nom<input name="name" required maxlength="160" value="${esc(p?.name)}" placeholder="${p ? '' : 'Nouveau lieu'}"></label>
      <label>Adresse<input name="address" maxlength="300" value="${esc(p?.address)}" placeholder="12 rue des Lices, 69000 Lyon"></label></div>
    <label>Informations supplémentaires<textarea name="info" rows="2" maxlength="1000" placeholder="Accès, parking, salle, code…">${esc(p?.info)}</textarea></label>
    <div class="row">${p ? placeStatus(p) : ''}
      <button class="btn small">${p ? 'Enregistrer' : 'Ajouter le lieu'}</button>
      ${p ? '<button type="button" class="btn alt small" data-placecancel>Annuler</button>' : ''}</div></form>`;
}

// ---------- niveaux ----------
// ponytail: textes et illustrations provisoires (lorem ipsum, cadres vides) en attendant le contenu de l'association.
const LOREM = ['Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.',
  'Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.',
  'Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.'];
function renderLevels() {
  main.dataset.view = 'niveaux';
  main.innerHTML = `<div class="wrap narrow">
    <div class="wk"><h2>Les niveaux</h2></div>
    <p class="muted">${LOREM[0]}</p>
    ${LEVEL.map((d, i) => `<section class="lvsec">
      <div class="seal"><b>${i + 1}</b><div><h3>Niveau ${i + 1}</h3>${esc(d)}</div></div>
      <div class="lvbody"><div>${LOREM.map(t => `<p>${t}</p>`).join('')}
          <h4>Pour valider ce niveau</h4><ul>${LOREM.slice(0, 2 + (i % 2)).map(t => `<li>${t.split(',')[0]}.</li>`).join('')}</ul></div>
        <figure class="ph" aria-label="Illustration à venir"><span>Illustration à venir</span></figure></div>
    </section>`).join('')}
  </div>`;
}

// ---------- profil ----------
async function renderProfile(id) {
  const [u, weapons] = await Promise.all([api('/profiles/' + encodeURIComponent(id)), api('/weapons')]);
  // Un admin gère aussi son propre niveau ; un référent non.
  const own = u.id === me.id, edit = canEdit() && (!own || me.role === 'admin');
  const tierOf = wid => u.masteries.find(m => m.weapon_id === wid)?.tier || 0;
  const unlocked = u.level >= 3;
  main.dataset.view = 'profil';
  main.innerHTML = `<div class="wrap narrow">
    ${own ? '' : '<a href="#membres" class="back">← Tous les membres</a>'}
    <div class="seal"><b>${u.level || '–'}</b><div><h2 class="extitle">${esc(u.name)}</h2>
      ${u.level ? `Niveau ${u.level} · ${esc(LEVEL[u.level - 1])}` : 'Niveau pas encore évalué par un référent.'}${isAdmin() ? ' <a href="#niveaux">Voir les niveaux</a>' : ''}</div></div>
    ${edit ? `<form id="lf" class="lvform"><label>Niveau<select name="level"><option value="">Non évalué</option>
        ${options(LEVELS.map(([n]) => [n, `Niveau ${n}`]), u.level)}</select></label>
      <label>Commentaire (facultatif)<input name="comment" maxlength="500" placeholder="Ex. validé lors de l’entraînement du 5 janvier"></label>
      <button class="btn">Enregistrer le niveau</button></form>` : ''}
    <h3>Maîtrises d’arme</h3>
    ${unlocked ? `<div class="masteries" data-uid="${esc(u.id)}">${weapons.map(w => {
        const t = tierOf(w.id);
        return `<div class="ms"><span>${esc(w.name)}</span>${edit
          ? `<select data-mastery="${w.id}" aria-label="Maîtrise ${esc(w.name)}">${options(TIER.map((l, i) => [i, `${TIER_ICON[i]}  ${l}`]), t)}</select>`
          : `<span class="tier t${t}" title="${TIER[t]}" role="img" aria-label="${TIER[t]}">${TIER_ICON[t]}</span>`}</div>`;
      }).join('')}</div>${edit ? '<p class="muted">Un commentaire saisi ci-dessus accompagne aussi le prochain changement de maîtrise.</p>' : ''}`
      : '<p class="muted">Les maîtrises d’arme se débloquent au niveau 3.</p>'}
    <h3>Entraînements suivis</h3>
    ${u.trainings.length ? trainingList(u.trainings)
      : '<p class="muted">Aucune inscription pour l’instant.</p>'}
    ${own ? `<h3>Discord</h3><div class="checks"><label><input type="checkbox" id="fbdm" ${u.feedback_dm ? 'checked' : ''}>
      Me demander mon avis le soir des entraînements où je suis inscrit</label></div>` : ''}
    ${u.history ? `<h3>Historique du profil</h3>${historyList(u.history, 'Aucun changement pour l’instant.')}` : ''}
  </div>`;
  onSubmit($('#lf'), async form => {
    await api(`/users/${encodeURIComponent(id)}/level`, 'PUT', formData(form));
    toast('Niveau enregistré'); await renderProfile(id);
  });
}

// ---------- évènements ----------
// Fenêtre « Ajouter à mon agenda » : se ferme au choix d'un agenda ou d'un clic à côté.
$('#cal').addEventListener('click', e => { if (e.target.id === 'cal' || e.target.closest('a')) $('#cal').close(); });
document.addEventListener('click', async e => {
  const el = e.target.closest('button, [data-open], #veil');
  if (!el) return;
  try {
    if (el.id === 'veil' || el.hasAttribute('data-close')) return closeSheet();
    if (el.hasAttribute('data-fold')) {
      const d = el.closest('details');
      d.open = false; d.firstElementChild.focus({ preventScroll: true });
      return d.scrollIntoView({ block: 'center' });
    }
    if (el.dataset.open) return void (location.hash = 'entrainement-' + el.dataset.open);
    if (el.dataset.cal) {
      $('#cal-google').href = el.dataset.google; $('#cal-ics').href = `/api/${el.dataset.cal}/ics`;
      return $('#cal').showModal();
    }
    if (el.dataset.back) return await showTraining(el.dataset.back);
    if (el.dataset.hday) { histDay = el.dataset.hday; return await renderHistory(); }
    if (el.dataset.fbedit) {
      const p = sheet.querySelector(`[data-fbtext="${el.dataset.fbedit}"]`);
      p.outerHTML = `<form class="fbe" data-id="${el.dataset.fbedit}"><textarea name="text" maxlength="2000" required aria-label="Modifier le message">${esc(p.textContent)}</textarea>
        <div class="acts"><button class="btn small">Enregistrer</button><button type="button" class="btn small alt" data-fbcancel>Annuler</button></div></form>`;
      el.remove();
      return sheet.querySelector(`.fbe[data-id="${el.dataset.fbedit}"] textarea`).focus();
    }
    if (el.hasAttribute('data-fbcancel')) return await refreshTraining();
    if (el.dataset.mo) {
      monthStart = el.dataset.mo === '0' ? firstOfMonth(new Date()) : new Date(monthStart.getFullYear(), monthStart.getMonth() + Number(el.dataset.mo), 1);
      return await renderPlanning();
    }
    if (el.id === 'new-t') return await editForm(null);
    if (el.id === 'new-s') return await editForm(null, true);
    if (el.id === 'edit') return await editForm(await lockAndLoad('training', '/trainings', cur.id));
    if (el.id === 'toggle-cancel') {
      el.disabled = true;
      const id = cur.id;
      try {
        const t = await lockAndLoad('training', '/trainings', id);
        await api('/trainings/' + id, 'PUT', { ...t, leads: t.leads.map(l => l.id), cancelled: !t.cancelled, lock_token: lock.token });
        lock = null;
      } finally { releaseLock(); }
      await renderPlanning(); await showTraining(id);
      return toast('Séance mise à jour');
    }
    if (el.id === 'del-t') {
      if (!await ask('Supprimer définitivement cette séance ? Son annonce Discord est supprimée aussi.')) return;
      await api('/trainings/' + cur.id, 'DELETE');
      closeSheet();
      await renderPlanning();
      return toast('Séance supprimée');
    }
    if (el.id === 'padd') { prog.push({ minutes: 15, label: '', note: '' }); drawProg(); return $('#pl .pitem:last-child [data-k=label]')?.focus(); }
    const item = el.closest('.pitem');
    if (item && (el.dataset.mv || el.hasAttribute('data-rm'))) {
      const i = Number(item.dataset.i);
      if (el.dataset.mv) moveItem(prog, i, Number(el.dataset.mv)); else prog.splice(i, 1);
      return drawProg();
    }
    if (el.dataset.reg) {
      el.disabled = true;
      const going = !!el.dataset.going;
      await api(`/trainings/${el.dataset.reg}/registration`, 'POST', { going });
      toast(going ? 'Inscription enregistrée' : 'Désinscription enregistrée');
      await renderPlanning();
      if (cur?.id === Number(el.dataset.reg)) await showTraining(cur.id);
      return;
    }
    if (el.id === 'new-gn') return await larpForm(null);
    if (el.id === 'gn-edit') return await larpForm(await lockAndLoad('larp', '/larps', curLarp.id));
    if (el.id === 'gn-train') return await editForm({ larp_id: curLarp.id, title: `Préparation ${curLarp.name}`.slice(0, 120), theme: 'Préparation GN' });
    if (el.dataset.part !== undefined) {
      await api(`/larps/${curLarp.id}/participation`, 'PUT', { status: el.dataset.part });
      toast('Participation enregistrée'); return await renderLarp(curLarp.id);
    }
    if (el.dataset.seat) {
      el.disabled = true;
      await api(`/carpools/${el.dataset.seat}/seat`, 'POST', { going: !!el.dataset.going });
      return await renderLarp(curLarp.id);
    }
    if (el.dataset.gmode) {
      await api(`/larps/${curLarp.id}/group-mode`, 'PUT', { mode: el.dataset.gmode });
      toast('Mode des groupes enregistré'); return await renderLarp(curLarp.id);
    }
    if (el.dataset.gjoin !== undefined) { el.disabled = true; await placeInGroup({ user_id: me.id }, el.dataset.gjoin); return toast(el.dataset.gjoin ? 'Groupe rejoint' : 'Groupe quitté'); }
    if (el.dataset.gedit) return editGroup(Number(el.dataset.gedit));
    if (el.dataset.gdel) {
      const g = curLarp.groups.find(x => x.id === Number(el.dataset.gdel));
      if (!await ask(`Supprimer le groupe « ${g.name} » ? Ses membres repassent sans groupe, les personnes hors site sont retirées.`)) return;
      await api(`/larps/${curLarp.id}/groups/${g.id}`, 'DELETE'); toast('Groupe supprimé'); return await renderLarp(curLarp.id);
    }
    if (el.dataset.delcar) { await api('/carpools/' + el.dataset.delcar, 'DELETE'); toast('Covoiturage retiré'); return await renderLarp(curLarp.id); }
    // Verrou d'abord, puis relecture de la liste : le lieu s'ouvre dans sa version à jour.
    if (el.dataset.editplace) {
      const id = Number(el.dataset.editplace);
      await takeLock('place', id); await renderAdmin(id);
      return document.querySelector(`.placef[data-place="${id}"] [name=name]`)?.focus();
    }
    if (el.hasAttribute('data-placecancel')) return await renderAdmin();
    if (el.dataset.delplace) {
      if (!await ask('Supprimer ce lieu ? Les évènements gardent son nom, sans le plan.')) return;
      places = await api('/places/' + el.dataset.delplace, 'DELETE'); toast('Lieu supprimé'); return await renderAdmin();
    }
    if (el.dataset.delgear) { await api('/gear/' + el.dataset.delgear, 'DELETE'); toast('Annonce retirée'); return await renderLarp(curLarp.id); }
    if (el.dataset.go) return go(el.dataset.go);
    if (el.id === 'new-ex') { await loadCats(); return exerciseForm(null); }
    if (el.id === 'ex-del') {
      if (!await ask('Supprimer définitivement cette fiche ? Les programmes qui la citent gardent son nom, sans le lien.')) return;
      await api('/exercises/' + curEx.id, 'DELETE');
      toast('Fiche supprimée');
      return void (location.hash = 'exercices');
    }
    if (el.id === 'ex-edit') {
      await loadCats();
      return exerciseForm(await lockAndLoad('exercise', '/exercises', curEx.id));
    }
    if (el.dataset.status) {
      el.disabled = true;
      await api(`/exercises/${curEx.id}/status`, 'POST', { status: el.dataset.status });
      toast('Fiche validée, l’auteur est prévenu');
      return await renderExercise(curEx.id);
    }
    if (el.id === 'ex-refuse') { $('#rejf').hidden = false; return $('#rejf textarea').focus(); }
    if (el.id === 'rejx') { $('#rejf').hidden = true; return; }
    if (el.dataset.ktab) { exFilter.k = el.dataset.ktab; return drawExercises(); }
    if (el.dataset.add) {
      if (el.dataset.add === 'image') return $('#imgfile').click();
      blocks.push({ type: el.dataset.add, content: '' }); drawBlocks();
      return $('#bl .bitem:last-child [data-bk]')?.focus();
    }
    const bitem = el.closest('.bitem');
    if (bitem && (el.dataset.bmv || el.hasAttribute('data-brm'))) {
      const i = Number(bitem.dataset.i);
      if (el.dataset.bmv) moveItem(blocks, i, Number(el.dataset.bmv)); else blocks.splice(i, 1);
      return drawBlocks();
    }
    if (el.id === 'gcal-sync') {
      el.disabled = true;
      let c;
      do { c = await api('/calendar/sync', 'POST'); $('#gcal span').textContent = calState(c); }
      while (c.pending && $('#gcal-sync'));   // un lot par appel ; s'arrête si on quitte la page
      toast('Agenda Google à jour'); return renderCalendar(c);
    }
    if (el.id === 'logout') { await api('/auth/logout', 'POST'); me = null; return renderLogin(); }
  } catch (err) { toast(err.message); el.disabled = false; }
});

// Formulaires présents en plusieurs exemplaires : avis et lieux.
async function sendFeedback(f) {
  if (f.dataset.id) await api('/feedback/' + f.dataset.id, 'PUT', { text: f.text.value });
  else await api(`/trainings/${cur.id}/feedback`, 'POST', { member: f.dataset.member, text: f.text.value });
  toast(f.dataset.id ? 'Message modifié' : f.dataset.member === me.id ? 'Merci, c’est transmis aux référents' : 'Réponse envoyée');
  await refreshTraining();
}
async function savePlace(f) {
  const id = f.dataset.place;
  places = await api('/places' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', { ...formData(f), lock_token: id ? lock?.token : undefined });
  if (id) lock = null;   // libéré par le serveur
  const p = places.find(x => x.name === f.name.value.trim());
  toast(p && p.address && p.lat == null ? 'Lieu enregistré, mais adresse introuvable sur le plan' : id ? 'Lieu enregistré' : 'Lieu ajouté');
  await renderAdmin();
}
document.addEventListener('submit', e => {
  const action = e.target.matches('.fbf, .fbe') ? sendFeedback : e.target.matches('.placef') ? savePlace : null;
  if (action) { e.preventDefault(); submitting(e.target, action); }
});

// Mots-clés « a, b, c » : chaque suggestion complète le mot en cours, sans reprendre ceux déjà saisis.
let tagPool = [];
const tagsField = (label, value) => `<label>${label}<input name="tags" maxlength="200" value="${esc(value)}" list="tags-list" autocomplete="off" data-tags
  placeholder="Séparés par des virgules"></label><datalist id="tags-list"></datalist>`;
function fillTags(input) {
  const parts = input.value.split(','), head = parts.slice(0, -1).map(s => s.trim()).filter(Boolean);
  const used = new Set(head.map(s => s.toLowerCase())), prefix = head.length ? head.join(', ') + ', ' : '';
  $('#tags-list').innerHTML = tagPool.filter(t => !used.has(t.toLowerCase())).map(t => `<option value="${esc(prefix + t)}">`).join('');
}
document.addEventListener('focusin', e => { if (e.target.dataset.tags !== undefined) fillTags(e.target); });

document.addEventListener('input', e => {
  if (e.target.dataset.tags !== undefined) fillTags(e.target);
  const pick = e.target.name === 'place' && e.target.closest('.placepick');
  if (pick) {
    // Texte modifié à la main : les coordonnées de la suggestion précédente ne valent plus.
    pick.querySelector('[name=lat]').value = pick.querySelector('[name=lon]').value = '';
    drawPlacePreview(pick);
    clearTimeout(suggTimer); suggTimer = setTimeout(() => suggestPlaces(pick), 250);
  }
  if (e.target.closest('.gadd')) suggestMembers(e.target.form);
  const k = e.target.dataset.k, item = e.target.closest('.pitem');
  if (k && item) {
    const p = prog[Number(item.dataset.i)];
    p[k] = k === 'minutes' ? Number(e.target.value) : k === 'exercise_id' ? (Number(e.target.value) || null) : e.target.value;
    // Choisir une fiche remplit le libellé et la durée s'ils sont vides.
    const ex = k === 'exercise_id' && exercises.find(x => x.id === p.exercise_id);
    if (ex && !p.label.trim()) { p.label = ex.title; item.querySelector('[data-k=label]').value = ex.title; }
    if (ex && ex.minutes && !p.minutes) { p.minutes = ex.minutes; item.querySelector('[data-k=minutes]').value = ex.minutes; }
  }
  const bi = e.target.closest('.bitem');
  if (bi && e.target.dataset.bk) blocks[Number(bi.dataset.i)].content = e.target.value;
  if (e.target.id === 'mbq') { memberQ = e.target.value; drawMembers(); }
  if (e.target.id === 'gntag') { larpTag = e.target.value; drawLarps(); }
  if (e.target.name === 'kind' && e.target.form?.id === 'exf') e.target.form.dataset.kind = e.target.value;
  if (['exq', 'exw', 'exl'].includes(e.target.id)) { exFilter[e.target.id.slice(2)] = e.target.value; drawExercises(); }
});

document.addEventListener('change', async e => {
  const el = e.target, d = el.dataset;
  if (el.id === 'fbdm') {
    if (!await attempt(api(`/users/${encodeURIComponent(me.id)}/feedback-dm`, 'PUT', { on: el.checked }), 'Réglage enregistré')) el.checked = !el.checked;
  } else if (el.id === 'imgfile' && el.files[0]) {
    await uploadImage(el.files[0]); el.value = '';
  } else if (d.mastery) {
    const id = el.closest('[data-uid]').dataset.uid;
    await attempt(api(`/users/${encodeURIComponent(id)}/masteries/${d.mastery}`, 'PUT', { tier: Number(el.value), comment: $('#lf')?.comment.value }), 'Maîtrise enregistrée');
    await attempt(renderProfile(id));
  } else if (d.weapon) {
    await attempt(api('/weapons/' + d.weapon, 'PUT', { name: el.value }), 'Arme renommée');
    await attempt(renderAdmin());
  } else if (el.classList.contains('gmove')) {
    await attempt(placeInGroup(d.user ? { user_id: d.user } : { entry_id: Number(d.entry) }, el.value));
  } else if (el.id === 'botchansel') {
    await attempt(api('/discord/channel', 'PUT', { channel: el.value }), 'Salon des annonces mis à jour');
    await renderBotChannel();
  } else if (el.id === 'hday') { histDay = el.value; await attempt(renderHistory()); }
  else if (el.id === 'htype') { histType = el.value; histDay = ''; await attempt(renderHistory()); }
  else if (d.role && !await attempt(api(`/users/${encodeURIComponent(d.role)}/role`, 'PUT', { role: el.value }), 'Rôle mis à jour')) await attempt(renderAdmin());
});

document.addEventListener('keydown', e => {
  const pick = e.target.role === 'combobox' ? suggBox(e.target) : null, list = pick?.querySelector('.sugg');
  if (list && !list.hidden) {
    const opts = [...list.children], cur = opts.findIndex(o => o.getAttribute('aria-selected') === 'true');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = (cur + (e.key === 'ArrowDown' ? 1 : -1) + opts.length + (cur < 0 && e.key === 'ArrowUp' ? 1 : 0)) % opts.length;
      opts.forEach((o, i) => o.setAttribute('aria-selected', String(i === n)));
      e.target.setAttribute('aria-activedescendant', opts[n].id); opts[n].scrollIntoView({ block: 'nearest' });
      return;
    }
    if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); return pickSugg(pick, cur); }
    if (e.key === 'Escape') { e.stopPropagation(); return closeSugg(pick); }
  }
  // Échap sur la boîte de confirmation ne ferme qu'elle, pas le panneau dessous.
  if (e.key === 'Escape' && document.body.classList.contains('open') && !$('#ask').open) closeSheet();
});
// mousedown plutôt que click : choisir avant que le champ perde le focus.
document.addEventListener('mousedown', e => {
  const li = e.target.closest('.sugg li');
  if (li) { e.preventDefault(); pickSugg(suggBox(li), Number(li.dataset.i)); }
});
document.addEventListener('focusout', e => { if (e.target.role === 'combobox' && suggBox(e.target)) closeSugg(suggBox(e.target)); });
addEventListener('hashchange', route);

(async () => {
  try { me = await api('/me'); } catch { return renderLogin(); }
  route();
})();
