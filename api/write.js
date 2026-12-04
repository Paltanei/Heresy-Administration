// POST /api/write { ops: [{ op: "set"|"update"|"delete"|"add", c, id?, data? }] }
// Signed-in officers / GMs from the page, or maintenance scripts with "Authorization: Bearer $CRON_SECRET".
import { timingSafeEqual } from "node:crypto";
import { handler, send, readJson, HttpError } from "../lib/http.js";
import { requireRole } from "../lib/auth.js";
import { COLLECTIONS, applyOps } from "../lib/docs.js";

function serviceToken(req) {
  const s = process.env.CRON_SECRET, h = req.headers.authorization || "";
  if (!s || s.length < 32) return false;
  const want = Buffer.from(`Bearer ${s}`), got = Buffer.from(h);
  return want.length === got.length && timingSafeEqual(want, got);
}

export default handler(["POST"], async (req, res) => {
  const body = await readJson(req);
  const ops = Array.isArray(body.ops) ? body.ops : [];
  if (!ops.length || ops.length > 300) throw new HttpError(400, "bad_ops", "Entre 1 et 300 opérations par envoi.");
  if (!serviceToken(req)) {
    // The strictest collection in the batch decides the role needed.
    const need = ops.some(o => COLLECTIONS[o?.c] === "admin") ? "admin" : "officer";
    await requireRole(req, need);
  }
  send(res, 200, { results: await applyOps(ops) });
});
