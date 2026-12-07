// Weekly new-song ideas (Ori, 2026-12-07): songs from this week's Spotify charts (Israel and worldwide, via kworb.net)
// that fit the bar's style and are not in Simcha Start, Simcha MIddle or Simcha Update yet, added to the top of
// "Simcha Update" for Ori to review. The daily playlists and the two sources are never touched.
// Fit (Spotify hides audio features and genres from dev-mode apps): a song by an artist who is already in the
// sources fits; whether it is an early-evening (Start) or a mid-evening (Middle) song follows where that artist's
// songs are. Songs by new artists come only from the Israeli chart, and fewer of them.
// Env: DPC_KEY… (as auto.mjs), FORCE=true (run even if this week's run is done), DRY=true (only print).
import "./core.js";
import {webcrypto as crypto} from "node:crypto";
import fs from "node:fs";

const DPC = globalThis.DPC;
const TARGET = 18, MAX_PER_ARTIST = 2, MAX_NEW_ARTISTS = 6, MAX_WEEKS_ON_CHART = 52;
// holiday songs and soundtrack cuts chart for a few weeks but do not suit a regular evening
const SEASONAL = /christmas|xmas|navidad|santa|jingle|mistletoe|snow|holiday|\bOST\b|soundtrack|original score|from .*(the album|film|movie|series)|GTA/i;
const UPDATE_NAME = "simcha update";
const CHARTS = [["Israel", "https://kworb.net/spotify/country/il_weekly.html"], ["Global", "https://kworb.net/spotify/country/global_weekly.html"]];
const HISTORY = "suggestions/history.json", REPORT = "suggestions/latest.md";
const FORCE = process.env.FORCE === "true", DRY = process.env.DRY === "true";
const KEY_NAMES = ["DPC_KEY", "DPC_KEY_2", "DPC_KEY_3", "DPC_KEY_4", "DPC_KEY_5"];
const enc = new TextEncoder(), dec = new TextDecoder(), unb64 = s => new Uint8Array(Buffer.from(s, "base64"));

async function decrypt(box, KEY) {
  const base = await crypto.subtle.importKey("raw", enc.encode(KEY), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({name: "PBKDF2", salt: unb64(box.salt), iterations: 200000, hash: "SHA-256"}, base,
    {name: "AES-GCM", length: 256}, false, ["decrypt"]);
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({name: "AES-GCM", iv: unb64(box.iv)}, key, unb64(box.ct))));
}

// ------------------------------------------------------------ charts
async function chart(label, url) {
  const r = await fetch(url, {headers: {"User-Agent": "Mozilla/5.0 (compatible; playlist-helper)"}});
  if (!r.ok) throw new Error(`${label} chart: HTTP ${r.status}`);
  const html = await r.text(), out = [];
  for (const row of html.split(/<tr>/i).slice(1)) {
    const cells = row.split(/<\/td>/i).map(c => c.replace(/<[^>]+>/g, "").trim());
    const track = /href="\.\.\/track\/([A-Za-z0-9]{22})\.html"/.exec(row);
    if (!track) continue;
    const artists = [...row.matchAll(/href="\.\.\/artist\/([A-Za-z0-9]{22})\.html"/g)].map(m => m[1]);
    out.push({id: track[1], pos: +cells[0], weeks: +cells[3] || 0, artists, chart: label});
  }
  console.log(`${label} chart: ${out.length} songs`);
  return out;
}

// ------------------------------------------------------------ Spotify
async function items(sp, pid) {
  const out = []; let url = `/playlists/${pid}/items?limit=50`;
  while (url) {
    const page = await sp.call("GET", url);
    for (const e of page.items || []) {
      const t = e.item || e.track;
      if (t && (t.uri || "").startsWith("spotify:track:")) out.push(trackOf(t));
    }
    url = page.next;
  }
  return out;
}
const trackOf = t => ({uri: t.uri, id: t.id, name: t.name || "", artist: (t.artists || []).map(a => a.name).join(", "),
  artistIds: (t.artists || []).map(a => a.id).filter(Boolean), isrc: (t.external_ids && t.external_ids.isrc) || ""});

