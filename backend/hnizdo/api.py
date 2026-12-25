"""Webový server: statická aplikace (web/) + REST API pro inzeráty a uložená hledání."""
import gzip, json, logging, time
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
import threading
from . import config, db, pipeline, report, settings, transport, water, landuse, roads
from fastapi.responses import FileResponse

log = logging.getLogger("hnizdo")
SCHED = None            # plánovač nastaví příkaz serve
app = FastAPI(title="Hnízdo API")
app.add_middleware(GZipMiddleware, minimum_size=2000)   # vlastní gzip u /api/listings middleware přeskočí (už má Content-Encoding)
_cache = {}


@app.get("/api/health")
def health():
    with db.tx() as c:
        n = c.execute("SELECT COUNT(DISTINCT grp) FROM ads WHERE active=1").fetchone()[0]
    return {"ok": True, "version": config.VERSION, "sources": db.last_runs(), "smtp": bool(config.SMTP_HOST), "status": pipeline.STATUS, "count": n, "mail": db.meta_get("mail"),
            "transport": transport.info(), "water": water.info(), "landuse": landuse.info(), "roads": roads.info()}


@app.get("/api/settings")
def get_settings():
    return settings.current()


@app.post("/api/settings")
async def set_settings(req: Request):
    out = settings.save(await req.json())
    if SCHED:
        SCHED.reschedule_job("scrape", trigger="interval", minutes=config.SCRAPE_INTERVAL_MIN)
    return out


@app.post("/api/test-email")
async def test_email(req: Request):
    to = (await req.json()).get("to")
    try:
        report.send_test(to)
        return {"ok": True}
    except Exception as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=400)


@app.post("/api/scrape")
def scrape_now():
    if pipeline.STATUS["running"]:
        return {"started": False, "status": pipeline.STATUS}
    threading.Thread(target=lambda: (pipeline.scrape_all(), report.run()), daemon=True).start()
    return {"started": True}


@app.get("/api/listings")
def listings(request: Request, offer: str = "prodej"):
    """Výpis pro aplikaci. Odpověď se počítá jen při změně databáze (nejvýš jednou za 60 s)
    a prohlížeč si ji drží v mezipaměti – opakované otevření je okamžité (HTTP 304)."""
    hit = _cache.get(offer)
    if not hit or time.time() - hit[0] > 60:
        ver = f'"{offer}-{db.version()}-{config.MAX_AGE_DAYS}"'
        if not hit or hit[1] != ver:
            items = pipeline.items(offer, short=True)
            body = json.dumps({"demo": False, "generated": db.now(), "count": len(items), "items": items}, ensure_ascii=False, separators=(",", ":"))
            hit = (time.time(), ver, gzip.compress(body.encode("utf-8"), 6))
        else:
            hit = (time.time(), hit[1], hit[2])
        _cache[offer] = hit
    headers = {"ETag": hit[1], "Cache-Control": "no-cache"}
    if request.headers.get("if-none-match") == hit[1]:
        return Response(status_code=304, headers=headers)
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(hit[2], media_type="application/json", headers={**headers, "Content-Encoding": "gzip"})
    return Response(gzip.decompress(hit[2]), media_type="application/json", headers=headers)


@app.get("/api/listing/{gid}")
def listing(gid: str):
    it = pipeline.items(grp=gid)
    if not it:
        raise HTTPException(404, "Inzerát už není v nabídce")
    return it[0]


FIELDS = {"id", "name", "email", "freq", "time", "onlyNew", "drops", "active", "filters", "polys", "created", "lastSent"}


def _clean(d):
    s = {k: v for k, v in d.items() if k in FIELDS}
    if not s.get("email") or "@" not in s["email"]:
        raise HTTPException(400, "Chybí platný e-mail")
    s.setdefault("active", True)
    if s.get("freq") not in ("daily", "weekly", "instant"):
        s["freq"] = "daily"
    return s


@app.get("/api/searches")
def searches():
    return db.searches()


@app.post("/api/searches")
async def create(req: Request):
    s = _clean(await req.json())
    s.setdefault("id", "s" + str(int(time.time() * 1000)))
    return db.save_search(s)


@app.put("/api/searches/{sid}")
async def update(sid: str, req: Request):
    s = _clean(await req.json()); s["id"] = sid
    old = next((x for x in db.searches() if x["id"] == sid), {})
    s.setdefault("lastSent", old.get("lastSent"))
    return db.save_search(s)


@app.delete("/api/searches/{sid}", status_code=204)
def delete(sid: str):
    db.delete_search(sid)
    return Response(status_code=204)


@app.post("/api/searches/{sid}/send")
def send_now(sid: str):
    """Pošle report hned (pro vyzkoušení nastavení SMTP)."""
    return {"sent": report.run(force=True, only=sid)}


