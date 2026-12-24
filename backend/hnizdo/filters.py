"""Stejná logika filtrů jako ve webové aplikaci (app.js → match), aby report obsahoval přesně to, co uživatel vidí."""
import datetime as dt, math, re
from .normalize import obce, km, norm

SUB_OF = {"dum": ["rodinny", "vila", "usedlost", "dvougeneracni"], "chata": ["chata", "chalupa"],
          "pozemek": ["stavebni", "zahrada", "louka", "les", "pole", "sad", "komercni"]}


def penalty(it):
    """Srážka bodů za rušivé stavby v okolí (vzdálenosti v km z nearby.py; None = dál než 3 km)."""
    p = 0
    for key, steps in (("dz", ((.2, 20), (.5, 12), (1, 5))), ("dp", ((.2, 20), (.5, 12), (1, 5))), ("dj", ((.3, 15), (.7, 8))),
                       ("drail", ((.1, 15), (.3, 10), (.6, 4))), ("dhwy", ((.3, 20), (.7, 12), (1.5, 5))), ("dr1", ((.1, 10), (.25, 5)))):
        d = it.get(key)
        if d is None:
            continue
        for lim, pts in steps:
            if d < lim:
                p += pts; break
    return p


def quiet(it):
    """None = poloha jen podle obce (střed obce) – klid nelze posoudit."""
    if it.get("approx"):
        return None
    pl = {"samota": 40, "okraj": 34, "klidna": 28, "centrum": 10, "rusna": 2}
    if it.get("cat") == "byt":
        return max(0, round({"samota": 40, "okraj": 30, "klidna": 26, "centrum": 10, "rusna": 2}.get(it.get("place"), 15)) - penalty(it))
    s = pl.get(it.get("place"), 15)
    s += {"samostatny": 25, "rohovy": 10, "radovy": 3, "blok": 0}.get(it.get("pos"), 10) if it.get("pos") else 18
    s += min(20, (it.get("land") or 0) / 150)
    p = it.get("pop") or 500
    s += 15 if p < 1000 else 11 if p < 5000 else 7 if p < 20000 else 4 if p < 100000 else 1
    return max(0, min(100, round(s) - penalty(it)))


def pop_band(p):
    return "a" if not p or p < 1000 else "b" if p < 5000 else "c" if p < 20000 else "d" if p < 100000 else "e"


_big = None


def near_town_km(it):
    global _big
    if _big is None:
        _big = [o for o in obce() if o["pop"] >= 5000]
    best = min(_big, key=lambda o: km(it["lat"], it["lon"], o["lat"], o["lon"]))
    d = km(it["lat"], it["lon"], best["lat"], best["lon"])
    return 0 if d < 1.5 and best["name"] == it.get("town") else round(d)


def pip(lat, lon, poly):
    inside, j = False, len(poly) - 1
    for i in range(len(poly)):
        yi, xi = poly[i]; yj, xj = poly[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def rng(v, a, b):
    return (a is None or (v is not None and v >= a)) and (b is None or (v is not None and v <= b))


def match(it, f, polys=None, today=None):
    today = today or dt.date.today()
    g = lambda k, d=None: f.get(k, d) if f.get(k) is not None else d
    if it.get("offer") != g("offer", "prodej"): return False
    if g("cats", []) and it.get("cat") not in f["cats"]: return False
    subs = g("subs", [])
    if subs:
        rel = [s for s in subs if s in SUB_OF.get(it.get("cat"), [])]
        if rel and it.get("sub") not in rel: return False
    if not rng(it.get("price"), g("pMin"), g("pMax")): return False
    if (g("aMin") is not None or g("aMax") is not None) and it.get("cat") != "pozemek" and not rng(it.get("area"), g("aMin"), g("aMax")): return False
    if (g("lMin") is not None or g("lMax") is not None) and it.get("cat") != "byt" and not rng(it.get("land"), g("lMin"), g("lMax")): return False
    if g("m2Max") is not None:
        base = it.get("land") if it.get("cat") == "pozemek" else it.get("area")
        if not it.get("price") or not base or it["price"] / base > f["m2Max"]: return False
    if g("rooms", []) and it.get("rooms"):
        m = re.match(r"\d", it["rooms"])
        if m and str(min(5, int(m.group(0)))) not in f["rooms"]: return False
    for k, field in (("cond", "cond"), ("constr", "constr"), ("pos", "pos"), ("energy", "energy"), ("heat", "heating")):
        if g(k, []) and it.get(field) and it[field] not in f[k]: return False
    if g("place", []) and it.get("place") not in f["place"]: return False
    if g("popB", []) and pop_band(it.get("pop")) not in f["popB"]: return False
    if g("feat", []) and not all(x in (it.get("feat") or []) for x in f["feat"]): return False
    u = it.get("util") or {}
    for x in g("util", []):
        if x == "vodovod" and u.get("voda") != "vodovod": return False
        if x == "kanalizace" and u.get("odpad") != "kanalizace": return False
        if x == "plyn" and not u.get("plyn"): return False
        if x == "elektro" and not u.get("elektro"): return False
    if g("age", 0):
        if (today - dt.date.fromisoformat(it["added"])).days > f["age"]: return False
    if g("src", []) and not any(s["s"] in f["src"] for s in it.get("sources", [])): return False
    if g("kraj", []) and it.get("kraj") not in f["kraj"]: return False
    if g("townMax") is not None and near_town_km(it) > f["townMax"]: return False
    if g("exact", False) and it.get("approx"): return False
    if g("qMin", 0) and (quiet(it) is None or quiet(it) < f["qMin"]): return False
    for fk, ik in (("minZ", "dz"), ("minP", "dp"), ("minJ", "dj"), ("minRail", "drail"), ("minHwy", "dhwy"), ("minR1", "dr1")):
        if g(fk) is not None and (it.get("approx") or (it.get(ik) is not None and it[ik] < f[fk])): return False
    h = it.get("priceHist") or []
    if g("drop", False) and not (len(h) > 1 and h[0][1] > (it.get("price") or 0)): return False
    if g("multi", False) and len(it.get("sources", [])) < 2: return False
    if g("text", ""):
        hay = norm(" ".join(str(it.get(k) or "") for k in ("title", "town", "okres", "desc")))
        if not all(w in hay for w in norm(f["text"]).split()): return False
    if polys and not any(pip(it["lat"], it["lon"], p) for p in polys): return False
    return True