// ------------------------------------------------------------ main
const now = DPC.israelNow();
const history = fs.existsSync(HISTORY) ? JSON.parse(fs.readFileSync(HISTORY, "utf8")) : {runs: [], songs: []};
const lastRun = history.runs.filter(r => !r.dry).map(r => r.date).sort().pop();
if (!FORCE && lastRun && Date.parse(now.iso) - Date.parse(lastRun) < 6 * 86400000) {
  console.log(`Already ran this week (${lastRun}).`); process.exit(0);
}

const files = (fs.existsSync("tokens") ? fs.readdirSync("tokens") : []).filter(f => f.startsWith("simchavibes") && f.endsWith(".json")).sort();
if (!files.length) throw new Error("No SimchaVibes connection in tokens/.");
const box = JSON.parse(fs.readFileSync("tokens/" + files.pop(), "utf8"));
const keyName = KEY_NAMES.includes(box.key) ? box.key : "DPC_KEY";
if (!process.env[keyName]) throw new Error(`The GitHub secret ${keyName} is missing.`);
const tok = await decrypt(box, process.env[keyName]);
const fresh = await DPC.tokenRequest({grant_type: "refresh_token", refresh_token: tok.refresh_token});
const sp = new DPC.Spotify(fresh.access_token);

const settings = (await DPC.pullSettings(fresh.access_token)) || {};
const startId = DPC.playlistId(settings.early_playlist || DPC.DEFAULTS.early_playlist);
const middleId = DPC.playlistId(settings.late_playlist || DPC.DEFAULTS.late_playlist);
const me = (await sp.call("GET", "/me")).id;
const mine = await sp.myPlaylists(), squash = s => (s || "").toLowerCase().replace(/[^a-z]/g, "");
const matches = mine.filter(p => squash(p.name) === squash(UPDATE_NAME));
const update = matches.find(p => p.owner && p.owner.id === me) || matches.find(p => p.collaborative) || matches[0];
if (!update) {
  console.log("Playlists without a date: " + mine.filter(p => !/\d{2}\.\d{2}\.\d{4}/.test(p.name || "")).map(p => `${p.name} [${p.owner && p.owner.id}]`).join(" | "));
  throw new Error('No playlist named "Simcha Update" on the account.');
}
console.log(`Matches: ${matches.map(p => `${p.id} owner ${p.owner && p.owner.id} collab ${p.collaborative}`).join(" | ")}`);
console.log(`Simcha Update: ${update.name} (${update.id}), owner ${update.owner && update.owner.id}, me ${me}`);

const start = await items(sp, startId), middle = await items(sp, middleId), inUpdate = await items(sp, update.id);
console.log(`Start ${start.length}, Middle ${middle.length}, Update ${inUpdate.length} songs`);
const known = new Set([...start, ...middle, ...inUpdate].flatMap(DPC.songKeys));
for (const s of history.songs) for (const k of s.keys || []) known.add(k);   // suggested before (maybe removed by Ori): not again
const knownIds = new Set([...start, ...middle, ...inUpdate].map(t => t.id).concat(history.songs.map(s => s.id)));
const where = new Map();   // artist id -> {start, middle}
for (const [list, part] of [[start, "start"], [middle, "middle"]])
  for (const t of list) for (const a of t.artistIds) { const w = where.get(a) || {start: 0, middle: 0}; w[part]++; where.set(a, w); }

const rows = [];
for (const [label, url] of CHARTS) { try { rows.push(...await chart(label, url)); } catch (e) { console.log("WARNING: " + e.message); } }
if (!rows.length) throw new Error("Could not read any chart.");

