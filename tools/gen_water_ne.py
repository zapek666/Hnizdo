"""Přibližné vodstvo pro náhled bez backendu (Natural Earth 1:10m). Na PC se nahradí daty ČÚZK Data50."""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from hnizdo.transport import clip_cz, _dp
from hnizdo.money import in_cz
src = Path(sys.argv[1])
lines, areas = [], []
for f in ("ne_10m_rivers_europe", "ne_10m_rivers_lake_centerlines"):
    for ft in json.loads((src / f"{f}.geojson").read_text())["features"]:
        g = ft["geometry"]
        if not g: continue
        for l in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
            if any(48.4 < c[1] < 51.2 and 11.9 < c[0] < 19 for c in l):
                for part in clip_cz([(c[1], c[0]) for c in l]):
                    s = _dp(part, 0.0005)
                    lines.append({"n": ft["properties"].get("name"), "c": [round(v, 4) for p in s for v in p]})
for f in ("ne_10m_lakes_europe", "ne_10m_lakes"):
    for ft in json.loads((src / f"{f}.geojson").read_text())["features"]:
        g = ft["geometry"]
        if not g: continue
        for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
            ring = [(c[1], c[0]) for c in poly[0]]
            la = sum(p[0] for p in ring) / len(ring); lo = sum(p[1] for p in ring) / len(ring)
            if 48.4 < la < 51.2 and 11.9 < lo < 19 and in_cz(la, lo):
                areas.append({"n": ft["properties"].get("name"), "ha": None, "c": [round(v, 4) for p in ring for v in p]})
out = {"src": "ne", "note": "přibližně (Natural Earth)", "lines": lines, "areas": areas}
(ROOT / "web/data/voda-hlavni.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
print(len(lines), len(areas), (ROOT / "web/data/voda-hlavni.json").stat().st_size)
