"""Náhledová data dopravy: silnice z ČÚZK Data50 (tools/cuzk_data50_preview.txt), železnice zatím Natural Earth."""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from hnizdo.transport import pack, _length_km, EXPECTED
from hnizdo.money import in_cz

classes = {"motorway": {}, "trunk": {}}
for line in (ROOT / "tools/cuzk_data50_preview.txt").read_text().splitlines():
    if not line or line.startswith("#"):
        continue
    kind, ref, coords = line.split(" ", 2)
    pts = [tuple(map(float, p.split(",")))[::-1] for p in coords.split(";")]
    classes["motorway" if kind == "M" else "trunk"].setdefault(ref, []).append(pts)
old = json.loads((ROOT / "web/data/doprava.json").read_text())
out = {"src": "cuzk", "railSrc": "ne", "date": "2026-12-08", "note": "silnice © ČÚZK (Data50), železnice přibližně (Natural Earth)", "rail": old["rail"], "railRef": []}
for k, byref in classes.items():
    lines, refs = [], []
    for ref, ls in byref.items():
        p = pack({"x": ls}, tol=0.0003)["x"]; lines += p; refs += [ref] * len(p)
    out[k], out[k + "Ref"] = lines, refs
L = {}
for f, r in zip(out["motorway"], out["motorwayRef"]):
    L[r] = L.get(r, 0) + _length_km(f)
out["check"] = {r: round(L.get(r, 0), 1) for r in EXPECTED}
out["missing"] = [r for r in EXPECTED if L.get(r, 0) < 1]
bad = sum(1 for k in ("motorway", "trunk") for f in out[k] for i in range(0, len(f), 2) if not in_cz(f[i], f[i + 1]))
(ROOT / "web/data/doprava.json").write_text(json.dumps(out, separators=(",", ":")))
print("úseky", {k: len(out[k]) for k in ("motorway", "trunk", "rail")}, "mimo ČR bodů:", bad)
print("délky km", out["check"], "chybí", out["missing"])
