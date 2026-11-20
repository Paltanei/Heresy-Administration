import { handler, redirect, origin, query, cookies, cookie, HttpError } from "../../lib/http.js";
import { sessionCookie, upsertUser } from "../../lib/auth.js";

export default handler(["GET"], async (req, res) => {
  const p = query(req), clearState = cookie("oauth_state", "", { maxAge: 0, path: "/api/auth" });
  if (p.error) return redirect(res, "/?login=cancelled", [clearState]);
  if (!p.code || !p.state || p.state !== cookies(req).oauth_state) throw new HttpError(400, "bad_state", "Connexion expirée. Recommencez depuis le site.");
  const tok = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.DISCORD_CLIENT_ID, client_secret: process.env.DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code", code: p.code, redirect_uri: origin(req) + "/api/auth/callback" }),
  });
  if (!tok.ok) throw new HttpError(502, "discord_token", "Discord a refusé la connexion.");
  const { access_token } = await tok.json();
  const me = await fetch("https://discord.com/api/users/@me", { headers: { authorization: `Bearer ${access_token}` } });
  if (!me.ok) throw new HttpError(502, "discord_user");
  const u = await me.json();
  await upsertUser({ id: String(u.id), name: String(u.global_name || u.username || "").slice(0, 60),
    avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : null });
  redirect(res, "/", [clearState, sessionCookie(String(u.id))]);
});
