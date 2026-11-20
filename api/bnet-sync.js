// POST /api/bnet-sync (officers): refresh characters and gear from Battle.net now.
import { handler, send } from "../lib/http.js";
import { requireRole } from "../lib/auth.js";
import { runSync } from "../lib/sync.js";

export default handler(["POST"], async (req, res) => {
  await requireRole(req, "officer");
  send(res, 200, await runSync());
});
