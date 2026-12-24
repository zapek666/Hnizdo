"""Provoz na GitHubu: stahování běží v GitHub Actions, web je statický na GitHub Pages.

  python -m hnizdo sync-config      načte config/settings.json, config/hledani.json a inbox/ (ruční importy z prohlížeče)
  python -m hnizdo export site      vyrobí statický web (složka site/) – data místo API jako soubory JSON

Statický web pozná svůj režim podle data/site.json a dotazy na api/… obslouží z vyexportovaných souborů
(viz static.js ve webu). Hledání a nastavení ukládá přes GitHub API do složky config/ v repozitáři."""
import datetime as dt, json, math, os, shutil
from pathlib import Path
from . import config, db, pipeline, settings, transport, water, landuse, roads

REPO = config.ROOT
CONF = REPO / "config"
INBOX = REPO / "inbox"
TLAT, TLON = 0.2, 0.3          # velikost dlaždice mapových dat (stupně) – stejné hodnoty jsou ve static.js
NO_SMTP = {"smtp_host", "smtp_port", "smtp_tls", "smtp_user", "smtp_pass", "smtp_from"}


def _read(p, default):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return default


def sync_config():
    # nastavení (bez SMTP – to je v GitHub Secrets a čte se z proměnných prostředí)
    st = {k: v for k, v in _read(CONF / "settings.json", {}).items() if k not in NO_SMTP}
    if st:
        settings.apply(st)
        settings.FILE.parent.mkdir(parents=True, exist_ok=True)
        settings.FILE.write_text(json.dumps(st, ensure_ascii=False, indent=2), encoding="utf-8")
    # uložená hledání – e-mail se v repozitáři neukládá, reporty jdou na adresu z GitHub Secrets (MAIL_TO)
    to = os.environ.get("MAIL_TO", "")
    want = _read(CONF / "hledani.json", None)
    if isinstance(want, list):
        old = {s["id"]: s for s in db.searches()}
        for s in want:
            s = {**s, "email": s.get("email") or to}
            s.setdefault("active", True)
            if old.get(s["id"], {}).get("lastSent"):
                s["lastSent"] = old[s["id"]]["lastSent"]
            if s.get("email"):
                db.save_search(s)
        for sid in set(old) - {s["id"] for s in want}:
            db.delete_search(sid)
    # ruční importy stránek z prohlížeče (záložka „Do Hnízda“ na statickém webu je uloží do inbox/)
    done = []
    if INBOX.exists():
        from . import manual
        for f in sorted(INBOX.glob("*.json")):
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
                r = manual.import_page(d.get("url", ""), d.get("html", ""))
                print(f"inbox {f.name}: {r['source']} {r['found']} inzerátů {r['stat']}")
            except Exception as e:
                print(f"inbox {f.name}: {e}")
            done.append(f)
    for f in done:
        f.unlink()
    print(f"Nastavení: {len(st)} položek, hledání: {len(db.searches())}, inbox: {len(done)}")
    return len(done)


def _dump(p, obj):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def _tiles(feats, bbox_of, out_of, folder):
    """Rozdělí prvky do dlaždic TLAT×TLON (prvek přes hranici je ve více dlaždicích, odliší ho „i“)."""
    tiles = {}
    for i, f in enumerate(feats):
        r = out_of(f)
        if r is None:
            continue
        key, o = r
        s, w, n, e = bbox_of(f)
        o = {**o, "i": i}
        for y in range(math.floor(s / TLAT), math.floor(n / TLAT) + 1):
            for x in range(math.floor(w / TLON), math.floor(e / TLON) + 1):
                tiles.setdefault((key, y, x), []).append(o)
    for (key, y, x), lst in tiles.items():
        _dump(folder / key / f"{y}_{x}.json", lst)
    return len(tiles)


def export(out):
    out = Path(out)
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(config.WEB_DIR, out)
    a = out / "data" / "api"
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    # stav a výpisy
    from .api import health
    h = health()
    h["static"] = True
    _dump(a / "health.json", h)
    full = {}
    for offer in ("prodej", "pronajem"):
        items = pipeline.items(offer, short=True)
        _dump(a / f"listings-{offer}.json", {"demo": False, "generated": db.now(), "count": len(items), "items": items})
        for it in pipeline.items(offer):
            full[it["id"]] = it
    buckets = {}
    for gid, it in full.items():
        buckets.setdefault(gid[:2], {})[gid] = it
    for b, d in buckets.items():
        _dump(a / "listing" / f"{b}.json", d)
    _dump(a / "settings.json", {k: v for k, v in settings.current().items() if k not in NO_SMTP | {"has_pass"}})
    _dump(a / "searches.json", [{k: v for k, v in s.items() if k != "email"} for s in db.searches()])
    # mapová data – celé vrstvy jako soubory, detail po dlaždicích
    shutil.copyfile(transport.path(), out / "data" / "doprava.json")
    for mod, name in ((water, "voda-hlavni.json"), (landuse, "arealy-hlavni.json"), (roads, "silnice-hlavni.json")):
        body = mod.main_json() if mod.available() else None
        if body:
            (out / "data" / name).write_text(body if isinstance(body, str) else body.decode("utf-8"), encoding="utf-8")
    t = out / "data" / "t"
    n = 0
    wd = water._load()
    if wd:
        def wout(f):
            kind, x = f
            if kind == "l":
                return x["t"], {"t": x["t"], "n": x["n"], "c": x["c"]}
            return "a", {"n": x["n"], "ha": x["ha"], "c": x["c"]}
        n += _tiles(wd["feats"], lambda f: f[1]["bb"], wout, t / "voda")
    ld = landuse._load()
    if ld:
        n += _tiles(ld["areas"], lambda f: f["bb"], lambda f: ("x", landuse._out(f)), t / "arealy")
    rd = roads._load()
    if rd:
        n += _tiles(rd["lines"], lambda f: f["bb"], lambda f: (f["t"], {"t": f["t"], "n": f["n"], "c": f["c"]}), t / "silnice")
    owner, _, name = repo.partition("/")
    _dump(out / "data" / "site.json", {"static": True, "repo": repo, "built": dt.datetime.now().isoformat(timespec="minutes"),
                                       "pages": f"https://{owner.lower()}.github.io/{name}/" if repo else "",
                                       "tlat": TLAT, "tlon": TLON})
    (out / ".nojekyll").write_text("")
    print(f"Statický web: {out} – {len(full)} nemovitostí, {n} mapových dlaždic")
