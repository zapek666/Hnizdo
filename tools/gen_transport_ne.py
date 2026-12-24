"""Náhradní (přibližná) data dopravy pro ukázkovou verzi bez backendu: Natural Earth 1:10m.
Backend si stáhne přesná a aktuální data z OpenStreetMap (backend/hnizdo/transport.py)."""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from hnizdo.transport import pack, clip_cz

src = Path(sys.argv[1])          # složka s ne_10m_railroads.geojson a ne_10m_roads.geojson
def lines(f, keep):
    out = []
    for ft in json.loads((src / f).read_text())["features"]:
        if not keep(ft["properties"]):
            continue
        g = ft["geometry"]
        for l in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
            if any(48.4 < c[1] < 51.2 and 11.9 < c[0] < 19 for c in l):
                out += clip_cz([(c[1], c[0]) for c in l])
    return out

rail = lines("rail.geojson", lambda p: True)
motor = lines("roads.geojson", lambda p: p.get("type") == "Major Highway" and p.get("expressway") == 1)
data = {"src": "ne", "note": "přibližná data Natural Earth", **pack({"rail": rail, "motorway": motor, "trunk": []}, tol=0.0004), "motorwayRef": [], "trunkRef": []}
(ROOT / "web/data/doprava.json").write_text(json.dumps(data, separators=(",", ":")))
print({k: len(v) for k, v in data.items() if isinstance(v, list)}, (ROOT / "web/data/doprava.json").stat().st_size)
