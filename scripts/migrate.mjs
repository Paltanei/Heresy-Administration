// Creates the tables (also done automatically on first request). npm run migrate
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
const ROOT = resolve(import.meta.dirname, "..");
for (const f of [".env.local", ".env.development.local"]) for (const line of existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8").split(/\r?\n/) : []) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}
const { db } = await import("../lib/db.js");
const q = await db();
console.log("Tables prêtes :", (await q(`select count(*)::int as n from docs`))[0].n, "documents.");
