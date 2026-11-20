// Small helpers that work the same on Vercel's Node runtime and in scripts/dev.mjs.

export class HttpError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code; }
}

export function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}

export function redirect(res, location, cookies = []) {
  res.statusCode = 302;
  if (cookies.length) res.setHeader("set-cookie", cookies);
  res.setHeader("location", location);
  res.setHeader("cache-control", "no-store");
  res.end();
}

export function query(req) {
  return Object.fromEntries(new URL(req.url, "http://x").searchParams);
}

export async function readJson(req, limit = 4_000_000) {
  // Vercel parses JSON bodies itself; the dev server leaves the stream for us.
  if (req.body !== undefined && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) throw new HttpError(415, "json_required");
  let text = typeof req.body === "string" ? req.body : Buffer.isBuffer(req.body) ? req.body.toString("utf8") : null;
  if (text === null) {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > limit) throw new HttpError(413, "too_large"); chunks.push(c); }
    text = Buffer.concat(chunks).toString("utf8");
  }
  if (text.length > limit) throw new HttpError(413, "too_large");
  try { return JSON.parse(text || "{}"); } catch { throw new HttpError(400, "bad_json"); }
}

export function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("="); if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function cookie(name, value, { maxAge, path = "/" } = {}) {
  const secure = process.env.VERCEL || process.env.APP_URL?.startsWith("https:") ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; Path=${path}; HttpOnly; SameSite=Lax${secure}` + (maxAge !== undefined ? `; Max-Age=${maxAge}` : "");
}

// Public address of the site, for OAuth redirects.
export function origin(req) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const proto = (req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  return `${proto}://${req.headers["x-forwarded-host"] || req.headers.host}`;
}

// Wraps a handler: allowed methods, readable JSON errors, no stack traces to the client.
export function handler(methods, fn) {
  return async (req, res) => {
    try {
      if (!methods.includes(req.method)) { res.setHeader("allow", methods.join(", ")); throw new HttpError(405, "method_not_allowed"); }
      await fn(req, res);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.code, message: e.message });
      console.error(e);
      send(res, 500, { error: "server_error" });
    }
  };
}
