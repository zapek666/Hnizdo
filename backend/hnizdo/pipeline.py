"""Stahování ze serverů → normalizace → párování duplicit → uložení."""
import datetime as dt, json, logging, re, time, uuid
from concurrent.futures import ThreadPoolExecutor
from . import config, db
from functools import lru_cache
from .normalize import finalize, km, obce, to_int
from . import scrapers, money, nearby
from .scrapers.base import RateLimited

log = logging.getLogger("hnizdo")
STATUS = {"running": False, "active": {}, "started": None, "finished": None}


def _from_title(ad):
    t = ad.get("title") or ""
    if not ad.get("land"):
        m = re.search(r"pozem\w*\s+(\d[\d\s ]*)\s*m", t)
        if m: ad["land"] = to_int(m.group(1))
    if not ad.get("area") and ad.get("cat") != "pozemek":
        m = re.search(r"(\d[\d\s ]*)\s*m²", t)
        if m: ad["area"] = to_int(m.group(1))
    if ad.get("cat") == "pozemek" and not ad.get("land"):
        m = re.search(r"(\d[\d\s ]*)\s*m²", t)
        if m: ad["land"] = to_int(m.group(1))
    if not ad.get("rooms"):
        m = re.search(r"\b(\d)\s*\+\s*(kk|\d)\b", t, re.I)
        if m: ad["rooms"] = f"{m.group(1)}+{m.group(2).lower()}"
    return ad


def close(a, b, tol):
    return a and b and abs(a - b) <= max(a, b) * tol


def find_group(ad):
    """Stejná nemovitost na jiném serveru: stejný druh a typ nabídky, do 250 m (nebo stejná obec u přibližné polohy)
    a shodná plocha (±4 %), případně shodný pozemek a cena (±6 %)."""
    if not ad.get("lat"):
        return None
    for c in db.candidates_for_group(ad["cat"], ad["offer"], ad["lat"], ad["lon"], ad["source"]):
        near = km(ad["lat"], ad["lon"], c["lat"], c["lon"]) < (2.5 if ad.get("approx") else .25) and (not ad.get("approx") or c["town"] == ad.get("town"))
        if not near:
            continue
        if ad["cat"] == "pozemek":
            if close(ad.get("land"), c["land"], .03): return c["grp"]
        elif close(ad.get("area"), c["area"], .04) and (not ad.get("land") or not c["land"] or close(ad.get("land"), c["land"], .05)):
            return c["grp"]
        elif close(ad.get("price"), c["price"], .06) and close(ad.get("land"), c["land"], .05):
            return c["grp"]
    return None


CATN = {"dum": "domy", "pozemek": "pozemky", "chata": "chaty", "byt": "byty"}
OLD_STREAK_STOP = 40     # tolik starých inzerátů za sebou = dál jsou jen starší (výpisy řazené od nejnovějších)


def _too_old(ad, cutoff):
    d = ad.get("listed")
    return bool(d and d < cutoff)


