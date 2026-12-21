// La Salle d'Armes — front sans framework. Vues : #planning, #entrainement-<id>, #historique, #membres.
const $ = s => document.querySelector(s);
const main = $('#main'), sheet = $('#sheet');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let me = null, users = null, cur = null, prog = [], histType = '';

// ---------- dates (heure locale) ----------
const DAY = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const MONTH = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = d => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -((d.getDay() + 6) % 7));
const longDate = s => { const d = parse(s); return `${DAY[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTH[d.getMonth()]}`; };
const when = at => new Date(at.replace(' ', 'T') + 'Z').toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
let weekStart = monday(new Date());

// ---------- outils ----------
async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/me') { me = null; renderLogin(); }
  if (!r.ok) throw new Error(data.error || 'Erreur ' + r.status);
  return data;
}
const canEdit = () => me?.role === 'referent' || me?.role === 'admin';
const initials = n => String(n).split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const avatar = u => u.avatar
  ? `<img class="av" src="https://cdn.discordapp.com/avatars/${esc(u.id)}/${esc(u.avatar)}.png?size=64" alt="">`
  : `<span class="av" aria-hidden="true">${esc(initials(u.name))}</span>`;
function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2500);
}
const change = (b, a) => `${b != null ? `<q>${esc(b)}</q> → ` : ''}<q>${esc(a ?? '—')}</q>`;

// ---------- navigation ----------
function nav(h) {
  const links = [['planning', 'Planning'], ...(canEdit() ? [['historique', 'Historique']] : []), ...(me.role === 'admin' ? [['membres', 'Membres']] : [])];
  const on = h.startsWith('entrainement') ? 'planning' : h;
  $('#nav').innerHTML = links.map(([k, l]) => `<a href="#${k}" class="${k === on ? 'on' : ''}">${l}</a>`).join('')
    + `<span class="me">${avatar(me)}${esc(me.name)}<button class="btn alt small" id="logout">Déconnexion</button></span>`;
}

async function route() {
  if (!me) return;
  const h = location.hash.slice(1) || 'planning';
  nav(h);
  try {
    if (h === 'historique' && canEdit()) { closeSheet(false); return await renderHistory(); }
    if (h === 'membres' && me.role === 'admin') { closeSheet(false); return await renderMembers(); }
    if (main.dataset.view !== 'planning') await renderPlanning();
    const m = h.match(/^entrainement-(\d+)$/);
    if (m) await showTraining(+m[1]); else closeSheet(false);
  } catch (e) { if (me) toast(e.message); }
}

function renderLogin() {
  $('#nav').innerHTML = '';
  closeSheet(false);
  main.dataset.view = 'login';
  main.innerHTML = `<div class="login"><h2>Bienvenue à la salle d’armes</h2>
    <p>Planning et programme des entraînements d’escrime GN de l’association. Réservé aux membres du serveur Discord.</p>
    <a class="discord" href="/api/auth/login">Se connecter avec Discord</a></div>`;
}

// ---------- planning ----------
const overlaps = (a, b) => a.id !== b.id && a.date === b.date && a.start_time < b.end_time && b.start_time < a.end_time;

function card(t, all) {
  const par = all.some(o => overlaps(t, o) && !o.cancelled) && !t.cancelled;
  const sub = [t.theme, t.level && `niveau ${t.level} conseillé`].filter(Boolean).map(esc).join(' · ');
  return `<button class="ent${t.cancelled ? ' cancel' : ''}" data-open="${t.id}">
    ${par ? '<span class="par">En parallèle</span>' : ''}
    <div class="tm">${esc(t.start_time)} – ${esc(t.end_time)}${t.place ? ' · ' + esc(t.place) : ''}</div>
    <h3>${esc(t.title)}</h3>${t.cancelled ? '<span class="tagc">Annulé</span>' : ''}
    ${sub ? `<div class="th">${sub}</div>` : ''}
    <div class="meta">${t.leads.length ? esc(t.leads.map(l => l.name).join(', ')) : 'Référent à définir'}</div></button>`;
}

