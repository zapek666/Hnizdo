"""Vodstvo pro mapu: řeky, potoky, rybníky, jezera a nádrže.

Zdroj: ČÚZK – státní mapové dílo Data50 (ArcGIS REST, © ČÚZK, CC BY 4.0)
 - vrstva 63 „Vodní tok“ (~200 000 úseků): DATA50_K 3020100 do 4 m, 3020200 4–10 m, 3020300 10–15 m,
   3020400 15–20 m, 3020501 průběh toku vodní plochou, 3040000 občasný tok, 3030000 podzemní (nekreslí se)
 - vrstva 62 „Vodní plocha“ (~25 500 ploch): 3330000 vodní plocha (rybník, jezero, nádrž), 3020500 řeka nad 20 m.
Data mají desítky MB, proto je aplikace dostává po částech podle výřezu mapy (/api/voda) a jen hlavní řeky
a velké plochy najednou (/data/voda-hlavni.json)."""
import datetime as dt, json, logging, math, threading, time
import httpx
from . import config, mapfiles

log = logging.getLogger("hnizdo")
FILE = config.DB_PATH.parent / "voda.json"
URL = "https://ags.cuzk.gov.cz/arcgis/rest/services/DATA50/MapServer/{}/query"
REFRESH_DAYS = 90
STATE = {"running": False, "error": None, "msg": None}
# třída toku: r = řeka (nad 4 m) – vždy, s = potok do 4 m – od přiblížení 10, o = občasný – od 12
LINE_TIER = {"3020200": "r", "3020300": "r", "3020400": "r", "3020501": "r", "3020100": "s", "3040000": "o"}
MAIN_HA = 2          # plochy od 2 ha se kreslí už při pohledu na kraj
CELL = 0.1           # mřížka pro rychlé vyhledání ve výřezu (stupně)

_data, _grid, _main = None, None, None
_lock = threading.Lock()


def _query(layer, where, fields, offset):
    r = httpx.get(URL.format(layer), timeout=180, headers={"User-Agent": config.USER_AGENT}, params={
        "where": where, "outFields": fields, "returnGeometry": "true", "outSR": 4326, "maxAllowableOffset": 0.0001,
        "geometryPrecision": 5, "orderByFields": "OBJECTID", "resultOffset": offset, "resultRecordCount": 2000, "f": "geojson"})
    r.raise_for_status()
    d = r.json()
    if d.get("error"):
        raise RuntimeError(f"ČÚZK: {d['error'].get('message')}")
    return d.get("features") or []


def _all(layer, where, fields, label):
    out, off = [], 0
    while True:
        STATE["msg"] = f"{label}: {off:,} prvků".replace(",", " ")
        for attempt in range(3):
            try:
                feats = _query(layer, where, fields, off); break
            except Exception as e:
                if attempt == 2: raise
                log.warning("ČÚZK vrstva %s, posun %s: %s – opakuji", layer, off, e); time.sleep(5 * (attempt + 1))
        out += feats
        if len(feats) < 2000:
            return out
        off += len(feats)


def _flat(coords):
    return [round(v, 5) for c in coords for v in (c[1], c[0])]


def build():
    STATE.update(running=True, error=None)
    try:
        lines = []
        for ft in _all(63, "DATA50_K <> '3030000'", "JMENO,DATA50_K", "Vodní toky"):
            p, g = ft.get("properties") or {}, ft.get("geometry") or {}
            tier = LINE_TIER.get(str(p.get("DATA50_K")))
            if not tier:
                continue
            parts = [g.get("coordinates")] if g.get("type") == "LineString" else g.get("coordinates") or []
            for l in parts:
                if l and len(l) > 1:
                    lines.append({"t": tier, "n": (p.get("JMENO") or "").strip() or None, "c": _flat(l)})
        areas = []
        for ft in _all(62, "1=1", "JMENO,DATA50_K,Shape_Area", "Vodní plochy"):
            p, g = ft.get("properties") or {}, ft.get("geometry") or {}
            polys = [g.get("coordinates")] if g.get("type") == "Polygon" else g.get("coordinates") or []
            ha = round((p.get("Shape_Area") or 0) / 10000, 2)
            for poly in polys:
                if poly and poly[0] and len(poly[0]) > 2:
                    areas.append({"n": (p.get("JMENO") or "").strip() or None, "ha": ha, "r": str(p.get("DATA50_K")) == "3020500", "c": _flat(poly[0])})
        out = {"src": "cuzk", "date": dt.date.today().isoformat(), "note": "© ČÚZK (Data50)", "lines": lines, "areas": areas}
        FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        tmp.replace(FILE)
        _reset()
        log.info("Vodstvo uloženo: %s úseků toků, %s vodních ploch", len(lines), len(areas))
        return True
    except Exception as e:
        STATE["error"] = str(e); log.warning("Vodstvo se nepodařilo stáhnout: %s", e)
        return False
    finally:
        STATE.update(running=False, msg=None)


