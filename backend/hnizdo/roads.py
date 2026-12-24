"""Ostatní silnice: I., II. a III. třídy (doplněk k dálnicím a rychlostním silnicím v transport.py).

Zdroj: ČÚZK – Data50, vrstva 41 „Silnice a dálnice“ (© ČÚZK, CC BY 4.0):
DATA50_K 2420000 = silnice I. třídy, 2430000 = II. třídy, 2440000 = III. třídy; NAZEV = číslo silnice.
Silnic jsou desítky tisíc úseků, proto se I. třídy posílají najednou (/data/silnice-hlavni.json)
a II. a III. třídy podle výřezu mapy (/api/silnice)."""
import datetime as dt, json, logging, math, threading, time
import httpx
from . import config, mapfiles

log = logging.getLogger("hnizdo")
FILE = config.DB_PATH.parent / "silnice.json"
URL = "https://ags.cuzk.gov.cz/arcgis/rest/services/DATA50/MapServer/41/query"
CLASS = {"2420000": "1", "2430000": "2", "2440000": "3"}
REFRESH_DAYS = 90
CELL = 0.1
STATE = {"running": False, "error": None, "msg": None}
_data, _grid, _main = None, None, None
_lock = threading.Lock()


def build():
    STATE.update(running=True, error=None)
    try:
        lines, off = [], 0
        while True:
            STATE["msg"] = f"{off:,} úseků".replace(",", " ")
            for attempt in range(3):
                try:
                    r = httpx.get(URL, timeout=180, headers={"User-Agent": config.USER_AGENT}, params={
                        "where": "DATA50_K IN ('2420000','2430000','2440000')", "outFields": "NAZEV,DATA50_K", "returnGeometry": "true",
                        "outSR": 4326, "maxAllowableOffset": 0.0001, "geometryPrecision": 5, "orderByFields": "OBJECTID",
                        "resultOffset": off, "resultRecordCount": 2000, "f": "geojson"})
                    r.raise_for_status(); d = r.json()
                    if d.get("error"):
                        raise RuntimeError(f"ČÚZK: {d['error'].get('message')}")
                    break
                except Exception as e:
                    if attempt == 2: raise
                    log.warning("Silnice, posun %s: %s – opakuji", off, e); time.sleep(5 * (attempt + 1))
            feats = d.get("features") or []
            for ft in feats:
                p, g = ft.get("properties") or {}, ft.get("geometry") or {}
                t = CLASS.get(str(p.get("DATA50_K")))
                parts = [g.get("coordinates")] if g.get("type") == "LineString" else g.get("coordinates") or []
                for l in parts:
                    if t and l and len(l) > 1:
                        lines.append({"t": t, "n": (p.get("NAZEV") or "").strip() or None, "c": [round(v, 5) for c in l for v in (c[1], c[0])]})
            if len(feats) < 2000:
                break
            off += len(feats)
        out = {"src": "cuzk", "date": dt.date.today().isoformat(), "note": "© ČÚZK (Data50)", "lines": lines}
        FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        tmp.replace(FILE)
        _reset()
        log.info("Silnice I.–III. třídy uloženy: %s úseků", len(lines))
        return True
    except Exception as e:
        STATE["error"] = str(e); log.warning("Silnice se nepodařilo stáhnout: %s", e)
        return False
    finally:
        STATE.update(running=False, msg=None)


def ensure_async():
    if mapfiles.resolve(FILE) is not None:      # výchozí data jsou v programu; aktualizace jen ručně
        return
    threading.Thread(target=build, daemon=True).start()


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
            for i, f in enumerate(d["lines"]):
                c = f["c"]; la, lo = c[0::2], c[1::2]
                f["bb"] = (min(la), min(lo), max(la), max(lo))
                for y in range(math.floor(f["bb"][0] / CELL), math.floor(f["bb"][2] / CELL) + 1):
                    for x in range(math.floor(f["bb"][1] / CELL), math.floor(f["bb"][3] / CELL) + 1):
                        grid.setdefault((y, x), []).append(i)
            _data, _grid = {"meta": {k: d.get(k) for k in ("src", "date", "note")}, "lines": d["lines"]}, grid
    return _data


def available():
    return mapfiles.resolve(FILE) is not None


def main_json():
    """Silnice I. třídy pro celou ČR (zjednodušené)."""
    global _main
    d = _load()
    if d is None:
        return None
    if _main is None:
        from .transport import _merge, _dp
        by = {}
        for f in d["lines"]:
            if f["t"] == "1":
                by.setdefault(f["n"] or "", []).append(list(zip(f["c"][0::2], f["c"][1::2])))
        lines = []
        for n, ls in by.items():
            for l in _merge([[tuple(p) for p in x] for x in ls]):
                s = _dp(l, 0.0003)
                if len(s) > 1:
                    lines.append({"t": "1", "n": n or None, "c": [v for p in s for v in p]})
        _main = json.dumps({**d["meta"], "lines": lines}, separators=(",", ":"), ensure_ascii=False)
    return _main


def query(s, w, n, e, classes):
    d = _load()
    if d is None:
        return {"lines": []}
    idx = set()
    for y in range(math.floor(s / CELL), math.floor(n / CELL) + 1):
        for x in range(math.floor(w / CELL), math.floor(e / CELL) + 1):
            idx.update(_grid.get((y, x), ()))
    res = []
    for i in idx:
        f = d["lines"][i]; bb = f["bb"]
        if f["t"] in classes and not (bb[0] > n or bb[2] < s or bb[1] > e or bb[3] < w):
            res.append({"t": f["t"], "n": f["n"], "c": f["c"]})
    return {"lines": res}


def info():
    return {**mapfiles.describe(FILE),
            "running": STATE["running"], "msg": STATE["msg"], "error": STATE["error"]}
