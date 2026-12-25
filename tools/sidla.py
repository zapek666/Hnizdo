"""Sídla (obce i jejich části = vesnice a osady) z ČÚZK Data50, vrstva 4 „Definiční bod části obce“ (© ČÚZK, CC BY 4.0).

Vyrobí web/data/sidla.json (části obcí pro mapu a hledání) a doplní skutečné počty obyvatel a polohu středu
do backend/mapdata/obce.csv a web/data/obce.json. Spouští se na GitHubu: Actions → Hnízdo → mode „sidla“."""
import csv, datetime as dt, json, math, sys, time, unicodedata
from collections import defaultdict
from pathlib import Path
import httpx

ROOT = Path(__file__).resolve().parent.parent
URL = "https://ags.cuzk.gov.cz/arcgis/rest/services/DATA50/MapServer/4/query"
UA = "HnizdoBot (osobni vyhledavac nemovitosti; github.com/zapek666/Hnizdo)"


def fetch():
    out, off = [], 0
    while True:
        for k in range(5):
            try:
                r = httpx.get(URL, timeout=120, headers={"User-Agent": UA}, params={
                    "where": "1=1", "outFields": "NAZEV,KODLAU2,POCOBYV", "outSR": 4326, "returnGeometry": "true",
                    "orderByFields": "OBJECTID", "resultOffset": off, "resultRecordCount": 2000, "f": "json"})
                r.raise_for_status(); d = r.json()
                if "features" not in d: raise RuntimeError(str(d)[:200])
                break
            except Exception as e:
                print("opakuji", off, e); time.sleep(5 * (k + 1))
        else:
            sys.exit("ČÚZK neodpovídá")
        for f in d["features"]:
            a, g = f["attributes"], f.get("geometry")
            if g and a["NAZEV"]:
                out.append((a["NAZEV"].strip(), str(a["KODLAU2"]), int(a["POCOBYV"] or 0), round(g["y"], 5), round(g["x"], 5)))
        off += len(d["features"])
        if not d.get("exceededTransferLimit") or not d["features"]:
            return out


def km(a, b, c, d):
    return math.hypot((a - c) * 111.2, (b - d) * 111.2 * math.cos(math.radians(a)))


def key(s):
    return "".join(c for c in unicodedata.normalize("NFKD", s.lower()) if not unicodedata.combining(c))


def main():
    parts = fetch()
    if len(parts) < 14500: sys.exit(f"Podezřele málo sídel: {len(parts)}")
    by = defaultdict(list)
    for p in parts: by[p[1]].append(p)
    f = ROOT / "backend" / "mapdata" / "obce.csv"
    with open(f, encoding="utf-8") as h: rows = list(csv.DictReader(h, delimiter=";"))
    moved = far = nopop = 0; main_of = {}
    for r in rows:
        ps = by.get(r["kod"], [])
        tot = sum(p[2] for p in ps)
        if tot: r["pop"] = str(tot)
        else: nopop += 1
        c = [p for p in ps if key(p[0]) == key(r["obec"])]
        if c:
            c = max(c, key=lambda p: p[2]); main_of[r["kod"]] = c
            d = km(float(r["lat"]), float(r["lon"]), c[3], c[4])
            if d > .3: moved += 1
            if d > 5: far += 1; print(f"dál než 5 km: {r['obec']} ({r['okres']}) {d:.1f} km")
            r["lat"], r["lon"] = f"{c[3]:.5f}", f"{c[4]:.5f}"
    with open(f, "w", encoding="utf-8", newline="") as h:
        w = csv.DictWriter(h, fieldnames=list(rows[0]), delimiter=";", lineterminator="\n"); w.writeheader(); w.writerows(rows)
    o = json.loads((ROOT / "web/data/obce.json").read_text(encoding="utf-8"))
    okr, kra = {k: i for i, k in enumerate(o["okresy"])}, {k: i for i, k in enumerate(o["kraje"])}
    rows.sort(key=lambda r: (-int(r["pop"] or 0), r["obec"]))
    o["obce"] = [[r["obec"], round(float(r["lat"]), 4), round(float(r["lon"]), 4), int(r["pop"] or 0), okr[r["okres"]], kra[r["kraj"]]] for r in rows]
    dump = lambda p, d: (ROOT / p).write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    dump("web/data/obce.json", o)
    idx = {r["kod"]: i for i, r in enumerate(rows)}
    s = [[p[0], round(p[3], 4), round(p[4], 4), p[2], idx[p[1]]] for p in parts if p[1] in idx and main_of.get(p[1]) is not p]
    s.sort(key=lambda x: (-x[3], x[0]))
    dump("web/data/sidla.json", {"date": dt.date.today().isoformat(), "note": "© ČÚZK (Data50)", "sidla": s})
    lost = sum(p[1] not in idx for p in parts)
    print(f"::notice::Sídel {len(parts)}, částí obcí na mapu {len(s)}, nepřiřazených {lost}; obcí {len(rows)}, bez obyvatel {nopop}, bez hlavního sídla {len(rows) - len(main_of)}, posunuto {moved} (z toho {far} o víc než 5 km)")


main()
