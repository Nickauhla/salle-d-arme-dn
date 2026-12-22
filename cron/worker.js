// Worker planifié : Cloudflare Pages ne gère pas les tâches planifiées, ce Worker appelle donc le site.
// 17 h UTC : /api/cron (publication des entraînements à 7 jours, rappels de la veille, récapitulatif).
// 19 h et 20 h UTC : /api/cron/feedback (demandes d'avis, envoyées par le seul passage d'après 21 h à Paris).
export default {
  async scheduled(event, env, ctx) {
    const path = event.cron === '0 17 * * *' ? '/api/cron' : '/api/cron/feedback';
    ctx.waitUntil(fetch(env.SITE_URL + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-cron-secret': env.CRON_SECRET },
      body: '{}',
    }).then(async r => console.log(path, r.status, await r.text())));
  },
};