// candidates: best chart place first; known artists first
const seen = new Set(), cands = [];
for (const r of rows.sort((a, b) => a.pos - b.pos || (a.chart === "Israel" ? -1 : 1))) {
  if (seen.has(r.id) || knownIds.has(r.id) || r.weeks > MAX_WEEKS_ON_CHART) continue;
  seen.add(r.id);
  // a worldwide hit counts only when its main artist is really part of the bar's sound (3+ songs in the sources)
  if (r.chart !== "Israel" && ((w => w ? w.start + w.middle : 0)(where.get(r.artists[0])) < 3)) continue;
  const fit = r.artists.map(a => where.get(a)).filter(Boolean);
  const s = fit.reduce((a, w) => ({start: a.start + w.start, middle: a.middle + w.middle}), {start: 0, middle: 0});
  cands.push({...r, knownArtist: fit.length > 0, weight: s.start + s.middle, part: s.start / start.length > s.middle / middle.length ? "start" : "middle"});
}
// known artists first, Israeli and worldwide chart songs taking turns (the bar plays about half Hebrew), then new artists
const turn = new Map();
for (const c of cands.filter(c => c.knownArtist).sort((a, b) => a.pos - b.pos)) { const n = turn.get(c.chart) || 0; turn.set(c.chart, n + 1); c.turn = n; }
cands.sort((a, b) => (b.knownArtist - a.knownArtist) || (a.turn ?? 0) - (b.turn ?? 0) || (a.chart === "Israel" ? -1 : 1) || a.pos - b.pos);

const chosen = [], perArtist = new Map(), keys = new Set(known);
let newArtists = 0;
for (const c of cands) {
  if (chosen.length >= TARGET) break;
  if (!c.knownArtist && newArtists >= MAX_NEW_ARTISTS) continue;
  if (c.artists.some(a => (perArtist.get(a) || 0) >= MAX_PER_ARTIST)) continue;
  let t;
  try { t = trackOf(await sp.call("GET", `/tracks/${c.id}`)); } catch (e) { console.log(`skip ${c.id}: ${e.message.slice(0, 80)}`); continue; }
  if (SEASONAL.test(t.name)) continue;
  if (DPC.songKeys(t).some(k => keys.has(k))) continue;   // same song under another title or version
  DPC.songKeys(t).forEach(k => keys.add(k));
  c.artists.forEach(a => perArtist.set(a, (perArtist.get(a) || 0) + 1));
  if (!c.knownArtist) newArtists++;
  chosen.push({...c, t});
}
// early-evening songs first, then mid-evening, then songs by new artists
const order = c => c.knownArtist ? (c.part === "start" ? 0 : 1) : 2;
chosen.sort((a, b) => order(a) - order(b) || a.pos - b.pos);

const PART = {start: "תחילת ערב (Start)", middle: "אמצע ערב (Middle)"};
const line = c => `- ${c.t.artist} - ${c.t.name} · ${c.knownArtist ? PART[c.part] : "אמן חדש, כנראה אמצע ערב"} · מקום ${c.pos} במצעד ${c.chart === "Israel" ? "ישראל" : "העולמי"}`;
const report = [`# הצעות לשירים חדשים · ${now.stamp}`, "", `נוספו ${chosen.length} שירים לראש Simcha Update${DRY ? " (בדיקה בלבד, לא נוסף כלום)" : ""}.`, "",
  ...chosen.map(line), ""].join("\n");
console.log(report);

if (!DRY && chosen.length) {
  const uris = chosen.map(c => c.t.uri);
  for (let i = 0; i < uris.length; i += 100) await sp.call("POST", `/playlists/${update.id}/items`, {uris: uris.slice(i, i + 100), position: i});
  console.log(`Added ${uris.length} songs: https://open.spotify.com/playlist/${update.id}`);
}
fs.mkdirSync("suggestions", {recursive: true});
history.runs.push({date: now.iso, dry: DRY || undefined, added: DRY ? 0 : chosen.length});
if (!DRY) history.songs.push(...chosen.map(c => ({id: c.id, date: now.iso, name: c.t.name, artist: c.t.artist, part: c.knownArtist ? c.part : "new", keys: DPC.songKeys(c.t)})));
fs.writeFileSync(HISTORY, JSON.stringify(history, null, 1) + "\n");
fs.writeFileSync(REPORT, report);
