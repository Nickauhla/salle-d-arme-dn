// Markdown minimal et sûr : titres (#, ##, ###), listes (- ou 1.), tableaux (| a | b |), **gras**, *italique*, [lien](https://…).
// Tout le texte est échappé avant la mise en forme : aucune balise HTML saisie n'est interprétée.
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const inline = s => esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\*(.+?)\*/g, '<em>$1</em>')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()));
const row = (l, tag) => `<tr>${cells(l).map(c => `<${tag}>${c}</${tag}>`).join('')}</tr>`;

export function md(src) {
  const out = [], lines = String(src ?? '').split(/\r?\n/);
  let list = null, para = [];
  const flush = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
  const close = () => { if (list) out.push(`</${list}>`); list = null; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if (!line.trim()) { flush(); close(); continue; }
    // Tableau : une ligne d'en-tête, une ligne |---|---|, puis les lignes qui commencent par |.
    if (/^\s*\|/.test(line) && /^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(lines[i + 1] ?? '')) {
      flush(); close();
      const head = row(line, 'th'), body = [];
      for (i += 2; /^\s*\|/.test(lines[i] ?? ''); i++) body.push(row(lines[i], 'td'));
      i--;
      out.push(`<div class="scroll"><table><thead>${head}</thead><tbody>${body.join('')}</tbody></table></div>`);
      continue;
    }
    if ((m = line.match(/^(#{1,3})\s+(.*)/))) {
      flush(); close();
      const h = m[1].length + 2;
      out.push(`<h${h}>${inline(m[2])}</h${h}>`);
      continue;
    }
    if ((m = line.match(/^\s*(?:[-*]|(\d+)[.)])\s+(.*)/))) {
      const t = m[1] ? 'ol' : 'ul';
      flush();
      if (list !== t) { close(); out.push(`<${t}>`); list = t; }
      out.push(`<li>${inline(m[2])}</li>`);
      continue;
    }
    close();
    para.push(line);
  }
  flush(); close();
  return out.join('');
}

// Contenu d'une fiche. Dans un bloc de texte, une ligne « +++ Titre » ouvre une partie repliable et « +++ » la ferme ;
// elle peut couvrir plusieurs blocs. Une partie se ferme aussi à l'ouverture de la suivante ou à la fin de la fiche.
export function foldBlocks(blocks, blockHtml) {
  let html = '', open = false;
  const close = () => { if (open) html += '<button type="button" class="foldx" data-fold>Refermer</button></div></details>'; open = false; };
  for (const b of blocks) {
    if (b.type !== 'text') { html += blockHtml(b); continue; }
    b.content.split(/^\+\+\+[ \t]*(.*)$/m).forEach((part, i) => {   // indices impairs : titres des marqueurs
      const text = part.trim();
      if (i % 2 === 0) { if (text) html += blockHtml({ ...b, content: part }); return; }
      close();
      if (text) { html += `<details class="fold"><summary>${esc(text)}</summary><div class="exbody">`; open = true; }
    });
  }
  close();
  return html;
}
