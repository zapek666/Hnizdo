"""iDNES Reality, České reality, eReality, RealityMix – HTML portály.
Výpis: stránky s odkazy na detail (regulární výraz). Detail: obecný parser (nadpis, cena, GPS, tabulky parametrů, popis).
Když server změní adresy, upravte jen slovník PORTALS – nic dalšího není potřeba."""
import datetime as dt, json, random, re
from urllib.parse import urljoin
from .base import Scraper, generic_detail, soup
from .. import config
from ..normalize import parse_date, find_town, km

PORTALS = {
    "idnes": {
        # filtr serveru „Aktuálnost“ ({age} = 1 / 7 / 31 dní) – výpis není řazený podle data vložení
        "lists": {("prodej", "dum"): "https://reality.idnes.cz/s/prodej/domy/?s-qc%5BarticleAge%5D={age}&page={p}",
                  ("prodej", "pozemek"): "https://reality.idnes.cz/s/prodej/pozemky/?s-qc%5BarticleAge%5D={age}&page={p}",
                  ("prodej", "chata"): "https://reality.idnes.cz/s/prodej/domy/chata-chalupa/?s-qc%5BarticleAge%5D={age}&page={p}",
                  ("prodej", "byt"): "https://reality.idnes.cz/s/prodej/byty/?s-qc%5BarticleAge%5D={age}&page={p}",
                  ("pronajem", "dum"): "https://reality.idnes.cz/s/pronajem/domy/?s-qc%5BarticleAge%5D={age}&page={p}",
                  ("pronajem", "byt"): "https://reality.idnes.cz/s/pronajem/byty/?s-qc%5BarticleAge%5D={age}&page={p}"},
        "first_page": 0, "max_pages": 1500, "detail": r'href="(/detail/[^"#?]+|https://reality\.idnes\.cz/detail/[^"#?]+)"', "base": "https://reality.idnes.cz",
        "delay": 3, "unsorted": True,         # iDNES při rychlejším tempu vrací HTTP 429
    },
    "ceskereality": {
        "lists": {("prodej", "dum"): "https://www.ceskereality.cz/prodej/rodinne-domy/?strana={p}",
                  ("prodej", "pozemek"): "https://www.ceskereality.cz/prodej/pozemky/?strana={p}",
                  ("prodej", "chata"): "https://www.ceskereality.cz/prodej/chaty-chalupy/?strana={p}",
                  ("prodej", "byt"): "https://www.ceskereality.cz/prodej/byty/?strana={p}"},
        "first_page": 1, "detail": r'href="((?:https://www\.ceskereality\.cz)?/prodej/[^"#?]+?-\d{5,}\.html)"', "base": "https://www.ceskereality.cz",
    },
    "ereality": {
        # robots.txt eReality zakazuje stránkování (?pg=) – berou se proto jen první stránky výpisů po okresech, od nejnovějších
        "lists": {("prodej", "dum"): "/prodej/domy", ("prodej", "pozemek"): "/prodej/pozemky", ("prodej", "chata"): "/prodej/rekreacni-objekty",
                  ("prodej", "byt"): "/prodej/byty", ("pronajem", "dum"): "/pronajem/domy", ("pronajem", "byt"): "/pronajem/byty"},
        "by_district": True, "delay": 3, "detail": r'href="((?:https://www\.ereality\.cz)?/detail/[^"#?]+)"', "base": "https://www.ereality.cz",
    },
    "realitymix": {
        # pozor: staré adresy /vypis-nabidek/?form[...] web přesměruje na všechny nemovitosti bez filtru
        "lists": {("prodej", "dum"): "https://realitymix.cz/reality/domy/prodej?stranka={p}",
                  ("prodej", "pozemek"): "https://realitymix.cz/reality/pozemky/prodej?stranka={p}",
                  ("prodej", "chata"): "https://realitymix.cz/reality/chaty/prodej?stranka={p}",
                  ("prodej", "byt"): "https://realitymix.cz/reality/byty/prodej?stranka={p}",
                  ("pronajem", "dum"): "https://realitymix.cz/reality/domy/pronajem?stranka={p}",
                  ("pronajem", "byt"): "https://realitymix.cz/reality/byty/pronajem?stranka={p}"},
        "first_page": 1, "max_pages": 2000, "detail": r'href="((?:https://realitymix\.cz)?/detail/[^"#?]+)"', "base": "https://realitymix.cz",
    },
}


