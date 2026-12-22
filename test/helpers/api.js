// Banc d'essai de l'API : vraie D1 (Miniflare via wrangler) en mémoire, migrations rejouées dans l'ordre.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import { onRequest } from '../../functions/api/[[path]].js';
import { signSession } from '../../src/lib.js';

const SECRET = 'secret-de-test';

export async function startApi(vars = {}) {
  // Seule la base est reprise du proxy : pas de .dev.vars (DEV_LOGIN, jetons) dans les tests.
  const proxy = await getPlatformProxy({ persist: false });
  const db = proxy.env.DB;
  // Une instruction par « ; » en fin de ligne (le « ; » d'un corps de trigger est en milieu de ligne).
  for (const f of readdirSync('migrations').sort()) {
    const sql = readFileSync(join('migrations', f), 'utf8').replace(/--.*$/gm, '');
    await db.batch(sql.split(/;\s*$/m).map(q => q.trim()).filter(Boolean).map(q => db.prepare(q)));
  }
  const env = { DB: db, SESSION_SECRET: SECRET, ...vars };

  const user = async (id, role = 'member') => {
    await db.prepare('INSERT INTO users (id, name, role) VALUES (?, ?, ?)').bind(id, id, role).run();
    return id;
  };
  // Appel de l'API comme le navigateur : cookie de session signé, JSON.
  // raw : corps envoyé tel quel (image, interaction Discord) au lieu du JSON.
  const call = async (as, method, path, body, { host = 'https://site.test', headers = {}, raw } = {}) => {
    const h = { 'content-type': 'application/json', ...headers };
    if (as) h.cookie = 'sid=' + await signSession(SECRET, as);
    const waits = [];
    const res = await onRequest({
      request: new Request(host + '/api' + path, { method, headers: h, body: method === 'GET' ? undefined : raw ?? JSON.stringify(body ?? {}) }),   // comme le front : toujours un JSON
      env, waitUntil: p => waits.push(p),
    });
    await Promise.all(waits);
    const bytes = new Uint8Array(await res.arrayBuffer()), text = new TextDecoder().decode(bytes);
    let data = text; try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, bytes, headers: res.headers };
  };
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
  const stop = () => proxy.dispose();
  return { env, db, user, call, all, stop };
}