def scrape_source(name, offers=None, cats=None, limit=None):
    s = scrapers.get(name)
    started, found, new, old_n, err, fails, errs = db.now(), 0, 0, 0, None, 0, []
    nopos = abroad = known = 0
    cutoff = (dt.date.today() - dt.timedelta(days=config.MAX_AGE_DAYS)).isoformat()
    STATUS["active"][name] = 0
    if getattr(s, "partial", False):
        PARTIAL.add(name)
    try:
        for offer in offers or config.OFFERS:
            for cat in cats or config.CATEGORIES:
                streak = 0
                try:
                    for raw in s.listing(offer, cat) or []:
                        if DEADLINE and time.time() > DEADLINE:
                            INCOMPLETE.add(name)
                            raise RuntimeError("časový limit běhu vypršel – pokračuje se příště")
                        found += 1
                        STATUS["active"][name] = found
                        if found % 200 == 0:
                            log.info("%s: prošlo %s inzerátů, %s nových, %s starších než %s dní přeskočeno", name, found, new, old_n, config.MAX_AGE_DAYS)
                        key = f"{name}:{raw['source_id']}"
                        if _too_old(raw, cutoff) or db.is_skipped(key):
                            old_n += 1; streak += 1
                            if streak >= OLD_STREAK_STOP and getattr(s, "sorted_newest", False):
                                break
                            continue
                        old = db.get_ad(key)
                        # cena se porovnává v měně inzerátu, aby změna kurzu nevypadala jako zlevnění
                        old_d = json.loads(old["data"]) if old else {}
                        unchanged = bool(old) and money.code(raw.get("currency")) == (old_d.get("cur") or "CZK") \
                            and to_int(raw.get("price")) == (old_d.get("priceOrig") if old_d.get("cur") else old["price"])
                        if old and old["detail_done"] and (raw.get("_needs_detail") or unchanged):
                            db.touch(key); streak = 0; known += 1; continue
                        if config.REGIONS and not old and (raw.get("lat") or raw.get("psc") or raw.get("locality")):
                            probe = finalize(dict(raw))      # kraj zjistitelný už z výpisu → zbytečný detail vynechat
                            if probe.get("kraj") and probe["kraj"] not in config.REGIONS:
                                continue
                        ad = dict(raw)
                        if old and old["detail_done"]:
                            ad = {**{k: v for k, v in old_d.items() if k not in ("cur", "priceOrig", "price")}, **{k: v for k, v in raw.items() if v not in (None, "")}}
                        elif getattr(s, "needs_detail", lambda r: True)(raw):
                            try:
                                ad = s.detail(ad); fails = 0
                            except RateLimited:
                                raise
                            except Exception as e:
                                fails += 1
                                log.warning("%s detail %s: %s", name, raw.get("url"), e)
                                if fails >= 8:
                                    raise RuntimeError(f"detail inzerátů opakovaně selhává: {e}")
                                if raw.get("_needs_detail"):
                                    continue
                        if _too_old(ad, cutoff):
                            db.skip(key); old_n += 1; streak += 1
                            if streak >= OLD_STREAK_STOP and getattr(s, "sorted_newest", False):
                                break
                            continue
                        streak = 0
                        ad.pop("_needs_detail", None)
                        ad = money.apply(finalize(_from_title(ad)))
                        if not ad.get("cat") or not ad.get("lat") or not ad.get("town"):
                            nopos += 1
                            continue          # bez určitelné polohy
                        if not ad.get("approx") and not money.in_cz(ad["lat"], ad["lon"]):
                            abroad += 1
                            continue          # nemovitost v zahraničí (např. Bavorsko u hranic)
                        if config.REGIONS and ad.get("kraj") not in config.REGIONS:
                            continue
                        grp = (old and old["grp"]) or find_group(ad) or uuid.uuid4().hex[:12]
                        res = db.upsert_ad(ad, grp)
                        if old and ad.get("cur") and not old_d.get("cur"):
                            db.reset_hist(key, ad["price"])     # oprava ceny uložené dříve jako Kč – nejde o zdražení
                        db.mark_detail(key)
                        new += res == "new"
                        if limit and found >= limit:
                            return found, new
                except RateLimited as e:
                    raise
                except Exception as e:
                    errs.append(f"{CATN.get(cat, cat)}: {e}")
                    log.warning("%s / %s: %s", name, cat, e)
    except RateLimited as e:
        PARTIAL.add(name)
        if found == 0:
            errs.append(f"{BLOCKED} – server odmítá automatické stahování už u prvního dotazu ({e}). "
                        f"Další pokus za {BLOCK_PAUSE_H} h, zdroj můžete vypnout v Nastavení – inzeráty realitek bývají i na Sreality.")
        else:
            errs.append(f"server dočasně omezil počet požadavků ({e}) – stažení se zastavilo, pokračuje se při příštím běhu")
        log.warning("Zdroj %s: %s – přerušeno do příštího běhu", name, e)
    except Exception as e:
        errs.append(str(e)); log.exception("Zdroj %s selhal", name)
    finally:
        errs += s.warnings
        if found >= 50 and new == 0 and not known:
            errs.append(f"nic nového neuloženo – z {found} prošlých: {old_n} starších než {config.MAX_AGE_DAYS} dní, "
                        f"{nopos} bez určitelné obce, {abroad} v zahraničí")
        err = "; ".join(errs) or None
        db.log_run(name, started, found, new, err)
        STATUS["active"].pop(name, None)
    log.info("%s: HOTOVO – prošlo %s, nových %s, starších přeskočeno %s%s", name, found, new, old_n, f", chyba: {err}" if err else "")
    return found, new


BLOCKED = "zablokováno"
BLOCK_PAUSE_H = 6


def _paused(name):
    """Server, který při minulém běhu odmítl hned první dotaz, se 6 h nezkouší (neopakovat zbytečně blokované dotazy)."""
    for r in db.last_runs():
        if r["source"] == name and (r.get("error") or "").startswith(BLOCKED):
            try:
                return dt.datetime.fromisoformat(r["started"]) > dt.datetime.now() - dt.timedelta(hours=BLOCK_PAUSE_H)
            except ValueError:
                return False
    return False


DEADLINE = 0
PARTIAL = set()             # servery, u kterých jsme viděli jen část nabídky (omezení serveru) → jejich inzeráty neskrývat
INCOMPLETE = set()          # servery, které v tomto běhu nestihly projít všechno (časový limit)
FLAG = config.DB_PATH.parent / "import-neuplny.txt"


