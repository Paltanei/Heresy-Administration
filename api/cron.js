// Daily refresh started by Vercel Cron (vercel.json). Vercel sends "Authorization: Bearer $CRON_SECRET".
import { timingSafeEqual } from "node:crypto";
import { handler, send, HttpError } from "../lib/http.js";
import { runSync } from "../lib/sync.js";

export default handler(["GET"], async (req, res) => {
  const want = Buffer.from(`Bearer ${process.env.CRON_SECRET || ""}`), got = Buffer.from(req.headers.authorization || "");
  if (!process.env.CRON_SECRET || want.length !== got.length || !timingSafeEqual(want, got)) throw new HttpError(401, "unauthorized");
  send(res, 200, await runSync());
});
