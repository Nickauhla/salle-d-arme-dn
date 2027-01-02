import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyDiscord, discordMessage, parisDate, announceUntil, frDate } from '../src/lib.js';

const hex = buf => Buffer.from(buf).toString('hex');

test('signature Discord : valide, falsifiée, mauvaise clé', async () => {
  const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const pub = hex(await crypto.subtle.exportKey('raw', publicKey));
  const body = '{"type":1}', ts = '1700000000';
  const sig = hex(await crypto.subtle.sign('Ed25519', privateKey, new TextEncoder().encode(ts + body)));
  assert.equal(await verifyDiscord(pub, sig, ts, body), true);
  assert.equal(await verifyDiscord(pub, sig, ts, '{"type":2}'), false);
  assert.equal(await verifyDiscord(pub, sig, '1700000001', body), false);
  const other = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  assert.equal(await verifyDiscord(hex(await crypto.subtle.exportKey('raw', other.publicKey)), sig, ts, body), false);
  assert.equal(await verifyDiscord(pub, 'zz', ts, body), false);
  assert.equal(await verifyDiscord('', sig, ts, body), false);
});

test('message du bot : boutons, inscrits, annulation', () => {
  const t = { id: 7, title: 'Combat de masse', date: '2027-01-09', start_time: '14:00', end_time: '18:00', place: 'Terrain', theme: 'Prépa GN', level: 2, leads: [{ name: 'Ysolde' }], cancelled: 0 };
  const m = discordMessage(t, [{ name: 'Korvak' }, { name: 'Naïa' }], 'https://x.pages.dev');
  assert.equal(m.embeds[0].title, 'Combat de masse');
  assert.equal(m.embeds[0].url, 'https://x.pages.dev/#entrainement-7');
  assert.match(m.embeds[0].description, /samedi 9 janvier/);
  assert.deepEqual(m.embeds[0].fields[0], { name: 'Inscrits (2)', value: 'Korvak, Naïa' });
  assert.deepEqual(m.components[0].components.map(c => c.custom_id ?? c.url), ['join:7', 'leave:7', 'https://x.pages.dev/#entrainement-7']);
  assert.deepEqual(m.allowed_mentions, { parse: [] });
  const c = discordMessage({ ...t, cancelled: 1 }, [], 'https://x.pages.dev');
  assert.equal(c.embeds[0].title, 'ANNULÉ — Combat de masse');
  assert.deepEqual(c.components, []);
  const many = discordMessage(t, Array.from({ length: 120 }, (_, i) => ({ name: 'Membre au nom assez long ' + i })), 'https://x');
  assert.ok(many.embeds[0].fields[0].value.length <= 1024);
});

test('annonce : le mercredi soir qui précède la séance', () => {
  const at = s => announceUntil(new Date(s));
  assert.equal(at('2027-01-06T16:59:00Z'), '2027-01-06');   // mercredi avant 17 h UTC : dimanche 10 attend
  assert.equal(at('2027-01-06T17:00:00Z'), '2027-01-13');   // passage du cron : du jeudi 7 au mercredi 13
  assert.equal(at('2027-01-10T12:00:00Z'), '2027-01-13');
  assert.equal(at('2027-01-13T12:00:00Z'), '2027-01-13');
});

test('dates de Paris', () => {
  // 23 h 30 UTC le 31 décembre = 0 h 30 le 1er janvier à Paris
  assert.equal(parisDate(0, new Date('2026-12-31T23:30:00Z')), '2027-01-01');
  assert.equal(parisDate(1, new Date('2026-12-31T22:30:00Z')), '2027-01-01');
  assert.equal(parisDate(7, new Date('2027-03-28T12:00:00Z')), '2027-04-04');
  assert.equal(frDate('2027-01-05'), 'mardi 5 janvier');
});
