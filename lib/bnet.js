// Battle.net API client for WoW: Forever (same rules as armurerie/forever_api/client.py):
// namespaces profile-forever-{region} / static-forever-{region}, no realms, characters are
// /profile/wow/character/{first}-{surname}, guilds /data/wow/guild/{slug}, 404 below level 10.

let token = null, tokenExp = 0;

export class BnetError extends Error {
  constructor(status, url) { super(`Battle.net ${status} ${url}`); this.status = status; }
}

export const slugify = name => String(name).normalize("NFC").trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "");

export function client({ region = process.env.BNET_REGION || "eu", locale = process.env.BNET_LOCALE || "fr_FR" } = {}) {
  const id = process.env.BNET_CLIENT_ID, secret = process.env.BNET_CLIENT_SECRET;
  if (!id || !secret) throw new Error("BNET_CLIENT_ID / BNET_CLIENT_SECRET manquent dans les variables d'environnement.");
  const base = `https://${region}.api.blizzard.com`;
  const ns = { profile: `profile-forever-${region}`, static: `static-forever-${region}` };

  async function getToken(force) {
    if (!force && token && Date.now() < tokenExp - 60_000) return token;
    const r = await fetch("https://oauth.battle.net/token", {
      method: "POST", body: new URLSearchParams({ grant_type: "client_credentials" }),
      headers: { authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"), "content-type": "application/x-www-form-urlencoded" },
    });
    if (!r.ok) throw new BnetError(r.status, "oauth");
    const j = await r.json();
    token = j.access_token; tokenExp = Date.now() + (j.expires_in || 3600) * 1000;
    return token;
  }

  // A path, or an href returned by the API (its namespace is kept). The token only goes to *.api.blizzard.com.
  async function get(pathOrHref, namespace) {
    const u = new URL(pathOrHref, base);
    if (!u.hostname.endsWith(".api.blizzard.com") || u.protocol !== "https:") throw new Error(`refus d'envoyer le jeton à ${u.hostname}`);
    if (namespace) u.searchParams.set("namespace", namespace);
    if (!u.searchParams.has("namespace")) throw new Error("namespace manquant");
    if (!u.searchParams.has("locale")) u.searchParams.set("locale", locale);
    let reauth = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      let r;
      try { r = await fetch(u, { headers: { authorization: "Bearer " + await getToken(false) }, signal: AbortSignal.timeout(15_000) }); }
      catch (e) { if (attempt === 3) throw new BnetError(0, u.pathname); await sleep(500 * 2 ** attempt); continue; }
      if (r.ok) return r.json();
      if (r.status === 401 && !reauth) { reauth = true; await getToken(true); continue; }
      if (r.status === 429 || r.status >= 500) { await sleep(Number(r.headers.get("retry-after")) * 1000 || 500 * 2 ** attempt); continue; }
      throw new BnetError(r.status, u.pathname);
    }
    throw new BnetError(429, u.pathname);
  }
  const follow = link => get(typeof link === "string" ? link : (link.key || link).href);

  return { get, follow, ns, guild: name => get(`/data/wow/guild/${encodeURIComponent(slugify(name))}`, ns.profile) };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Runs fn over items with at most `n` in flight; stops starting new work after `deadline` (ms since epoch).
export async function pool(items, n, fn, deadline = Infinity) {
  const out = new Array(items.length); let i = 0, stopped = false;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      if (Date.now() > deadline) { stopped = true; return; }
      const k = i++; out[k] = await fn(items[k], k);
    }
  }));
  return { results: out, stopped };
}
