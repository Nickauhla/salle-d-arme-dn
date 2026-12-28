// « Ajouter à mon agenda » : un évènement du site vers l'agenda personnel (lien Google Agenda ou fichier iCal).
// Copie ponctuelle : une modification ultérieure sur le site n'est pas répercutée.
import { gcalEvent } from './gcal.js';

const compact = s => s.replace(/[-:]/g, '');
const nextDay = date => new Date(Date.parse(date + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);

// Heure de Paris → instant UTC. « sv-SE » donne 'YYYY-MM-DD HH:MM:SS'.
function parisToUtc(local) {
  const guess = new Date(local + 'Z');
  const shown = new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'medium' }).format(guess).replace(' ', 'T') + 'Z');
  return new Date(2 * guess - shown).toISOString().slice(0, 19) + 'Z';
}

// Évènement commun aux deux formats. address : adresse du lieu enregistré, si elle est connue.
const place = (name, address) => [name, address].filter(Boolean).join(', ');
export function trainingAgenda(t, origin, address) {
  const e = gcalEvent(t, origin);
  return { uid: `entrainement-${t.id}`, title: e.summary, description: e.description, location: place(t.place, address),
    url: e.source.url, start: e.start.dateTime, end: e.end.dateTime };
}
// GN : journées entières, la fin est exclue dans les deux formats.
export function larpAgenda(l, origin, address) {
  const url = `${origin}/#gn-${l.id}`;
  return { uid: `gn-${l.id}`, title: l.name, description: [l.url && `Site de l’organisation : ${l.url}`, `Fiche : ${url}`].filter(Boolean).join('\n'),
    location: place(l.place, address), url, start: l.start_date, end: nextDay(l.end_date) };
}

export const googleLink = e => 'https://calendar.google.com/calendar/render?' + new URLSearchParams({
  action: 'TEMPLATE', text: e.title, dates: `${compact(e.start)}/${compact(e.end)}`, ctz: 'Europe/Paris', details: e.description, location: e.location });

// Fichier iCal (RFC 5545) : textes échappés, lignes de plus de 75 octets repliées (18 caractères UTF-8 = 72 octets au plus).
const text = s => String(s).replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n');
const fold = line => new TextEncoder().encode(line).length <= 75 ? line : line.match(/.{1,18}/gu).join('\r\n ');
export function icsFile(e, host, now = new Date()) {
  const at = (name, v) => v.includes('T') ? `${name}:${compact(parisToUtc(v))}` : `${name};VALUE=DATE:${compact(v)}`;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//La Salle d’Armes//FR', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${e.uid}@${host}`, `DTSTAMP:${compact(now.toISOString().slice(0, 19))}Z`, at('DTSTART', e.start), at('DTEND', e.end),
    `SUMMARY:${text(e.title)}`, `DESCRIPTION:${text(e.description)}`, `LOCATION:${text(e.location)}`, `URL:${e.url}`,
    'END:VEVENT', 'END:VCALENDAR'].map(l => fold(l) + '\r\n').join('');
}
