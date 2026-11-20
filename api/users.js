// GM only. GET: everyone who has logged in. POST { discordId, role }: change a role.
import { handler, send, readJson, HttpError } from "../lib/http.js";
import { requireRole, adminIds, ROLES } from "../lib/auth.js";
import { db } from "../lib/db.js";

export default handler(["GET", "POST"], async (req, res) => {
  const me = await requireRole(req, "admin");
  const q = await db();
  if (req.method === "POST") {
    const { discordId, role } = await readJson(req, 10_000);
    if (!/^\d{5,25}$/.test(discordId || "") || !(role in ROLES)) throw new HttpError(400, "bad_request");
    if (adminIds().includes(discordId) && role !== "admin") throw new HttpError(400, "fixed_admin", "Ce compte est GM par la configuration du site (ADMIN_DISCORD_IDS).");
    if (discordId === me.id && role !== "admin") throw new HttpError(400, "self", "Vous ne pouvez pas retirer vos propres droits de GM.");
    const r = await q(`update users set role = $2 where discord_id = $1 returning discord_id`, [discordId, role]);
    if (!r.length) throw new HttpError(404, "not_found");
  }
  const users = (await q(`select discord_id, name, avatar, role, last_seen from users order by last_seen desc limit 500`))
    .map(u => ({ id: u.discord_id, name: u.name, avatar: u.avatar, role: adminIds().includes(u.discord_id) ? "admin" : u.role, fixed: adminIds().includes(u.discord_id), lastSeen: u.last_seen }));
  send(res, 200, { users });
});
