"""Příkazová řádka Hnízda.

  python -m hnizdo serve              webová aplikace + API + plánovač (stahování a reporty)
  python -m hnizdo scrape [zdroj]     jednorázově stáhne inzeráty (všechny zdroje nebo jeden)
  python -m hnizdo selftest [zdroj]   ověří, že scrapery umí číst servery (stáhne pár inzerátů, nic neukládá trvale)
  python -m hnizdo report [--dry] [--force]   odešle reporty, které jsou na řadě (--dry = uloží HTML náhled)
  python -m hnizdo import-demo        naplní databázi ukázkovými daty z web/data/listings.json
  python -m hnizdo import-searches soubor.json   načte hledání zkopírovaná z aplikace
  python -m hnizdo mapdata [stahnout]  stav mapových vrstev ČÚZK; se slovem „stahnout“ je hned stáhne a vypíše počty
"""
import json, logging, sys
from . import config, settings  # noqa: F401  (načte uložené nastavení)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("hnizdo")


def _port_used(port):
    import socket
    with socket.socket() as s:
        s.settimeout(1)
        return s.connect_ex(("127.0.0.1", port)) == 0


def serve():
    import uvicorn
    port = int(config.env("HNIZDO_PORT", "8000"))
    if _port_used(port):
        print(f"\n  Na adrese http://localhost:{port} už běží jiné (nejspíš starší) Hnízdo.\n  Zavřete jeho černé okno, nebo restartujte počítač, a spusťte tento soubor znovu.\n")
        sys.exit(1)
    from apscheduler.schedulers.background import BackgroundScheduler
    from . import pipeline, report
    sch = BackgroundScheduler(timezone=config.TZ)
    sch.add_job(lambda: (pipeline.scrape_all(), report.run()), "interval", minutes=config.SCRAPE_INTERVAL_MIN, id="scrape", max_instances=1, coalesce=True, next_run_time=None)
    sch.add_job(report.run, "cron", minute="*/10", id="reports", max_instances=1, coalesce=True)
    sch.start()
    from . import api
    api.SCHED = sch
    import threading, time, webbrowser
    threading.Thread(target=lambda: (pipeline.scrape_all(), report.run()), daemon=True).start()   # první stažení hned po startu
    # mapové vrstvy z ČÚZK – stahují se souběžně na pozadí (každá jen když chybí nebo je stará)
    from . import transport, water, landuse, roads
    transport.ensure_async()        # dálnice, rychlostní silnice, železnice
    landuse.ensure_async()          # průmyslové a zemědělské areály, lomy, skládky, ČOV
    water.ensure_async()            # řeky, potoky, rybníky
    roads.ensure_async()            # silnice I.–III. třídy
    if config.env("HNIZDO_OPEN_BROWSER") == "1":
        threading.Thread(target=lambda: (time.sleep(2.5), webbrowser.open(f"http://localhost:{port}/?verze={config.VERSION}")), daemon=True).start()
    print(f"\n  Hnízdo běží na http://localhost:{port}  (ukončíte zavřením tohoto okna nebo Ctrl+C)\n")
    uvicorn.run(api.app, host=config.env("HNIZDO_HOST", "127.0.0.1"), port=port, log_level="warning")


def selftest(names):
    from . import scrapers
    from .normalize import finalize
    from .pipeline import _from_title
    ok = True
    for n in names:
        s = scrapers.get(n)
        try:
            got = []
            for raw in s.listing("prodej", "dum"):
                got.append(raw)
                if len(got) >= 3: break
            if not got:
                raise RuntimeError("výpis nevrátil žádné inzeráty – změnila se struktura stránky?")
            ad = finalize(_from_title(s.detail(dict(got[0]))))
            miss = [k for k in ("title", "price", "lat", "town", "area") if not ad.get(k)]
            print(f"✔ {n}: {ad.get('title')!r} | {ad.get('price')} Kč | {ad.get('town')} | plocha {ad.get('area')} | pozemek {ad.get('land')} | poloha {ad.get('pos')} | umístění {ad.get('place')}"
                  + (f"  (chybí: {', '.join(miss)})" if miss else ""))
        except Exception as e:
            ok = False
            print(f"✘ {n}: {e}")
    return ok


def import_demo():
    from . import db
    from .normalize import finalize
    data = json.loads((config.WEB_DIR / "data" / "listings.json").read_text(encoding="utf-8"))
    for it in data["items"]:
        for k, s in enumerate(it["sources"]):
            ad = {k2: v for k2, v in it.items() if k2 not in ("sources", "priceHist", "id", "added")}
            ad.update(source=s["s"], source_id=it["id"], url=f"https://example.invalid/{s['s']}/{it['id']}", price=s["price"])
            db.upsert_ad(finalize(ad), it["id"].replace("demo-", "d"))
    print("Načteno", len(data["items"]), "ukázkových nemovitostí")


def main(argv):
    cmd = argv[1] if len(argv) > 1 else "serve"
    if cmd == "serve": return serve()
    if cmd == "scrape":
        from . import pipeline
        return pipeline.scrape_source(argv[2]) if len(argv) > 2 else pipeline.scrape_all()
    if cmd == "selftest":
        from .scrapers import ALL
        sys.exit(0 if selftest(argv[2:] or ALL) else 1)
    if cmd == "report":
        from . import report
        return print("Odesláno:", report.run(force="--force" in argv, dry="--dry" in argv))
    if cmd == "import-demo": return import_demo()
    if cmd == "mapdata":
        from . import transport, water, landuse, roads, mapfiles
        mods = [("Dálnice a železnice", transport), ("Silnice I.–III. třídy", roads), ("Vodstvo", water), ("Areály", landuse)]
        for name, m in mods:
            if len(argv) > 2:
                print(f"… stahuji {name}"); ok = m.build(); print("   hotovo" if ok else f"   CHYBA: {m.STATE.get('error')}")
            f = mapfiles.resolve(m.FILE)
            print(f"{name}: " + (f"{f} ({f.stat().st_size / 1e6:.1f} MB)" if f else "chybí"))
            if f:
                d = json.loads(f.read_text(encoding="utf-8"))
                for k in ("lines", "areas", "motorway", "trunk", "rail"):
                    if isinstance(d.get(k), list):
                        print(f"   {k}: {len(d[k])}")
                if d.get("missing"): print("   chybí dálnice:", d["missing"])
        return
    if cmd == "mail":
        from . import mailin
        r = mailin.run()
        print(f"::notice::Hlídací pes iDNES: {'zapnuto' if r['on'] else 'schránka není nastavená'}, zpráv {r['mails']}, inzerátů {r['ads']}, "
              f"nových {r['new']}, potvrzení {r['confirm']}, nepřečtených {r['unread']} (odkazů {r['links']}, údajů o ceně/ploše {r['offers']}), chyba: {r['error']}")
        return
    if cmd == "sync-config":
        from . import github
        return github.sync_config()
    if cmd == "export":
        from . import github
        return github.export(argv[2] if len(argv) > 2 else "site")
    if cmd == "import-searches":
        from . import db
        for s in json.loads(open(argv[2], encoding="utf-8").read()):
            db.save_search(s)
        return print("Hledání načtena")
    print(__doc__)


if __name__ == "__main__":
    main(sys.argv)
