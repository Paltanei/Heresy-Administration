# Registre de guilde Heresy (Vercel + Neon)

The guild register (members, armory, raid rosters, loot, Raid-Helper import) as a website.
Anyone with the link can read it. Changes require a Discord login, with the access a GM grants:

| Role | Rights |
|---|---|
| Membre | Read only (same as a visitor) |
| Officier | Members, rosters, loot, imports, Battle.net refresh |
| GM | Everything, including the guild information and the **Accès** panel |

Battle.net is read by the server, both from the **Actualiser (Battle.net)** button and automatically every
day at 5 a.m. (UTC). Officers no longer need the Python kit or their own keys.

## Going live (about 20 minutes, one time)

### 1. GitHub
Create a **private** repository (for example `registre-heresy`) and put the contents of this `web` folder in it.
`.gitignore` already excludes secrets (`.env.local`), the local database and the guild data export (`dump/`).

### 2. Neon (database)
1. On <https://neon.tech>, create a project. Pick the **Frankfurt** region, which is close to the EU players.
2. **Connect** › copy the *connection string* (`postgresql://…neon.tech/neondb?sslmode=require`).

### 3. Discord (login)
1. Go to <https://discord.com/developers/applications> › **New Application**, named for example "Registre Heresy".
2. **OAuth2** › copy the **Client ID**, then **Reset Secret** › copy the **Client Secret**.
3. **Redirects**: add `https://YOUR-SITE.vercel.app/api/auth/callback`. You can only fill this in after step 4,
   once you know the address. For local tests, also add `http://localhost:3000/api/auth/callback`.

To find your Discord id: Discord › Settings › Advanced › **Developer Mode**, then right-click your name › *Copy User ID*.

### 4. Vercel
1. On <https://vercel.com>, sign in with GitHub, then **Add New › Project** › import the repository.
   Framework preset: **Other**. Leave the build settings empty.
2. Under **Environment Variables**, enter the following (see `.env.example`):

| Name | Value |
|---|---|
| `DATABASE_URL` | Neon's connection string |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | from step 3 |
| `ADMIN_DISCORD_IDS` | your Discord id (and other GMs', comma separated) |
| `SESSION_SECRET` | 64 random characters (see below) |
| `CRON_SECRET` | another random value |
| `BNET_CLIENT_ID` / `BNET_CLIENT_SECRET` | your Battle.net keys (the values from `bnet.env`) |
| `GUILD_NAME` | `Heresy` |
| `GUILD_RANKS` | `GM,GM,Officier,Vétéran,Membre,Apply,Friends` |

   To generate a random value in PowerShell:
   `-join ((1..64) | % { '{0:x}' -f (Get-Random -Max 16) })`
3. **Deploy**. Then add the site's address to the Discord redirects (step 3.3).

### 5. Bring over the claude.ai register's data
In the `web` folder, put `DATABASE_URL=…` (Neon) in `.env.local`, then run:

```
npm install
npm run import-dump
```

This copies the 69 members, 590 items, rosters and loot evenings from the `dump/` folder into Neon.

### 6. Hand out access
Each officer opens the site and clicks **Se connecter avec Discord** once. In **Accès**, a GM then
sets them to *Officier*. GMs listed in `ADMIN_DISCORD_IDS` are always GM.

## Working locally

```
npm install
npm run dev        # http://localhost:3000
npm test
```

With `vercel env pull .env.development.local --environment=development`, `npm run dev` uses the **Neon dev database**
(never production). Without that file, data goes to a test database in `.data/` (load it with `npm run import-dump`).
With `DEV_LOGIN=1` in `.env.local`, buttons let you log in as GM, officer or member without Discord.
These buttons never work on Vercel.

## How it works

- `public/index.html`: the page. `public/client.js` gives it the same data API it had on claude.ai
  (`claude.use("db")`), backed by `/api`. Other officers' changes show up within 4 seconds.
- `api/docs.js` (read, by revision number), `api/write.js` (write, role checked on the server),
  `api/users.js` (Accès panel), `api/auth/*` (Discord), `api/bnet-sync.js` and `api/cron.js` (Battle.net).
- `lib/sync.js`: the same rules as the import on the page. New characters are added; class, level, rank and race are updated.
  Gear is only replaced by a more recent reading. Notes, roles and mains typed on the site are never touched,
  and characters who left the guild are listed but not deleted.
- Database: one `docs` table (JSON documents per collection) plus `users`. They are created automatically on first access.
  Writes to the same document merge nested fields, so two officers counting loot at the same time do not overwrite each other.
- Raid-Helper: the page reads `raid-helper.xyz/api/v4/events/<id>` directly (public API, open CORS).
- Battle.net and Discord secrets stay in Vercel's variables. The page never sees them.

test
