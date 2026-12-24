"""Dopravní stavby pro mapu: dálnice, rychlostní silnice (silnice pro motorová vozidla) a železniční tratě.

Zdroje v pořadí:
 1. ČÚZK – státní mapové dílo Data50 (ArcGIS REST, © ČÚZK, CC BY 4.0): vrstva 41 „Silnice a dálnice“
    (DATA50_K 2400000 = dálnice, 2410000 = silnice pro motorová vozidla, NAZEV = číslo, např. D4)
    a vrstva 37 „Železniční trať“.
 2. OpenStreetMap přes Overpass API (© přispěvatelé OpenStreetMap, ODbL).
 3. Pro silnice ještě OSM výřezy po krajích na Zenodu.
Stáhne se při prvním spuštění a pak jednou za 30 dní do backend/data/doprava.json. Do té doby aplikace
ukazuje přibližná data Natural Earth z web/data/doprava.json."""
import datetime as dt, json, logging, threading, time
import httpx
from . import config, mapfiles

log = logging.getLogger("hnizdo")
FILE = config.DB_PATH.parent / "doprava.json"
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter",
            "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
AREA = 'area["ISO3166-1"="CZ"][admin_level=2]->.cz;'
# V OSM má ČR dálnice jako highway=motorway s ref „D1“…; bývalé rychlostní silnice, které nejsou dálnicí,
# a silnice pro motorová vozidla jsou highway=trunk. Nájezdy (*_link) a stavby (construction) se nekreslí.
QUERIES = {
    "roads": "[out:json][timeout:600];" + AREA + '(way["highway"~"^(motorway|trunk)$"](area.cz););out tags geom;',
    "rail": "[out:json][timeout:900];" + AREA + '(way["railway"="rail"][!"service"](area.cz););out tags geom;',
}
# Kontrola úplnosti podle oficiálního seznamu dálnic ŘSD (D0–D56): co v datech chybí, ukáže Nastavení.
EXPECTED = ["D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D10", "D11", "D35", "D46", "D48", "D49", "D52", "D55", "D56"]
CUZK = "https://ags.cuzk.gov.cz/arcgis/rest/services/DATA50/MapServer/{}/query"
ZENODO = "https://zenodo.org/api/records/18935416"     # záloha silnic: OSM výřezy po krajích (Czech Roads GEOJSON Dataset)
REFRESH_DAYS = 30
STATE = {"running": False, "error": None}


