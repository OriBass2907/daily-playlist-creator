// One-off, read-only: how many Hebrew / non-Hebrew songs in each source playlist (same Hebrew rule as the generator).
import "./core.js";
import {webcrypto as crypto} from "node:crypto";
import fs from "node:fs";
const DPC = globalThis.DPC, enc = new TextEncoder(), dec = new TextDecoder();
const unb64 = s => new Uint8Array(Buffer.from(s, "base64"));
async function decrypt(box, KEY) {
  const base = await crypto.subtle.importKey("raw", enc.encode(KEY), "PBKDF2", false, ["deriveKey"]);
  const k = await crypto.subtle.deriveKey({name: "PBKDF2", salt: unb64(box.salt), iterations: 200000, hash: "SHA-256"}, base, {name: "AES-GCM", length: 256}, false, ["decrypt"]);
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({name: "AES-GCM", iv: unb64(box.iv)}, k, unb64(box.ct))));
}
const f = fs.readdirSync("tokens").filter(f => f.startsWith("simchavibes")).sort().pop();
const box = JSON.parse(fs.readFileSync("tokens/" + f, "utf8"));
const tok = await decrypt(box, process.env.DPC_KEY);
const fresh = await DPC.tokenRequest({grant_type: "refresh_token", refresh_token: tok.refresh_token});
if (fresh.refresh_token && fresh.refresh_token !== tok.refresh_token) console.log("NOTE: token rotated");
const c = {...DPC.DEFAULTS, ...(await DPC.pullSettings(fresh.access_token))};
const sp = new DPC.Spotify(fresh.access_token);
for (const [label, ref] of [["Simcha Start", c.early_playlist], ["Simcha MIddle", c.late_playlist]]) {
  const ts = DPC.markHebrew(await sp.playlistTracks(DPC.playlistId(ref)), c);
  const he = ts.filter(t => t.he).length;
  console.log(`STAT ${label}: total ${ts.length}, hebrew ${he}, non-hebrew ${ts.length - he}`);
}