async function renderPlanning() {
  const end = addDays(weekStart, 6);
  const list = await api(`/trainings?from=${iso(weekStart)}&to=${iso(end)}`);
  const days = [...new Set(list.map(t => t.date))], today = iso(new Date());
  const label = weekStart.getMonth() === end.getMonth()
    ? `${weekStart.getDate()} au ${end.getDate()} ${MONTH[end.getMonth()]} ${end.getFullYear()}`
    : `${weekStart.getDate()} ${MONTH[weekStart.getMonth()]} au ${end.getDate()} ${MONTH[end.getMonth()]} ${end.getFullYear()}`;
  main.dataset.view = 'planning';
  main.innerHTML = `<div class="wrap">
    <div class="wk"><h2>Semaine du ${label}</h2>
      <div class="row">
        <button class="icon" data-wk="-1" aria-label="Semaine précédente">‹</button>
        <button class="btn alt small" data-wk="0">Cette semaine</button>
        <button class="icon" data-wk="1" aria-label="Semaine suivante">›</button>
        ${canEdit() ? '<button class="btn small" id="new-t">+ Entraînement</button><button class="btn alt small" id="new-s">+ Série</button>' : ''}
      </div></div>
    ${days.length ? days.map(d => { const x = parse(d); return `<div class="day${d === today ? ' today' : ''}">
        <div class="dn"><b>${x.getDate()}</b><span>${DAY[(x.getDay() + 6) % 7]}</span></div>
        <div class="ents">${list.filter(t => t.date === d).map(t => card(t, list)).join('')}</div></div>`; }).join('')
      : '<p class="empty">Aucun entraînement cette semaine.</p>'}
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
  document.body.classList.remove('open');
  cur = null;
  if (updateHash && location.hash.startsWith('#entrainement')) location.hash = 'planning';
}

async function showTraining(id) {
  const t = cur = await api('/trainings/' + id);
  const total = t.program.reduce((a, p) => a + p.minutes, 0);
  const kicker = [t.theme, t.level && `niveau ${t.level} conseillé`].filter(Boolean).map(esc).join(' · ');
  openSheet(`<button class="icon x" data-close aria-label="Fermer">×</button>
    ${kicker ? `<div class="kicker">${kicker}</div>` : ''}
    <h2 id="sheet-title">${esc(t.title)}${t.cancelled ? ' <span class="tagc">Annulé</span>' : ''}</h2>
    <div class="facts"><span><b>${longDate(t.date)}</b>, ${esc(t.start_time)} – ${esc(t.end_time)}</span>
      ${t.place ? `<span>${esc(t.place)}</span>` : ''}${t.series_id ? '<span>Séance d’une série</span>' : ''}</div>
    ${canEdit() ? `<div class="acts"><button class="btn" id="edit">Modifier</button>
      <button class="btn warn" id="toggle-cancel">${t.cancelled ? 'Rétablir la séance' : 'Annuler la séance'}</button></div>` : ''}
    <h3>Référents</h3>
    <div class="people">${t.leads.length ? t.leads.map(l => `<span>${avatar(l)}${esc(l.name)}</span>`).join('') : '<span class="muted">À définir</span>'}</div>
    <h3>Programme${total ? ` · ${total} min` : ''}</h3>
    ${t.program.length ? `<ol class="prog">${t.program.map(p => `<li><span class="d">${p.minutes}′</span>
      <div>${esc(p.label)}${p.note ? `<small>${esc(p.note)}</small>` : ''}</div></li>`).join('')}</ol>` : '<p class="muted">Programme pas encore défini.</p>'}
    ${t.gear ? `<h3>Matériel à prévoir</h3><p class="pre">${esc(t.gear)}</p>` : ''}
    ${t.history ? `<h3>Historique</h3><div class="hist">${t.history.map(h =>
      `<div>${when(h.at)} — <b>${esc(h.actor)}</b> · ${esc(h.field)} : ${change(h.before, h.after)}</div>`).join('') || 'Aucune modification.'}</div>` : ''}`);
}

const payload = (t, extra = {}) => ({ ...t, leads: t.leads.map(l => l.id), ...extra });

// ---------- formulaire entraînement / série ----------
async function editForm(t, series = false) {
  users ??= await api('/users');
  const leads = users.filter(u => u.role !== 'member'), sel = new Set((t?.leads || []).map(l => l.id));
  const defDate = iso(weekStart) <= iso(new Date()) && iso(new Date()) <= iso(addDays(weekStart, 6)) ? iso(new Date()) : iso(weekStart);
  openSheet(`<button class="icon x" data-close aria-label="Fermer">×</button>
    <h2 id="sheet-title">${series ? 'Nouvelle série' : t?.id ? 'Modifier l’entraînement' : 'Nouvel entraînement'}</h2>
    ${series ? '<p class="muted">Une séance est créée chaque semaine sur la période ; chacune reste modifiable ensuite.</p>' : ''}
    <form id="tf" novalidate>
      <label>Titre<input name="title" required maxlength="120" value="${esc(t?.title)}"></label>
      <label>Thématique<input name="theme" maxlength="80" value="${esc(t?.theme)}" placeholder="Épée et bouclier, préparation GN…"></label>
      ${series
        ? `<div class="grid2"><label>Jour<select name="weekday">${DAY.map((d, i) => `<option value="${i}">${d}</option>`).join('')}</select></label>
           <label>Du<input type="date" name="from" required value="${defDate}"></label><label>Au<input type="date" name="to" required></label></div>`
        : `<label>Date<input type="date" name="date" required value="${esc(t?.date || defDate)}"></label>`}
      <div class="grid2">
        <label>Début<input type="time" name="start_time" required value="${esc(t?.start_time || '19:30')}"></label>
        <label>Fin<input type="time" name="end_time" required value="${esc(t?.end_time || '22:00')}"></label>
        <label>Niveau conseillé<select name="level"><option value="">Tous niveaux</option>
          ${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${t?.level === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      </div>
      <label>Lieu<input name="place" maxlength="160" value="${esc(t?.place)}"></label>
      <fieldset><legend>Référents</legend><div class="checks">${leads.map(u =>
        `<label><input type="checkbox" name="leads" value="${esc(u.id)}" ${sel.has(u.id) ? 'checked' : ''}>${esc(u.name)}</label>`).join('')
        || '<span class="muted">Aucun référent nommé pour l’instant.</span>'}</div></fieldset>
      <fieldset><legend>Programme</legend><div id="pl"></div><button type="button" class="btn alt small" id="padd">+ Ajouter un bloc</button></fieldset>
      <label>Matériel à prévoir<textarea name="gear" maxlength="1000">${esc(t?.gear)}</textarea></label>
      <p class="err" id="ferr" role="alert"></p>
      <div class="acts"><button class="btn">${series ? 'Créer la série' : 'Enregistrer'}</button>
        <button type="button" class="btn alt" ${t?.id ? `data-back="${t.id}"` : 'data-close'}>Fermer sans enregistrer</button></div>
    </form>`);
  prog = (t?.program || []).map(p => ({ ...p }));
  drawProg();
  $('#tf').onsubmit = e => { e.preventDefault(); save(e.target, t, series); };
}

function drawProg() {
  $('#pl').innerHTML = prog.map((p, i) => `<div class="pitem" data-i="${i}">
      <label>Minutes<input type="number" min="0" max="600" data-k="minutes" value="${p.minutes}"></label>
      <div class="f"><label>Bloc<input data-k="label" maxlength="200" value="${esc(p.label)}" placeholder="Échauffement, exercice, combat libre…"></label>
        <label>Note<input data-k="note" maxlength="500" value="${esc(p.note)}"></label></div>
      <div class="b"><button type="button" class="icon" data-mv="-1" aria-label="Monter le bloc">↑</button>
        <button type="button" class="icon" data-mv="1" aria-label="Descendre le bloc">↓</button>
        <button type="button" class="icon" data-rm aria-label="Supprimer le bloc">×</button></div></div>`).join('')
    || '<p class="muted">Aucun bloc pour l’instant.</p>';
}

async function save(form, t, series) {
  const f = new FormData(form);
  const body = Object.fromEntries([...f.entries()].filter(([k]) => k !== 'leads'));
  body.leads = f.getAll('leads');
  body.program = prog;
  const btn = form.querySelector('.btn'); btn.disabled = true;
  try {
    if (series) {
      const r = await api('/series', { method: 'POST', body: { ...body, weekday: Number(body.weekday) } });
      weekStart = monday(parse(r.dates[0]));
      closeSheet(); await renderPlanning();
      toast(`${r.created} séances créées`);
    } else if (t?.id) {
      await api('/trainings/' + t.id, { method: 'PUT', body: { ...body, cancelled: t.cancelled } });
      await renderPlanning(); await showTraining(t.id);
      toast('Modifications enregistrées');
    } else {
      const n = await api('/trainings', { method: 'POST', body });
      weekStart = monday(parse(n.date));
      await renderPlanning();
      location.hash = 'entrainement-' + n.id;
      toast('Entraînement créé');
    }
  } catch (e) { $('#ferr').textContent = e.message; btn.disabled = false; }
}

// ---------- historique ----------
async function renderHistory() {
  const rows = await api('/history' + (histType ? '?type=' + encodeURIComponent(histType) : ''));
  main.dataset.view = 'historique';
  main.innerHTML = `<div class="wrap"><div class="wk"><h2>Historique des modifications</h2></div>
    <div class="tools"><label>Objet<select id="htype">${[['', 'Tout'], ['entraînement', 'Entraînements'], ['profil', 'Profils']]
      .map(([v, l]) => `<option value="${v}" ${v === histType ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    ${rows.length ? `<div class="scroll"><table><thead><tr><th>Date</th><th>Auteur</th><th>Objet</th><th>Champ</th><th>Changement</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${when(r.at)}</td><td>${esc(r.actor)}</td>
        <td>${r.object_type === 'entraînement' ? `<a href="#entrainement-${esc(r.object_id)}">${esc(r.label || 'Entraînement ' + r.object_id)}</a>` : esc(r.label || r.object_id)}</td>
        <td>${esc(r.field)}</td><td class="chg">${change(r.before, r.after)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">Aucune modification enregistrée.</p>'}</div>`;
}

// ---------- membres (admin) ----------
const ROLE = { member: 'Membre', referent: 'Référent', admin: 'Administrateur' };
async function renderMembers() {
  users = await api('/users');
  main.dataset.view = 'membres';
  main.innerHTML = `<div class="wrap"><div class="wk"><h2>Membres</h2></div>
    <p class="muted">Un compte est créé à la première connexion Discord. Les référents peuvent éditer le planning ; chaque changement de rôle est historisé.</p>
    <div class="scroll"><table><thead><tr><th>Membre</th><th>Rôle</th></tr></thead><tbody>
    ${users.map(u => `<tr><td><span class="people"><span>${avatar(u)}${esc(u.name)}</span></span></td>
      <td><select data-role="${esc(u.id)}" aria-label="Rôle de ${esc(u.name)}" ${u.id === me.id ? 'disabled' : ''}>
        ${Object.entries(ROLE).map(([k, l]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}
    </tbody></table></div></div>`;
}

// ---------- évènements ----------
document.addEventListener('click', async e => {
  const el = e.target.closest('button, [data-open], #veil');
  if (!el) return;
  try {
    if (el.id === 'veil' || el.hasAttribute('data-close')) return closeSheet();
    if (el.dataset.open) return void (location.hash = 'entrainement-' + el.dataset.open);
    if (el.dataset.back) return await showTraining(el.dataset.back);
    if (el.dataset.wk) {
      weekStart = el.dataset.wk === '0' ? monday(new Date()) : addDays(weekStart, 7 * Number(el.dataset.wk));
      return await renderPlanning();
    }
    if (el.id === 'new-t') return await editForm(null);
    if (el.id === 'new-s') return await editForm(null, true);
    if (el.id === 'edit') return await editForm(cur);
    if (el.id === 'toggle-cancel') {
      el.disabled = true;
      await api('/trainings/' + cur.id, { method: 'PUT', body: payload(cur, { cancelled: !cur.cancelled }) });
      const id = cur.id; await renderPlanning(); await showTraining(id);
      return toast('Séance mise à jour');
    }
    if (el.id === 'padd') { prog.push({ minutes: 15, label: '', note: '' }); drawProg(); return $('#pl .pitem:last-child [data-k=label]')?.focus(); }
    const item = el.closest('.pitem');
    if (item && (el.dataset.mv || el.hasAttribute('data-rm'))) {
      const i = Number(item.dataset.i);
      if (el.hasAttribute('data-rm')) prog.splice(i, 1);
      else { const j = i + Number(el.dataset.mv); if (j < 0 || j >= prog.length) return; [prog[i], prog[j]] = [prog[j], prog[i]]; }
      return drawProg();
    }
    if (el.id === 'logout') { await api('/auth/logout', { method: 'POST', body: {} }); me = null; return renderLogin(); }
  } catch (err) { toast(err.message); el.disabled = false; }
});

document.addEventListener('input', e => {
  const k = e.target.dataset.k, item = e.target.closest('.pitem');
  if (k && item) prog[Number(item.dataset.i)][k] = k === 'minutes' ? Number(e.target.value) : e.target.value;
});

document.addEventListener('change', async e => {
  if (e.target.id === 'htype') { histType = e.target.value; return renderHistory().catch(err => toast(err.message)); }
  const id = e.target.dataset.role;
  if (id) {
    try { await api(`/users/${encodeURIComponent(id)}/role`, { method: 'PUT', body: { role: e.target.value } }); toast('Rôle mis à jour'); }
    catch (err) { toast(err.message); await renderMembers(); }
  }
});

document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('open')) closeSheet(); });
addEventListener('hashchange', route);

(async () => {
  try { me = await api('/me'); } catch { return renderLogin(); }
  route();
})();
