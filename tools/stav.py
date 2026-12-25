"""Stručný stav zveřejněného webu do poznámek běhu GitHub Actions (počty po serverech, chyby, stáří inzerátů)."""
import json, sys, urllib.request
from collections import Counter
B = sys.argv[1]
get = lambda p: json.load(urllib.request.urlopen(B + p))
h, l = get("data/api/health.json"), get("data/api/listings-prodej.json")
print(f"::notice::CELKEM {h['count']}, web z {l['generated']}")
its = l["items"]
act = Counter(s["s"] for x in its for s in x["sources"])
appr = Counter(s["s"] for x in its if x.get("approx") for s in x["sources"])
cats = Counter((s["s"], x["cat"]) for x in its for s in x["sources"])
only = Counter(x["sources"][0]["s"] for x in its if len({s["s"] for s in x["sources"]}) == 1)
runs = {r["source"]: r for r in h["sources"]}
for n in sorted(set(act) | set(runs)):
    r = runs.get(n, {})
    print(f"::notice::{n}: na webu {act[n]} (jen zde {only[n]}, přibližná poloha {appr[n]}; " + ", ".join(f"{c} {k}" for (s, c), k in sorted(cats.items()) if s == n)
          + f") | běh {r.get('started')}–{r.get('finished')} prošlo {r.get('found')} nových {r.get('new')} | chyba: {str(r.get('error'))[:400]}")
for n in ("bazos", "idnes"):
    d = Counter(x["added"][:10] for x in its if any(s["s"] == n for s in x["sources"]))
    print(f"::notice::{n} podle data: " + ", ".join(f"{k[5:]}:{v}" for k, v in sorted(d.items())))