def scrape_all():
    """Všechny servery se stahují současně (každý ve vlastním vlákně se svým tempem)."""
    global DEADLINE
    DEADLINE = time.time() + config.TIME_BUDGET_MIN * 60 if config.TIME_BUDGET_MIN else 0
    if STATUS["running"]:
        log.info("Stahování už běží – přeskakuji"); return 0
    STATUS.update(running=True, started=db.now(), finished=None, active={})
    db.migrate()
    db.clean_skipped(7)       # přeskočené staré inzeráty po týdnu znovu ověřit (mohly být aktualizované)
    tot = 0
    try:
        from . import mailin, shared
        if config.SHARED_DB:
            STATUS["active"]["github"] = 0
            try:
                tot += shared.pull()
            finally:
                STATUS["active"].pop("github", None)
        tot += mailin.run()["new"]            # e-maily hlídacího psa iDNES
        names = [n for n in config.SOURCES if not _paused(n)]
        for n in set(config.SOURCES) - set(names):
            log.info("%s: minule zablokováno, další pokus až po %s h", n, BLOCK_PAUSE_H)
        ok = set()
        with ThreadPoolExecutor(max_workers=max(1, len(names))) as ex:
            for f, n in [(ex.submit(scrape_source, n), n) for n in names]:
                res = f.result(); tot += res[1]
                if res[0] > 0 and n not in INCOMPLETE and n not in PARTIAL:   # nic nestaženo / nedoběhlo → jeho inzeráty nemazat
                    ok.add(n)
        off = db.deactivate_stale(config.DEACTIVATE_AFTER_H, ok, config.MAX_AGE_DAYS)
        log.info("Stahování dokončeno: %s nových, %s staženo z nabídky", tot, off)
        if INCOMPLETE:
            FLAG.write_text(", ".join(sorted(INCOMPLETE)), encoding="utf-8")
            log.info("Nedokončeno (časový limit): %s – pokračuje se dalším během", ", ".join(sorted(INCOMPLETE)))
        elif FLAG.exists():
            FLAG.unlink()
    finally:
        STATUS.update(running=False, active={}, finished=db.now())
    return tot


@lru_cache(maxsize=1)
def _pops():
    return {(o["name"], o["okres"]): o["pop"] for o in obce()}


DESC_SHORT = 400      # ve výpisu jen začátek popisu (pro fulltext), celý popis přes /api/listing/<id>


def items(offer=None, grp=None, short=False):
    """Sloučí inzeráty do položek pro frontend (jedna nemovitost = jedna položka se seznamem serverů)."""
    rows, hist = db.active_ads(offer, grp)
    cutoff = (dt.date.today() - dt.timedelta(days=config.MAX_AGE_DAYS)).isoformat()
    groups = {}
    for r in rows:
        r["d"] = json.loads(r.pop("data"))
        groups.setdefault(r["grp"], []).append(r)
    out = []
    for g, rs in groups.items():
        rs.sort(key=lambda r: r["first_seen"])
        listed = min([r["d"]["listed"] for r in rs if r["d"].get("listed")] or [rs[0]["first_seen"][:10]])
        if listed < cutoff:
            continue
        d0 = rs[0]["d"]
        if d0.get("lat") and not d0.get("approx"):
            if not nearby.in_cz(d0["lat"], d0["lon"]):
                continue      # zahraniční inzerát uložený starší verzí
        richest = max(rs, key=lambda r: len(r["d"]))
        it = dict(richest["d"])
        for r in rs:                    # doplnit chybějící údaje z ostatních serverů
            for k, v in r["d"].items():
                if it.get(k) in (None, "", [], {}) and v not in (None, "", [], {}):
                    it[k] = v
        prices = [r["price"] for r in rs if r["price"]]
        h = hist.get(richest["key"], [])
        it.update(id=g, added=listed, price=min(prices) if prices else None,
                  sources=[{"s": r["source"], "price": r["price"], "url": r["url"]} for r in rs],
                  priceHist=h if len(h) > 1 else [], seed=int(g[:6], 16) if re.fullmatch(r"[0-9a-f]{6,}", g[:6]) else 7)
        for k in ("source", "source_id", "url", "locality", "psc", "listed"):
            it.pop(k, None)
        try:
            if not it.get("approx"):          # u polohy „střed obce“ by vzdálenosti klamaly
                it.update(nearby.distances(it["lat"], it["lon"]))
        except Exception as e:
            log.debug("vzdálenosti %s: %s", g, e)
        if not it.get("pop"):                 # dřív u malých obcí počet obyvatel chyběl
            it["pop"] = _pops().get((it.get("town"), it.get("okres")))
        if short:
            if it.get("desc") and len(it["desc"]) > DESC_SHORT:
                it["desc"], it["descMore"] = it["desc"][:DESC_SHORT], 1
            it = {k: v for k, v in it.items() if v not in (None, "", [], {})}
        out.append(it)
    nearby.save()
    return out
