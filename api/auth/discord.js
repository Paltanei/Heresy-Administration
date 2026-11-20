// Starts "Se connecter avec Discord" (scope identify: Discord id, name and avatar only).
import { randomBytes } from "node:crypto";
import { handler, redirect, origin, cookie, HttpError } from "../../lib/http.js";

export default handler(["GET"], async (req, res) => {
  const id = process.env.DISCORD_CLIENT_ID;
  if (!id) throw new HttpError(500, "config", "DISCORD_CLIENT_ID manque dans les variables d'environnement.");
  const state = randomBytes(16).toString("hex");
  const u = new URL("https://discord.com/oauth2/authorize");
  u.search = new URLSearchParams({ client_id: id, response_type: "code", scope: "identify", prompt: "none",
    redirect_uri: origin(req) + "/api/auth/callback", state }).toString();
  redirect(res, u.toString(), [cookie("oauth_state", state, { maxAge: 600, path: "/api/auth" })]);
});
