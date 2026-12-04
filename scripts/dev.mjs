// Local server that behaves like Vercel: files from public/, functions from api/.
//   npm run dev            -> http://localhost:3000
// Settings come from .env.local (see .env.example). Without DATABASE_URL the data lives in .data/pglite.
import http from "node:http";
import { readFileSync, existsSync, statSync, createReadStream } from "node:fs";
import { join, normalize, extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
function loadEnv(file, map = k => k) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (!m) continue;
    const k = map(m[1]); if (k && process.env[k] === undefined) process.env[k] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnv(join(ROOT, ".env.local"));
// Dev database (vercel env pull .env.development.local --environment=development). Never the production one.
loadEnv(join(ROOT, ".env.development.local"));
// Optional: reuse the armory kit's bnet.env (CLIENT_ID / CLIENT_SECRET) without copying the keys.
if (process.env.BNET_ENV_FILE) loadEnv(resolve(ROOT, process.env.BNET_ENV_FILE), k => ({ CLIENT_ID: "BNET_CLIENT_ID", CLIENT_SECRET: "BNET_CLIENT_SECRET" })[k]);

const vercel = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));
const HEADERS = vercel.headers[0].headers;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const PORT = Number(process.env.PORT) || 3000;

http.createServer(async (req, res) => {
  for (const h of HEADERS) res.setHeader(h.key, h.value);
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path.startsWith("/api/")) {
    const file = join(ROOT, normalize(path).replace(/\/+$/, "") + ".js");
    if (!file.startsWith(join(ROOT, "api")) || !existsSync(file)) { res.statusCode = 404; return res.end("not found"); }
    try { const mod = await import(pathToFileURL(file).href); return await mod.default(req, res); }
    catch (e) { console.error(e); res.statusCode = 500; return res.end("server error"); }
  }
  let file = join(ROOT, "public", normalize(path));
  if (!file.startsWith(join(ROOT, "public"))) { res.statusCode = 403; return res.end(); }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) { res.statusCode = 404; return res.end("not found"); }
  res.setHeader("content-type", TYPES[extname(file)] || "application/octet-stream");
  createReadStream(file).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log(`Registre : http://localhost:${PORT}  (base : ${process.env.DATABASE_URL ? "Neon" : ".data/pglite"})`));
