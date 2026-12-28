// Appels à l'API Discord avec le jeton du bot : utilisé par le site et par le Worker planifié (cron/).

export async function discordApi(env, path, method = 'GET', body) {
  const r = await fetch('https://discord.com/api/v10' + path, {
    method, headers: { authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!r.ok) throw Object.assign(new Error(`Discord ${method} ${path} : ${r.status} ${await r.text()}`),
    { status: r.status, retryAfter: Number(r.headers.get('retry-after')) || 0 });
  return r.status === 204 ? null : r.json();
}

export async function sendDM(env, uid, msg) {
  const dm = await discordApi(env, '/users/@me/channels', 'POST', { recipient_id: uid });
  return discordApi(env, `/channels/${dm.id}/messages`, 'POST', msg);
}
