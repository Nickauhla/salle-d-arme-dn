import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cron/worker.js';

// Envoie un paquet ; reply(id) donne la réponse de Discord à l'ouverture du canal de ce membre.
async function run(messages, reply) {
  const done = {}, calls = [];
  mock.method(console, 'error', () => {});
  mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push([url.slice(27), init.headers.authorization, body]);
    return body.recipient_id ? reply(body.recipient_id) : Response.json({ id: 'm' });
  });
  try {
    await worker.queue({ messages: messages.map(([to, attempts]) => ({
      body: { to, msg: { content: 'salut ' + to }, what: 'rappel' }, attempts,
      ack: () => done[to] = 'ok', retry: o => done[to] = o.delaySeconds })) }, { DISCORD_BOT_TOKEN: 'bot' });
  } finally { mock.restoreAll(); }
  return { done, calls };
}
const open = id => Response.json({ id: 'dm-' + id });

test('file des MP : envoi, avec le jeton du bot', async () => {
  const { done, calls } = await run([['1', 1]], open);
  assert.deepEqual(done, { 1: 'ok' });
  assert.deepEqual(calls, [['/users/@me/channels', 'Bot bot', { recipient_id: '1' }], ['/channels/dm-1/messages', 'Bot bot', { content: 'salut 1' }]]);
});

test('file des MP : chaque échec est traité seul', async () => {
  const { done, calls } = await run([['ferme', 1], ['debit', 1], ['long', 1], ['panne', 2], ['reseau', 3], ['dernier', 4], ['bon', 1]], id => {
    if (id === 'ferme') return new Response('{"code":50007}', { status: 403 });
    if (id === 'debit') return new Response('{}', { status: 429, headers: { 'retry-after': '1.5' } });
    if (id === 'long') return new Response('{}', { status: 429, headers: { 'retry-after': '900.2' } });
    if (id === 'panne' || id === 'dernier') return new Response('panne', { status: 500 });
    if (id === 'reseau') throw new TypeError('fetch failed');
    return open(id);
  });
  assert.deepEqual(done, { ferme: 'ok', debit: 300, long: 901, panne: 600, reseau: 900, dernier: 'ok', bon: 'ok' });
  assert.equal(calls.filter(c => c[0].includes('/channels/')).length, 1);   // un seul message vraiment envoyé
});