# ---------- geometrie ----------
def _dp(pts, tol):
    """Douglas–Peucker (stupně; 0.00015 ≈ 12 m)."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (y1, x1), (y2, x2) = pts[a], pts[b]
        dx, dy = x2 - x1, y2 - y1
        n = dx * dx + dy * dy
        best, idx = 0, None
        for i in range(a + 1, b):
            y, x = pts[i]
            if n == 0:
                d = (x - x1) ** 2 + (y - y1) ** 2
            else:
                t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / n))
                d = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2
            if d > best:
                best, idx = d, i
        if idx is not None and best > tol * tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def _merge(lines):
    """Spojí úseky navazující koncovými body (OSM dělí trať na stovky krátkých cest)."""
    ends = {}
    for i, l in enumerate(lines):
        for key in (l[0], l[-1]):
            ends.setdefault(key, []).append(i)
    used, out = set(), []
    for i, l in enumerate(lines):
        if i in used:
            continue
        used.add(i); cur = list(l)
        for forward in (True, False):
            while True:
                tip = cur[-1] if forward else cur[0]
                nxt = next((j for j in ends.get(tip, []) if j not in used), None)
                if nxt is None:
                    break
                used.add(nxt); seg = lines[nxt]
                if forward:
                    cur += (seg if seg[0] == tip else seg[::-1])[1:]
                else:
                    cur = (seg if seg[-1] == tip else seg[::-1])[:-1] + cur
        out.append(cur)
    return out


def pack(classes, tol=0.00012):
    """{"rail": [[(lat, lon), …], …]} → {"rail": [[lat, lon, lat, lon, …], …]} sloučené, zjednodušené, na 5 desetinných míst."""
    out = {}
    for k, lines in classes.items():
        lines = [[(round(a, 5), round(b, 5)) for a, b in l] for l in lines if len(l) > 1]
        res = []
        for l in _merge(lines):
            s = _dp(l, tol)
            if len(s) > 1:
                res.append([v for p in s for v in p])
        out[k] = res
    return out


def clip_cz(line):
    """Rozdělí linii na úseky uvnitř ČR."""
    from .money import in_cz
    out, cur = [], []
    for p in line:
        if in_cz(*p):
            cur.append(p)
        else:
            if len(cur) > 1: out.append(cur)
            cur = []
    if len(cur) > 1: out.append(cur)
    return out


# ---------- stažení z OpenStreetMap ----------
def _overpass(q):
    last = None
    for url in OVERPASS:
        for attempt in range(2):
            try:
                STATE["msg"] = f"OpenStreetMap ({url.split('/')[2]})"
                r = httpx.post(url, data={"data": q}, timeout=1000, headers={"User-Agent": config.USER_AGENT})
                if r.status_code in (429, 504):
                    last = f"server přetížen (HTTP {r.status_code})"; time.sleep(30); continue
                r.raise_for_status()
                d = r.json()
                if d.get("remark") and "runtime error" in d["remark"]:
                    last = d["remark"][:200]; continue
                if d.get("elements"):
                    return d["elements"]
                last = "prázdná odpověď"
            except Exception as e:
                last = str(e)
                log.warning("Overpass %s: %s", url, e)
    raise RuntimeError(last or "Overpass nedostupný")


def _cuzk(layer, where):
    """Stáhne vrstvu Data50 po stránkách (server vrací nejvýš 2 000 prvků na dotaz) jako prvky ve tvaru Overpass."""
    out, off = [], 0
    while True:
        STATE["msg"] = f"ČÚZK Data50 – vrstva {layer}, {len(out)} úseků"
        r = httpx.get(CUZK.format(layer), timeout=180, headers={"User-Agent": config.USER_AGENT}, params={
            "where": where, "outFields": "NAZEV,DATA50_K,DATA50_P", "returnGeometry": "true", "outSR": 4326,
            "maxAllowableOffset": 0.00008, "geometryPrecision": 5, "orderByFields": "OBJECTID",
            "resultOffset": off, "resultRecordCount": 2000, "f": "geojson"})
        r.raise_for_status()
        d = r.json()
        if d.get("error"):
            raise RuntimeError(f"ČÚZK: {d['error'].get('message')}")
        feats = d.get("features") or []
        for ft in feats:
            p, g = ft.get("properties") or {}, ft.get("geometry") or {}
            parts = [g.get("coordinates")] if g.get("type") == "LineString" else g.get("coordinates") or []
            for l in parts:
                if l and len(l) > 1:
                    out.append({"p": p, "geometry": [{"lat": c[1], "lon": c[0]} for c in l]})
        if len(feats) < 2000 and not d.get("exceededTransferLimit") and not (d.get("properties") or {}).get("exceededTransferLimit"):
            break
        off += len(feats)
        if not feats or off > 200000:
            break
    if not out:
        raise RuntimeError(f"ČÚZK vrstva {layer} je prázdná")
    return out


def _cuzk_roads():
    res = []
    for el in _cuzk(41, "DATA50_K IN ('2400000','2410000')"):
        p = el["p"]
        hw = "motorway" if str(p.get("DATA50_K")) == "2400000" else "trunk"
        res.append({"tags": {"highway": hw, "ref": (p.get("NAZEV") or "").strip()}, "geometry": el["geometry"]})
    return res


def _cuzk_rail():
    return [{"tags": {"railway": "rail", "kind": el["p"].get("DATA50_P")}, "geometry": el["geometry"]} for el in _cuzk(37, "1=1")]


def _zenodo_roads():
    """Záloha, když Overpass nejde: OSM silnice po krajích ze Zenoda (jen dálnice a silnice pro motorová vozidla)."""
    import gzip
    files = httpx.get(ZENODO, timeout=60).json().get("files", [])
    out = []
    for f in files:
        name = f.get("key", "")
        if not any(f"_{c}_" in name for c in ("motorway", "trunk")):
            continue
        raw = httpx.get(f["links"]["self"], timeout=120, follow_redirects=True).content
        gj = json.loads(gzip.decompress(raw) if name.endswith(".gz") else raw)
        for ft in gj.get("features", []):
            p, g = ft.get("properties") or {}, ft.get("geometry") or {}
            hw = p.get("highway") or ("motorway" if "_motorway_" in name else "trunk")
            if hw not in ("motorway", "trunk"):
                continue
            parts = [g["coordinates"]] if g.get("type") == "LineString" else g.get("coordinates", []) if g.get("type") == "MultiLineString" else []
            for l in parts:
                out.append({"tags": {"highway": hw, "ref": p.get("ref")}, "geometry": [{"lat": c[1], "lon": c[0]} for c in l]})
    if not out:
        raise RuntimeError("záloha Zenodo neobsahuje dálnice")
    return out


def _length_km(flat):
    from .normalize import km
    return sum(km(flat[i - 2], flat[i - 1], flat[i], flat[i + 1]) for i in range(2, len(flat), 2))


def _refs(ref):
    return [r.strip().replace(" ", "") for r in str(ref or "").split(";") if r.strip()]


def build():
    STATE.update(running=True, error=None, msg="připravuji")
    try:
        errors, roads, rail, src, rsrc = [], None, None, None, None
        for name, fn in (("cuzk", _cuzk_roads), ("osm", lambda: _overpass(QUERIES["roads"])), ("osm-zenodo", _zenodo_roads)):
            try:
                log.info("Stahuji dálnice a rychlostní silnice – zdroj %s…", name)
                roads, src = fn(), name
                break
            except Exception as e:
                errors.append(f"silnice ({name}): {e}"); log.warning("Silnice ze zdroje %s: %s", name, e)
        for name, fn in (("cuzk", _cuzk_rail), ("osm", lambda: _overpass(QUERIES["rail"]))):
            try:
                log.info("Stahuji železniční tratě – zdroj %s…", name)
                rail, rsrc = fn(), name
                break
            except Exception as e:
                errors.append(f"železnice ({name}): {e}"); log.warning("Železnice ze zdroje %s: %s", name, e)
        if roads is not None:
            errors = [e for e in errors if not e.startswith("silnice")]
        if rail is not None:
            errors = [e for e in errors if not e.startswith("železnice")]
        _old = mapfiles.resolve(FILE)
        old = json.loads(_old.read_text(encoding="utf-8")) if _old else {}
        if roads is None and rail is None:
            STATE["error"] = "; ".join(errors)
            return False
        classes = {"motorway": {}, "trunk": {}, "rail": {"": []}}
        for el in (roads or []) + (rail or []):
            t, geom = el.get("tags", {}), el.get("geometry")
            if not geom:
                continue
            pts = [(g["lat"], g["lon"]) for g in geom if g]
            if t.get("railway") == "rail":
                if t.get("usage") in ("industrial", "military", "tourism", "test"):
                    continue
                classes["rail"][""].append(pts)
            elif t.get("highway") in ("motorway", "trunk"):
                ref = (_refs(t.get("ref")) or [""])[0]
                classes[t["highway"]].setdefault(ref, []).append(pts)
        NOTE = {"cuzk": "© ČÚZK (Data50)", "osm": "© přispěvatelé OpenStreetMap", "osm-zenodo": "© přispěvatelé OpenStreetMap"}
        src = src or old.get("src") or "ne"
        rsrc = rsrc or old.get("railSrc") or src
        out = {"src": src, "railSrc": rsrc, "date": dt.date.today().isoformat(),
               "note": ", ".join(dict.fromkeys(NOTE.get(x, "") for x in (src, rsrc) if NOTE.get(x)))}
        for k, byref in classes.items():
            if k == "rail" and rail is None:
                out["rail"], out["railRef"] = old.get("rail", []), []
                continue
            if k != "rail" and roads is None:
                out[k], out[k + "Ref"] = old.get(k, []), old.get(k + "Ref", [])
                continue
            lines, refs = [], []
            for ref, ls in byref.items():
                packed = pack({"x": ls})["x"]
                lines += packed; refs += [ref] * len(packed)
            out[k], out[k + "Ref"] = lines, refs
        # kontrola podle seznamu ŘSD
        lengths = {}
        for flat, ref in zip(out["motorway"], out["motorwayRef"]):
            if ref:
                lengths[ref] = lengths.get(ref, 0) + _length_km(flat)
        # OSM kreslí každý jízdní pás zvlášť (dvojnásobná délka), ČÚZK osu dálnice
        f = 1 if src == "cuzk" else 2
        out["check"] = {r: round(lengths.get(r, 0) / f, 1) for r in EXPECTED}
        out["missing"] = [r for r in EXPECTED if lengths.get(r, 0) < 1]
        out["errors"] = errors
        FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
        tmp.replace(FILE)
        log.info("Doprava uložena: %s úseků dálnic, %s rychlostních silnic, %s tratí; chybí: %s",
                 len(out["motorway"]), len(out["trunk"]), len(out["rail"]), out["missing"] or "nic")
        STATE["error"] = "; ".join(errors) or None
        return True
    except Exception as e:
        STATE["error"] = str(e); log.exception("Doprava se nepodařila")
        return False
    finally:
        STATE.update(running=False, msg=None)


def ensure_async():
    """Výchozí data jsou součástí programu – stahuje se jen, když chybí úplně (aktualizace ručně v Nastavení)."""
    if mapfiles.resolve(FILE) is not None:
        return
    threading.Thread(target=build, daemon=True).start()


def path():
    return mapfiles.resolve(FILE) or config.WEB_DIR / "data" / "doprava.json"


def info():
    p = path()
    try:
        d = json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        d = {}
    return {**mapfiles.describe(FILE), "src": d.get("src", "ne"), "railSrc": d.get("railSrc"), "note": d.get("note"), "date": d.get("date"), "check": d.get("check"), "missing": d.get("missing"),
            "running": STATE["running"], "msg": STATE.get("msg"), "error": STATE["error"] or ("; ".join(d.get("errors") or []) or None)}
