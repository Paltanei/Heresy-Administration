// Sessions: a signed cookie holding the Discord id. The role is read from the database on every request,
// so a GM who removes someone's access takes effect immediately.
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";
import { db } from "./db.js";
import { cookies, cookie, HttpError } from "./http.js";

export const ROLES = { member: 1, officer: 2, admin: 3 };
const SESSION = "sess", MAX_AGE = 60 * 60 * 24 * 30;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (!process.env.VERCEL) return "dev-only-secret-not-for-production-use-000";
  throw new HttpError(500, "config", "SESSION_SECRET (32 caractères ou plus) manque dans les variables d'environnement.");
}
const b64 = buf => Buffer.from(buf).toString("base64url");
const sign = payload => b64(createHmac("sha256", secret()).update(payload).digest());

export function sessionCookie(discordId) {
  const payload = b64(JSON.stringify({ u: discordId, e: Math.floor(Date.now() / 1000) + MAX_AGE }));
  return cookie(SESSION, `${payload}.${sign(payload)}`, { maxAge: MAX_AGE });
}
export const clearSession = () => cookie(SESSION, "", { maxAge: 0 });

function readSession(req) {
  const raw = cookies(req)[SESSION]; if (!raw) return null;
  const [payload, sig] = raw.split(".");
  if (!payload || !sig) return null;
  const want = Buffer.from(sign(payload)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try { const s = JSON.parse(Buffer.from(payload, "base64url").toString()); return s.e > Date.now() / 1000 ? s : null; } catch { return null; }
}

export const adminIds = () => (process.env.ADMIN_DISCORD_IDS || "").split(/[\s,;]+/).filter(Boolean);
export const publicRead = () => process.env.PUBLIC_READ !== "0";

export async function currentUser(req) {
  const s = readSession(req); if (!s) return null;
  const q = await db();
  const [u] = await q(`select discord_id, name, avatar, role from users where discord_id = $1`, [s.u]);
  if (!u) return null;
  const role = adminIds().includes(u.discord_id) ? "admin" : u.role;
  return { id: u.discord_id, name: u.name, avatar: u.avatar, role };
}

export async function requireRole(req, role) {
  const u = await currentUser(req);
  if (!u) throw new HttpError(401, "login_required", "Connectez-vous avec Discord.");
  if (ROLES[u.role] < ROLES[role]) throw new HttpError(403, "forbidden", "Votre compte n'a pas ce droit. Demandez à un GM.");
  return u;
}

// Called after a successful Discord login.
export async function upsertUser({ id, name, avatar }) {
  const q = await db();
  const role = adminIds().includes(id) ? "admin" : "member";
  await q(`insert into users (discord_id, name, avatar, role) values ($1, $2, $3, $4)
           on conflict (discord_id) do update set name = excluded.name, avatar = excluded.avatar, last_seen = now(),
             role = case when $4 = 'admin' then 'admin' else users.role end`, [id, name, avatar, role]);
}

export const randomId = (n = 20) => { const a = "abcdefghijklmnopqrstuvwxyz0123456789"; return [...randomBytes(n)].map(b => a[b % 36]).join(""); };
