# Heresy Administration: Heresy guild register

Website for running the guild **Heresy** on **World of Warcraft: Forever** (EU, Alliance).
Live at <https://heresyadmin.vercel.app>, code on GitHub `Paltanei/Heresy-Administration` (private).
The site's interface, its messages and the conversations with the team are **in French**.

## What the site does

- **Registre**: guild characters with class, level, rank, race, role (Tank / Soins / DPS), main or alt,
  notes and professions. Clicking a name opens the **armory** (gear, average item level, icons).
- **Rosters de raid**: groups of 5 built by drag and drop (10/20/25/40), plus a bench. A roster can be
  **imported from a Raid-Helper link**: sign-ups are matched to characters through the guild note,
  the first name and the class, and the Discord ↔ character mapping is remembered (`discordId`).
- **Loot**: one evening per roster, with a +/− counter per player, a recap over the selected evenings, and a **test mode**
  whose counters are never saved.
- **Battle.net**: the server reads the guild and every character's gear through the official API
  (the "Actualiser (Battle.net)" button, plus the daily cron at 05:00 UTC).
- **In-game import**: text from `/gexport` (addon `GuildRegistreExport`, in `../addon/`) or a file from
  `../armurerie/sync_guild.py`. Still useful for characters below level 10, who have no Battle.net profile.

## Who can do what

The role is checked **on the server** for every write (`lib/auth.js`, `api/write.js`), never only in the page.

| Role | Rights |
|---|---|
| Visitor / Membre | Read everything (`PUBLIC_READ=1`) |
| Officier | Members, rosters, loot, imports, Battle.net refresh |
| GM | Everything, plus the guild info and the **Accès** panel (roles) |

Login: Discord OAuth (scope `identify`). The GMs in `ADMIN_DISCORD_IDS` are always GM.
Scripts can write with `Authorization: Bearer $CRON_SECRET` (cron, `import-dump --remote`).

## Architecture

```
public/index.html   the page (HTML + CSS + JS in one file, no framework, no build step)
public/client.js    gives the page the claude.ai data API (claude.use("db"/"user")) backed by /api,
                    polls /api/docs every 4 s, groups writes into batches
public/items.json, public/icons/   item data from the original version
api/                Vercel functions (Node, ESM): docs, write, users, me, bnet-sync, cron, auth/*
lib/db.js           Neon (DATABASE_URL), or PGlite in .data/ when running locally without DATABASE_URL
lib/docs.js         document store: set / update (nested merge) / add / delete, change feed by `rev`
lib/auth.js         signed session cookie, roles, ADMIN_DISCORD_IDS
lib/bnet.js         Battle.net client for WoW Forever
lib/sync.js         Battle.net sync → members / items (same rules as planImport in the page)
scripts/            dev.mjs (local server), import-dump.mjs, migrate.mjs
tests/              npm test (document store)
```

**Data model**: a `docs(c, id, data jsonb, deleted, rev)` table plus `users`. Collections:
`members`, `items` (id = item ID), `rosters`, `lootRaids`, `guild` (`info`, `sync`).
An `update` **merges nested objects** (SQL function `jsonb_deep_merge`): that is what keeps two officers'
loot counters from overwriting each other. Arrays are replaced whole.

