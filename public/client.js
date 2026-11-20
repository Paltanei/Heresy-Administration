// Gives the page the same data API it had on claude.ai (claude.use("db") / claude.use("user")),
// backed by this site's /api. Changes from other officers arrive by polling every few seconds.
(() => {
  "use strict";
  const POLL_MS = 4000, HIDDEN_POLL_MS = 30000, OVERLAP = 50;
  const store = {};          // collection -> Map(id -> { data, rev })
  const listeners = [];      // { c, id?, cb, err }
  const wanted = new Set();  // collections being followed
  let cursor = 0, polling = null, inFlight = null, loadedOnce = new Set();

  const err = (code, message) => Object.assign(new Error(message || code), { code });
  async function api(path, opts = {}) {
    const r = await fetch("/api/" + path, { credentials: "same-origin", ...opts,
      headers: { ...(opts.body ? { "content-type": "application/json" } : {}), ...(opts.headers || {}) } });
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok) {
      // The page treats "invalid_argument" as "you may read but not write".
      const code = r.status === 401 || r.status === 403 ? "invalid_argument" : r.status === 413 ? "quota_exceeded" : (j && j.error) || "unavailable";
      throw err(code, j && j.message);
    }
    return j;
  }

  /* ----- reads ----- */
  function snapshotFor(l) {
    const m = store[l.c] || new Map();
    if (l.id) {
      const d = m.get(l.id);
      return { exists: !!d, id: l.id, data: () => (d ? structuredClone(d.data) : undefined), metadata: { fromCache: false } };
    }
    const docs = [...m.entries()].map(([id, d]) => ({ id, exists: true, data: () => structuredClone(d.data) }));
    return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
  }
  function notify(changed) {
    for (const l of listeners) if (changed.has(l.c) && loadedOnce.has(l.c)) { try { l.cb(snapshotFor(l)); } catch (e) { console.error(e); } }
  }
  async function pull() {
    if (inFlight) return inFlight;
    const cols = [...wanted]; if (!cols.length) return;
    inFlight = (async () => {
      const changed = new Set();
      // Collections followed for the first time start from zero.
      const fresh = cols.filter(c => !loadedOnce.has(c)), known = cols.filter(c => loadedOnce.has(c));
      const runs = [];
      if (fresh.length) runs.push([fresh, 0]);
      if (known.length) runs.push([known, Math.max(0, cursor - OVERLAP)]); // overlap: writes that committed late
      let maxRev = cursor;
      for (const [cs, from] of runs) {
        let since = from, more = true;
        while (more) {
          const j = await api(`docs?c=${cs.join(",")}&since=${since}`);
          for (const d of j.docs) {
            const m = store[d.c] ||= new Map(), cur = m.get(d.id);
            if (cur && cur.rev >= d.rev) continue;
            if (d.deleted) { if (cur) { m.delete(d.id); changed.add(d.c); } }
            else { m.set(d.id, { data: d.data, rev: d.rev }); changed.add(d.c); }
          }
          more = j.more && j.rev > since; since = j.rev; maxRev = Math.max(maxRev, j.rev);
        }
      }
      cursor = maxRev;
      for (const c of fresh) { loadedOnce.add(c); changed.add(c); }
      notify(changed);
    })().catch(e => { for (const l of listeners) if (!loadedOnce.has(l.c) && l.err) l.err(e); throw e; })
      .finally(() => { inFlight = null; });
    return inFlight;
  }
  function schedule() {
    clearTimeout(polling);
    polling = setTimeout(async () => { try { await pull(); } catch {} schedule(); }, document.hidden ? HIDDEN_POLL_MS : POLL_MS);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { pull().catch(() => {}); schedule(); } });

  function listen(c, id, cb, errCb) {
    const l = { c, id, cb, err: errCb }; listeners.push(l);
    const first = !wanted.has(c); wanted.add(c);
    if (loadedOnce.has(c)) queueMicrotask(() => cb(snapshotFor(l)));
    else if (first) queueMicrotask(() => pull().catch(() => {}));
    schedule();
    return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
  }

  /* ----- writes: grouped into one request per burst ----- */
  let queue = [], flushTimer = null;
  function enqueue(op) {
    return new Promise((resolve, reject) => {
      queue.push({ op, resolve, reject });
      if (!flushTimer) flushTimer = setTimeout(flush, 0);
    });
  }
  async function flush() {
    flushTimer = null;
    while (queue.length) {
      const batch = []; let size = 0;
      while (queue.length && batch.length < 200 && size < 1_500_000) { const x = queue.shift(); size += JSON.stringify(x.op).length; batch.push(x); }
      try {
        const j = await api("write", { method: "POST", body: JSON.stringify({ ops: batch.map(x => x.op) }) });
        batch.forEach((x, i) => x.resolve(j.results[i]));
      } catch (e) { batch.forEach(x => x.reject(e)); }
    }
    pull().catch(() => {});
  }
  // Local echo so the page sees its own change at once (the server's version replaces it on the next poll).
  function echo(c, id, data, merge) {
    const m = store[c] ||= new Map(), cur = m.get(id);
    const deep = (a, b) => { if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) || Array.isArray(b)) return b;
      const r = { ...a }; for (const k of Object.keys(b)) r[k] = deep(a[k], b[k]); return r; };
    if (data === null) m.delete(id); else m.set(id, { data: merge && cur ? deep(cur.data, data) : data, rev: cur ? cur.rev : 0 });
    notify(new Set([c]));
  }
  const plain = d => JSON.parse(JSON.stringify(d));

  function docRef(c, id) {
    return {
      id,
      async get() { await pull(); return snapshotFor({ c, id }); },
      async set(data) { const r = await enqueue({ op: "set", c, id, data: plain(data) }); echo(c, id, plain(data), false); return r; },
      async update(data) { const r = await enqueue({ op: "update", c, id, data: plain(data) }); echo(c, id, plain(data), true); return r; },
      async delete() { const r = await enqueue({ op: "delete", c, id }); echo(c, id, null); return r; },
      onSnapshot(cb, errCb) { return listen(c, id, cb, errCb); },
    };
  }
  function colRef(c) {
    return {
      doc: id => docRef(c, id),
      async add(data) { const r = await enqueue({ op: "add", c, data: plain(data) }); echo(c, r.id, plain(data), false); return docRef(c, r.id); },
      onSnapshot(cb, errCb) { return listen(c, null, cb, errCb); },
    };
  }
  const dbApi = Object.freeze({ collection: colRef, doc: path => { const [c, id] = String(path).split("/"); return docRef(c, id); } });

  /* ----- who is viewing ----- */
  const ROLE = { member: 1, officer: 2, admin: 3 };
  const meP = api("me").catch(() => ({ user: null, publicRead: false }));
  const userApi = meP.then(me => Object.freeze({
    isOwner: () => me.user?.role === "admin",
    canEdit: async () => me.user?.role === "admin",
    can: async name => name === "data.write" ? (ROLE[me.user?.role] || 0) >= ROLE.officer : null,
    me: async () => me.user || { id: null, name: "" },
    id: async () => me.user?.id || null,
  }));

  window.site = { me: meP, api };
  window.claude = Object.freeze({
    use: async name => {
      if (name === "db") { const me = await meP; return me.publicRead || me.user ? dbApi : null; }
      if (name === "user") return userApi;
      return null;
    },
  });
})();
