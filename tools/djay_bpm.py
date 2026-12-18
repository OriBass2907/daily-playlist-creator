#!/usr/bin/env python3
"""Export the BPM that djay Pro measured for every analyzed song into bpm/djay.json.

djay keeps its library in ~/Music/djay/djay Media Library.djayMediaLibrary/MediaLibrary.db (SQLite).
This reads a copy of it (never the live file, so djay can stay open) and writes one row per song:
[title, artist, isrc, spotify_id, bpm]. core.js matches the rows to the Spotify tracks by Spotify id,
then ISRC, then artist + title, and uses djay's BPM in place of the online estimate.

Usage: python3 tools/djay_bpm.py [path to MediaLibrary.db or its folder] [output file]
"""
import json, os, re, shutil, sqlite3, sys, tempfile, time

DEFAULT_LIB = os.path.expanduser("~/Music/djay/djay Media Library.djayMediaLibrary")
src = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_LIB
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "bpm", "djay.json")
db = os.path.join(src, "MediaLibrary.db") if os.path.isdir(src) else src

tmp = tempfile.mkdtemp()
for ext in ("", "-wal", "-shm"):   # copy with the write-ahead log, so songs analyzed a minute ago are in
    if os.path.exists(db + ext):
        shutil.copyfile(db + ext, os.path.join(tmp, "MediaLibrary.db" + ext))
con = sqlite3.connect(os.path.join(tmp, "MediaLibrary.db"))

def field(blob, name):
    m = re.search(rb"\x08([^\x00]*)\x00\x08" + name + rb"\x00", blob)
    return m.group(1).decode("utf-8", "replace").strip() if m else ""

ISRC = re.compile(rb"\x08([A-Z]{2}[A-Z0-9]{3}\d{7})\x00\x08isrc\x00")
SPOTIFY = re.compile(rb"spotify:track:([A-Za-z0-9]{22})")

bpm = {}       # song key -> measured BPM
for key, b in con.execute("""select d.key, i.bpm from database2 d join secondaryIndex_mediaItemAnalyzedDataIndex i on i.rowid = d.rowid
                             where d.collection = 'mediaItemAnalyzedData' and i.bpm > 0"""):
    bpm[key] = b
manual = {}    # BPM the DJ fixed by hand in djay wins
for key, b in con.execute("""select d.key, i.manualBPM from database2 d join secondaryIndex_mediaItemUserDataIndex i on i.rowid = d.rowid
                             where d.collection = 'mediaItemUserData' and i.manualBPM > 0"""):
    manual[key] = b

info = {}
for coll, key, data in con.execute("""select collection, key, data from database2 where collection in
        ('mediaItemTitleIDs', 'mediaItemAnalyzedData', 'mediaItemUserData', 'globalMediaItemLocations', 'localMediaItemLocations')"""):
    if not data or (key not in bpm and key not in manual):
        continue
    x = info.setdefault(key, {"title": "", "artist": "", "isrc": "", "spotify": ""})
    if not x["title"]:
        x["title"], x["artist"] = field(data, rb"title"), field(data, rb"artist")
    if not x["isrc"]:
        m = ISRC.search(data); x["isrc"] = m.group(1).decode() if m else ""
    if not x["spotify"]:
        m = SPOTIFY.search(data); x["spotify"] = m.group(1).decode() if m else ""

rows = []
for key, x in info.items():
    b = manual.get(key) or bpm.get(key)
    if b and (x["title"] or x["spotify"]):
        rows.append([x["title"], x["artist"], x["isrc"], x["spotify"], round(b, 1)])
rows.sort()
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, "w", encoding="utf-8") as f:
    f.write('{"updated":"%s","count":%d,"rows":[\n' % (time.strftime("%Y-%m-%d"), len(rows)))
    f.write(",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows))
    f.write("\n]}\n")
shutil.rmtree(tmp, ignore_errors=True)
print(f"{len(rows)} songs with BPM ({sum(1 for r in rows if r[3])} Spotify, {sum(1 for r in rows if r[2])} with ISRC) -> {os.path.abspath(out)}")