The page started as a claude.ai artifact (https://claude.ai/artifact/6NCYxEvnV55ibhMC9UQ4FK), whose
data was migrated on 2026-12-04. **The site is now the reference**: the artifact must no longer be used.

## Working on the project

```
npm install
npm i -g vercel                     # once; on Windows PowerShell call vercel.cmd
vercel login                        # Vercel account invited to the heresy2 team
vercel link --project heresy_admin --scope heresy2
vercel env pull .env.development.local --environment=development   # Neon DEV database link
npm run dev                         # http://localhost:3000 — the console shows "base : Neon"
npm test
```

- **Three databases, never mixed up**:
  - **Production** (Neon, `main` branch): only the deployed site touches it.
    Its link exists only in Vercel, as a sensitive variable that cannot be read back.
  - **Dev** (Neon branch, copied from prod on 2026-12-04): used by `npm run dev` on every PC
    and by the Vercel *Preview* deployments of branches.
    Test anything you like on it, add or delete: production does not see it.
  - **Local PGlite** (`.data/`): only when `.env.development.local` is missing (no network, automated tests).
- Never put the production link in an `.env*` file. Production data is only touched through the site
  or with `npm run import-dump -- --remote https://heresyadmin.vercel.app` (CRON_SECRET key), and always on purpose.
- To reset the dev database from prod: in Neon, *Reset from parent* on the dev branch.
- `.env.local` (never committed): `DEV_LOGIN=1` shows "Test GM / Officier / Membre" buttons
  (disabled on Vercel); `BNET_ENV_FILE=../../bnet.env` reuses your own Battle.net keys.
  The test buttons write to the dev database like a real officer would.
- Check every change in the browser on `npm run dev` (with the right role) before pushing.
- **Every push to `main` deploys to production** on Vercel. With several people on the project, work on a branch
  and open a pull request: Vercel builds a *preview* of each branch to test.
- `public/index.html` is large: change it with targeted edits, and keep the existing style
  (CSS variables, light/dark themes, French texts, accessibility: labels, `aria-*`, keyboard).

## Rules not to break

- **Secrets**: never in the code, the page, a commit or a message. Battle.net, Discord, Neon and session keys
  live only in Vercel's variables (`vercel env`) and in local `.env*.local` files (git-ignored).
  Never print their values (not even in logs).
- **The browser never talks to Blizzard**: everything Battle.net goes through `api/`. Discord tokens stay on the server.
- **Never invent the shape of an API response** (Battle.net, Raid-Helper): read a real response first
  (`../armurerie/test_endpoints.py` saves samples), and fill in no missing data with made-up values.
- **Never overwrite what officers type**: notes, roles, mains and professions are not touched by imports or the sync;
  gear is replaced only by a more recent reading (`gearAt`); characters who left the guild are listed, never deleted automatically.
- Writes: check the collection, the id and the size on the server (`lib/docs.js`), and the role in `api/`.
- Inspect the existing code before changing the architecture (store, client.js, routes).

## WoW Forever: pitfalls

- **No realm**: characters `/profile/wow/character/{first}-{surname}`, guild `/data/wow/guild/{slug}`, namespace
  `profile-forever-eu`. Names have **two words** ("Palta Bfmtv").
- **Below level 10**: no profile (404) but present in the guild roster. 403 = nonexistent namespace.
- `/data/wow/item/{id}` often returns 404: use the item data inside the equipment document and its `media` link.
- The API only gives **rank numbers**: `GUILD_RANKS` lists the in-game names in order, **duplicates
  included** (`GM,GM,Officier,Vétéran,Membre,Apply,Friends`). The page's rank list is deduplicated: never use it for numbers.
- Vercel limit: 60 s per function. The first sync (hundreds of icons) took 57 s, later ones a few seconds.
  `runSync` stops new work after 50 s and returns `partial: true`.
- Raid-Helper: `GET https://raid-helper.xyz/api/v4/events/{id}` (public, CORS open). `className` can be
  `Tank`, `Absence`, `Tentative`, `Late`, `Bench`; the class is then deduced from `specName` (`Protection1` = paladin).

## Vercel variables

`DATABASE_URL`, `SESSION_SECRET`, `CRON_SECRET`, `BNET_CLIENT_ID`, `BNET_CLIENT_SECRET`, `BNET_REGION` (eu),
`BNET_LOCALE` (fr_FR), `GUILD_NAME`, `GUILD_RANKS`, `PUBLIC_READ`, and for login `DISCORD_CLIENT_ID`,
`DISCORD_CLIENT_SECRET`, `ADMIN_DISCORD_IDS`. Template: `.env.example`. After a change: redeploy.

## Status and next steps (2026-12-04)

- Done: site online, Neon, data migrated, Battle.net sync (button + cron), Raid-Helper, loot, armory.
- To do: **Discord login** (create the Discord application, redirect
  `https://heresyadmin.vercel.app/api/auth/callback`, set the 3 variables, then give the officers their roles in **Accès**).
  Until then nobody can edit from the site.
- Neon dev database in place (Development + Preview), production isolated.
- Ideas raised: limit reading to members of the Heresy Discord server, clean up the characters who left
  (e.g. Jayson Pincebourse).
