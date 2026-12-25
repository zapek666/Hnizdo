"""SQLite úložiště: inzeráty, historie cen, uložená hledání."""
import json, sqlite3, threading, datetime as dt
from contextlib import contextmanager
from . import config

_lock = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS ads(
  key TEXT PRIMARY KEY,              -- zdroj:id
  source TEXT NOT NULL, source_id TEXT NOT NULL, url TEXT,
  grp TEXT,                          -- skupina = stejná nemovitost na více serverech
  offer TEXT, cat TEXT, price INTEGER, lat REAL, lon REAL,
  area INTEGER, land INTEGER, town TEXT,
  data TEXT NOT NULL,                -- normalizovaný inzerát (JSON)
  first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, active INTEGER DEFAULT 1,
  detail_done INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ads_grp ON ads(grp);
CREATE INDEX IF NOT EXISTS ads_q ON ads(active, offer, cat);
CREATE TABLE IF NOT EXISTS price_hist(key TEXT, day TEXT, price INTEGER, PRIMARY KEY(key, day));
CREATE TABLE IF NOT EXISTS searches(id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS geo(k TEXT PRIMARY KEY, ver TEXT, v TEXT);   -- spočítané vzdálenosti (nearby.py)
CREATE TABLE IF NOT EXISTS skipped(key TEXT PRIMARY KEY, day TEXT);
CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT, started TEXT, finished TEXT, found INTEGER, new INTEGER, error TEXT);
"""


def now():
    return dt.datetime.now().replace(microsecond=0).isoformat()


def connect():
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(config.DB_PATH, check_same_thread=False, timeout=30)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA journal_mode=WAL")
    return c


_conn = None


@contextmanager
def tx():
    global _conn
    with _lock:
        if _conn is None:
            _conn = connect()
            _conn.executescript(SCHEMA)
        try:
            yield _conn
            _conn.commit()
        except Exception:
            _conn.rollback()
            raise


# ---------- inzeráty ----------
def get_ad(key):
    with tx() as c:
        r = c.execute("SELECT * FROM ads WHERE key=?", (key,)).fetchone()
        return dict(r) if r else None


def upsert_ad(ad: dict, grp: str):
    """ad = normalizovaný inzerát; vrací 'new' | 'price' | 'same'."""
    key = f"{ad['source']}:{ad['source_id']}"
    t = now()
    with tx() as c:
        old = c.execute("SELECT price, first_seen FROM ads WHERE key=?", (key,)).fetchone()
        cols = dict(key=key, source=ad["source"], source_id=str(ad["source_id"]), url=ad.get("url"), grp=grp,
                    offer=ad.get("offer"), cat=ad.get("cat"), price=ad.get("price"), lat=ad.get("lat"), lon=ad.get("lon"),
                    area=ad.get("area"), land=ad.get("land"), town=ad.get("town"), data=json.dumps(ad, ensure_ascii=False), last_seen=t)
        if old is None:
            cols["first_seen"] = t
            c.execute(f"INSERT INTO ads({','.join(cols)}) VALUES({','.join('?' * len(cols))})", tuple(cols.values()))
            if ad.get("price"):
                c.execute("INSERT OR REPLACE INTO price_hist VALUES(?,?,?)", (key, t[:10], ad["price"]))
            return "new"
        sets = ",".join(f"{k}=?" for k in cols if k != "key")
        c.execute(f"UPDATE ads SET {sets}, active=1 WHERE key=?", tuple(v for k, v in cols.items() if k != "key") + (key,))
        if ad.get("price") and old["price"] != ad["price"]:
            c.execute("INSERT OR REPLACE INTO price_hist VALUES(?,?,?)", (key, t[:10], ad["price"]))
            return "price"
        return "same"


def reset_hist(key, price):
    with tx() as c:
        c.execute("DELETE FROM price_hist WHERE key=?", (key,))
        c.execute("INSERT INTO price_hist VALUES(?,?,?)", (key, now()[:10], price))


def meta_get(k):
    with tx() as c:
        r = c.execute("SELECT v FROM meta WHERE k=?", (k,)).fetchone()
    return json.loads(r[0]) if r else None


def meta_set(k, v):
    with tx() as c:
        c.execute("INSERT OR REPLACE INTO meta(k, v) VALUES(?, ?)", (k, json.dumps(v, ensure_ascii=False)))


def migrate():
    """Jednorázové opravy uložených dat po aktualizaci programu."""
    with tx() as c:
        if c.execute("PRAGMA user_version").fetchone()[0] < 1:
            # eReality: dřív se nečetla poloha z mapky → detail načíst při příštím výskytu znovu
            c.execute("UPDATE ads SET detail_done=0 WHERE source='ereality' AND data LIKE '%\"approx\"%'")
            c.execute("PRAGMA user_version=1")
        if c.execute("PRAGMA user_version").fetchone()[0] < 2:
            c.execute("DELETE FROM meta WHERE k='mail_seen'")
            c.execute("PRAGMA user_version=2")


def ok_runs(source):
    """Běhy, které server prošly celý bez chyby (ruční importy z prohlížeče se nepočítají – mají jen pár inzerátů)."""
    with tx() as c:
        return [dict(r) for r in c.execute("SELECT * FROM runs WHERE source=? AND error IS NULL AND found>100 ORDER BY id DESC LIMIT 5", (source,))]


def is_skipped(key):
    with tx() as c:
        return c.execute("SELECT 1 FROM skipped WHERE key=?", (key,)).fetchone() is not None


def skip(key):
    with tx() as c:
        c.execute("INSERT OR REPLACE INTO skipped VALUES(?,?)", (key, now()[:10]))


def clean_skipped(days):
    lim = (dt.date.today() - dt.timedelta(days=days)).isoformat()
    with tx() as c:
        c.execute("DELETE FROM skipped WHERE day<?", (lim,))


def mark_detail(key):
    with tx() as c:
        c.execute("UPDATE ads SET detail_done=1 WHERE key=?", (key,))


def touch(key):
    with tx() as c:
        c.execute("UPDATE ads SET last_seen=?, active=1 WHERE key=?", (now(), key))


def deactivate_stale(hours, scraped, manual_days=30):
    """Inzeráty, které se dlouho neobjevily, jsou staženy z nabídky – jen u serverů, které se teď úspěšně stáhly.
    Ostatní (zablokované, vypnuté, ručně importované z prohlížeče) se skryjí až po manual_days bez potvrzení."""
    lim = (dt.datetime.now() - dt.timedelta(hours=hours)).isoformat()
    lim2 = (dt.datetime.now() - dt.timedelta(days=manual_days)).isoformat()
    s = list(scraped) or [""]
    ph = ",".join("?" * len(s))
    with tx() as c:
        n = c.execute(f"UPDATE ads SET active=0 WHERE active=1 AND last_seen<? AND source IN ({ph})", (lim, *s)).rowcount
        n += c.execute(f"UPDATE ads SET active=0 WHERE active=1 AND last_seen<? AND source NOT IN ({ph})", (lim2, *s)).rowcount
        return n


def candidates_for_group(cat, offer, lat, lon, source):
    d = 0.01
    with tx() as c:
        return [dict(r) for r in c.execute(
            "SELECT key, grp, price, lat, lon, area, land, town, source FROM ads WHERE active=1 AND cat=? AND offer=? AND source<>? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
            (cat, offer, source, lat - d, lat + d, lon - d * 1.6, lon + d * 1.6))]


def active_ads(offer=None, grp=None):
    q, a = "SELECT key, source, url, grp, price, first_seen, data FROM ads WHERE active=1", []
    if offer:
        q += " AND offer=?"; a.append(offer)
    if grp:
        q += " AND grp=?"; a.append(grp)
    with tx() as c:
        rows = [dict(r) for r in c.execute(q, a)]
        hist = {}
        # historie jen u inzerátů, kde se cena opravdu měnila
        for r in c.execute("SELECT key, day, price FROM price_hist WHERE key IN (SELECT key FROM price_hist GROUP BY key HAVING COUNT(*) > 1) ORDER BY day"):
            hist.setdefault(r["key"], []).append([r["day"], r["price"]])
    return rows, hist


def version():
    """Rychlý otisk stavu databáze – mění se s každým uložením nebo stažením z nabídky."""
    with tx() as c:
        r = c.execute("SELECT COUNT(*), MAX(last_seen), (SELECT COUNT(*) FROM price_hist) FROM ads WHERE active=1").fetchone()
    return f"{r[0]}-{r[1]}-{r[2]}"


def log_run(source, started, found, new, error=None):
    with tx() as c:
        c.execute("INSERT INTO runs(source, started, finished, found, new, error) VALUES(?,?,?,?,?,?)", (source, started, now(), found, new, error))


def last_runs():
    with tx() as c:
        return [dict(r) for r in c.execute("SELECT * FROM runs WHERE id IN (SELECT MAX(id) FROM runs GROUP BY source)")]


# ---------- uložená hledání ----------
def searches():
    with tx() as c:
        return [json.loads(r["data"]) for r in c.execute("SELECT data FROM searches")]


def save_search(s):
    with tx() as c:
        c.execute("INSERT OR REPLACE INTO searches VALUES(?,?)", (s["id"], json.dumps(s, ensure_ascii=False)))
    return s


def delete_search(sid):
    with tx() as c:
        c.execute("DELETE FROM searches WHERE id=?", (sid,))
