"""Hotová databáze inzerátů z GitHubu: tam se zveřejní (dump), aplikace na PC si ji převezme (pull).

Sdílejí se jen inzeráty a historie cen. Uložená hledání, e-maily a další osobní údaje v souboru nejsou."""
import datetime as dt, gzip, logging, shutil, sqlite3, tempfile
from pathlib import Path
from . import config, db, nearby

log = logging.getLogger("hnizdo")
COLS = "key,source,source_id,url,grp,offer,cat,price,lat,lon,area,land,town,data,first_seen,last_seen,active,detail_done"


def dump(out):
    from . import pipeline
    pipeline.items(short=True)          # spočítat vzdálenosti, ať je PC nemusí počítat znovu
    out = Path(out); raw = out.with_suffix(".tmp"); raw.unlink(missing_ok=True)
    with db.tx() as c:
        c.commit()
        c.execute("ATTACH ? AS o", (str(raw),))
        try:
            c.execute(f"CREATE TABLE o.ads AS SELECT {COLS} FROM ads WHERE active=1")
            c.execute("CREATE TABLE o.price_hist AS SELECT * FROM price_hist WHERE key IN (SELECT key FROM o.ads)")
            c.execute("CREATE TABLE o.geo AS SELECT * FROM geo")
            n = c.execute("SELECT COUNT(*) FROM o.ads").fetchone()[0]
            c.commit()
        finally:
            c.execute("DETACH o")
    with open(raw, "rb") as f, gzip.open(out, "wb", 6) as g:
        shutil.copyfileobj(f, g)
    raw.unlink()
    print(f"::notice::Databáze pro PC: {n} inzerátů, {out.stat().st_size / 1e6:.1f} MB")
    return n


def merge(raw):
    """Přidá chybějící inzeráty a novější údaje. Co je v místní databázi čerstvější, zůstane."""
    names = COLS.split(",")
    sets = ",".join(f"{k}=excluded.{k}" for k in names if k not in ("key", "first_seen"))
    with db.tx() as c:
        c.commit()
        c.execute("ATTACH ? AS g", (str(raw),))
        try:
            before = c.execute("SELECT COUNT(*) FROM ads").fetchone()[0]
            c.execute(f"""INSERT INTO ads({COLS}) SELECT {COLS} FROM g.ads WHERE true
                ON CONFLICT(key) DO UPDATE SET {sets}, first_seen=min(first_seen, excluded.first_seen)
                WHERE excluded.last_seen > ads.last_seen""")
            c.execute("INSERT OR IGNORE INTO price_hist(key,day,price) SELECT key,day,price FROM g.price_hist")
            if c.execute("SELECT 1 FROM g.sqlite_master WHERE name='geo'").fetchone():
                c.execute("INSERT OR REPLACE INTO geo(k,ver,v) SELECT k,ver,v FROM g.geo")
            c.execute("DELETE FROM skipped WHERE key IN (SELECT key FROM g.ads)")
            n = c.execute("SELECT COUNT(*) FROM ads").fetchone()[0] - before
            c.commit()
        except Exception:
            c.rollback(); raise
        finally:
            c.execute("DETACH g")
    return n


def pull(status=None):
    """Stáhne databázi z GitHubu, pokud se od minula změnila. Chyba nevadí – inzeráty se stáhnou přímo ze serverů."""
    if not config.SHARED_DB:
        return 0
    import httpx
    st = db.meta_get("github_db") or {}
    try:
        with tempfile.TemporaryDirectory() as d:
            gz, raw = Path(d) / "db.gz", Path(d) / "db.sqlite"
            with httpx.stream("GET", config.SHARED_DB, follow_redirects=True, timeout=60,
                              headers={"If-None-Match": st["etag"]} if st.get("etag") else {}) as r:
                if r.status_code == 304:
                    log.info("GitHub: databáze se od minula nezměnila"); return 0
                r.raise_for_status()
                etag = r.headers.get("etag")
                log.info("GitHub: stahuji hotovou databázi (%.0f MB)", int(r.headers.get("content-length") or 0) / 1e6)
                with open(gz, "wb") as f:
                    for b in r.iter_bytes():
                        f.write(b)
            with gzip.open(gz, "rb") as g, open(raw, "wb") as f:
                shutil.copyfileobj(g, f)
            n = merge(raw)
        nearby.reload()
        db.meta_set("github_db", {"etag": etag, "date": db.now(), "new": n})
        log.info("GitHub: převzato %s nových inzerátů", n)
        return n
    except Exception as e:
        log.warning("GitHub: databázi se nepodařilo převzít (%s) – stahuji přímo ze serverů", e)
        return 0
