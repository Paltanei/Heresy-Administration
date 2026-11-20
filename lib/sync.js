// Guild sync from Battle.net, run by the server (button "Actualiser" or the daily cron).
// Same rules as the page's import (planImport in public/index.html): new characters are added,
// class / level / rank / race updated, gear replaced only by a more recent reading. Notes, roles,
// mains and professions typed on the site are never touched; characters who left are only reported.
import { client, pool, BnetError } from "./bnet.js";
import { getAll, getDoc, applyOps } from "./docs.js";

const SLOT_IDS = { HEAD: 1, NECK: 2, SHOULDER: 3, SHIRT: 4, CHEST: 5, WAIST: 6, LEGS: 7, FEET: 8, WRIST: 9, HANDS: 10, FINGER_1: 11, FINGER_2: 12,
  TRINKET_1: 13, TRINKET_2: 14, BACK: 15, MAIN_HAND: 16, OFF_HAND: 17, RANGED: 18, TABARD: 19 };
const CLASS_IDS = { 1: "Guerrier", 2: "Paladin", 3: "Chasseur", 4: "Voleur", 5: "Prêtre", 7: "Chaman", 8: "Mage", 9: "Démoniste", 11: "Druide" };
const ROLES = { Druide: ["Tank", "Soins", "DPS"], Chasseur: ["DPS"], Mage: ["DPS"], Paladin: ["Soins", "Tank", "DPS"], "Prêtre": ["Soins", "DPS"],
  Voleur: ["DPS"], Chaman: ["Soins", "DPS"], "Démoniste": ["DPS"], Guerrier: ["Tank", "DPS"] };
const LEVEL_CAP = 60;
const key = n => n.toLocaleLowerCase("fr");
const defaultRole = cls => (cls === "Prêtre" ? "Soins" : "DPS");

function gearFrom(eq, items, media) {
  const slots = Array(19).fill("");
  for (const it of eq.equipped_items || []) {
    const slot = SLOT_IDS[it.slot?.type], id = it.item?.id;
    if (!slot || !id) continue;
    const ench = (it.enchantments || []).find(e => e.enchantment_slot?.type === "PERMANENT")?.enchantment_id || 0;
    slots[slot - 1] = `${id}:${ench}:0`;
    if (!items[id]) {
      items[id] = { n: String(it.name || `Objet ${id}`).slice(0, 80), q: it.quality?.type || "COMMON", l: it.level?.value || 0,
        r: it.requirements?.level?.value || 0, st: String(it.item_subclass?.name || "").slice(0, 40), loc: String(it.inventory_type?.type || "").slice(0, 30), ic: 0 };
      if (it.media) media[id] = it.media;
    }
  }
  return slots;
}

