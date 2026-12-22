import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanFeedback, feedbackOpen, feedbackTime, feedbackRequest, feedbackModal, Invalid } from '../src/lib.js';

test('avis : texte nettoyé, vide refusé', () => {
  assert.equal(cleanFeedback('  super séance  '), 'super séance');
  assert.equal(cleanFeedback('x'.repeat(3000)).length, 2000);
  assert.throws(() => cleanFeedback('   '), Invalid);
});

test('avis : ouvert du jour de la séance à 7 jours après', () => {
  const now = new Date('2026-12-22T20:30:00Z');   // 21 h 30 à Paris
  assert.equal(feedbackOpen('2026-12-22', now), true);
  assert.equal(feedbackOpen('2026-12-15', now), true);
  assert.equal(feedbackOpen('2026-12-14', now), false);
  assert.equal(feedbackOpen('2026-12-23', now), false);   // pas encore eu lieu
});

test('avis : 21 h à Paris, été comme hiver', () => {
  assert.equal(feedbackTime(new Date('2026-12-22T19:00:00Z')), false);   // hiver : 20 h
  assert.equal(feedbackTime(new Date('2026-12-22T20:00:00Z')), true);    // hiver : 21 h
  assert.equal(feedbackTime(new Date('2026-07-01T19:00:00Z')), true);    // été : 21 h
  assert.equal(feedbackTime(new Date('2026-07-01T21:59:00Z')), true);    // été : 23 h 59
});

test('avis : MP et formulaire Discord', () => {
  const t = { id: 4, title: 'Bouclier et épée, perfectionnement avancé', date: '2026-12-22' };
  const m = feedbackRequest(t, 'https://site.test');
  assert.match(m.content, /Merci de ta présence à l’entraînement d’aujourd’hui/);
  assert.match(m.content, /mardi 22 décembre/);
  assert.deepEqual(m.components[0].components[0], { type: 2, style: 1, label: 'Donner mon avis', custom_id: 'fb:4' });
  const f = feedbackModal(t);
  assert.equal(f.type, 9);
  assert.equal(f.data.custom_id, 'fbm:4');
  assert.ok(f.data.title.length <= 45);   // limite Discord
  assert.equal(feedbackModal(t, true).data.components[0].components[0].label, 'Ta réponse');
});
