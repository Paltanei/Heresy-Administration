// Document store on top of the `docs` table: the operations the page needs (set, update with nested
// merge, add, delete) and change feeds by revision number.
import { db } from "./db.js";
import { HttpError } from "./http.js";
import { randomId } from "./auth.js";

// Who may write each collection (reading follows PUBLIC_READ / login).
export const COLLECTIONS = { members: "officer", items: "officer", rosters: "officer", lootRaids: "officer", guild: "admin" };
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_DOC = 600_000;

function check(op) {
  if (!op || typeof op !== "object") throw new HttpError(400, "bad_op");
  if (!["set", "update", "delete", "add"].includes(op.op)) throw new HttpError(400, "bad_op", `Opération inconnue : ${op.op}`);
  if (!(op.c in COLLECTIONS)) throw new HttpError(400, "bad_collection", `Collection inconnue : ${op.c}`);
  if (op.op !== "add" && !ID_RE.test(op.id || "")) throw new HttpError(400, "bad_id");
  if (op.op !== "delete") {
    if (!op.data || typeof op.data !== "object" || Array.isArray(op.data)) throw new HttpError(400, "bad_data");
    if (JSON.stringify(op.data).length > MAX_DOC) throw new HttpError(413, "doc_too_large");
  }
}

// Applies ops in order; consecutive set/add ops go to the database in one statement.
export async function applyOps(ops) {
  ops.forEach(check);
  const q = await db(), results = [];
  for (let i = 0; i < ops.length;) {
    if (ops[i].op === "set" || ops[i].op === "add") {
      const run = [];
      while (i < ops.length && (ops[i].op === "set" || ops[i].op === "add")) { const o = ops[i++]; run.push({ c: o.c, id: o.op === "add" ? randomId() : o.id, data: o.data }); }
      const rows = await q(`insert into docs (c, id, data)
          select x.c, x.id, x.data from jsonb_to_recordset($1::jsonb) as x(c text, id text, data jsonb)
          on conflict (c, id) do update set data = excluded.data, deleted = false, rev = nextval('docs_rev'), updated_at = now()
          returning c, id, rev`, [JSON.stringify(run)]);
      const byKey = new Map(rows.map(r => [r.c + "/" + r.id, r]));
      for (const r of run) results.push({ id: r.id, rev: Number(byKey.get(r.c + "/" + r.id)?.rev || 0) });
      continue;
    }
    const o = ops[i++];
    if (o.op === "update") {
      const [r] = await q(`update docs set data = jsonb_deep_merge(data, $3::jsonb), rev = nextval('docs_rev'), updated_at = now()
          where c = $1 and id = $2 and not deleted returning rev`, [o.c, o.id, JSON.stringify(o.data)]);
      if (!r) throw new HttpError(404, "not_found", `Document absent : ${o.c}/${o.id}`);
      results.push({ id: o.id, rev: Number(r.rev) });
    } else {
      const [r] = await q(`update docs set data = '{}'::jsonb, deleted = true, rev = nextval('docs_rev'), updated_at = now()
          where c = $1 and id = $2 and not deleted returning rev`, [o.c, o.id]);
      results.push({ id: o.id, rev: Number(r?.rev || 0) });
    }
  }
  return results;
}

// Documents of the given collections changed after `since`, oldest first, capped by row count and size.
export async function changes(collections, since, { maxRows = 1500, maxBytes = 3_000_000 } = {}) {
  const q = await db();
  const rows = await q(`select c, id, data, deleted, rev from docs where c = any($1::text[]) and rev > $2 order by rev limit $3`,
    [collections, String(since), maxRows]);
  const docs = []; let bytes = 0, more = rows.length === maxRows;
  for (const r of rows) {
    const d = { c: r.c, id: r.id, rev: Number(r.rev), ...(r.deleted ? { deleted: true } : { data: r.data }) };
    bytes += JSON.stringify(d).length;
    if (bytes > maxBytes && docs.length) { more = true; break; }
    docs.push(d);
  }
  return { docs, more, rev: docs.length ? docs[docs.length - 1].rev : Number(since) };
}

export async function getAll(c) {
  const q = await db();
  return (await q(`select id, data from docs where c = $1 and not deleted`, [c])).map(r => ({ id: r.id, ...r.data }));
}
export async function getDoc(c, id) {
  const q = await db();
  const [r] = await q(`select data from docs where c = $1 and id = $2 and not deleted`, [c, id]);
  return r ? r.data : null;
}
