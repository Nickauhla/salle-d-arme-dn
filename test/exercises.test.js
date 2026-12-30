import { test } from 'node:test';
import assert from 'node:assert/strict';
import { youtubeId, cleanBlocks, cleanExercise, cleanProgram, programText, blocksText, Invalid } from '../src/lib.js';
import { md, foldBlocks } from '../public/md.js';

test('YouTube : formats de lien reconnus, le reste refusé', () => {
  const id = 'dQw4w9WgXcQ';
  for (const u of [id, `https://www.youtube.com/watch?v=${id}&t=42s`, `https://youtu.be/${id}?si=x`, `https://m.youtube.com/watch?v=${id}`,
    `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`, `https://www.youtube-nocookie.com/embed/${id}`])
    assert.equal(youtubeId(u), id, u);
  for (const u of ['', 'https://vimeo.com/123', `https://evil.com/watch?v=${id}`, 'https://youtu.be/court', 'javascript:alert(1)'])
    assert.equal(youtubeId(u), null, u);
});

test('blocs : nettoyage et validation', () => {
  assert.deepEqual(cleanBlocks([
    { type: 'text', content: '  Bonjour  ' }, { type: 'text', content: '   ' },
    { type: 'video', content: 'https://youtu.be/dQw4w9WgXcQ' },
    { type: 'image', content: '0f8fad5b-d9cb-469f-a165-70867728950e' },
  ]), [{ type: 'text', content: 'Bonjour' }, { type: 'video', content: 'dQw4w9WgXcQ' }, { type: 'image', content: '0f8fad5b-d9cb-469f-a165-70867728950e' }]);
  assert.throws(() => cleanBlocks([{ type: 'video', content: 'https://vimeo.com/1' }]), Invalid);
  assert.throws(() => cleanBlocks([{ type: 'image', content: '../etc/passwd' }]), Invalid);
  assert.throws(() => cleanBlocks([{ type: 'html', content: '<b>' }]), Invalid);
});

test('exercice : listes normalisées, bornes', () => {
  const e = cleanExercise({ title: ' Mur ', weapons: 'Épée, , Bouclier,Épée', level: '2', minutes: '30', tags: 'ligne' });
  assert.equal(e.title, 'Mur');
  assert.equal(e.weapons, 'Épée, Bouclier');
  assert.equal(e.minutes, 30);
  assert.throws(() => cleanExercise({ title: '' }), Invalid);
  assert.throws(() => cleanExercise({ title: 'x', minutes: 'abc' }), Invalid);
  assert.equal(e.kind, 'exercise');
  assert.throws(() => cleanExercise({ title: 'x', kind: 'video' }), Invalid);
  const r = cleanExercise({ title: 'Livre', kind: 'reference', minutes: '30', participants: '2' });
  assert.deepEqual([r.minutes, r.participants], [null, '']);
});

test('programme : lien vers une fiche conservé et journalisé', () => {
  const p = cleanProgram([{ minutes: 10, label: 'Mur', exercise_id: '4' }, { minutes: 5, label: 'Libre', exercise_id: 'x' }]);
  assert.deepEqual(p.map(i => i.exercise_id), [4, null]);
  assert.equal(programText(p), '10 min Mur [fiche 4] · 5 min Libre');
});

test('markdown : mise en forme et HTML échappé', () => {
  assert.equal(md('# Titre\n\n- un **gras**\n- deux\n\n1. a\n\nTexte *it*\nsuite'),
    '<h3>Titre</h3><ul><li>un <strong>gras</strong></li><li>deux</li></ul><ol><li>a</li></ol><p>Texte <em>it</em><br>suite</p>');
  assert.equal(md('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(md('[x](javascript:alert(1))'), '<p>[x](javascript:alert(1))</p>');
  assert.equal(md('[doc](https://a.fr/?q="x")'), '<p><a href="https://a.fr/?q=&quot;x&quot;" target="_blank" rel="noopener">doc</a></p>');
});

test('markdown : tableaux', () => {
  assert.equal(md('Avant\n| Garde | Rôle |\n|---|---|\n| **Prime** | <b> |\n| Quinte | |\nAprès'),
    '<p>Avant</p><div class="scroll"><table><thead><tr><th>Garde</th><th>Rôle</th></tr></thead><tbody>'
    + '<tr><td><strong>Prime</strong></td><td>&lt;b&gt;</td></tr><tr><td>Quinte</td><td></td></tr></tbody></table></div><p>Après</p>');
  assert.equal(md('| pas un tableau |'), '<p>| pas un tableau |</p>');
});

test('fiche : parties repliables sur plusieurs blocs, toujours refermées', () => {
  const t = content => ({ type: 'text', content }), show = (...b) => foldBlocks(b, b => `[${b.content.trim()}]`);
  const open = s => `<details class="fold"><summary>${s}</summary><div class="exbody">`, end = '<button type="button" class="foldx" data-fold>Refermer</button></div></details>';
  assert.equal(show(t('A'), t('B\n')), '[A][B]');
  assert.equal(show(t('A\n\n+++ La <suite>\r\nB'), { type: 'image', content: 'i' }, t('+++\nC')), `[A]${open('La &lt;suite&gt;')}[B][i]${end}[C]`);
  assert.equal(show(t('+++ Un\nB\n+++ Deux\nC')), `${open('Un')}[B]${end}${open('Deux')}[C]${end}`);
  assert.equal(show(t('+++\nA +++ B')), '[A +++ B]');
});

test('blocs : résumé pour le journal', () => {
  const long = 'a'.repeat(61);
  assert.equal(blocksText([{ type: 'text', content: 'Deux\n\n  lignes' }, { type: 'image', content: '0f8fad5b-d9cb' }, { type: 'video', content: 'dQw4w9WgXcQ' }]),
    'texte « Deux lignes » · image 0f8fad5b · vidéo dQw4w9WgXcQ');
  assert.equal(blocksText([{ type: 'text', content: long }]), `texte « ${'a'.repeat(60)}… »`);
  assert.equal(blocksText([]), '');
});