export async function runSync({ budgetMs = 50_000 } = {}) {
  const t0 = Date.now(), deadline = t0 + budgetMs;
  const bnet = client();
  const info = (await getDoc("guild", "info")) || {};
  const guildName = process.env.GUILD_NAME || info.name;
  if (!guildName) throw new Error("Nom de guilde inconnu : renseignez GUILD_NAME ou le nom de la guilde sur le site.");
  const g = await bnet.guild(guildName);
  const roster = (await bnet.follow(g.roster)).members || [];
  // The API gives rank numbers only. GUILD_RANKS lists the in-game names in order, duplicates included
  // ("GM,GM,Officier,…"): the page's rank list is deduplicated, so it cannot be used for numbers above a duplicate.
  const ranks = process.env.GUILD_RANKS ? process.env.GUILD_RANKS.split(",").map(s => s.trim())
    : Array.isArray(info.ranks) ? info.ranks : [];

  const items = {}, media = {}, skipped = [];
  const { results, stopped } = await pool(roster, 8, async entry => {
    const ch = entry.character || {};
    const m = { name: `${ch.name || ""} ${ch.surname || ""}`.trim(), class: CLASS_IDS[ch.playable_class?.id], level: ch.level || 1, rank: ranks[entry.rank] || "" };
    if (!m.class || !m.name) return null;
    if (m.level < 10) return m;
    try {
      const prof = await bnet.follow(ch.key);
      m.level = prof.level || m.level;
      if (prof.race?.name) m.race = String(prof.race.name).slice(0, 30);
      if (prof.equipment) {
        m.gear = gearFrom(await bnet.follow(prof.equipment), items, media);
        m.gearAt = Math.floor((prof.last_login_timestamp || Date.now()) / 1000);
        m.gearSrc = "bnet";
      }
    } catch (e) { if (!(e instanceof BnetError && e.status === 404)) skipped.push(`${m.name} (${e.status || "erreur"})`); }
    return m;
  }, deadline);
  const found = results.filter(Boolean);

  // Plan against what the site holds.
  const existing = await getAll("members"), byName = new Map(existing.map(m => [key(m.name), m]));
  const now = new Date().toISOString(), ops = [];
  let added = 0, updated = 0;
  for (const m of found) {
    const cur = byName.get(key(m.name));
    if (!cur) {
      ops.push({ op: "add", c: "members", data: { name: m.name, class: m.class, role: defaultRole(m.class), level: Math.min(m.level, LEVEL_CAP), rank: m.rank,
        race: m.race || "", main: "", prof: "", note: "", ...(m.gear ? { gear: m.gear, gearAt: m.gearAt, gearSrc: m.gearSrc } : {}), updatedAt: now } });
      added++; continue;
    }
    const patch = {};
    if (cur.class !== m.class) { patch.class = m.class; if (!ROLES[m.class].includes(cur.role)) patch.role = defaultRole(m.class); }
    if ((cur.level || 0) !== Math.min(m.level, LEVEL_CAP)) patch.level = Math.min(m.level, LEVEL_CAP);
    if (m.rank && cur.rank !== m.rank) patch.rank = m.rank;
    if (m.race && cur.race !== m.race) patch.race = m.race;
    if (m.gear && m.gearAt > (cur.gearAt || 0)) Object.assign(patch, { gear: m.gear, gearAt: m.gearAt, gearSrc: m.gearSrc });
    if (Object.keys(patch).length) { ops.push({ op: "update", c: "members", id: cur.id, data: { ...patch, updatedAt: now } }); updated++; }
  }
  const inGame = new Set(found.map(m => key(m.name)));
  const left = stopped ? [] : existing.filter(m => !inGame.has(key(m.name))).map(m => m.name);

  // Items: new ones, or changed descriptions. Icons only for items that have none yet, within the time budget.
  const known = Object.fromEntries((await getAll("items")).map(i => [i.id, i]));
  const same = (a, b) => a && ["n", "q", "l", "r", "st", "loc"].every(k => a[k] === b[k]);
  const changedItems = Object.entries(items).filter(([id, v]) => !same(known[id], v));
  const needIcon = Object.keys(media).filter(id => !known[id]?.icon);
  const iconRes = await pool(needIcon, 8, async id => {
    try {
      const md = await bnet.follow(media[id]);
      const url = (md.assets || []).find(a => a.key === "icon")?.value;
      return url && /^https:\/\/render\.worldofwarcraft\.com\//.test(url) ? [id, url] : null;
    } catch { return null; }
  }, deadline);
  const icons = Object.fromEntries(iconRes.results.filter(Boolean));
  const itemOps = new Map();
  for (const [id, v] of changedItems) itemOps.set(id, known[id] ? { op: "update", c: "items", id, data: { ...v, ...(icons[id] ? { icon: icons[id] } : {}) } }
    : { op: "set", c: "items", id, data: { ...v, ...(icons[id] ? { icon: icons[id] } : {}) } });
  for (const [id, url] of Object.entries(icons)) if (!itemOps.has(id) && known[id]) itemOps.set(id, { op: "update", c: "items", id, data: { icon: url } });

  const all = [...itemOps.values(), ...ops];
  for (let i = 0; i < all.length; i += 200) await applyOps(all.slice(i, i + 200));

  const summary = { at: now, guild: g.name, roster: roster.length, read: found.length, withGear: found.filter(m => m.gear).length,
    added, updated, items: itemOps.size, icons: Object.keys(icons).length, left, skipped: skipped.slice(0, 20),
    partial: stopped || iconRes.stopped, seconds: Math.round((Date.now() - t0) / 1000) };
  await applyOps([{ op: "set", c: "guild", id: "sync", data: summary }]);
  return summary;
}
