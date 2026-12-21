import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleToken, gcalEvent, gcalId, pushEvent } from '../src/gcal.js';

const b64 = buf => Buffer.from(buf).toString('base64');

test('Google : JWT RS256 signé avec la clé du compte de service, puis upsert PUT → POST', async () => {
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64(await crypto.subtle.exportKey('pkcs8', privateKey)).match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
  const sa = JSON.stringify({ client_email: 'site@asso.iam.gserviceaccount.com', private_key: pem });
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, ...init });
    if (url.includes('oauth2')) return Response.json({ access_token: 'tok', expires_in: 3600 });
    return new Response('{}', { status: init.method === 'PUT' ? 404 : 200 });
  };
  const env = { GOOGLE_SERVICE_ACCOUNT: sa, GOOGLE_CALENDAR_ID: 'asso@group.calendar.google.com' };
  const t = { id: 42, title: 'Épée', date: '2027-01-10', start_time: '14:30', end_time: '18:00', place: 'Gymnase', leads: [{ name: 'Nico' }], cancelled: 0 };
  await pushEvent(env, t, 'https://site');

  const jwt = new URLSearchParams(calls[0].body).get('assertion').split('.');
  const claims = JSON.parse(Buffer.from(jwt[1], 'base64url'));
  assert.equal(claims.iss, 'site@asso.iam.gserviceaccount.com');
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/calendar.events');
  assert.ok(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, Buffer.from(jwt[2], 'base64url'), new TextEncoder().encode(`${jwt[0]}.${jwt[1]}`)));

  assert.deepEqual(calls.slice(1).map(c => [c.method, c.url.split('/events')[1]]), [['PUT', '/salledarmes42'], ['POST', '']]);
  assert.equal(JSON.parse(calls[2].body).id, 'salledarmes42');
  assert.equal(calls[1].headers.authorization, 'Bearer tok');
  assert.equal(await googleToken(sa), 'tok');   // jeton gardé : pas de nouvel appel
  assert.equal(calls.length, 3);
});

test('Google : contenu de l’évènement', () => {
  assert.match(gcalId(123), /^[0-9a-v]{5,}$/);
  const e = gcalEvent({ id: 7, title: 'Bouclier', theme: 'Mur', level: 2, date: '2027-03-28', start_time: '09:00', end_time: '12:00', place: '', leads: [], cancelled: 1, larp_name: 'Les Brumes' }, 'https://s');
  assert.equal(e.summary, 'ANNULÉ — Bouclier');
  assert.deepEqual(e.start, { dateTime: '2027-03-28T09:00:00', timeZone: 'Europe/Paris' });
  assert.equal(e.description, 'Mur\nNiveau 2 conseillé\nRéférents : à définir\nPréparation de Les Brumes\nFiche et inscription : https://s/#entrainement-7');
});