def idnes_detail(ad, html):
    """iDNES: obec z podtitulku, poloha z JSON mapy na stránce (jen bod tohoto inzerátu, ne „podobných“ nemovitostí)."""
    s = soup(html)
    info = s.select_one(".b-detail__info")
    if info:
        ad["locality"] = " ".join(info.get_text(" ").split())
    ad.pop("lat", None); ad.pop("lon", None)
    js = s.find("script", attrs={"data-maptiler-json": True})
    try:
        for f in json.loads(js.string)["geojson"]["features"]:
            if f["properties"].get("id") == ad["source_id"]:
                ad["lon"], ad["lat"] = f["geometry"]["coordinates"][:2]
    except (AttributeError, KeyError, TypeError, ValueError):
        pass


def _idnes_age():
    """Po dokončeném úplném průchodu stačí brát inzeráty za poslední den (týden); jinak celý měsíc."""
    from .. import db
    try:
        ok = max((r["started"] for r in db.ok_runs("idnes")), default=None)
        h = (dt.datetime.now() - dt.datetime.fromisoformat(ok)).total_seconds() / 3600 if ok else 1e9
    except (ValueError, TypeError):
        h = 1e9
    return 1 if h < 20 else 7 if h < 144 else 31


class Portal(Scraper):
    delay = 0.7
    sorted_newest = True     # výpisy portálů jsou standardně od nejnovějších

    def __init__(self, name):
        super().__init__()
        self.name, self.cfg = name, PORTALS[name]
        if self.cfg.get("delay") and config.REQUEST_DELAY is None:
            self.http.delay = self.cfg["delay"]
        self.rx = re.compile(self.cfg["detail"])
        if self.cfg.get("unsorted"):
            self.sorted_newest = False
            self.age = _idnes_age()
            self.partial = self.age < 31     # jen nové inzeráty → ostatní zůstávají v nabídce
        if self.cfg.get("by_district"):
            self.sorted_newest = False       # každý okres je samostatný výpis
            self.partial = True              # vidíme jen nejnovější část nabídky → chybějící inzeráty nejsou stažené z nabídky

    def listing(self, offer, cat):
        tpl = self.cfg["lists"].get((offer, cat))
        if not tpl:
            return
        from .. import config
        seen = set()
        if self.cfg.get("by_district"):
            yield from self._by_district(offer, cat, tpl)
            return
        for i in range(self.cfg.get("max_pages", config.MAX_PAGES)):
            try:
                html = self.http.get(tpl.format(p=self.cfg["first_page"] + i, age=getattr(self, "age", ""))).text
            except Exception as e:
                if i == 0 or type(e).__name__ == "RateLimited":
                    raise
                if "404" in str(e):
                    break                 # za poslední stránkou výpisu vrací server 404 – konec, ne chyba
                self.warnings.append(f"{cat}: stránka {i + 1} nedostupná, staženo jen {len(seen)} inzerátů ({e})")
                break
            links = [urljoin(self.cfg["base"], m) for m in self.rx.findall(html)]
            new = [l for l in dict.fromkeys(links) if l not in seen]
            if not new:
                break
            for l in new:
                seen.add(l)
                sid = re.sub(r"[^\w-]", "", l.rstrip("/").rsplit("/", 1)[-1].replace(".html", ""))[-60:]
                # detail je u HTML portálů nutný vždy – výpis neobsahuje spolehlivé parametry
                yield {"source": self.name, "source_id": sid, "url": l, "offer": offer, "cat": cat, "_needs_detail": True}

    def _by_district(self, offer, cat, path):
        base, seen = self.cfg["base"], set()
        krx = re.compile(r'href="(%s/[a-z-]+)"' % re.escape(path))
        krx2 = re.compile(r'href="(%s/[a-z-]+/[a-z0-9-]+)"' % re.escape(path))
        kraje = list(dict.fromkeys(krx.findall(self.http.get(base + path).text)))
        if len(kraje) < 10:
            self.warnings.append(f"{cat}: na stránce výpisu nenalezen seznam krajů")
        okresy = []
        for k in kraje:
            html = self.http.get(f"{base}{k}?ordr=TIME").text
            subs = [u for u in dict.fromkeys(krx2.findall(html)) if u.startswith(k + "/")]
            okresy += subs or [k]
        random.shuffle(okresy)               # když server běh přeruší, příště přijdou na řadu jiné okresy
        for u in okresy:
            html = self.http.get(f"{base}{u}?ordr=TIME").text
            for l in dict.fromkeys(urljoin(base, m) for m in self.rx.findall(html)):
                if l in seen:
                    continue
                seen.add(l)
                sid = re.sub(r"[^\w-]", "", l.rstrip("/").rsplit("/", 1)[-1])[-60:]
                yield {"source": self.name, "source_id": sid, "url": l, "offer": offer, "cat": cat, "_needs_detail": True}

    def detail(self, ad):
        html = self.http.get(ad["url"]).text
        ad = generic_detail(ad, html)
        if self.name == "idnes":
            idnes_detail(ad, html)
            if ad.get("cat") == "dum" and re.search(r"\bchat|chalup", ad.get("title") or "", re.I):
                ad["cat"], ad["sub"] = "chata", "chata"       # iDNES vede chaty a chalupy mezi domy
            try:                              # číslo inzerátu začíná časem vytvoření
                d = dt.date.fromtimestamp(int(ad["source_id"][:8], 16))
                if 0 <= (dt.date.today() - d).days < config.MAX_AGE_DAYS:
                    ad["listed"] = d.isoformat()
            except (ValueError, OverflowError):
                pass
            if ad.get("locality"):
                return ad
        loc = re.search(r'"(?:addressLocality|locality)"\s*:\s*"([^"]+)"', html) or re.search(r'data-address="([^"]+)"', html)
        if loc:
            ad["locality"] = loc.group(1)
        elif ad.get("title"):
            ad["locality"] = ad["title"].split(",")[-1]
        if self.name == "ereality" and not ad.get("lat"):
            # poloha je jen ve výřezu mapky OpenStreetMap: bbox=západ,jih,východ,sever → střed je bod inzerátu
            m = re.search(r"bbox=([\d.]+)(?:%2C|,)([\d.]+)(?:%2C|,)([\d.]+)(?:%2C|,)([\d.]+)", html, re.I)
            if m:
                w, s_, e, n = map(float, m.groups())
                lat, lon = (s_ + n) / 2, (w + e) / 2
                town = find_town(ad.get("locality") or "")
                # bod přesně ve středu obce = server polohu nezná → nechat jako přibližnou
                if 0 < e - w < .02 and not (town and km(lat, lon, town["lat"], town["lon"]) < .25):
                    ad["lat"], ad["lon"] = lat, lon
        if self.name == "ereality" and not ad.get("listed"):
            # „Historie ceny 02.09.2026 5.95 mil. 30.10.2026 5.6 mil.“ → první datum = kdy se inzerát objevil
            t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))
            m = re.search(r"Historie ceny((?: ?\d{2}\.\d{2}\.\d{4} ?[\d., ]+(?:mil|tis)?\.?)+)", t)
            ds = [parse_date(x) for x in re.findall(r"\d{2}\.\d{2}\.\d{4}", m.group(1))] if m else []
            if any(ds):
                ad["listed"] = min(d for d in ds if d)
        return ad
