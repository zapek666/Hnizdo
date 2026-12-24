"""Vzdálenosti inzerátů k rušivým stavbám – pro skóre klidu, filtry a e-mailové reporty.

Pro každý inzerát (km, zaokrouhleno; None = dál než 3 km; klíč chybí = data nejsou stažená):
  dz    zemědělský areál (JZD, družstvo, farma, chov zvířat)      – landuse, skupina z
  dp    průmyslový areál                                           – landuse, skupina p
  dj    lom, skládka, čistírna odpadních vod                       – landuse, skupina j
  drail železniční trať                                            – transport
  dhwy  dálnice nebo silnice pro motorová vozidla                  – transport
  dr1   silnice I. třídy                                           – roads"""
import json, math, threading
from . import landuse, transport, roads, mapfiles

CELL = 0.05
MAXKM = 3.0
_lock = threading.Lock()
_state = {"ver": None, "grid": None, "cache": {}}


def _cells(bb):
    for y in range(math.floor(bb[0] / CELL), math.floor(bb[2] / CELL) + 1):
        for x in range(math.floor(bb[1] / CELL), math.floor(bb[3] / CELL) + 1):
            yield (y, x)


def _version():
    v = []
    for p in (mapfiles.resolve(landuse.FILE), transport.path(), mapfiles.resolve(roads.FILE)):
        try:
            v.append(f"{p}:{p.stat().st_mtime}")
        except (OSError, AttributeError):
            v.append("-")
    return "|".join(v)


def _build():
    grid, have = {}, set()
    def add(key, feat, bb):
        for c in _cells(bb):
            grid.setdefault(c, []).append((key, feat))
    d = landuse._load()
    if d:
        have.update(("dz", "dp", "dj"))
        for f in d["areas"]:
            add("d" + f["g"], ("poly", f["c"]), f["bb"])
    try:
        t = json.loads(transport.path().read_text(encoding="utf-8"))
        if t.get("rail"):
            have.add("drail")
        if t.get("motorway") or t.get("trunk"):
            have.add("dhwy")
        for k, key in (("rail", "drail"), ("motorway", "dhwy"), ("trunk", "dhwy")):
            for c in t.get(k) or []:
                for i in range(2, len(c), 2):        # po úsecích, ať dlouhé čáry nepřeskočí buňky
                    seg = (c[i - 2], c[i - 1], c[i], c[i + 1])
                    add(key, ("seg", seg), (min(seg[0], seg[2]), min(seg[1], seg[3]), max(seg[0], seg[2]), max(seg[1], seg[3])))
    except Exception:
        pass
    rd = roads._load()
    if rd:
        have.add("dr1")
        for f in rd["lines"]:
            if f["t"] != "1":
                continue
            c = f["c"]
            for i in range(2, len(c), 2):
                seg = (c[i - 2], c[i - 1], c[i], c[i + 1])
                add("dr1", ("seg", seg), (min(seg[0], seg[2]), min(seg[1], seg[3]), max(seg[0], seg[2]), max(seg[1], seg[3])))
    return grid, have


def _seg_d(lat, lon, a, b, c, d, cos):
    ax, ay, bx, by = (b - lon) * cos, a - lat, (d - lon) * cos, c - lat
    dx, dy = bx - ax, by - ay
    n = dx * dx + dy * dy
    t = max(0.0, min(1.0, -(ax * dx + ay * dy) / n)) if n else 0.0
    x, y = ax + t * dx, ay + t * dy
    return math.sqrt(x * x + y * y) * 111.2


def _inside(lat, lon, c):
    ins, j, n = False, len(c) - 2, len(c)
    for i in range(0, n, 2):
        yi, xi, yj, xj = c[i], c[i + 1], c[j], c[j + 1]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            ins = not ins
        j = i
    return ins


def distances(lat, lon):
    with _lock:
        ver = _version()
        if ver != _state["ver"]:
            _state.update(ver=ver, grid=_build(), cache={})
        key = (round(lat, 4), round(lon, 4))
        hit = _state["cache"].get(key)
        if hit is not None:
            return hit
        grid, have = _state["grid"]
    cos = math.cos(math.radians(lat))
    best = {k: MAXKM + 1 for k in have}
    seen = set()
    cy, cx = math.floor(lat / CELL), math.floor(lon / CELL)
    for y in range(cy - 1, cy + 2):
        for x in range(cx - 1, cx + 2):
            for k, feat in grid.get((y, x), ()):
                fid = id(feat)
                if fid in seen:
                    continue
                seen.add(fid)
                kind, g = feat
                if kind == "seg":
                    dd = _seg_d(lat, lon, *g, cos)
                else:
                    if _inside(lat, lon, g):
                        dd = 0.0
                    else:
                        dd = min(_seg_d(lat, lon, g[i - 2], g[i - 1], g[i], g[i + 1], cos) for i in range(2, len(g), 2))
                if dd < best[k]:
                    best[k] = dd
    out = {k: (round(v, 2) if v <= MAXKM else None) for k, v in best.items()}
    with _lock:
        _state["cache"][key] = out
    return out
