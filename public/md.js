// Markdown minimal et sûr : titres (#, ##, ###), listes (- ou 1.), **gras**, *italique*, [lien](https://…).
// Tout le texte est échappé avant la mise en forme : aucune balise HTML saisie n'est interprétée.
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const inline = s => esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\*(.+?)\*/g, '<em>$1</em>')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

export function md(src) {
  const out = [];
  let list = null, para = [];
  const flush = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
  const close = () => { if (list) out.push(`</${list}>`); list = null; };
  for (const line of String(src ?? '').split(/\r?\n/)) {
    let m;
    if (!line.trim()) { flush(); close(); continue; }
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