def ensure_async(after=None):
    """Stáhne vodstvo, když chybí nebo je starší než 90 dní."""
    if mapfiles.resolve(FILE) is not None:      # výchozí data jsou v programu; aktualizace jen ručně
        return
    def run():
        while after and after():
            time.sleep(5)
        build()
    threading.Thread(target=run, daemon=True).start()


# ---------- dotazy pro mapu ----------
def _reset():
    global _data, _grid, _main
    with _lock:
        _data = _grid = _main = None


def _load():
    global _data, _grid
    with _lock:
        src = mapfiles.resolve(FILE)
        if _data is None and src is not None:
            d = json.loads(src.read_text(encoding="utf-8"))
            feats = [("l", f) for f in d["lines"]] + [("a", f) for f in d["areas"]]
            grid = {}
            for i, (kind, f) in enumerate(feats):
                c = f["c"]; la, lo = c[0::2], c[1::2]
                f["bb"] = (min(la), min(lo), max(la), max(lo))
                for y in range(math.floor(f["bb"][0] / CELL), math.floor(f["bb"][2] / CELL) + 1):
                    for x in range(math.floor(f["bb"][1] / CELL), math.floor(f["bb"][3] / CELL) + 1):
                        grid.setdefault((y, x), []).append(i)
            _data, _grid = {"meta": {k: d.get(k) for k in ("src", "date", "note")}, "feats": feats}, grid
    return _data


def available():
    return mapfiles.resolve(FILE) is not None


def main_json():
    """Hlavní řeky a vodní plochy od 5 ha – pro celou ČR najednou."""
    global _main
    d = _load()
    if d is None:
        return None
    if _main is None:
        from .transport import _dp
        lines, areas = [], []
        for kind, f in d["feats"]:
            if kind == "l" and f["t"] == "r":
                pts = list(zip(f["c"][0::2], f["c"][1::2]))
                lines.append({"n": f["n"], "c": [v for p in _dp(pts, 0.0004) for v in p]})
            elif kind == "a" and (f["ha"] >= MAIN_HA or f.get("r")):
                pts = list(zip(f["c"][0::2], f["c"][1::2]))
                s = _dp(pts, 0.0003)
                if len(s) > 2:
                    areas.append({"n": f["n"], "ha": f["ha"], "c": [v for p in s for v in p]})
        _main = json.dumps({**d["meta"], "lines": lines, "areas": areas}, separators=(",", ":"), ensure_ascii=False)
    return _main


def query(s, w, n, e, tiers):
    """Prvky ve výřezu. tiers: 's' potoky, 'o' občasné toky, 'a' všechny vodní plochy, 'r' řeky."""
    d = _load()
    if d is None:
        return {"lines": [], "areas": []}
    idx = set()
    for y in range(math.floor(s / CELL), math.floor(n / CELL) + 1):
        for x in range(math.floor(w / CELL), math.floor(e / CELL) + 1):
            idx.update(_grid.get((y, x), ()))
            if len(idx) > 60000:
                break
    lines, areas = [], []
    for i in idx:
        kind, f = d["feats"][i]
        bb = f["bb"]
        if bb[0] > n or bb[2] < s or bb[1] > e or bb[3] < w:
            continue
        if kind == "l" and f["t"] in tiers:
            lines.append({"t": f["t"], "n": f["n"], "c": f["c"]})
        elif kind == "a" and "a" in tiers:
            areas.append({"n": f["n"], "ha": f["ha"], "c": f["c"]})
    return {"lines": lines, "areas": areas}


def info():
    return {**mapfiles.describe(FILE),
            "running": STATE["running"], "msg": STATE["msg"], "error": STATE["error"]}
