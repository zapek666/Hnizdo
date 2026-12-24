"""Průmyslové a zemědělské areály, lomy, skládky a čistírny – co může rušit bydlení (hluk, zápach, doprava).

Zdroj: ČÚZK – ZABAGED polohopis (ArcGIS REST, © ČÚZK, CC BY 4.0)
 - vrstva 114 „Areál účelové zástavby“ (typ v poli typzast_p): průmyslové areály podle odvětví, sklady,
   zemědělské areály (bývalá JZD, družstva, statky), chov hospodářských zvířat, skleníky, čistírny odpadních vod
 - vrstva 117 „Skládka“, vrstva 118 „Povrchová těžba, lom“
Stejně jako vodstvo: velké areály najednou (/data/arealy-hlavni.json), ostatní podle výřezu mapy (/api/arealy)."""
import datetime as dt, json, logging, math, threading, time
import httpx
from . import config, mapfiles

log = logging.getLogger("hnizdo")
FILE = config.DB_PATH.parent / "arealy.json"
URL = "https://ags.cuzk.gov.cz/arcgis/rest/services/ZABAGED_POLOHOPIS/MapServer/{}/query"
REFRESH_DAYS = 90
MAIN_HA = 5
CELL = 0.1
STATE = {"running": False, "error": None, "msg": None}

INDUSTRY = ["chemický průmysl", "dřevozpracující a papírenský průmysl", "hutnický průmysl", "ostatní, nerozlišený průmysl",
            "polygrafický průmysl", "potravinářský průmysl", "průmysl skla, keramiky a staveb. hmot", "strojírenský průmysl",
            "textilní, oděvní a kožedělný průmysl", "hlubinná těžba", "sklad, hangár", "technické služby", "depo"]
AGRI = ["chov hospodářských zvířat", "zemědělský areál ostatní", "skleníkové pěstování plodin"]
OTHER = ["čistírna odpadních vod"]
# (vrstva, podmínka, skupina, pevný název typu)
SPEC = [
    (114, "typzast_p IN (%s)" % ",".join("'%s'" % t for t in INDUSTRY), "p", None),
    (114, "typzast_p IN (%s)" % ",".join("'%s'" % t for t in AGRI), "z", None),
    (114, "typzast_p IN (%s)" % ",".join("'%s'" % t for t in OTHER), "j", None),
    (117, "1=1", "j", "skládka"),
    (118, "1=1", "j", "lom, povrchová těžba"),
]

_data, _grid, _main = None, None, None
_lock = threading.Lock()


def _page(layer, where, off):
    r = httpx.get(URL.format(layer), timeout=180, headers={"User-Agent": config.USER_AGENT}, params={
        "where": where, "outFields": "*", "returnGeometry": "true", "outSR": 4326, "maxAllowableOffset": 0.00008,
        "geometryPrecision": 5, "orderByFields": "OBJECTID", "resultOffset": off, "resultRecordCount": 2000, "f": "geojson"})
    r.raise_for_status()
    d = r.json()
    if d.get("error"):
        raise RuntimeError(f"ČÚZK: {d['error'].get('message')}")
    return d.get("features") or []


def _prop(p, *names):
    low = {k.lower(): v for k, v in p.items()}
    for n in names:
        v = low.get(n.lower())
        if v not in (None, ""):
            return v
    return None


def build():
    STATE.update(running=True, error=None)
    try:
        areas = []
        for layer, where, group, fixed in SPEC:
            off = 0
            while True:
                STATE["msg"] = f"vrstva {layer}: {len(areas):,} areálů".replace(",", " ")
                for attempt in range(3):
                    try:
                        feats = _page(layer, where, off); break
                    except Exception as e:
                        if attempt == 2: raise
                        log.warning("ZABAGED %s posun %s: %s – opakuji", layer, off, e); time.sleep(5 * (attempt + 1))
                for ft in feats:
                    p, g = ft.get("properties") or {}, ft.get("geometry") or {}
                    polys = [g.get("coordinates")] if g.get("type") == "Polygon" else g.get("coordinates") or []
                    ha = round((_prop(p, "Shape_Area", "SHAPE.AREA") or 0) / 10000, 2)
                    kind = fixed or _prop(p, "typzast_p") or ""
                    name = _prop(p, "jmeno", "nazev")
                    for poly in polys:
                        if poly and poly[0] and len(poly[0]) > 2:
                            areas.append({"g": group, "k": kind, "n": (str(name).strip() or None) if name else None, "ha": ha,
                                          "c": [round(v, 5) for c in poly[0] for v in (c[1], c[0])]})
                if len(feats) < 2000:
                    break
                off += len(feats)
        out = {"src": "cuzk", "date": dt.date.today().isoformat(), "note": "© ČÚZK (ZABAGED)", "areas": areas}
        FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        tmp.replace(FILE)
        _reset()
        log.info("Areály uloženy: %s (průmysl %s, zemědělství %s, ostatní %s)", len(areas),
                 sum(a["g"] == "p" for a in areas), sum(a["g"] == "z" for a in areas), sum(a["g"] == "j" for a in areas))
        return True
    except Exception as e:
        STATE["error"] = str(e); log.warning("Areály se nepodařilo stáhnout: %s", e)
        return False
    finally:
        STATE.update(running=False, msg=None)


def ensure_async(after=None):
    if mapfiles.resolve(FILE) is not None:      # výchozí data jsou v programu; aktualizace jen ručně
        return
    def run():
        time.sleep(3)
        while after and after():
            time.sleep(5)
        build()
    threading.Thread(target=run, daemon=True).start()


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
            grid = {}
            for i, f in enumerate(d["areas"]):
                c = f["c"]; la, lo = c[0::2], c[1::2]
                f["bb"] = (min(la), min(lo), max(la), max(lo))
                for y in range(math.floor(f["bb"][0] / CELL), math.floor(f["bb"][2] / CELL) + 1):
                    for x in range(math.floor(f["bb"][1] / CELL), math.floor(f["bb"][3] / CELL) + 1):
                        grid.setdefault((y, x), []).append(i)
            _data, _grid = {"meta": {k: d.get(k) for k in ("src", "date", "note")}, "areas": d["areas"]}, grid
    return _data


def available():
    return mapfiles.resolve(FILE) is not None


def _out(f):
    return {"g": f["g"], "k": f["k"], "n": f["n"], "ha": f["ha"], "c": f["c"]}


def main_json():
    global _main
    d = _load()
    if d is None:
        return None
    if _main is None:
        from .transport import _dp
        res = []
        for f in d["areas"]:
            if f["ha"] >= MAIN_HA:
                s = _dp(list(zip(f["c"][0::2], f["c"][1::2])), 0.0002)
                if len(s) > 2:
                    res.append({**_out(f), "c": [v for p in s for v in p]})
        _main = json.dumps({**d["meta"], "areas": res}, separators=(",", ":"), ensure_ascii=False)
    return _main


def query(s, w, n, e):
    d = _load()
    if d is None:
        return {"areas": []}
    idx = set()
    for y in range(math.floor(s / CELL), math.floor(n / CELL) + 1):
        for x in range(math.floor(w / CELL), math.floor(e / CELL) + 1):
            idx.update(_grid.get((y, x), ()))
    res = []
    for i in idx:
        f = d["areas"][i]; bb = f["bb"]
        if not (bb[0] > n or bb[2] < s or bb[1] > e or bb[3] < w):
            res.append(_out(f))
    return {"areas": res}


def info():
    return {**mapfiles.describe(FILE),
            "running": STATE["running"], "msg": STATE["msg"], "error": STATE["error"]}