@app.post("/api/import-searches")
async def import_searches(req: Request):
    """Import hledání zkopírovaných z verze aplikace bez backendu (tlačítko „Kopírovat pro backend“)."""
    data = await req.json()
    for s in data if isinstance(data, list) else [data]:
        db.save_search(_clean(s))
    return {"ok": True, "count": len(db.searches())}


@app.post("/api/import-page")
async def import_page(req: Request):
    """Ruční import stránky z prohlížeče uživatele (záložka „Do Hnízda“) – viz manual.py."""
    from . import manual
    d = await req.json()
    try:
        return manual.import_page(d.get("url", ""), d.get("html", ""))
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/data/doprava.json")
def doprava():
    """Přesná data z OpenStreetMap, jakmile se stáhnou; do té doby přibližná ze složky web/data."""
    return FileResponse(transport.path(), media_type="application/json", headers={"Cache-Control": "no-cache"})


@app.get("/data/voda-hlavni.json")
def voda_hlavni():
    body = water.main_json() if water.available() else None
    if body is None:
        return FileResponse(config.WEB_DIR / "data" / "voda-hlavni.json", media_type="application/json", headers={"Cache-Control": "no-cache"})
    return Response(body, media_type="application/json", headers={"Cache-Control": "no-cache"})


@app.get("/api/voda")
def voda(b: str, t: str = "sa"):
    """Vodní toky a plochy ve výřezu mapy: b = jih,západ,sever,východ; t = s potoky, o občasné toky, a plochy, r řeky."""
    try:
        s, w, n, e = (float(x) for x in b.split(","))
    except ValueError:
        raise HTTPException(400, "b = jih,západ,sever,východ")
    if (n - s) * (e - w) > 1.5:
        raise HTTPException(400, "Výřez je příliš velký – přibližte mapu")
    return water.query(s, w, n, e, set(t))


@app.get("/data/arealy-hlavni.json")
def arealy_hlavni():
    body = landuse.main_json() if landuse.available() else None
    if body is None:
        return Response('{"src":"none","areas":[]}', media_type="application/json", headers={"Cache-Control": "no-cache"})
    return Response(body, media_type="application/json", headers={"Cache-Control": "no-cache"})


@app.get("/api/arealy")
def arealy(b: str):
    """Průmyslové a zemědělské areály, lomy, skládky a ČOV ve výřezu: b = jih,západ,sever,východ."""
    try:
        s, w, n, e = (float(x) for x in b.split(","))
    except ValueError:
        raise HTTPException(400, "b = jih,západ,sever,východ")
    if (n - s) * (e - w) > 1.5:
        raise HTTPException(400, "Výřez je příliš velký – přibližte mapu")
    return landuse.query(s, w, n, e)


@app.post("/api/arealy/refresh")
def arealy_refresh():
    if not landuse.STATE["running"]:
        threading.Thread(target=landuse.build, daemon=True).start()
    return {"started": True}


@app.get("/data/silnice-hlavni.json")
def silnice_hlavni():
    body = roads.main_json() if roads.available() else None
    return Response(body or '{"src":"none","lines":[]}', media_type="application/json", headers={"Cache-Control": "no-cache"})


@app.get("/api/silnice")
def silnice(b: str, t: str = "23"):
    """Silnice I.–III. třídy ve výřezu: b = jih,západ,sever,východ; t = třídy (1, 2, 3)."""
    try:
        s, w, n, e = (float(x) for x in b.split(","))
    except ValueError:
        raise HTTPException(400, "b = jih,západ,sever,východ")
    if (n - s) * (e - w) > 1.5:
        raise HTTPException(400, "Výřez je příliš velký – přibližte mapu")
    return roads.query(s, w, n, e, set(t))


@app.post("/api/silnice/refresh")
def silnice_refresh():
    if not roads.STATE["running"]:
        threading.Thread(target=roads.build, daemon=True).start()
    return {"started": True}


@app.post("/api/voda/refresh")
def voda_refresh():
    if not water.STATE["running"]:
        threading.Thread(target=water.build, daemon=True).start()
    return {"started": True}


@app.post("/api/doprava/refresh")
def doprava_refresh():
    if not transport.STATE["running"]:
        threading.Thread(target=transport.build, daemon=True).start()
    return {"started": True}


class Web(StaticFiles):
    """Prohlížeč se vždy zeptá, jestli se soubor nezměnil – po aktualizaci se tak neukáže stará verze."""
    def file_response(self, *a, **k):
        r = super().file_response(*a, **k)
        r.headers["Cache-Control"] = "no-cache"
        return r


app.mount("/", Web(directory=str(config.WEB_DIR), html=True), name="web")
