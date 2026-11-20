// Local testing only: log in as a fake user without Discord. Disabled on Vercel and unless DEV_LOGIN=1.
import { handler, redirect, query, HttpError } from "../../lib/http.js";
import { sessionCookie, upsertUser, ROLES } from "../../lib/auth.js";
import { db } from "../../lib/db.js";

export default handler(["GET"], async (req, res) => {
  if (process.env.VERCEL || process.env.DEV_LOGIN !== "1") throw new HttpError(404, "not_found");
  const role = query(req).role in ROLES ? query(req).role : "member";
  const id = { member: "100000000000000001", officer: "100000000000000002", admin: "100000000000000003" }[role];
  await upsertUser({ id, name: `Test ${role}`, avatar: null });
  await (await db())(`update users set role = $2 where discord_id = $1`, [id, role]);
  redirect(res, "/", [sessionCookie(id)]);
});
