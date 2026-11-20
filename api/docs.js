// GET /api/docs?c=members,rosters&since=123 -> documents changed after revision `since`.
import { handler, send, query, HttpError } from "../lib/http.js";
import { currentUser, publicRead } from "../lib/auth.js";
import { COLLECTIONS, changes } from "../lib/docs.js";

export default handler(["GET"], async (req, res) => {
  const p = query(req);
  if (!publicRead() && !(await currentUser(req))) throw new HttpError(401, "login_required", "Connectez-vous avec Discord.");
  const cols = String(p.c || "").split(",").filter(c => c in COLLECTIONS);
  if (!cols.length) throw new HttpError(400, "bad_collection");
  const since = /^\d{1,18}$/.test(p.since || "") ? p.since : "0";
  send(res, 200, await changes(cols, since));
});
