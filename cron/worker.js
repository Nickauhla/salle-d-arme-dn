// Worker planifié : Cloudflare Pages ne gère ni les tâches planifiées ni la lecture d'une file, ce Worker s'en charge.
// 17 h UTC : /api/cron (publication des entraînements le mercredi, rappels de la veille, récapitulatif).
// 19 h et 20 h UTC : /api/cron/feedback (demandes d'avis, envoyées par le seul passage d'après 21 h à Paris).
// Le site met les MP de ces tâches en file (DM_QUEUE) ; ils sont envoyés ici, par paquets : l'offre gratuite
// limite chaque exécution à 50 appels externes, et un MP en coûte 2.
import { sendDM } from '../src/discord.js';

const TRIES = 4;   // premier essai + max_retries de wrangler.toml

export default {
  async scheduled(event, env, ctx) {
    const path = event.cron === '0 17 * * *' ? '/api/cron' : '/api/cron/feedback';
    ctx.waitUntil(fetch(env.SITE_URL + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-cron-secret': env.CRON_SECRET },
      body: '{}',
    }).then(async r => console.log(path, r.status, await r.text())));
  },

  // Chaque MP est validé ou relancé seul : un échec ne renvoie pas ceux du même paquet déjà partis.
  async queue(batch, env) {
    for (const m of batch.messages) {
      const { to, msg, what } = m.body;
      try {
        await sendDM(env, to, msg);
        m.ack();
      } catch (e) {
        // Refus définitif (MP fermés, jeton invalide) : relancer n'y changerait rien. Débit limité, panne ou réseau : plus tard.
        const lost = (e.status >= 400 && e.status < 500 && e.status !== 429) || m.attempts >= TRIES;
        console.error(what, to, lost ? 'abandonné' : `essai ${m.attempts}, sera relancé`, e.message);
        if (lost) m.ack();
        else m.retry({ delaySeconds: Math.max(300 * m.attempts, Math.ceil(e.retryAfter || 0)) });
      }
    }
  },
};
