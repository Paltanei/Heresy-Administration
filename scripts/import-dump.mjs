// Copies the claude.ai register's data (exported to dump/<collection>/<id>.json) into the database.
//   npm run import-dump                                   local database (or DATABASE_URL in .env.local)
//   npm run import-dump -- --remote https://site.vercel.app   through the site's API, with CRON_SECRET
//        (read from the environment, .env.local or .env.production.local)
// Re-running it overwrites those documents with the dump's version; documents created since are kept.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
for (const f of [".env.local", ".env.development.local", ".env.production.local"]) {
  const p = join(ROOT, f); if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const args = process.argv.slice(2), ri = args.indexOf("--remote");
const remote = ri >= 0 ? args.splice(ri, 2)[1]?.replace(/\/+$/, "") : null;
const COLS = ["members", "items", "rosters", "lootRaids", "guild"];

let send;
if (remote) {
  if (!process.env.CRON_SECRET) throw new Error("CRON_SECRET introuvable (.env.production.local).");
  send = async ops => {
    const r = await fetch(remote + "/api/write", { method: "POST", body: JSON.stringify({ ops }),
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.CRON_SECRET}` } });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  };
} else {
  const { applyOps } = await import("../lib/docs.js");
  send = applyOps;
}

const dir = resolve(ROOT, args[0] || "dump");
let total = 0;
for (const c of COLS) {
  const cdir = join(dir, c); if (!existsSync(cdir)) continue;
  const ops = readdirSync(cdir).filter(f => f.endsWith(".json") && !f.startsWith("."))
    .map(f => ({ op: "set", c, id: f.slice(0, -5), data: JSON.parse(readFileSync(join(cdir, f), "utf8")) }));
  for (let i = 0; i < ops.length; i += 100) await send(ops.slice(i, i + 100));
  console.log(`${c} : ${ops.length}`); total += ops.length;
}
console.log(`${total} documents importés dans ${remote || (process.env.DATABASE_URL ? "Neon" : ".data/pglite")}.`);
