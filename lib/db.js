// Database access. Production: Neon (DATABASE_URL). Local development without DATABASE_URL: PGlite,
// an in-process Postgres stored in .data/pglite, so the project runs with no server to install.
import { neon } from "@neondatabase/serverless";

let query = null, ready = null;

// All application data lives in one table of JSON documents, keyed by (collection, id), the same model
// the page used on claude.ai. `rev` grows on every write so clients can fetch only what changed.
const SCHEMA = [
  `create sequence if not exists docs_rev`,
  `create table if not exists docs (
     c text not null, id text not null,
     data jsonb not null default '{}'::jsonb,
     deleted boolean not null default false,
     rev bigint not null default nextval('docs_rev'),
     updated_at timestamptz not null default now(),
     primary key (c, id))`,
  `create index if not exists docs_rev_idx on docs (rev)`,
  `create table if not exists users (
     discord_id text primary key,
     name text not null default '',
     avatar text,
     role text not null default 'member' check (role in ('member', 'officer', 'admin')),
     created_at timestamptz not null default now(),
     last_seen timestamptz not null default now())`,
];
// Nested objects merge key by key (loot counters of two officers never overwrite each other);
// arrays and scalars are replaced.
const MERGE_FN = `create or replace function jsonb_deep_merge(a jsonb, b jsonb) returns jsonb
language plpgsql immutable as $$
declare k text; r jsonb;
begin
  if a is null or b is null or jsonb_typeof(a) <> 'object' or jsonb_typeof(b) <> 'object' then return b; end if;
  r := a;
  for k in select jsonb_object_keys(b) loop
    r := jsonb_set(r, array[k], jsonb_deep_merge(r -> k, b -> k));
  end loop;
  return r;
end $$`;

async function connect() {
  if (process.env.DATABASE_URL) {
    const sql = neon(process.env.DATABASE_URL);
    return (text, params = []) => sql.query(text, params);
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL n'est pas défini dans les variables d'environnement Vercel.");
  const { PGlite } = await import("@electric-sql/pglite");
  const { mkdirSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const dir = process.env.PGLITE_DIR || fileURLToPath(new URL("../.data/pglite", import.meta.url));
  mkdirSync(dir, { recursive: true });
  const pg = new PGlite(dir);
  return async (text, params = []) => (await pg.query(text, params)).rows;
}

export async function ensureSchema(q) {
  const [s] = await q(`select to_regclass('public.docs') is not null as docs, to_regclass('public.users') is not null as users,
    exists (select 1 from pg_proc where proname = 'jsonb_deep_merge') as merge`);
  if (!s.docs || !s.users) for (const stmt of SCHEMA) await q(stmt);
  if (!s.merge) await q(MERGE_FN);
}

export async function db() {
  if (!query) query = await connect();
  ready ||= ensureSchema(query).catch(e => { ready = null; throw e; });
  await ready;
  return query;
}
