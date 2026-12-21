// Worker planifié : Cloudflare Pages ne gère pas les tâches planifiées, ce Worker appelle donc
// chaque jour /api/cron du site (publication des entraînements à 7 jours et rappels de la veille).
export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(fetch(env.SITE_URL + '/api/cron', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-cron-secret': env.CRON_SECRET },
      body: '{}',
    }).then(async r => console.log('cron', r.status, await r.text())));
  },
};
