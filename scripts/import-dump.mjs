// Copies the claude.ai register's data (exported to dump/<collection>/<id>.json) into the database.
//   npm run import-dump            (DATABASE_URL in .env.local = Neon; otherwise the local test database)
// Re-running it overwrites those documents with the dump's version; documents created since are kept.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
for (const line of existsSync(join(ROOT, ".env.local")) ? readFileSync(join(ROOT, ".env.local"), "utf8").split(/\r?\n/) : []) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}
const { applyOps, COLLECTIONS } = await import("../lib/docs.js");

const dir = resolve(ROOT, process.argv[2] || "dump");
let total = 0;
for (const c of Object.keys(COLLECTIONS)) {
  const cdir = join(dir, c); if (!existsSync(cdir)) continue;
  const ops = readdirSync(cdir).filter(f => f.endsWith(".json") && !f.startsWith("."))
    .map(f => ({ op: "set", c, id: f.slice(0, -5), data: JSON.parse(readFileSync(join(cdir, f), "utf8")) }));
  for (let i = 0; i < ops.length; i += 100) await applyOps(ops.slice(i, i + 100));
  console.log(`${c} : ${ops.length}`); total += ops.length;
}
console.log(`${total} documents importés dans ${process.env.DATABASE_URL ? "Neon" : ".data/pglite"}.`);
